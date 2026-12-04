/**
 * تصدير الملاحظات وتقارير أوامر العمل إلى Word و Excel بنفس قالب الـ PDF (الشعارات، الألوان، العنوان، الفريق، التذييل)
 * مع كل الصور داخل الملف مرتبة بأعمدة، وترتيب الأعمدة/التجميع يدوي أو بالذكاء الاصطناعي.
 */
import * as FS from 'expo-file-system/legacy';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { AppData, Note, Place, ReportTemplate, WorkOrder } from './types';
import { EXPORT_DIR } from './store';
import { resolveTpl } from './reportTemplate';
import { stampLogos } from './stamp';
import { safeName, T, trOf, L3 } from './i18n';
import { fmtDate, fmtDateTime, placePath, placePathEn, placeShort, statusLabel, statusLabelEn, statusColor, priorityLabel, taskStatusColor, mapsLink } from './util';
import { renderXlsx, renderDocx, OCol, ORow, OReport, OPhoto, OLogo } from './officeRender';
import { officePlan } from './ai';

export type OfficeFmt = 'xlsx' | 'docx';
export type Lang = 'ar' | 'en' | 'ur';
export type PhotoSize = 's' | 'm' | 'l';
const PX: Record<PhotoSize, number> = { s: 120, m: 165, l: 230 };

/** إعدادات ترتيب التقرير (من الشاشة أو من الذكاء الاصطناعي) */
export interface OfficeLayout {
  cols: string[]; // مفاتيح الأعمدة بالترتيب
  titles: Record<string, string>; // عناوين مخصصة
  groupBy: string; // '' | place | zone | company | status | priority
  sortBy: string; // number | date | place | status | priority
  sortDesc: boolean;
  photoCols: number;
  photoSize: PhotoSize;
  layout: 'table' | 'cards';
  withPhotos: boolean;
  title?: string;
}

export const GROUPS: [string, string][] = [['', 'بدون'], ['zone', 'الزون'], ['place', 'الموقع'], ['company', 'الشركة'], ['status', 'الحالة'], ['priority', 'الأولوية']];
export const SORTS: [string, string][] = [['number', 'الرقم'], ['date', 'التاريخ'], ['place', 'الموقع'], ['status', 'الحالة'], ['priority', 'الأولوية']];

/* ───────── أدوات ───────── */

async function photoData(uri: string, width: number): Promise<{ b64: string; w: number; h: number } | null> {
  try {
    const r = await manipulateAsync(uri, [{ resize: { width } }], { compress: 0.62, format: SaveFormat.JPEG, base64: true });
    return r.base64 ? { b64: r.base64, w: r.width, h: r.height } : null;
  } catch { return null; }
}
async function logos(d: AppData, t: ReportTemplate): Promise<OLogo[]> {
  const all = stampLogos(d.settings.stamp);
  const chosen = t.logoIds === 'none' ? [] : t.logoIds === 'all' ? all : all.filter(l => (t.logoIds as string[]).includes(l.id));
  const out: OLogo[] = [];
  for (const l of chosen) {
    try {
      const r = await manipulateAsync(l.uri, [{ resize: { width: 360 } }], { compress: 0.9, format: SaveFormat.PNG, base64: true });
      if (r.base64) out.push({ b64: r.base64, w: r.width, h: r.height });
    } catch {}
  }
  return out;
}
function zoneOf(places: Place[], id: string | null | undefined): string {
  let cur = places.find(p => p.id === id);
  let g = 0;
  while (cur && g++ < 20) {
    if (cur.kind === 'zone') return placeShort(places, cur.id);
    cur = cur.parentId ? places.find(p => p.id === cur!.parentId) : undefined;
  }
  return placePath(places, id).split(' / ')[0] || '';
}
const LABELS: Record<Lang, OReport['labels']> = {
  ar: { team: 'فريق العمل', name: 'الاسم', title: 'المسمى الوظيفي', sign: 'التوقيع', page: 'صفحة' },
  en: { team: 'Project team', name: 'Name', title: 'Position', sign: 'Signature', page: 'Page' },
  ur: { team: 'ٹیم', name: 'نام', title: 'عہدہ', sign: 'دستخط', page: 'صفحہ' },
};
async function save(b64: string, name: string, ext: OfficeFmt) {
  const uri = EXPORT_DIR + safeName(name) + '.' + ext;
  await FS.writeAsStringAsync(uri, b64, { encoding: FS.EncodingType.Base64 });
  return uri;
}

/* ───────── الملاحظات ───────── */

interface NField { key: string; title: string; width?: number; long?: boolean; get: (n: Note) => string }

/** كل الأعمدة الممكنة للملاحظات */
export function noteFields(d: AppData, notes: Note[], lang: Lang): NField[] {
  const en = lang === 'en';
  const co = (id: string | null) => d.companies.find(c => c.id === id)?.name || '';
  const f: NField[] = [
    { key: 'no', title: '#', width: 5, get: n => String(n.number || '') },
    { key: 'date', title: en ? 'Date' : 'التاريخ', width: 15, get: n => fmtDateTime(n.createdAt) },
    { key: 'zone', title: en ? 'Zone' : 'الزون', width: 14, get: n => zoneOf(d.places, n.placeId) },
    { key: 'place', title: en ? 'Location' : 'الموقع', width: 22, get: n => (en ? placePathEn(d.places, n.placeId) : placePath(d.places, n.placeId)) },
    { key: 'company', title: en ? 'Company' : 'الشركة المسؤولة', width: 15, get: n => co(n.companyId) },
    { key: 'ar', title: 'الملاحظة', long: true, get: n => n.textAr },
    { key: 'en', title: 'Observation', long: true, get: n => n.textEn },
    { key: 'ur', title: 'مشاہدہ', long: true, get: n => n.textUr },
    { key: 'items', title: en ? 'Items' : 'البنود', long: true, get: n => (n.items || []).map((it, i) => `${i + 1}. ${it.text}${it.done ? ' ✓' : ''}`).join('\n') },
    { key: 'priority', title: en ? 'Priority' : 'الأولوية', width: 10, get: n => (en ? n.priority : priorityLabel[n.priority]) },
    { key: 'status', title: en ? 'Status' : 'الحالة', width: 11, get: n => (en ? statusLabelEn[n.status] : statusLabel[n.status]) },
    { key: 'response', title: en ? 'Response' : 'رد الشركة', long: true, get: n => n.response },
    { key: 'photosN', title: en ? 'Photos' : 'عدد الصور', width: 8, get: n => String(n.photoIds.length || '') },
    { key: 'gps', title: 'GPS', width: 20, get: n => (n.lat ? `${n.lat.toFixed(6)}, ${n.lng!.toFixed(6)}` : '') },
    { key: 'map', title: en ? 'Map' : 'رابط الخريطة', width: 28, get: n => mapsLink(n.lat, n.lng) },
  ];
  const extra = Array.from(new Set(notes.flatMap(n => Object.keys(n.extra || {}))));
  for (const k of extra) f.push({ key: 'x:' + k, title: k, width: 16, get: n => n.extra?.[k] || '' });
  return f;
}

export function defaultNoteLayout(d: AppData, notes: Note[], langs: Lang[], tplId?: string | null): OfficeLayout {
  const t = resolveTpl(d.settings, 'notes', tplId);
  const has = (k: string) => { const fd = noteFields(d, notes, langs[0] || 'ar').find(x => x.key === k); return !!fd && notes.some(n => fd.get(n)); };
  const cols = ['no', 'place', 'company', ...langs, 'items', 'status', 'response', 'date'].filter(has);
  return { cols, titles: {}, groupBy: '', sortBy: 'number', sortDesc: false, photoCols: t.photoCols || 3, photoSize: 'm', layout: t.layout === 'table' ? 'table' : 'cards', withPhotos: true };
}

const PRI: Record<string, number> = { high: 0, medium: 1, low: 2 };
const STO: Record<string, number> = { open: 0, commented: 1, closed: 2 };

function sortNotes(d: AppData, notes: Note[], by: string, desc: boolean) {
  const key = (n: Note): number | string => {
    switch (by) {
      case 'date': return n.createdAt;
      case 'place': return placePath(d.places, n.placeId);
      case 'status': return STO[n.status] ?? 9;
      case 'priority': return PRI[n.priority] ?? 9;
      default: return n.number;
    }
  };
  const out = [...notes].sort((a, b) => { const x = key(a), y = key(b); const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ar'); return c || a.number - b.number; });
  return desc ? out.reverse() : out;
}

/** ترتيب ذكي بالذكاء الاصطناعي: يرجع إعدادات جاهزة تقدر تعدّلها قبل التصدير */
export async function aiNoteLayout(d: AppData, notes: Note[], langs: Lang[], cur: OfficeLayout, command: string): Promise<OfficeLayout> {
  const fields = noteFields(d, notes, langs[0] || 'ar');
  const sample = notes.slice(0, 8);
  const plan = await officePlan(d.settings.apiKey,
    fields.map(f => ({ key: f.key, title: cur.titles[f.key] || f.title, samples: sample.map(f.get) })).filter(f => f.samples.some(Boolean) || cur.cols.includes(f.key)),
    notes.length, notes.reduce((a, n) => a + n.photoIds.length, 0), command,
    GROUPS.map(g => g[0]).filter(Boolean), SORTS.map(s => s[0]));
  const valid = new Set(fields.map(f => f.key));
  const cols = plan.columns.map(c => c.key).filter(k => valid.has(k));
  return {
    ...cur,
    cols: cols.length ? Array.from(new Set(cols)) : cur.cols,
    titles: Object.fromEntries(plan.columns.filter(c => c.title && valid.has(c.key)).map(c => [c.key, c.title])),
    groupBy: GROUPS.some(g => g[0] === plan.groupBy) ? plan.groupBy : '',
    sortBy: SORTS.some(s => s[0] === plan.sortBy) ? plan.sortBy : 'number',
    sortDesc: !!plan.sortDesc,
    photoCols: Math.max(1, Math.min(4, plan.photoCols || cur.photoCols)),
    layout: plan.layout === 'table' ? 'table' : 'cards',
    title: plan.title || cur.title,
  };
}

export async function exportNotesOffice(d: AppData, notes: Note[], fmt: OfficeFmt, langs: Lang[], L: OfficeLayout, title: string, fileBase: string, tplId?: string | null, step?: (s: string) => void): Promise<string> {
  const t = resolveTpl(d.settings, 'notes', tplId);
  const lang: Lang = langs.includes('ar') || !langs.length ? 'ar' : langs[0];
  const fields = noteFields(d, notes, lang);
  const cols: OCol[] = L.cols.map(k => fields.find(f => f.key === k)).filter(Boolean).map(f => ({ key: f!.key, title: L.titles[f!.key] || f!.title, width: f!.width, long: f!.long }));
  const byKey = Object.fromEntries(fields.map(f => [f.key, f]));
  const list = sortNotes(d, notes, L.sortBy, L.sortDesc);
  const groupOf = (n: Note) => {
    switch (L.groupBy) {
      case 'zone': return zoneOf(d.places, n.placeId);
      case 'place': return placePath(d.places, n.placeId);
      case 'company': return d.companies.find(c => c.id === n.companyId)?.name || '';
      case 'status': return statusLabel[n.status];
      case 'priority': return priorityLabel[n.priority];
      default: return undefined;
    }
  };
  // التجميع يحافظ على الترتيب داخل كل مجموعة
  const ordered = L.groupBy ? (() => { const m = new Map<string, Note[]>(); list.forEach(n => { const g = groupOf(n) || ''; if (!m.has(g)) m.set(g, []); m.get(g)!.push(n); }); return Array.from(m.values()).flat(); })() : list;
  const px = PX[L.photoSize] || 165;
  const total = ordered.reduce((a, n) => a + (L.withPhotos ? n.photoIds.length : 0), 0);
  let done = 0;
  const rows: ORow[] = [];
  for (const n of ordered) {
    const photos: OPhoto[] = [];
    if (L.withPhotos) for (const pid of n.photoIds) {
      done++; step?.(`تجهيز الصور ${done} / ${total}`);
      const ph = d.photos.find(p => p.id === pid);
      if (!ph) continue;
      const pd = await photoData(ph.thumbUri || ph.uri, Math.min(900, px * 3));
      if (!pd) continue;
      const cap = [ph.kind === 'video' ? '🎬' : '', t.capDate ? fmtDateTime(ph.takenAt) : '', t.capPlace && ph.placeId && ph.placeId !== n.placeId ? placeShort(d.places, ph.placeId) : ''].filter(Boolean).join(' • ');
      photos.push({ ...pd, cap });
    }
    const cells: Record<string, string> = {};
    for (const c of cols) cells[c.key] = byKey[c.key]?.get(n) || '';
    rows.push({ cells, photos, statusColor: statusColor[n.status], group: L.groupBy ? groupOf(n) || '' : undefined });
  }
  step?.('بناء الملف…');
  const S = d.settings;
  const open = notes.filter(n => n.status === 'open').length, closed = notes.filter(n => n.status === 'closed').length;
  const rep: OReport = {
    title: t.title || L.title || `${title}${S.projectName && !title.includes(S.projectName) ? ' - ' + S.projectName : ''}`,
    subtitle: t.subtitle || undefined,
    info: t.showInfo ? [[S.projectName, S.areaName].filter(Boolean).join(' - '), fmtDate(Date.now()), S.supervisorName].filter(Boolean).join('  |  ') : undefined,
    lang, cols, rows,
    photoTitle: lang === 'en' ? 'Photos' : 'الصور',
    logos: await logos(d, t),
    team: (S.team || []).filter(m => t.teamIds === 'all' || (t.teamIds as string[]).includes(m.id)),
    labels: LABELS[lang],
    statusKey: 'status',
    summary: lang === 'en'
      ? [['Total', String(notes.length)], ['Open', String(open)], ['Closed', String(closed)]]
      : [['الإجمالي', String(notes.length)], ['مفتوحة', String(open)], ['مغلقة', String(closed)], ...(notes.length - open - closed ? [['تعليق', String(notes.length - open - closed)] as [string, string]] : [])],
  };
  const opts = { photoCols: L.photoCols, photoPx: px, layout: L.layout };
  const b64 = fmt === 'xlsx' ? await renderXlsx(rep, t, opts) : await renderDocx(rep, t, opts);
  return save(b64, fileBase, fmt);
}

/* ───────── تقرير إنجاز أمر العمل ───────── */

export async function exportWOOffice(d: AppData, wo: WorkOrder, fmt: OfficeFmt, lang: L3, name: string, tplId?: string | null, step?: (s: string) => void): Promise<string> {
  const t = resolveTpl(d.settings, 'workorder', tplId);
  const L = T[lang];
  const tasks = wo.tasks || [];
  const loc = (id: string | null | undefined) => (lang === 'en' ? placePathEn(d.places, id) : placePath(d.places, id)) || '';
  const cols: OCol[] = [
    { key: 'no', title: '#', width: 5 },
    { key: 'task', title: L.task, long: true },
    { key: 'loc', title: L.location, width: 20 },
    { key: 'status', title: L.status, width: 11 },
    { key: 'sup', title: L.supComment, long: true },
    { key: 'my', title: L.myComment, long: true },
    { key: 'upd', title: L.updated, width: 15 },
  ];
  const px = 150;
  const rows: ORow[] = [];
  const total = tasks.reduce((a, x) => a + x.photoIds.length + x.supPhotoIds.length + x.myPhotoIds.length, 0);
  let done = 0;
  for (const [i, x] of tasks.entries()) {
    const ex = x.reportExclude || [];
    const photos: OPhoto[] = [];
    for (const [ids, label] of [[x.photoIds, L.before], [x.supPhotoIds, L.supPhotos], [x.myPhotoIds, L.myPhotos]] as [string[], string][]) {
      for (const id of ids) {
        done++; step?.(`تجهيز الصور ${done} / ${total}`);
        if (ex.includes(id)) continue;
        const ph = d.photos.find(p => p.id === id);
        if (!ph) continue;
        const pd = await photoData(ph.thumbUri || ph.uri, 600);
        if (pd) photos.push({ ...pd, cap: [label, t.capDate ? fmtDateTime(ph.takenAt) : ''].filter(Boolean).join(' • ') });
      }
    }
    rows.push({
      cells: { no: String(i + 1), task: trOf(x, 'text', lang), loc: loc(x.placeId ?? wo.placeId), status: L[x.status], sup: x.hideSupComment ? '' : trOf(x, 'sup', lang), my: x.hideMyComment ? '' : trOf(x, 'my', lang), upd: x.supUpdatedAt ? fmtDateTime(x.supUpdatedAt) : '' },
      photos, statusColor: taskStatusColor[x.status],
    });
  }
  const usedCols = cols.filter(c => c.key === 'no' || c.key === 'task' || c.key === 'status' || rows.some(r => r.cells[c.key]));
  const doneN = tasks.filter(x => x.status === 'done').length;
  const co = d.companies.find(c => c.id === wo.companyId)?.name || '';
  const S = d.settings;
  step?.('بناء الملف…');
  const rep: OReport = {
    title: t.title || `${L.report} - ${L.wo} ${L[wo.type]} ${L.no} ${wo.number}`,
    subtitle: [co && `${L.company}: ${co}`, (wo.supervisorName || wo.assigneeName) && `${L.supervisor}: ${wo.supervisorName || wo.assigneeName}`, wo.description].filter(Boolean).join('  |  ') || undefined,
    info: t.showInfo ? [[S.projectName, S.areaName].filter(Boolean).join(' - '), fmtDate(Date.now())].filter(Boolean).join('  |  ') : undefined,
    lang, cols: usedCols, rows,
    photoTitle: lang === 'en' ? 'Photos' : lang === 'ur' ? 'تصاویر' : 'الصور',
    logos: await logos(d, t),
    team: (S.team || []).filter(m => t.teamIds === 'all' || (t.teamIds as string[]).includes(m.id)),
    labels: LABELS[lang],
    statusKey: 'status',
    summary: [[L.progress, `${doneN} ${L.of} ${tasks.length} (${tasks.length ? Math.round((doneN * 100) / tasks.length) : 0}%)`]],
  };
  const opts = { photoCols: t.photoCols || 3, photoPx: px, layout: (t.layout === 'table' ? 'table' : 'cards') as 'table' | 'cards' };
  const b64 = fmt === 'xlsx' ? await renderXlsx(rep, t, opts) : await renderDocx(rep, t, opts);
  return save(b64, name, fmt);
}
