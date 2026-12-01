/**
 * مساحة Excel: نسخ من الجدول (فلترة/أعمدة/أوامر ذكاء اصطناعي) مع ربط كل صف بصفوف الأصل حتى تبقى الصور معه،
 * وتصدير Excel مع الصور داخل الملف، و PDF بالقالب، وتحويل لملاحظات وأوامر عمل.
 */
import * as FS from 'expo-file-system/legacy';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { AppData, DocFile, Note, Photo, SheetVersion, WorkOrder } from './types';
import { OpenBook, ParsedSheet, saveZipImage, guessMapping, parseStatus } from './importer';
import { EXPORT_DIR, PHOTO_DIR } from './store';
import { uid, fmtDate } from './util';
import { safeName } from './i18n';
import { VersionPlan } from './ai';
import { shellHtml, printPdf, resolveTpl, photoGrid, esc } from './reportTemplate';
import { newTask } from './taskPage';

const CACHE = FS.cacheDirectory + 'wb/';
async function ensure(d: string) { const i = await FS.getInfoAsync(d); if (!i.exists) await FS.makeDirectoryAsync(d, { intermediates: true }); }

/** الأصل كنسخة (ما تنحفظ) */
export function baseVersion(doc: DocFile, ps: ParsedSheet): SheetVersion {
  return {
    id: 'base', name: 'الأصل', docId: doc.id, sheet: ps.sheet, createdAt: doc.addedAt, columns: ps.headers,
    rows: ps.rows.map((r, i) => ({ cells: ps.headers.map(h => r[h] || ''), src: [i] })),
  };
}

/** الجدول كنص مختصر للذكاء الاصطناعي: ROW | خلية | خلية */
export function tableText(v: SheetVersion, maxChars = 90000): { text: string; truncated: boolean } {
  const lines = [`ROW | ${v.columns.join(' | ')}`];
  let len = lines[0].length, truncated = false;
  for (let i = 0; i < v.rows.length; i++) {
    const l = `${i} | ${v.rows[i].cells.map(c => (c || '').replace(/\s+/g, ' ').slice(0, 250)).join(' | ')}`;
    if (len + l.length > maxChars) { truncated = true; break; }
    lines.push(l); len += l.length + 1;
  }
  return { text: lines.join('\n') + (truncated ? '\n…(باقي الصفوف ما انرسلت)' : ''), truncated };
}

export function applyPlan(v: SheetVersion, plan: VersionPlan, command: string): SheetVersion {
  const rows = (plan.rows || []).filter(i => i >= 0 && i < v.rows.length);
  const cols = (plan.columns || []).filter(c => c.name);
  return {
    id: uid(), name: plan.name || command.slice(0, 40), docId: v.docId, sheet: v.sheet, createdAt: Date.now(), command, summary: plan.summary, parentId: v.id,
    columns: cols.map(c => c.name),
    rows: rows.map((ri, k) => ({
      src: v.rows[ri].src,
      cells: cols.map(c => {
        if (c.source) { const ci = v.columns.indexOf(c.source); return ci >= 0 ? v.rows[ri].cells[ci] : ''; }
        return c.values?.[k] ?? '';
      }),
    })),
  };
}

export function filterVersion(v: SheetVersion, q: string, col: string | null, name?: string): SheetVersion {
  const t = q.trim().toLowerCase();
  const ci = col ? v.columns.indexOf(col) : -1;
  return {
    ...v, id: uid(), parentId: v.id, createdAt: Date.now(), name: name || `فلتر: ${q}${col ? ` (${col})` : ''}`, command: undefined, summary: undefined,
    rows: v.rows.filter(r => (ci >= 0 ? (r.cells[ci] || '').toLowerCase().includes(t) : r.cells.some(c => (c || '').toLowerCase().includes(t)))),
  };
}

export function pickColumns(v: SheetVersion, keep: string[]): SheetVersion {
  const idx = keep.map(k => v.columns.indexOf(k)).filter(i => i >= 0);
  return { ...v, id: uid(), parentId: v.id, createdAt: Date.now(), name: `${v.name} (${idx.length} أعمدة)`, columns: idx.map(i => v.columns[i]), rows: v.rows.map(r => ({ src: r.src, cells: idx.map(i => r.cells[i]) })), command: undefined, summary: undefined };
}

/** مسارات الصور داخل ملف الإكسل لصف في النسخة */
export const rowImagePaths = (ps: ParsedSheet, src: number[]) => src.flatMap(i => ps.images[ps.rowNums[i]] || []);

/** صورة مصغرة في الكاش (للعرض والتصدير) */
const thumbMem: Record<string, { uri: string; w: number; h: number }> = {};
export async function thumb(book: OpenBook, path: string, width = 360): Promise<{ uri: string; w: number; h: number } | null> {
  const key = path + '@' + width;
  if (thumbMem[key]) return thumbMem[key];
  if (!book.zip) return null;
  await ensure(CACHE);
  const id = 'wb_' + safeName(key).replace(/[^\w]/g, '_');
  const uri = await saveZipImage(book.zip, path, id, CACHE, width);
  if (!uri) return null;
  let w = width, h = Math.round(width * 0.75);
  try { const r = await manipulateAsync(uri, [], {}); if (r.width > 0 && r.height > 0) { w = r.width; h = r.height; } } catch {}
  thumbMem[key] = { uri, w, h };
  return thumbMem[key];
}

const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Excel مع الصور داخل الملف (كل صورة في خلية بجانب الصف) */
export async function exportVersionXlsx(v: SheetVersion, book: OpenBook | null, ps: ParsedSheet | null, name: string, withImages: boolean, step?: (s: string) => void): Promise<string> {
  const imgs: { r: number; k: number; b64: string; w: number; h: number }[] = [];
  let maxPer = 0;
  if (withImages && book?.zip && ps) {
    for (const [r, row] of v.rows.entries()) {
      const paths = rowImagePaths(ps, row.src).slice(0, 6);
      maxPer = Math.max(maxPer, paths.length);
      for (const [k, p] of paths.entries()) {
        step?.(`تجهيز الصور: صف ${r + 1}/${v.rows.length}`);
        const t = await thumb(book, p, 360);
        if (!t) continue;
        imgs.push({ r, k, b64: await FS.readAsStringAsync(t.uri, { encoding: FS.EncodingType.Base64 }), w: t.w, h: t.h });
      }
    }
  }
  const header = [...v.columns, ...Array.from({ length: maxPer }, (_, i) => `صورة ${i + 1}`)];
  const ws = XLSX.utils.aoa_to_sheet([header, ...v.rows.map(r => r.cells)]);
  ws['!cols'] = [...v.columns.map((c, i) => ({ wch: Math.min(50, Math.max(10, c.length, ...v.rows.slice(0, 50).map(r => (r.cells[i] || '').length * 0.8))) })), ...Array.from({ length: maxPer }, () => ({ wch: 16 }))];
  const rowsWithImg = new Set(imgs.map(i => i.r));
  ws['!rows'] = [{ hpx: 22 }, ...v.rows.map((_, r) => (rowsWithImg.has(r) ? { hpx: 82 } : {}))];
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] } as any;
  XLSX.utils.book_append_sheet(wb, ws, (v.name || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet');
  let b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });

  if (imgs.length) {
    step?.('إضافة الصور للملف…');
    const zip = await JSZip.loadAsync(b64, { base64: true });
    const sheetPath = 'xl/worksheets/sheet1.xml';
    let sx = (await zip.file(sheetPath)!.async('string'));
    if (!/xmlns:r=/.test(sx.slice(0, 600))) sx = sx.replace('<worksheet ', `<worksheet xmlns:r="${NS_R}" `);
    sx = sx.replace('</worksheet>', '<drawing r:id="rIdImgs"/></worksheet>');
    zip.file(sheetPath, sx);
    const relsPath = 'xl/worksheets/_rels/sheet1.xml.rels';
    const relLine = `<Relationship Id="rIdImgs" Type="${NS_R}/drawing" Target="../drawings/drawing1.xml"/>`;
    const old = await zip.file(relsPath)?.async('string');
    zip.file(relsPath, old ? old.replace('</Relationships>', relLine + '</Relationships>') : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relLine}</Relationships>`);
    const EMU = 9525, H = 76;
    const anchors: string[] = []; const drels: string[] = [];
    imgs.forEach((im, i) => {
      const n = i + 1;
      zip.file(`xl/media/wbimg${n}.jpeg`, im.b64, { base64: true });
      drels.push(`<Relationship Id="rId${n}" Type="${NS_R}/image" Target="../media/wbimg${n}.jpeg"/>`);
      const ratio = im.w > 0 && im.h > 0 ? im.w / im.h : 4 / 3;
      const cy = H * EMU, cx = Math.round(ratio * H) * EMU;
      anchors.push(`<xdr:oneCellAnchor><xdr:from><xdr:col>${v.columns.length + im.k}</xdr:col><xdr:colOff>19050</xdr:colOff><xdr:row>${im.r + 1}</xdr:row><xdr:rowOff>19050</xdr:rowOff></xdr:from><xdr:ext cx="${cx}" cy="${cy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${n + 1}" name="Picture ${n}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${n}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`);
    });
    zip.file('xl/drawings/drawing1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${NS_R}">${anchors.join('')}</xdr:wsDr>`);
    zip.file('xl/drawings/_rels/drawing1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${drels.join('')}</Relationships>`);
    let ct = await zip.file('[Content_Types].xml')!.async('string');
    if (!/Extension="jpeg"/i.test(ct)) ct = ct.replace('<Default ', '<Default Extension="jpeg" ContentType="image/jpeg"/><Default ');
    ct = ct.replace('</Types>', '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>');
    zip.file('[Content_Types].xml', ct);
    for (const n of Object.keys(zip.files)) if (zip.files[n].dir) delete (zip.files as any)[n]; // بدون مدخلات مجلدات فاضية
    b64 = await zip.generateAsync({ type: 'base64', compression: 'DEFLATE' });
  }
  const uri = EXPORT_DIR + safeName(name) + '.xlsx';
  await FS.writeAsStringAsync(uri, b64, { encoding: FS.EncodingType.Base64 });
  return uri;
}

/** PDF جدول بالقالب، مع صور كل صف */
export async function exportVersionPdf(d: AppData, v: SheetVersion, book: OpenBook | null, ps: ParsedSheet | null, name: string, tplId: string | null, cols: string[], step?: (s: string) => void): Promise<string> {
  const tpl = resolveTpl(d.settings, 'notes', tplId);
  const idx = cols.map(c => v.columns.indexOf(c)).filter(i => i >= 0);
  let body = `<table class="data"><tr><th>#</th>${idx.map(i => `<th>${esc(v.columns[i])}</th>`).join('')}${book?.zip && ps ? '<th>الصور</th>' : ''}</tr>`;
  for (const [r, row] of v.rows.entries()) {
    let ph = '';
    if (book?.zip && ps) {
      const items = [];
      for (const p of rowImagePaths(ps, row.src).slice(0, 4)) {
        step?.(`الصور: صف ${r + 1}/${v.rows.length}`);
        const t = await thumb(book, p, 600);
        if (t) items.push({ b64: await FS.readAsStringAsync(t.uri, { encoding: FS.EncodingType.Base64 }) });
      }
      ph = `<td style="width:30%">${photoGrid(items, { ...tpl, capDate: false, capPlace: false })}</td>`;
    }
    body += `<tr><td>${r + 1}</td>${idx.map(i => `<td>${esc(row.cells[i] || '')}</td>`).join('')}${ph}</tr>`;
  }
  body += '</table>';
  step?.('إنشاء PDF…');
  const html = await shellHtml(d, 'notes', { title: name, subtitle: `${v.rows.length} صف${v.summary ? ' • ' + v.summary : ''}`, body }, tpl);
  return printPdf(html, name, tpl);
}

function matchPlace(d: AppData, txt: string): string | null {
  if (!txt) return null;
  const t = txt.toLowerCase();
  return d.places.find(p => p.code && t.includes(p.code.toLowerCase()))?.id
    || d.places.filter(p => p.kind !== 'area' && p.kind !== 'site').find(p => t.includes(p.name.toLowerCase()) || (p.nameEn && t.includes(p.nameEn.toLowerCase())))?.id || null;
}
function matchCompany(d: AppData, txt: string): string | null {
  if (!txt) return null;
  const t = txt.toLowerCase();
  return d.companies.find(c => t.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(t))?.id || null;
}

/** الأعمدة المقترحة للتحويل */
export function guessCols(v: SheetVersion) {
  const m = guessMapping(v.columns);
  if (!m.text) {
    // أطول عمود نصي
    let best = -1, bl = -1;
    v.columns.forEach((c, i) => { const l = v.rows.slice(0, 30).reduce((a, r) => a + (r.cells[i] || '').length, 0); if (l > bl) { bl = l; best = i; } });
    if (best >= 0) m.text = v.columns[best];
  }
  return m;
}

async function rowPhotos(d: AppData, book: OpenBook | null, ps: ParsedSheet | null, src: number[], placeId: string | null): Promise<Photo[]> {
  if (!book?.zip || !ps) return [];
  const out: Photo[] = [];
  for (const p of rowImagePaths(ps, src)) {
    const id = uid();
    const uri = await saveZipImage(book.zip, p, id, PHOTO_DIR);
    if (uri) out.push({ id, uri, takenAt: Date.now(), placeId, by: 'import', lightFixed: true });
  }
  return out;
}

/** النسخة ← ملاحظات (مع صور كل صف) */
export async function versionToNotes(d: AppData, v: SheetVersion, book: OpenBook | null, ps: ParsedSheet | null, map: Partial<Record<string, string>>, step?: (s: string) => void): Promise<{ notes: Note[]; photos: Photo[] }> {
  const ci = (k: string) => (map[k] ? v.columns.indexOf(map[k]!) : -1);
  const [tI, eI, lI, cI, sI, rI] = ['text', 'textEn', 'location', 'company', 'status', 'response'].map(ci);
  const notes: Note[] = []; const photos: Photo[] = [];
  let n = d.counters.note;
  for (const [i, r] of v.rows.entries()) {
    const text = tI >= 0 ? r.cells[tI] : '';
    if (!text?.trim()) continue;
    step?.(`ملاحظة ${i + 1}/${v.rows.length}`);
    const placeId = matchPlace(d, lI >= 0 ? r.cells[lI] : '');
    const ph = await rowPhotos(d, book, ps, r.src, placeId);
    photos.push(...ph);
    const extra: Record<string, string> = {};
    v.columns.forEach((c, j) => { if (![tI, eI, sI, rI].includes(j) && r.cells[j]) extra[c] = r.cells[j]; });
    notes.push({
      id: uid(), number: ++n, placeId, companyId: matchCompany(d, cI >= 0 ? r.cells[cI] : ''),
      textAr: text, textEn: eI >= 0 ? r.cells[eI] : '', textUr: '', category: '', priority: 'medium',
      status: sI >= 0 ? parseStatus(r.cells[sI]) : 'open', response: rI >= 0 ? r.cells[rI] : '',
      photoIds: ph.map(p => p.id), createdAt: Date.now(), updatedAt: Date.now(), source: 'import', extra,
    });
  }
  return { notes, photos };
}

/** النسخة ← أمر عمل (كل صف مهمة مع صوره) */
export async function versionToWorkOrder(d: AppData, v: SheetVersion, book: OpenBook | null, ps: ParsedSheet | null, textCol: string, locCol: string | null, type: WorkOrder['type'], step?: (s: string) => void): Promise<{ wo: WorkOrder; photos: Photo[] }> {
  const tI = v.columns.indexOf(textCol), lI = locCol ? v.columns.indexOf(locCol) : -1;
  const tasks = []; const photos: Photo[] = [];
  for (const [i, r] of v.rows.entries()) {
    const text = r.cells[tI];
    if (!text?.trim()) continue;
    step?.(`مهمة ${i + 1}/${v.rows.length}`);
    const placeId = matchPlace(d, lI >= 0 ? r.cells[lI] : '');
    const ph = await rowPhotos(d, book, ps, r.src, placeId);
    photos.push(...ph);
    tasks.push(newTask(text, { placeId, photoIds: ph.map(p => p.id) }));
  }
  const wo: WorkOrder = {
    id: uid(), number: d.counters.workOrder + 1, type, companyId: null, assigneeName: '', assigneePhone: '', placeId: d.settings.currentPlaceId,
    description: `من ملف: ${v.name}`, dueDate: '', status: 'new', photoIds: [], noteIds: [], createdAt: Date.now(), updatedAt: Date.now(), tasks,
  };
  return { wo, photos };
}

export const defaultName = (v: SheetVersion, docName: string) => `${docName.replace(/\.\w+$/, '')} - ${v.name} ${fmtDate(Date.now())}`;
