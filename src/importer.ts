import * as FS from 'expo-file-system/legacy';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { PHOTO_DIR } from './store';

export interface ParsedSheet {
  sheetNames: string[];
  sheet: string;
  headers: string[];
  rows: Record<string, string>[];
  rowNums: number[]; // رقم الصف في الإكسل (يبدأ من 0) لكل صف في rows
  images: Record<number, string[]>; // رقم الصف ← مسارات الصور داخل الملف
  imageCount: number;
}

/** ملف مفتوح في الذاكرة: نفتحه مرة وحدة ونقرأ منه أكثر من ورقة */
export interface OpenBook { zip: JSZip | null; wb: XLSX.WorkBook; isCsv: boolean }

const tick = () => new Promise(r => setTimeout(r, 0)); // نخلي الواجهة تتنفس بين الخطوات

export async function openBook(uri: string, name: string, onStep?: (s: string) => void): Promise<OpenBook> {
  onStep?.('قراءة الملف…');
  await tick();
  const b64 = await FS.readAsStringAsync(uri, { encoding: FS.EncodingType.Base64 });
  const lower = name.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.xls')) {
    onStep?.('تحليل الجدول…');
    await tick();
    return { zip: null, wb: XLSX.read(b64, { type: 'base64', cellDates: true, dense: true } as any), isCsv: true };
  }
  onStep?.('فك ضغط الملف…');
  await tick();
  const zip = await JSZip.loadAsync(b64, { base64: true });
  // نشيل الصور من نسخة الجدول حتى ما يبطئ التحليل (هذا سبب التعليق مع الملفات الكبيرة)
  onStep?.('تجهيز الجدول…');
  await tick();
  const lite = new JSZip();
  const names = Object.keys(zip.files).filter(n => !zip.files[n].dir && !/^xl\/media\//.test(n) && !/\.(png|jpe?g|gif|emf|wmf|bmp|tiff?)$/i.test(n));
  for (const n of names) lite.file(n, await zip.files[n].async('uint8array'));
  const liteB64 = await lite.generateAsync({ type: 'base64', compression: 'STORE' });
  onStep?.('تحليل الجدول…');
  await tick();
  const wb = XLSX.read(liteB64, { type: 'base64', cellDates: true, cellStyles: false, cellHTML: false, cellFormula: false, dense: true } as any);
  return { zip, wb, isCsv: false };
}

const attr = (s: string, a: string) => (s.match(new RegExp(`\\b${a}="([^"]*)"`)) || [])[1];
const resolve = (base: string, target: string) => {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/'); parts.pop();
  for (const seg of target.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
  return parts.join('/');
};
async function rels(zip: JSZip, path: string): Promise<Record<string, string>> {
  const dir = path.split('/'); const file = dir.pop();
  const rp = [...dir, '_rels', file + '.rels'].join('/');
  const xml = await zip.file(rp)?.async('string');
  const out: Record<string, string> = {};
  if (!xml) return out;
  for (const m of xml.match(/<Relationship\b[^>]*>/g) || []) {
    const id = attr(m, 'Id'); const t = attr(m, 'Target');
    if (id && t) out[id] = attr(m, 'TargetMode') === 'External' ? '' : resolve(path, t);
  }
  return out;
}

/** يطلع الصور من الإكسل ويربط كل صورة برقم الصف: الصور العائمة (Drawings) والصور داخل الخلية (Place in cell) */
export async function sheetImages(zip: JSZip, sheetName: string): Promise<Record<number, string[]>> {
  const out: Record<number, string[]> = {};
  const push = (row: number, p: string) => { if (!/\.(png|jpe?g|gif|webp|bmp)$/i.test(p)) return; (out[row] = out[row] || []).includes(p) || out[row].push(p); };
  try {
    const wbXml = (await zip.file('xl/workbook.xml')?.async('string')) || '';
    const wbRels = await rels(zip, 'xl/workbook.xml');
    const sheetTag = (wbXml.match(/<sheet\b[^>]*>/g) || []).find(t => (attr(t, 'name') || '').replace(/&amp;/g, '&') === sheetName);
    const rid = sheetTag && (attr(sheetTag, 'r:id') || (sheetTag.match(/\b\w+:id="([^"]+)"/) || [])[1]);
    const sheetPath = rid ? wbRels[rid] : '';
    if (!sheetPath) return out;
    const sRels = await rels(zip, sheetPath);
    const sheetXml = (await zip.file(sheetPath)?.async('string')) || '';

    // 1) صور عائمة مثبتة على خلية
    for (const m of sheetXml.match(/<drawing\b[^>]*>/g) || []) {
      const dp = sRels[attr(m, 'r:id') || ''];
      if (!dp) continue;
      const dXml = (await zip.file(dp)?.async('string')) || '';
      const dRels = await rels(zip, dp);
      const anchors = dXml.match(/<(?:xdr:)?(?:twoCellAnchor|oneCellAnchor|absoluteAnchor)\b[\s\S]*?<\/(?:xdr:)?(?:twoCellAnchor|oneCellAnchor|absoluteAnchor)>/g) || [];
      for (const a of anchors) {
        const from = a.match(/<(?:xdr:)?from>([\s\S]*?)<\/(?:xdr:)?from>/);
        const row = from ? Number((from[1].match(/<(?:xdr:)?row>(\d+)</) || [])[1]) : NaN;
        if (isNaN(row)) continue;
        for (const b of a.match(/r:embed="([^"]+)"/g) || []) {
          const p = dRels[b.slice(9, -1)];
          if (p) push(row, p);
        }
      }
    }

    // 2) صور داخل الخلايا (Excel 365: Place in cell)
    if (/\bvm="/.test(sheetXml)) {
      const rv = (await zip.file('xl/richData/rdrichvalue.xml')?.async('string')) || '';
      const relList = (await zip.file('xl/richData/richValueRel.xml')?.async('string')) || '';
      const rvRels = await rels(zip, 'xl/richData/richValueRel.xml');
      const relIds = (relList.match(/<rel\b[^>]*>/g) || []).map(r => attr(r, 'r:id') || '');
      const values = (rv.match(/<rv\b[\s\S]*?<\/rv>/g) || []).map(x => Number((x.match(/<v[^>]*>(\d+)<\/v>/) || [])[1]));
      for (const c of sheetXml.match(/<c\b[^>]*\bvm="\d+"[^>]*>/g) || []) {
        const ref = attr(c, 'r') || ''; const vm = Number(attr(c, 'vm'));
        const mm = ref.match(/^([A-Z]+)(\d+)$/);
        if (!mm) continue;
        const relIdx = values[vm - 1];
        const p = relIdx != null ? rvRels[relIds[relIdx]] : '';
        if (p) push(Number(mm[2]) - 1, p);
      }
    }
  } catch (e) { console.warn('images', e); }
  return out;
}

export async function readSheet(book: OpenBook, sheet?: string): Promise<ParsedSheet> {
  const wb = book.wb;
  const sn = sheet && wb.SheetNames.includes(sheet) ? sheet : wb.SheetNames[0];
  const ws = wb.Sheets[sn];
  const start = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).s.r : 0;
  const matrix: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true });
  // صف العناوين: أول صف فيه 3 خلايا نصية على الأقل
  let hi = 0;
  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    if (matrix[i].filter((c: any) => String(c).trim() && isNaN(Number(c))).length >= 3) { hi = i; break; }
  }
  const headers = (matrix[hi] || []).map((h: any, i: number) => String(h).trim() || `عمود ${i + 1}`);
  const images = book.zip ? await sheetImages(book.zip, sn) : {};
  const rows: Record<string, string>[] = [];
  const rowNums: number[] = [];
  for (let i = hi + 1; i < matrix.length; i++) {
    const r = matrix[i];
    const sheetRow = start + i;
    if (!r.some((c: any) => String(c).trim()) && !images[sheetRow]) continue;
    rows.push(Object.fromEntries(headers.map((h, j) => { const v = String(r[j] ?? '').trim(); return [h, /^#(VALUE|REF|N\/A|NAME)[!?]?$/.test(v) ? '' : v]; })));
    rowNums.push(sheetRow);
  }
  // صور في صفوف بدون نص (مثلاً صورة تغطي صفين): نلحقها بأقرب صف فوقها
  const imageCount = Object.values(images).reduce((a, b) => a + b.length, 0);
  const rowSet = new Set(rowNums);
  for (const k of Object.keys(images).map(Number)) {
    if (rowSet.has(k)) continue;
    const up = [...rowNums].reverse().find(r => r < k);
    if (up != null) { images[up] = [...(images[up] || []), ...images[k]]; delete images[k]; }
  }
  return { sheetNames: wb.SheetNames, sheet: sn, headers, rows, rowNums, images, imageCount };
}

/** حفظ صورة من داخل الإكسل كصورة في التطبيق (مصغرة) */
export async function saveZipImage(zip: JSZip, path: string, id: string, destDir: string = PHOTO_DIR, width = 1400): Promise<string | null> {
  try {
    const b64 = await zip.file(path)?.async('base64');
    if (!b64) return null;
    const ext = (path.split('.').pop() || 'jpg').toLowerCase();
    const tmp = FS.cacheDirectory + 'imp_' + id + '.' + ext;
    await FS.writeAsStringAsync(tmp, b64, { encoding: FS.EncodingType.Base64 });
    const dest = destDir + id + '.jpg';
    try {
      const r = await manipulateAsync(tmp, [{ resize: { width } }], { compress: 0.7, format: SaveFormat.JPEG });
      await FS.moveAsync({ from: r.uri, to: dest });
    } catch { await FS.copyAsync({ from: tmp, to: dest }); }
    FS.deleteAsync(tmp, { idempotent: true }).catch(() => {});
    return dest;
  } catch { return null; }
}

/** الجدول كنص CSV مع رقم الصف (للذكاء الاصطناعي) */
export function sheetToCsv(ps: ParsedSheet, maxChars = 180000): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  const lines = ['ROW,IMAGES,' + ps.headers.map(esc).join(',')];
  ps.rows.forEach((r, i) => lines.push(`${i},${(ps.images[ps.rowNums[i]] || []).length},` + ps.headers.map(h => esc(r[h] || '')).join(',')));
  let out = lines.join('\n');
  if (out.length > maxChars) out = out.slice(0, maxChars) + '\n…(تم قص باقي الصفوف لطول الملف)';
  return out;
}

export type MapKey = 'text' | 'textEn' | 'location' | 'company' | 'status' | 'response' | 'number';
export const MAP_LABELS: Record<MapKey, string> = {
  text: 'نص الملاحظة', textEn: 'الملاحظة بالإنجليزي', location: 'الموقع', company: 'الشركة / المقاول', status: 'الحالة', response: 'الرد / التعليق', number: 'رقم الملاحظة',
};
const GUESS: Record<MapKey, RegExp> = {
  text: /ملاحظ|وصف|description|remark|observation|snag|issue|comment(?!s? by)|البند/i,
  textEn: /english|انجليزي|إنجليزي/i,
  location: /موقع|location|zone|area|زون|منطقة|مرفق|unit|وحدة|building/i,
  company: /شركة|مقاول|contractor|company|responsible|مسؤول|operator/i,
  status: /حالة|status|closed|open/i,
  response: /رد|response|reply|action taken|إجراء|contractor comment/i,
  number: /^(no\.?|#|م|رقم|s\.?n|item|ref)/i,
};

export function guessMapping(headers: string[]): Partial<Record<MapKey, string>> {
  const m: Partial<Record<MapKey, string>> = {};
  const used = new Set<string>();
  (['number', 'status', 'response', 'company', 'location', 'textEn', 'text'] as MapKey[]).forEach(k => {
    const h = headers.find(h => !used.has(h) && GUESS[k].test(h));
    if (h) { m[k] = h; used.add(h); }
  });
  return m;
}

export function parseStatus(v: string): 'open' | 'closed' | 'commented' {
  const t = (v || '').toLowerCase();
  if (/close|مغلق|تم|done|complete|منته/.test(t)) return 'closed';
  if (/comment|تعليق|ملاحظ|pending|قيد/.test(t)) return 'commented';
  return 'open';
}

