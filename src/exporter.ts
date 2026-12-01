import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as XLSX from 'xlsx';
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ImageRun, AlignmentType, HeadingLevel } from 'docx';
import { Linking } from 'react-native';
import { AppData, Note, WorkOrder } from './types';
import { EXPORT_DIR } from './store';
import { L3, T, trOf, isRtl, safeName } from './i18n';
import { placePathEn } from './util';
import { fmtDate, fmtDateTime, placePath, statusLabel, statusLabelEn, priorityLabel, woTypeLabel, mapsLink, cleanPhone } from './util';

export type Lang = 'ar' | 'en' | 'ur';
export type Fmt = 'xlsx' | 'docx' | 'pdf';

const company = (d: AppData, id: string | null) => d.companies.find(c => c.id === id)?.name || '';
const noteText = (n: Note, langs: Lang[]) => langs.map(l => (l === 'ar' ? n.textAr : l === 'en' ? n.textEn : n.textUr)).filter(Boolean);

function fileName(prefix: string, ext: string) {
  const d = new Date();
  return `${prefix}_${fmtDate(d.getTime())}_${d.getHours()}${d.getMinutes()}.${ext}`;
}

async function thumbB64(uri: string, w = 700): Promise<string | null> {
  try {
    const r = await manipulateAsync(uri, [{ resize: { width: w } }], { compress: 0.6, format: SaveFormat.JPEG, base64: true });
    return r.base64 || null;
  } catch { return null; }
}

function b64ToBytes(b64: string) {
  const bin = global.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function shareFile(uri: string, mimeType: string, title: string) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('المشاركة غير متاحة على هذا الجهاز');
  await Sharing.shareAsync(uri, { mimeType, dialogTitle: title });
}

/** فتح محادثة واتساب مع رقم معين ونص جاهز */
export async function whatsappText(phone: string, text: string) {
  const p = cleanPhone(phone);
  const url = p ? `whatsapp://send?phone=${p}&text=${encodeURIComponent(text)}` : `whatsapp://send?text=${encodeURIComponent(text)}`;
  try { await Linking.openURL(url); } catch { await Linking.openURL(`https://wa.me/${p}?text=${encodeURIComponent(text)}`); }
}

const itemsText = (n: Note) => (n.items && n.items.length ? '\n' + n.items.map((it, i) => `${it.done ? '✅' : '▫️'} ${i + 1}. ${it.text}`).join('\n') : '');

export function notesSummaryText(d: AppData, notes: Note[], langs: Lang[] = ['ar']) {
  const head = `ملاحظات ${d.settings.projectName} - ${d.settings.areaName}\nالتاريخ: ${fmtDate(Date.now())}${d.settings.supervisorName ? '\nالمشرف: ' + d.settings.supervisorName : ''}\n`;
  const body = notes.map(n => {
    const loc = placePath(d.places, n.placeId);
    return `\n#${n.number} | ${loc}\n${noteText(n, langs).join('\n')}${itemsText(n)}\nالحالة: ${statusLabel[n.status]}${n.lat ? '\n' + mapsLink(n.lat, n.lng) : ''}`;
  }).join('\n');
  return head + body + '\n\nفضلاً الرد برقم الملاحظة + (تم الإغلاق / ملاحظتكم).';
}

/** تصدير الملاحظات بالصيغة المطلوبة */
export async function exportNotes(d: AppData, notes: Note[], fmt: Fmt, langs: Lang[], title = 'قائمة الملاحظات', fileBase?: string): Promise<string> {
  const outName = (ext: string) => (fileBase ? safeName(fileBase) + '.' + ext : fileName('SnagList', ext));
  const S = d.settings;
  if (fmt === 'xlsx') {
    const extraKeys = Array.from(new Set(notes.flatMap(n => Object.keys(n.extra || {}))));
    const rows = notes.map(n => {
      const r: Record<string, any> = {
        'No.': n.number,
        'التاريخ Date': fmtDateTime(n.createdAt),
        'الموقع Location': placePath(d.places, n.placeId),
        'الشركة المسؤولة Company': company(d, n.companyId),
      };
      if (langs.includes('ar')) r['الملاحظة (عربي)'] = n.textAr;
      if (langs.includes('en')) r['Observation (English)'] = n.textEn;
      if (langs.includes('ur')) r['مشاہدہ (اردو)'] = n.textUr;
      if (n.items && n.items.length) r['البنود Items'] = n.items.map((it, i) => `${i + 1}. ${it.text}${it.done ? ' ✓' : ''}`).join('\n');
      r['الأولوية Priority'] = priorityLabel[n.priority];
      r['الحالة Status'] = `${statusLabel[n.status]} / ${statusLabelEn[n.status]}`;
      r['رد الشركة Response'] = n.response;
      r['عدد الصور Photos'] = n.photoIds.length;
      r['الإحداثيات GPS'] = n.lat ? `${n.lat.toFixed(6)}, ${n.lng!.toFixed(6)}` : '';
      r['رابط الخريطة Map'] = mapsLink(n.lat, n.lng);
      for (const k of extraKeys) r[k] = n.extra?.[k] ?? '';
      return r;
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = Object.keys(rows[0] || { a: 1 }).map(k => ({ wch: /ملاحظة|Observation|مشاہدہ|Response/.test(k) ? 50 : 18 }));
    (ws as any)['!dir'] = 'rtl';
    const wb = XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] } as any;
    XLSX.utils.book_append_sheet(wb, ws, 'Snag List');
    const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
    const uri = EXPORT_DIR + outName('xlsx');
    await FS.writeAsStringAsync(uri, b64, { encoding: FS.EncodingType.Base64 });
    return uri;
  }

  // صور مصغرة للـ PDF و Word
  const photoMap: Record<string, string> = {};
  for (const n of notes) for (const pid of n.photoIds.slice(0, 4)) {
    const ph = d.photos.find(p => p.id === pid);
    if (ph) { const b = await thumbB64(ph.uri); if (b) photoMap[pid] = b; }
  }
  const logoSrc = S.stamp.logos?.[0]?.uri || S.stamp.logoUri;
  const logo = logoSrc ? await thumbB64(logoSrc, 200) : null;

  if (fmt === 'pdf') {
    const esc = (t: string) => (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br/>');
    const html = `<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8"/><style>
      body{font-family:sans-serif;font-size:12px;color:#222;margin:18px}
      .hdr{display:flex;align-items:center;gap:12px;border-bottom:3px solid #7a4b1f;padding-bottom:8px;margin-bottom:10px}
      .hdr img{height:60px} h1{font-size:18px;margin:0;color:#7a4b1f}
      .note{border:1px solid #ddd;border-radius:6px;padding:8px;margin-bottom:10px;page-break-inside:avoid}
      .meta{color:#555;font-size:11px;margin-bottom:4px} .st{display:inline-block;padding:1px 8px;border-radius:8px;color:#fff;font-size:11px}
      .ph img{width:23%;margin:1%;border-radius:4px} .en{direction:ltr;text-align:left;color:#333} .ur{color:#333}
    </style></head><body>
      <div class="hdr">${logo ? `<img src="data:image/jpeg;base64,${logo}"/>` : ''}<div><h1>${esc(title)} - ${esc(S.projectName)}</h1>
      <div>${esc(S.areaName)} | ${fmtDate(Date.now())} | ${notes.length} ملاحظة${S.supervisorName ? ' | المشرف: ' + esc(S.supervisorName) : ''}</div></div></div>
      ${notes.map(n => `<div class="note">
        <div class="meta"><b>#${n.number}</b> | ${esc(placePath(d.places, n.placeId))} | ${esc(company(d, n.companyId))} | ${fmtDateTime(n.createdAt)}
        <span class="st" style="background:${n.status === 'closed' ? '#2b8a3e' : n.status === 'commented' ? '#1c7ed6' : '#d9480f'}">${statusLabel[n.status]} / ${statusLabelEn[n.status]}</span></div>
        ${langs.includes('ar') && n.textAr ? `<div>${esc(n.textAr)}</div>` : ''}
        ${langs.includes('en') && n.textEn ? `<div class="en">${esc(n.textEn)}</div>` : ''}
        ${langs.includes('ur') && n.textUr ? `<div class="ur">${esc(n.textUr)}</div>` : ''}
        ${n.items && n.items.length ? `<ol style="margin:4px 0">${n.items.map(it => `<li>${it.done ? '✅ ' : ''}${esc(it.text)}</li>`).join('')}</ol>` : ''}
        ${n.response ? `<div class="meta">رد الشركة: ${esc(n.response)}</div>` : ''}
        ${n.lat ? `<div class="meta">GPS: <a href="${mapsLink(n.lat, n.lng)}">${n.lat.toFixed(6)}, ${n.lng!.toFixed(6)}</a></div>` : ''}
        <div class="ph">${n.photoIds.filter(p => photoMap[p]).map(p => `<img src="data:image/jpeg;base64,${photoMap[p]}"/>`).join('')}</div>
      </div>`).join('')}
    </body></html>`;
    const { uri } = await Print.printToFileAsync({ html, base64: false });
    const dest = EXPORT_DIR + outName('pdf');
    await FS.deleteAsync(dest, { idempotent: true });
    await FS.moveAsync({ from: uri, to: dest });
    return dest;
  }

  // Word
  const children: any[] = [];
  if (logo) children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: 'jpg', data: b64ToBytes(logo), transformation: { width: 90, height: 90 } })] }));
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, bidirectional: true, children: [new TextRun({ text: `${title} - ${S.projectName}`, rightToLeft: true, bold: true })] }));
  children.push(new Paragraph({ alignment: AlignmentType.CENTER, bidirectional: true, children: [new TextRun({ text: `${S.areaName} | ${fmtDate(Date.now())} | ${notes.length}${S.supervisorName ? ' | ' + S.supervisorName : ''}`, rightToLeft: true })] }));
  const cell = (t: string, bold = false) => new TableCell({ children: [new Paragraph({ bidirectional: true, children: [new TextRun({ text: t || '', bold, rightToLeft: true, size: 18 })] })] });
  const headers = ['#', 'الموقع', 'الشركة', ...(langs.includes('ar') ? ['الملاحظة'] : []), ...(langs.includes('en') ? ['Observation'] : []), ...(langs.includes('ur') ? ['مشاہدہ'] : []), 'الحالة', 'الرد'];
  children.push(new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    visuallyRightToLeft: true,
    rows: [
      new TableRow({ tableHeader: true, children: headers.map(h => cell(h, true)) }),
      ...notes.map(n => new TableRow({ children: [
        cell(String(n.number)), cell(placePath(d.places, n.placeId)), cell(company(d, n.companyId)),
        ...(langs.includes('ar') ? [cell(n.textAr + (n.items && n.items.length ? '\n' + n.items.map((it, i) => `${i + 1}. ${it.text}`).join('\n') : ''))] : []), ...(langs.includes('en') ? [cell(n.textEn)] : []), ...(langs.includes('ur') ? [cell(n.textUr)] : []),
        cell(statusLabel[n.status]), cell(n.response),
      ] })),
    ],
  } as any));
  for (const n of notes) {
    const imgs = n.photoIds.filter(p => photoMap[p]);
    if (!imgs.length) continue;
    children.push(new Paragraph({ bidirectional: true, spacing: { before: 200 }, children: [new TextRun({ text: `صور الملاحظة #${n.number} - ${placePath(d.places, n.placeId)}`, bold: true, rightToLeft: true })] }));
    children.push(new Paragraph({ children: imgs.map(p => new ImageRun({ type: 'jpg', data: b64ToBytes(photoMap[p]), transformation: { width: 200, height: 150 } })) }));
  }
  const doc = new Document({ sections: [{ properties: {}, children }] });
  const b64 = await Packer.toBase64String(doc);
  const uri = EXPORT_DIR + outName('docx');
  await FS.writeAsStringAsync(uri, b64, { encoding: FS.EncodingType.Base64 });
  return uri;
}

export const MIME: Record<Fmt, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};

/** أمر عمل كملف PDF */
export async function exportWorkOrder(d: AppData, wo: WorkOrder): Promise<string> {
  const S = d.settings;
  const esc = (t: string) => (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br/>');
  const photos: string[] = [];
  for (const pid of [...wo.photoIds, ...(wo.tasks || []).flatMap(t => t.photoIds)].slice(0, 9)) { const ph = d.photos.find(p => p.id === pid); if (ph) { const b = await thumbB64(ph.uri); if (b) photos.push(b); } }
  const logoSrc = S.stamp.logos?.[0]?.uri || S.stamp.logoUri;
  const logo = logoSrc ? await thumbB64(logoSrc, 200) : null;
  const linked = d.notes.filter(n => wo.noteIds.includes(n.id));
  const html = `<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8"/><style>
    body{font-family:sans-serif;font-size:13px;margin:22px} h1{color:#7a4b1f;font-size:20px;margin:0}
    td{border:1px solid #ccc;padding:6px} table{border-collapse:collapse;width:100%;margin:10px 0} .ph img{width:31%;margin:1%}
  </style></head><body>
  <div style="display:flex;gap:12px;align-items:center;border-bottom:3px solid #7a4b1f;padding-bottom:8px">${logo ? `<img style="height:60px" src="data:image/jpeg;base64,${logo}"/>` : ''}
  <div><h1>أمر عمل ${woTypeLabel[wo.type]} رقم ${wo.number}</h1><div>${esc(S.projectName)} - ${esc(S.areaName)}</div></div></div>
  <table>
    <tr><td><b>التاريخ</b></td><td>${fmtDateTime(wo.createdAt)}</td><td><b>موعد التنفيذ</b></td><td>${esc(wo.dueDate)}</td></tr>
    <tr><td><b>الموقع</b></td><td colspan="3">${esc(placePath(d.places, wo.placeId))}</td></tr>
    <tr><td><b>الجهة المنفذة</b></td><td>${esc(company(d, wo.companyId))}</td><td><b>المسؤول</b></td><td>${esc(wo.assigneeName)} ${esc(wo.assigneePhone)}</td></tr>
    <tr><td><b>المطلوب</b></td><td colspan="3">${esc(wo.description)}</td></tr>
    ${(wo.tasks || []).length ? `<tr><td><b>المهام</b></td><td colspan="3">${(wo.tasks || []).map((t, i) => `${i + 1}. ${esc(t.text)}`).join('<br/>')}</td></tr>` : ''}
    ${linked.length && !(wo.tasks || []).length ? `<tr><td><b>ملاحظات مرتبطة</b></td><td colspan="3">${linked.map(n => `#${n.number}: ${esc(n.textAr)}`).join('<br/>')}</td></tr>` : ''}
  </table>
  <div class="ph">${photos.map(b => `<img src="data:image/jpeg;base64,${b}"/>`).join('')}</div>
  <p style="margin-top:30px">المشرف: ${esc(S.supervisorName)} &nbsp;&nbsp;&nbsp; التوقيع: ____________</p>
  </body></html>`;
  const { uri } = await Print.printToFileAsync({ html });
  const dest = EXPORT_DIR + safeName(`أمر عمل ${woTypeLabel[wo.type]} ${wo.number} ${fmtDate(Date.now())}`) + '.pdf';
  await FS.deleteAsync(dest, { idempotent: true });
  await FS.moveAsync({ from: uri, to: dest });
  return dest;
}

export function workOrderText(d: AppData, wo: WorkOrder) {
  return `أمر عمل ${woTypeLabel[wo.type]} رقم ${wo.number}\n${d.settings.projectName} - ${d.settings.areaName}\nالموقع: ${placePath(d.places, wo.placeId)}${wo.description ? '\nالمطلوب: ' + wo.description : ''}${(wo.tasks || []).length ? '\n\nالمهام:\n' + (wo.tasks || []).map((t, i) => `${i + 1}. ${t.text}`).join('\n') : ''}${wo.dueDate ? '\nموعد التنفيذ: ' + wo.dueDate : ''}\n\nفضلاً تأكيد الاستلام والرد بعد التنفيذ مع صورة.`;
}

/** تقرير إنجاز أمر العمل: تعليقات وصور المشرف + تعليقاتي وصوري (حسب اللي اخترته)، باللغة والاسم المختارين */
export async function exportWOReport(d: AppData, wo: WorkOrder, fmt: 'pdf' | 'xlsx', lang: L3 = 'ar', name?: string): Promise<string> {
  const S = d.settings;
  const L = T[lang];
  const tasks = wo.tasks || [];
  const tsc: Record<string, string> = { pending: '#868e96', in_progress: '#f08c00', done: '#2b8a3e', blocked: '#c92a2a' };
  const done = tasks.filter(t => t.status === 'done').length;
  const title = `${L.report} - ${L.wo} ${L[wo.type]} ${L.no} ${wo.number}`;
  const base = safeName(name || title);
  const loc = (id: string | null | undefined) => (lang === 'en' ? placePathEn(d.places, id) : placePath(d.places, id)) || '';

  if (fmt === 'xlsx') {
    const rows = tasks.map((t, i) => ({
      '#': i + 1,
      [L.task]: trOf(t, 'text', lang),
      [L.location]: loc(t.placeId ?? wo.placeId),
      [L.status]: L[t.status],
      [L.supComment]: t.hideSupComment ? '' : trOf(t, 'sup', lang),
      [L.supPhotos]: t.supPhotoIds.filter(p => !(t.reportExclude || []).includes(p)).length,
      [L.myComment]: t.hideMyComment ? '' : trOf(t, 'my', lang),
      [L.myPhotos]: t.myPhotoIds.filter(p => !(t.reportExclude || []).includes(p)).length,
      [L.updated]: t.supUpdatedAt ? fmtDateTime(t.supUpdatedAt) : '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 4 }, { wch: 45 }, { wch: 22 }, { wch: 12 }, { wch: 45 }, { wch: 10 }, { wch: 45 }, { wch: 8 }, { wch: 18 }];
    const wb = XLSX.utils.book_new();
    if (isRtl(lang)) wb.Workbook = { Views: [{ RTL: true }] } as any;
    XLSX.utils.book_append_sheet(wb, ws, 'Report');
    const uri = EXPORT_DIR + base + '.xlsx';
    await FS.writeAsStringAsync(uri, XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }), { encoding: FS.EncodingType.Base64 });
    return uri;
  }

  const esc = (t: string) => (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br/>');
  const logoSrc = S.stamp.logos?.[0]?.uri || S.stamp.logoUri;
  const logo = logoSrc ? await thumbB64(logoSrc, 200) : null;
  /** الصور مجمعة حسب موقع كل صورة */
  const imgs = async (ids: string[], ex: string[], fallbackPlace: string | null | undefined) => {
    const groups: Record<string, string[]> = {};
    const order: string[] = [];
    for (const id of ids) {
      if (ex.includes(id)) continue;
      const ph = d.photos.find(p => p.id === id);
      const b = ph ? await thumbB64(ph.uri, 800) : null;
      if (!b) continue;
      const g = loc(ph!.placeId ?? fallbackPlace) || '';
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(`<figure><img src="data:image/jpeg;base64,${b}"/><figcaption>${fmtDateTime(ph!.takenAt)}</figcaption></figure>`);
    }
    if (!order.length) return '';
    const multi = order.length > 1 || (order[0] && order[0] !== loc(fallbackPlace));
    return order.map(g => `${multi ? `<div class="loc">📍 ${esc(g || L.noLoc)}</div>` : ''}<div class="ph">${groups[g].join('')}</div>`).join('');
  };
  let body = '';
  for (const [i, t] of tasks.entries()) {
    const ex = t.reportExclude || [];
    const tp = t.placeId ?? wo.placeId;
    const before = await imgs(t.photoIds, ex, tp);
    const sup = await imgs(t.supPhotoIds, ex, tp);
    const mine = await imgs(t.myPhotoIds, ex, tp);
    const supC = trOf(t, 'sup', lang), myC = trOf(t, 'my', lang);
    body += `<div class="task"><div class="th"><b>${i + 1}. ${esc(trOf(t, 'text', lang))}</b><span class="st" style="background:${tsc[t.status]}">${L[t.status]}</span></div>
      ${loc(tp) ? `<div class="meta">📍 ${esc(loc(tp))}</div>` : ''}
      ${before ? `<div class="lb">${L.before}</div>${before}` : ''}
      ${!t.hideSupComment && supC ? `<div class="lb">${L.supComment}${wo.supervisorName ? ' (' + esc(wo.supervisorName) + ')' : ''}</div><div>${esc(supC)}</div>` : ''}
      ${sup ? `<div class="lb">${L.supPhotos}</div>${sup}` : ''}
      ${!t.hideMyComment && myC ? `<div class="lb">${L.myComment}</div><div>${esc(myC)}</div>` : ''}
      ${mine ? `<div class="lb">${L.myPhotos}</div>${mine}` : ''}
    </div>`;
  }
  const html = `<!DOCTYPE html><html dir="${isRtl(lang) ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"/><style>
    body{font-family:sans-serif;font-size:12px;color:#222;margin:18px}
    .hdr{display:flex;align-items:center;gap:12px;border-bottom:3px solid #7a4b1f;padding-bottom:8px;margin-bottom:10px}.hdr img{height:60px}
    h1{font-size:18px;margin:0;color:#7a4b1f} table{border-collapse:collapse;width:100%;margin-bottom:10px} td{border:1px solid #ccc;padding:5px}
    .task{border:1px solid #ddd;border-radius:6px;padding:8px;margin-bottom:10px;page-break-inside:avoid}
    .th{display:flex;justify-content:space-between;gap:8px}.st{color:#fff;border-radius:8px;padding:1px 8px;font-size:11px;white-space:nowrap}
    .meta{color:#666;font-size:11px}.lb{color:#7a4b1f;font-weight:bold;margin-top:6px;font-size:11px}.loc{font-size:11px;color:#1c7ed6;margin-top:4px}
    .ph{display:flex;flex-wrap:wrap}.ph figure{width:31%;margin:1%}.ph img{width:100%;border-radius:4px}.ph figcaption{font-size:9px;color:#777;text-align:center}
  </style></head><body>
  <div class="hdr">${logo ? `<img src="data:image/jpeg;base64,${logo}"/>` : ''}<div><h1>${esc(title)}</h1><div>${esc(S.projectName)} - ${esc(S.areaName)} | ${fmtDate(Date.now())}</div></div></div>
  <table>
    <tr><td><b>${L.company}</b></td><td>${esc(company(d, wo.companyId))}</td><td><b>${L.supervisor}</b></td><td>${esc(wo.supervisorName || wo.assigneeName)}</td></tr>
    <tr><td><b>${L.date}</b></td><td>${fmtDateTime(wo.createdAt)}</td><td><b>${L.progress}</b></td><td>${done} ${L.of} ${tasks.length} (${tasks.length ? Math.round(done * 100 / tasks.length) : 0}%)</td></tr>
    ${wo.description ? `<tr><td><b>${L.general}</b></td><td colspan="3">${esc(wo.description)}</td></tr>` : ''}
  </table>
  ${body}
  <p style="margin-top:24px">${L.sign}: ${esc(S.supervisorName)} &nbsp;&nbsp;&nbsp; ${L.signature}: ____________</p>
  </body></html>`;
  const { uri } = await Print.printToFileAsync({ html });
  const dest = EXPORT_DIR + base + '.pdf';
  await FS.deleteAsync(dest, { idempotent: true });
  await FS.moveAsync({ from: uri, to: dest });
  return dest;
}

/** تقرير نصي من الذكاء الاصطناعي إلى PDF */
export async function exportTextReport(d: AppData, title: string, text: string, name?: string): Promise<string> {
  const esc = (t: string) => (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const lines = text.split('\n').map(l => {
    const t = l.trim();
    if (!t) return '<br/>';
    if (/^\|/.test(t)) return `<div class="tr">${esc(t)}</div>`;
    const h = t.match(/^(#{1,4})\s*(.*)$/);
    if (h) return `<h${Math.min(h[1].length + 1, 4)}>${esc(h[2])}</h${Math.min(h[1].length + 1, 4)}>`;
    if (/^[-*•]\s+/.test(t)) return `<li>${esc(t.replace(/^[-*•]\s+/, '')).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</li>`;
    return `<p>${esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</p>`;
  }).join('\n');
  const html = `<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8"/><style>
    body{font-family:sans-serif;font-size:13px;margin:22px;line-height:1.6} h1{color:#7a4b1f;font-size:20px;border-bottom:3px solid #7a4b1f;padding-bottom:6px}
    h2,h3,h4{color:#7a4b1f;margin:12px 0 4px} p{margin:3px 0} li{margin:2px 0} .tr{font-family:monospace;white-space:pre;font-size:11px}
  </style></head><body><h1>${esc(title)}</h1><div style="color:#666">${esc(d.settings.projectName)} - ${esc(d.settings.areaName)} | ${fmtDate(Date.now())}</div>${lines}</body></html>`;
  const { uri } = await Print.printToFileAsync({ html });
  const dest = EXPORT_DIR + safeName(name || title) + '.pdf';
  await FS.deleteAsync(dest, { idempotent: true });
  await FS.moveAsync({ from: uri, to: dest });
  return dest;
}
