/**
 * محرك ملفات Word و Excel بالقالب: نفس الشعارات والألوان والعنوان وجدول الفريق والتذييل اللي في قالب PDF،
 * مع الصور داخل الملف مرتبة بأعمدة. الملف هذا ما يعتمد على أي شي من Expo (ممكن نختبره على الكمبيوتر).
 */
import JSZip from 'jszip';
import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ImageRun, AlignmentType,
  ShadingType, BorderStyle, PageOrientation, Footer, PageNumber, VerticalAlign, TableLayoutType,
} from 'docx';
import type { ReportTemplate } from './types';

export interface OCol { key: string; title: string; width?: number; long?: boolean }
export interface OPhoto { b64: string; w: number; h: number; cap?: string }
export interface ORow { cells: Record<string, string>; photos: OPhoto[]; statusColor?: string; group?: string }
export interface OLogo { b64: string; w: number; h: number }
export interface OReport {
  title: string;
  subtitle?: string;
  info?: string;
  lang: 'ar' | 'en' | 'ur';
  cols: OCol[];
  rows: ORow[];
  photoTitle: string;
  logos: OLogo[];
  team: { name: string; title: string }[];
  labels: { team: string; name: string; title: string; sign: string; page: string };
  statusKey?: string; // العمود اللي يتلون حسب الحالة
  summary?: [string, string][]; // سطر أرقام فوق الجدول
}
export interface OOpts { photoCols: number; photoPx: number; layout: 'table' | 'cards' }

const hex = (c: string) => (c || '#000000').replace('#', '').toUpperCase().padEnd(6, '0').slice(0, 6);
/** لون فاتح من لون القالب (للخلفيات) */
function tint(c: string, k = 0.88) {
  const n = parseInt(hex(c), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.round(v + (255 - v) * k));
  return ch.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}
const FONT: Record<ReportTemplate['font'], string> = { sans: 'Arial', naskh: 'Simplified Arabic', kufi: 'Arial', serif: 'Times New Roman' };

function b64ToBytes(b64: string) {
  const bin = (globalThis as any).atob ? (globalThis as any).atob(b64) : (globalThis as any).Buffer.from(b64, 'base64').toString('binary');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const fit = (w: number, h: number, bw: number, bh: number) => {
  const r = w > 0 && h > 0 ? Math.min(bw / w, bh / h) : 1;
  return { w: Math.max(1, Math.round((w || bw) * r)), h: Math.max(1, Math.round((h || bh) * r)) };
};

/* ═════════════════════════ Excel ═════════════════════════ */

const xe = (s: string) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function colName(i: number) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
const ref = (r: number, c: number) => colName(c) + (r + 1);

interface XS { sz?: number; bold?: boolean; color?: string; fill?: string; border?: boolean; h?: 'left' | 'center' | 'right'; v?: 'top' | 'center' | 'bottom'; wrap?: boolean }
class Styles {
  fonts: string[] = [];
  fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  xfs: string[] = [];
  map = new Map<string, number>();
  constructor(private font: string, private rtl: boolean) {
    this.fonts.push(`<font><sz val="11"/><name val="${font}"/><family val="2"/></font>`);
    this.xfs.push('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>');
  }
  private idx(arr: string[], x: string) { let i = arr.indexOf(x); if (i < 0) { arr.push(x); i = arr.length - 1; } return i; }
  get(o: XS) {
    const key = JSON.stringify(o);
    const hit = this.map.get(key);
    if (hit != null) return hit;
    const f = this.idx(this.fonts, `<font>${o.bold ? '<b/>' : ''}<sz val="${o.sz || 11}"/><color rgb="FF${hex(o.color || '#222222')}"/><name val="${this.font}"/><family val="2"/></font>`);
    const fi = o.fill ? this.idx(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${hex(o.fill)}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (n: string) => `<${n} style="thin"><color rgb="FFC8C2B8"/></${n}>`;
    const b = o.border ? this.idx(this.borders, `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`) : 0;
    const al = `<alignment${o.h ? ` horizontal="${o.h}"` : ''} vertical="${o.v || 'top'}"${o.wrap !== false ? ' wrapText="1"' : ''} readingOrder="${this.rtl ? 2 : 1}"/>`;
    this.xfs.push(`<xf numFmtId="0" fontId="${f}" fillId="${fi}" borderId="${b}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${al}</xf>`);
    const i = this.xfs.length - 1;
    this.map.set(key, i);
    return i;
  }
  xml() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts><fills count="${this.fills.length}">${this.fills.join('')}</fills><borders count="${this.borders.length}">${this.borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

const PX_PER_CH = 7;
const chToPx = (w: number) => Math.round(w * PX_PER_CH + 5);
const pxToCh = (px: number) => Math.max(2, (px - 5) / PX_PER_CH);

function defaultWidth(c: OCol) {
  if (c.width) return c.width;
  if (c.long) return 42;
  return 16;
}

/** عرض الأعمدة القصيرة حسب أطول كلمة فيها (حتى ما تتكسر "مفتوحة" أو اسم الشركة) */
function colWidths(rep: OReport): number[] {
  return rep.cols.map(c => {
    const base = defaultWidth(c);
    if (c.long) return base;
    let word = c.title.split(/\s+/).reduce((a, w) => Math.max(a, w.length), 0);
    for (const r of rep.rows.slice(0, 200)) for (const w of String(r.cells[c.key] || '').split(/[\s/]+/)) word = Math.max(word, w.length);
    return Math.min(40, Math.max(base, word * 1.3 + 3, c.key === rep.statusKey ? 13 : 0));
  });
}

/** ارتفاع تقريبي (بالنقاط) لنص ملفوف داخل عمود */
function textHeight(text: string, wch: number, sz = 11) {
  if (!text) return 0;
  const per = Math.max(4, wch * 1.15 * (11 / sz));
  const lines = String(text).split('\n').reduce((a, l) => a + Math.max(1, Math.ceil(l.length / per)), 0);
  return lines * (sz * 1.45) + 6;
}

export async function renderXlsx(rep: OReport, t: ReportTemplate, o: OOpts): Promise<string> {
  const rtl = rep.lang !== 'en';
  const S = new Styles(FONT[t.font] || 'Arial', rtl);
  const color = t.color || '#7a4b1f';
  const hasPhotos = rep.rows.some(r => r.photos.length);
  const pc = hasPhotos ? Math.max(1, Math.min(6, o.photoCols)) : 0;
  const nc = rep.cols.length;
  const total = Math.max(1, nc + pc);
  const widths = [...colWidths(rep), ...Array.from({ length: pc }, () => pxToCh(o.photoPx + 10))];
  const pxW = widths.map(chToPx);
  const fs = t.fontScale || 1;
  const base = Math.round(10.5 * fs);

  const rows = new Map<number, { ht?: number; cells: Map<number, { v: string; s: number }> }>();
  const merges: string[] = [];
  const imgs: { r: number; c: number; dx: number; dy: number; w: number; h: number; b64: string; png?: boolean }[] = [];
  const row = (r: number) => { let x = rows.get(r); if (!x) { x = { cells: new Map() }; rows.set(r, x); } return x; };
  const set = (r: number, c: number, v: string, s: number) => row(r).cells.set(c, { v, s });
  const height = (r: number, pt: number) => { const x = row(r); x.ht = Math.max(x.ht || 0, pt); };
  const merge = (r1: number, c1: number, r2: number, c2: number, s: number) => {
    if (r1 === r2 && c1 === c2) return;
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (!(r === r1 && c === c1)) set(r, c, '', s);
    merges.push(`${ref(r1, c1)}:${ref(r2, c2)}`);
  };
  const full = (r: number, v: string, s: number, pt?: number) => { set(r, 0, v, s); merge(r, 0, r, total - 1, s); if (pt) height(r, pt); };

  let r = 0;
  // الشعارات: نوزعها على عرض الجدول حسب القالب
  if (rep.logos.length) {
    const lh = Math.max(24, t.logoHeight || 60);
    const sizes = rep.logos.map(l => fit(l.w, l.h, lh * 3, lh));
    const totalPx = pxW.reduce((a, b) => a + b, 0);
    const sum = sizes.reduce((a, s) => a + s.w, 0);
    const gap = 16;
    const starts: number[] = [];
    if (t.logoLayout === 'spread' && sizes.length > 1) {
      const free = Math.max(0, totalPx - sum);
      let x = 0;
      sizes.forEach(s => { starts.push(x); x += s.w + free / (sizes.length - 1); });
    } else {
      const span = sum + gap * (sizes.length - 1);
      // في الشيت العربي أول عمود يمين، فالبداية = يمين
      let x = t.logoLayout === 'center' ? (totalPx - span) / 2 : t.logoLayout === 'end' ? totalPx - span : 0;
      x = Math.max(0, x);
      sizes.forEach(s => { starts.push(x); x += s.w + gap; });
    }
    rep.logos.forEach((l, i) => {
      let x = starts[i], c = 0;
      while (c < total - 1 && x >= pxW[c]) { x -= pxW[c]; c++; }
      imgs.push({ r, c, dx: Math.round(x), dy: 4, w: sizes[i].w, h: sizes[i].h, b64: l.b64, png: true });
    });
    height(r, (lh + 10) * 0.75);
    r++;
  }
  const tAlign = t.titleAlign === 'center' ? 'center' : (t.titleAlign === 'start') === rtl ? 'right' : 'left';
  const band = t.headerStyle === 'band';
  full(r, rep.title, S.get({ sz: Math.round((t.titleSize || 20) * 0.8 * fs), bold: true, color: band ? '#ffffff' : color, fill: band ? color : undefined, h: tAlign, v: 'center' }), Math.max(26, (t.titleSize || 20) * 1.25 * fs));
  r++;
  const subS = S.get({ sz: base, color: band ? '#ffffff' : '#555555', fill: band ? color : undefined, h: tAlign, v: 'center' });
  if (rep.subtitle) { full(r, rep.subtitle, subS, 18); r++; }
  if (rep.info) { full(r, rep.info, subS, 18); r++; }
  if (t.headerStyle === 'line' || t.headerStyle === 'boxed') { full(r, '', S.get({ fill: color }), 3); r++; }
  if (rep.summary?.length) {
    full(r, rep.summary.map(([k, v]) => `${k}: ${v}`).join('    •    '), S.get({ sz: base, bold: true, color, fill: tint(color, 0.9), h: 'center', v: 'center' }), 22);
    r++;
  }

  // جدول فريق العمل
  const teamRows = (start: number) => {
    if (t.teamTable === 'none' || !rep.team.length) return start;
    let rr = start + 1;
    const segs = t.signatures ? 3 : 2;
    const cut = (k: number) => Math.round((total * k) / segs);
    const hs = S.get({ bold: true, color: '#ffffff', fill: color, border: true, h: 'center', v: 'center', sz: base });
    const cs = S.get({ border: true, v: 'center', sz: base });
    full(rr, rep.labels.team, hs, 20); rr++;
    const line = (vals: string[], s: number, pt: number) => {
      for (let k = 0; k < segs; k++) { const c1 = cut(k), c2 = Math.max(c1, cut(k + 1) - 1); set(rr, c1, vals[k] || '', s); merge(rr, c1, rr, c2, s); }
      height(rr, pt); rr++;
    };
    line([rep.labels.name, rep.labels.title, rep.labels.sign], hs, 20);
    rep.team.forEach(m => line([m.name, m.title, ''], cs, t.signatures ? 30 : 18));
    return rr + 1;
  };
  if (t.teamTable === 'top') r = teamRows(r);
  r++;

  // رأس الجدول
  const head = r;
  const hs = S.get({ bold: true, color: '#ffffff', fill: color, border: true, h: 'center', v: 'center', sz: base });
  rep.cols.forEach((c, i) => set(r, i, c.title, hs));
  if (pc) { set(r, nc, rep.photoTitle, hs); merge(r, nc, r, nc + pc - 1, hs); }
  height(r, Math.max(22, ...rep.cols.map((c, i) => textHeight(c.title, widths[i], base))));
  r++;

  const zebraFill = t.zebra ? 'F6F3EF' : undefined;
  const capH = rep.rows.some(x => x.photos.some(p => p.cap)) ? 16 : 0;
  const boxW = o.photoPx, boxH = Math.round(o.photoPx * 0.75);
  let lastGroup: string | undefined;
  let k = 0;
  for (const it of rep.rows) {
    if (it.group !== undefined && it.group !== lastGroup) {
      lastGroup = it.group;
      const n = rep.rows.filter(x => x.group === it.group).length;
      full(r, `📍 ${it.group || '—'}  (${n})`, S.get({ bold: true, color, fill: tint(color, 0.82), border: true, v: 'center', sz: base + 1 }), 22);
      r++; k = 0;
    }
    const fill = k % 2 ? zebraFill : undefined;
    const cs = S.get({ border: true, fill, sz: base, v: 'top' });
    const csC = S.get({ border: true, fill, sz: base, v: 'top', h: 'center' });
    const lines = Math.max(1, Math.ceil(it.photos.length / Math.max(1, pc)));
    rep.cols.forEach((c, i) => {
      const v = it.cells[c.key] || '';
      const st = c.key === rep.statusKey && it.statusColor ? S.get({ border: true, bold: true, color: '#ffffff', fill: it.statusColor, h: 'center', v: 'center', sz: base }) : (c.long ? cs : csC);
      set(r, i, v, st);
      if (lines > 1 && pc) merge(r, i, r + lines - 1, i, st);
    });
    const textPt = Math.max(18, ...rep.cols.map((c, i) => textHeight(it.cells[c.key] || '', widths[i], base)));
    if (pc) {
      const capS = S.get({ border: true, fill, sz: 8, color: '#666666', h: 'center', v: 'bottom' });
      for (let j = 0; j < lines; j++) {
        for (let m = 0; m < pc; m++) {
          const p = it.photos[j * pc + m];
          set(r + j, nc + m, p?.cap || '', capS);
          if (!p) continue;
          const f = fit(p.w, p.h, boxW, boxH);
          imgs.push({ r: r + j, c: nc + m, dx: Math.round((pxW[nc + m] - f.w) / 2), dy: 4, w: f.w, h: f.h, b64: p.b64 });
        }
        height(r + j, it.photos.length ? (boxH + 8 + capH) * 0.75 : 18);
      }
      // لو النص أطول من الصور نطوّل آخر سطر
      const have = lines * (it.photos.length ? (boxH + 8 + capH) * 0.75 : 18);
      if (textPt > have) height(r + lines - 1, (it.photos.length ? (boxH + 8 + capH) * 0.75 : 18) + (textPt - have));
    } else height(r, textPt);
    r += lines; k++;
  }

  if (t.teamTable === 'bottom') r = teamRows(r);
  if (t.footer) { r++; full(r, t.footer, S.get({ sz: base - 1, color: '#666666', h: 'center' }), 18); r++; }

  // ── كتابة XML ──
  const sheetRows = Array.from(rows.keys()).sort((a, b) => a - b).map(ri => {
    const x = rows.get(ri)!;
    const cells = Array.from(x.cells.keys()).sort((a, b) => a - b).map(ci => {
      const c = x.cells.get(ci)!;
      return c.v ? `<c r="${ref(ri, ci)}" s="${c.s}" t="inlineStr"><is><t xml:space="preserve">${xe(c.v)}</t></is></c>` : `<c r="${ref(ri, ci)}" s="${c.s}"/>`;
    }).join('');
    return `<row r="${ri + 1}"${x.ht ? ` ht="${Math.min(409, Math.round(x.ht * 10) / 10)}" customHeight="1"` : ''}>${cells}</row>`;
  }).join('');
  const lastRow = Math.max(r, head + 1);
  const paper = t.page === 'A3' ? 8 : t.page === 'Letter' ? 1 : 9;
  const mIn = ((t.marginMm || 12) / 25.4).toFixed(2);
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${ref(lastRow, total - 1)}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"${rtl ? ' rightToLeft="1"' : ''}><pane ySplit="${head + 1}" topLeftCell="A${head + 2}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${head + 2}" sqref="A${head + 2}"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w.toFixed(2)}" customWidth="1"/>`).join('')}</cols>
<sheetData>${sheetRows}</sheetData>
${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}
<printOptions horizontalCentered="1"/>
<pageMargins left="${mIn}" right="${mIn}" top="${mIn}" bottom="${mIn}" header="0.2" footer="0.2"/>
<pageSetup paperSize="${paper}" orientation="${t.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>
<headerFooter><oddFooter>&amp;C&amp;P / &amp;N</oddFooter></headerFooter>
${imgs.length ? '<drawing r:id="rId1"/>' : ''}
</worksheet>`;

  const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const zip = new JSZip();
  const EMU = 9525;
  const anchors: string[] = [];
  const drels: string[] = [];
  imgs.forEach((im, i) => {
    const n = i + 1;
    const ext = im.png ? 'png' : 'jpeg';
    zip.file(`xl/media/image${n}.${ext}`, im.b64, { base64: true });
    drels.push(`<Relationship Id="rId${n}" Type="${NS_R}/image" Target="../media/image${n}.${ext}"/>`);
    anchors.push(`<xdr:oneCellAnchor><xdr:from><xdr:col>${im.c}</xdr:col><xdr:colOff>${Math.max(0, im.dx) * EMU}</xdr:colOff><xdr:row>${im.r}</xdr:row><xdr:rowOff>${im.dy * EMU}</xdr:rowOff></xdr:from><xdr:ext cx="${im.w * EMU}" cy="${im.h * EMU}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${n + 1}" name="Picture ${n}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${n}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${im.w * EMU}" cy="${im.h * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`);
  });
  const sheetName = 'Report';
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${imgs.length ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}</Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_R}"><workbookPr/><bookViews><workbookView/></bookViews><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">${sheetName}!$${head + 1}:$${head + 1}</definedName></definedNames></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS_R}/styles" Target="styles.xml"/></Relationships>`);
  zip.file('xl/styles.xml', S.xml());
  zip.file('xl/worksheets/sheet1.xml', sheet);
  if (imgs.length) {
    zip.file('xl/worksheets/_rels/sheet1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_R}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`);
    zip.file('xl/drawings/drawing1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${NS_R}">${anchors.join('')}</xdr:wsDr>`);
    zip.file('xl/drawings/_rels/drawing1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${drels.join('')}</Relationships>`);
  }
  return zip.generateAsync({ type: 'base64', compression: 'DEFLATE' });
}

/* ═════════════════════════ Word ═════════════════════════ */

const PAGE_TW: Record<ReportTemplate['page'], [number, number]> = { A4: [11906, 16838], A3: [16838, 23811], Letter: [12240, 15840] };

export async function renderDocx(rep: OReport, t: ReportTemplate, o: OOpts): Promise<string> {
  const rtl = rep.lang !== 'en';
  const color = hex(t.color || '#7a4b1f');
  const txt = hex(t.textColor || '#222222');
  const fs = t.fontScale || 1;
  const sz = Math.round(21 * fs); // نصف نقاط (10.5pt)
  const [pw, ph] = PAGE_TW[t.page || 'A4'];
  const marginTw = Math.round((t.marginMm || 12) * 56.7);
  const contentTw = (t.landscape ? ph : pw) - marginTw * 2;
  const contentPx = Math.round(contentTw / 15); // 1px = 15 twips
  const align = (a: 'start' | 'center' | 'end') => (a === 'center' ? AlignmentType.CENTER : (a === 'start') === rtl ? AlignmentType.RIGHT : AlignmentType.LEFT);
  const run = (text: string, p: { bold?: boolean; size?: number; color?: string } = {}) => new TextRun({ text, bold: p.bold, size: p.size || sz, color: p.color || txt, rightToLeft: rtl });
  /** نص فيه أسطر متعددة → فقرات */
  const paras = (text: string, p: { bold?: boolean; size?: number; color?: string; align?: any } = {}) =>
    String(text || '').split('\n').map(l => new Paragraph({ bidirectional: rtl, alignment: p.align, spacing: { after: 40 }, children: [run(l, p)] }));
  const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const noBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
  const line = { style: BorderStyle.SINGLE, size: 4, color: 'C8C2B8' };
  const gridBorders = t.border === 'none' ? noBorders : { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line };
  const img = (b64: string, w: number, h: number, png?: boolean) => new ImageRun({ type: png ? 'png' : 'jpg', data: b64ToBytes(b64), transformation: { width: w, height: h } });

  const children: any[] = [];

  // ── الترويسة ──
  const lh = Math.max(24, t.logoHeight || 60);
  const logoRuns = rep.logos.map(l => { const f = fit(l.w, l.h, lh * 3, lh); return img(l.b64, f.w, f.h, true); });
  const band = t.headerStyle === 'band';
  const titleColor = band ? 'FFFFFF' : color;
  const titleParas = [
    new Paragraph({ bidirectional: rtl, alignment: align(t.titleAlign || 'start'), spacing: { after: 60 }, children: [run(rep.title, { bold: true, size: Math.round((t.titleSize || 20) * 1.5 * fs), color: titleColor })] }),
    ...(rep.subtitle ? paras(rep.subtitle, { color: band ? 'FFFFFF' : '555555', align: align(t.titleAlign || 'start') }) : []),
    ...(rep.info ? paras(rep.info, { color: band ? 'FFFFFF' : '555555', size: sz - 2, align: align(t.titleAlign || 'start') }) : []),
  ];
  const logoPara = () => {
    if (!logoRuns.length) return [];
    if (t.logoLayout === 'spread' && logoRuns.length > 1) {
      // جدول بدون حدود: كل شعار في خانة، الأول بطرف والأخير بالطرف الثاني
      const n = logoRuns.length;
      return [new Table({
        width: { size: 100, type: WidthType.PERCENTAGE }, borders: noBorders, visuallyRightToLeft: rtl, layout: TableLayoutType.FIXED,
        rows: [new TableRow({ children: logoRuns.map((lr, i) => new TableCell({ borders: noBorders, width: { size: Math.floor(100 / n), type: WidthType.PERCENTAGE }, verticalAlign: VerticalAlign.CENTER, children: [new Paragraph({ alignment: i === 0 ? (rtl ? AlignmentType.RIGHT : AlignmentType.LEFT) : i === n - 1 ? (rtl ? AlignmentType.LEFT : AlignmentType.RIGHT) : AlignmentType.CENTER, children: [lr] })] })) })],
      })];
    }
    const al = t.logoLayout === 'center' ? AlignmentType.CENTER : (t.logoLayout === 'start') === rtl ? AlignmentType.RIGHT : AlignmentType.LEFT;
    return [new Paragraph({ alignment: al, bidirectional: rtl, children: logoRuns.flatMap((lr, i) => (i ? [new TextRun({ text: '    ' }), lr] : [lr])) })];
  };
  let header: any[];
  if (t.logoPos === 'beside' && logoRuns.length) {
    const lc = new TableCell({ borders: noBorders, width: { size: 32, type: WidthType.PERCENTAGE }, verticalAlign: VerticalAlign.CENTER, children: [new Paragraph({ alignment: AlignmentType.CENTER, children: logoRuns.flatMap((lr, i) => (i ? [new TextRun({ text: '  ' }), lr] : [lr])) })] });
    const tc = new TableCell({ borders: noBorders, width: { size: 68, type: WidthType.PERCENTAGE }, verticalAlign: VerticalAlign.CENTER, children: titleParas });
    header = [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: noBorders, visuallyRightToLeft: rtl, rows: [new TableRow({ children: t.logoLayout === 'end' ? [tc, lc] : [lc, tc] })] })];
  } else header = [...logoPara(), ...titleParas];
  if (band || t.headerStyle === 'boxed') {
    const bd = { style: BorderStyle.SINGLE, size: 12, color };
    children.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE }, visuallyRightToLeft: rtl,
      borders: band ? noBorders : { top: bd, bottom: bd, left: bd, right: bd, insideHorizontal: NONE, insideVertical: NONE },
      rows: [new TableRow({ children: [new TableCell({ borders: band ? noBorders : undefined, shading: band ? { type: ShadingType.CLEAR, color: 'auto', fill: color } : undefined, margins: { top: 100, bottom: 100, left: 160, right: 160 }, children: endPara(header) })] })],
    }));
  } else {
    children.push(...header);
    if (t.headerStyle === 'line') children.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 18, color, space: 1 } }, spacing: { after: 120 }, children: [] }));
  }
  if (rep.summary?.length) children.push(new Paragraph({ bidirectional: rtl, alignment: AlignmentType.CENTER, shading: { type: ShadingType.CLEAR, color: 'auto', fill: tint('#' + color, 0.9) }, spacing: { before: 80, after: 120 }, children: [run(rep.summary.map(([k, v]) => `${k}: ${v}`).join('     •     '), { bold: true, color })] }));

  const hCell = (text: string, wTw?: number) => new TableCell({
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: color }, verticalAlign: VerticalAlign.CENTER,
    width: wTw ? { size: wTw, type: WidthType.DXA } : undefined,
    children: [new Paragraph({ bidirectional: rtl, alignment: AlignmentType.CENTER, children: [run(text, { bold: true, color: 'FFFFFF' })] })],
  });
  const teamTable = () => {
    if (t.teamTable === 'none' || !rep.team.length) return [];
    const L = rep.labels;
    const cols = t.signatures ? 3 : 2;
    const cell = (s: string, h?: number) => new TableCell({ children: paras(s), verticalAlign: VerticalAlign.CENTER, ...(h ? {} : {}) });
    return [new Paragraph({ children: [], spacing: { after: 60 } }), new Table({
      width: { size: 100, type: WidthType.PERCENTAGE }, visuallyRightToLeft: rtl, borders: gridBorders,
      rows: [
        new TableRow({ children: [new TableCell({ columnSpan: cols, shading: { type: ShadingType.CLEAR, color: 'auto', fill: color }, children: [new Paragraph({ bidirectional: rtl, alignment: AlignmentType.CENTER, children: [run(L.team, { bold: true, color: 'FFFFFF' })] })] })] }),
        new TableRow({ tableHeader: true, children: [hCell(L.name), hCell(L.title), ...(t.signatures ? [hCell(L.sign)] : [])] }),
        ...rep.team.map(m => new TableRow({ height: t.signatures ? { value: 520, rule: 'atLeast' as any } : undefined, children: [cell(m.name), cell(m.title), ...(t.signatures ? [cell('')] : [])] })),
      ],
    }), new Paragraph({ children: [], spacing: { after: 120 } })];
  };
  if (t.teamTable === 'top') children.push(...teamTable());

  // ── شبكة صور (جدول بدون حدود) ──
  const photoGrid = (photos: OPhoto[], widthPx: number, cols: number) => {
    if (!photos.length) return [];
    const c = Math.max(1, Math.min(cols, photos.length > 1 ? cols : 1));
    const cellW = Math.floor(widthPx / c) - 10;
    const boxW = Math.min(cellW, o.photoPx * 1.6), boxH = Math.round(boxW * 0.75);
    const rowsArr: TableRow[] = [];
    for (let i = 0; i < photos.length; i += c) {
      const slice = photos.slice(i, i + c);
      rowsArr.push(new TableRow({
        cantSplit: true,
        children: Array.from({ length: c }, (_, j) => {
          const p = slice[j];
          const f = p ? fit(p.w, p.h, boxW, boxH) : null;
          return new TableCell({
            borders: noBorders, width: { size: Math.floor(100 / c), type: WidthType.PERCENTAGE }, margins: { top: 40, bottom: 40, left: 40, right: 40 },
            children: p && f ? [
              new Paragraph({ alignment: AlignmentType.CENTER, children: [img(p.b64, f.w, f.h)] }),
              ...(p.cap ? [new Paragraph({ alignment: AlignmentType.CENTER, bidirectional: rtl, children: [run(p.cap, { size: 14, color: '666666' })] })] : []),
            ] : [new Paragraph({ children: [] })],
          });
        }),
      }));
    }
    return [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: noBorders, visuallyRightToLeft: rtl, layout: TableLayoutType.FIXED, rows: rowsArr })];
  };

  const groupHead = (g: string, n: number) => new Paragraph({
    bidirectional: rtl, spacing: { before: 200, after: 80 }, keepNext: true,
    border: { bottom: { style: BorderStyle.SINGLE, size: 12, color, space: 1 } },
    children: [run(`📍 ${g || '—'}  (${n})`, { bold: true, size: sz + 4, color })],
  });
  const zebra = t.zebra ? 'F6F3EF' : undefined;

  if (o.layout === 'table') {
    // جدول: الأعمدة + عمود الصور
    const hasPhotos = rep.rows.some(r => r.photos.length);
    // عرض كل عمود حسب محتواه (بالـ twips حتى يحترمه Word و LibreOffice)
    const cw = colWidths(rep);
    const weights = [...rep.cols.map((c, i) => (c.long ? Math.min(cw[i], 30) : cw[i])), ...(hasPhotos ? [Math.max(30, o.photoCols * 13)] : [])];
    const sum = weights.reduce((a, b) => a + b, 0);
    const tw = weights.map(w => Math.round((w * contentTw) / sum));
    const pct = weights.map(w => Math.max(3, Math.round((w * 100) / sum)));
    const photoPx = hasPhotos ? Math.round(tw[tw.length - 1] / 15) : 0;
    const headRow = new TableRow({ tableHeader: true, children: [...rep.cols.map((c, i) => hCell(c.title, tw[i])), ...(hasPhotos ? [hCell(rep.photoTitle, tw[tw.length - 1])] : [])] });
    const makeTable = (rs: ORow[]) => new Table({
      width: { size: contentTw, type: WidthType.DXA }, columnWidths: tw, visuallyRightToLeft: rtl, borders: gridBorders, layout: TableLayoutType.FIXED,
      rows: [headRow, ...rs.map((it, k) => new TableRow({
        children: [
          ...rep.cols.map((c, i) => {
            const st = c.key === rep.statusKey && it.statusColor;
            return new TableCell({
              width: { size: tw[i], type: WidthType.DXA },
              shading: st ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(it.statusColor!) } : k % 2 && zebra ? { type: ShadingType.CLEAR, color: 'auto', fill: zebra } : undefined,
              verticalAlign: st ? VerticalAlign.CENTER : VerticalAlign.TOP,
              children: paras(it.cells[c.key] || '', st ? { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER } : { align: c.long ? undefined : AlignmentType.CENTER }),
            });
          }),
          ...(hasPhotos ? [new TableCell({ width: { size: tw[tw.length - 1], type: WidthType.DXA }, shading: k % 2 && zebra ? { type: ShadingType.CLEAR, color: 'auto', fill: zebra } : undefined, children: it.photos.length ? endPara(photoGrid(it.photos, photoPx - 12, Math.min(o.photoCols, 2))) : [new Paragraph({ children: [] })] })] : []),
        ],
      })),
    ]});
    const groups = groupList(rep.rows);
    if (groups) groups.forEach(([g, rs]) => { children.push(groupHead(g, rs.length), makeTable(rs)); });
    else children.push(makeTable(rep.rows));
  } else {
    // بطاقات: لكل صف بطاقة فيها العنوان والحالة والنصوص ثم شبكة الصور
    const [c1, c2] = rep.cols;
    const rest = rep.cols.slice(2).filter(c => c.key !== rep.statusKey);
    const bd = t.border === 'none' ? NONE : { style: BorderStyle.SINGLE, size: 6, color: 'C8C2B8' };
    const card = (it: ORow) => {
      const status = rep.statusKey ? it.cells[rep.statusKey] : '';
      const head = [c1, c2].filter(c => c && c.key !== rep.statusKey && it.cells[c.key]).map(c => it.cells[c.key]).join('  |  ');
      const short = rest.filter(c => !c.long && it.cells[c.key]);
      const long = rest.filter(c => c.long && it.cells[c.key]);
      const kids: any[] = [
        new Paragraph({ bidirectional: rtl, spacing: { after: 60 }, keepNext: true, children: [
          run(head, { bold: true, size: sz + 2, color }),
          ...(status ? [new TextRun({ text: '   ' }), new TextRun({ text: ` ${status} `, bold: true, size: sz - 2, color: 'FFFFFF', rightToLeft: rtl, shading: { type: ShadingType.CLEAR, color: 'auto', fill: hex(it.statusColor || '#868e96') } })] : []),
        ] }),
        ...(short.length ? [new Paragraph({ bidirectional: rtl, spacing: { after: 60 }, children: short.flatMap((c, i) => [...(i ? [run('   •   ', { color: 'AAAAAA' })] : []), run(`${c.title}: `, { bold: true, size: sz - 2, color: '666666' }), run(it.cells[c.key], { size: sz - 2, color: '444444' })]) })] : []),
        ...long.flatMap(c => [
          new Paragraph({ bidirectional: rtl, spacing: { before: 60, after: 20 }, children: [run(c.title, { bold: true, size: sz - 2, color })] }),
          ...paras(it.cells[c.key]),
        ]),
        ...photoGrid(it.photos, contentPx - 30, o.photoCols),
      ];
      return [new Table({
        width: { size: 100, type: WidthType.PERCENTAGE }, visuallyRightToLeft: rtl,
        borders: { top: bd, bottom: bd, left: bd, right: bd, insideHorizontal: NONE, insideVertical: NONE },
        rows: [new TableRow({ children: [new TableCell({ margins: { top: 100, bottom: 100, left: 140, right: 140 }, children: endPara(kids) })] })],
      }), new Paragraph({ children: [], spacing: { after: 140 } })];
    };
    const groups = groupList(rep.rows);
    if (groups) groups.forEach(([g, rs]) => { children.push(groupHead(g, rs.length)); rs.forEach(it => children.push(...card(it))); });
    else rep.rows.forEach(it => children.push(...card(it)));
  }

  if (t.teamTable === 'bottom') children.push(...teamTable());

  const doc = new Document({
    styles: { default: { document: { run: { font: FONT[t.font] || 'Arial', size: sz, color: txt } } } },
    sections: [{
      properties: {
        page: {
          size: { width: pw, height: ph, orientation: t.landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
          margin: { top: marginTw, bottom: marginTw, left: marginTw, right: marginTw },
        },
        bidi: rtl,
      } as any,
      footers: {
        default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, bidirectional: rtl, children: [
          ...(t.footer ? [run(t.footer + '    ', { size: 16, color: '777777' })] : []),
          new TextRun({ children: [PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES], size: 16, color: '777777' }),
        ] })] }),
      },
      children,
    }],
  });
  return Packer.toBase64String(doc);
}

/** Word يشترط إن آخر شي داخل خانة الجدول فقرة (مو جدول) */
function endPara(kids: any[]) {
  return kids.length && kids[kids.length - 1] instanceof Table ? [...kids, new Paragraph({ children: [] })] : kids;
}

/** يجمع الصفوف حسب group (لو موجود) مع الحفاظ على الترتيب */
function groupList(rows: ORow[]): [string, ORow[]][] | null {
  if (!rows.some(r => r.group !== undefined)) return null;
  const m = new Map<string, ORow[]>();
  for (const r of rows) { const g = r.group || ''; if (!m.has(g)) m.set(g, []); m.get(g)!.push(r); }
  return Array.from(m.entries());
}
