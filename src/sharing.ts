/**
 * 1) مشاركة الإعدادات مع زميل: الختم والشعارات، القوالب وفريق العمل، المواقع، الشركات (بدون الملاحظات والصور والمفتاح)
 * 2) نسخة احتياطية كاملة مع الصور في مجلد يختاره المستخدم (تبقى حتى لو انحذف التطبيق)
 */
import * as FS from 'expo-file-system/legacy';
import { AppData, StampLogo } from './types';
import { EXPORT_DIR, PHOTO_DIR, DOC_DIR } from './store';
import { fmtDate, pad, uid } from './util';
import { safeName } from './i18n';
import { stampLogos } from './stamp';

const SAF = FS.StorageAccessFramework;
const LOGO_DIR = FS.documentDirectory + 'logos/';
const SETTINGS_MARK = 'site-supervisor-settings';
const BACKUP_MARK = 'site-supervisor-backup';

async function ensureDir(d: string) { const i = await FS.getInfoAsync(d); if (!i.exists) await FS.makeDirectoryAsync(d, { intermediates: true }); }
const extOf = (uri: string) => ((uri.split('?')[0].match(/\.(\w{2,4})$/) || [])[1] || 'png').toLowerCase();
const mimeOf = (ext: string) => (ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png');

// ———————————————— مشاركة الإعدادات ————————————————

export type SharePart = 'stamp' | 'templates' | 'places' | 'companies' | 'project';
export const SHARE_PARTS: { key: SharePart; title: string }[] = [
  { key: 'stamp', title: 'الختم والشعارات' },
  { key: 'templates', title: 'قوالب التقارير وفريق العمل' },
  { key: 'places', title: 'المواقع والزونات' },
  { key: 'companies', title: 'الشركات وأرقام التواصل' },
  { key: 'project', title: 'اسم المشروع والمنطقة' },
];

export async function exportSettings(d: AppData): Promise<string> {
  const S = d.settings;
  const logos: { id: string; scale: number; ext: string; b64: string }[] = [];
  for (const l of stampLogos(S.stamp)) {
    try { logos.push({ id: l.id, scale: l.scale || 1, ext: extOf(l.uri), b64: await FS.readAsStringAsync(l.uri, { encoding: FS.EncodingType.Base64 }) }); } catch {}
  }
  const { logos: _l, logoUri: _u, ...stampRest } = S.stamp;
  const pack = {
    mark: SETTINGS_MARK, v: 1, createdAt: Date.now(), from: S.supervisorName,
    project: { projectName: S.projectName, areaName: S.areaName },
    stamp: stampRest, logos,
    tplLib: S.tplLib || [], tplDefault: S.tplDefault || {}, team: S.team || [],
    places: d.places, companies: d.companies,
  };
  const uri = EXPORT_DIR + safeName(`إعدادات ${S.projectName} ${fmtDate(Date.now())}`) + '.json';
  await FS.writeAsStringAsync(uri, JSON.stringify(pack));
  return uri;
}

export interface SettingsPack { from?: string; createdAt: number; counts: Record<SharePart, number>; raw: any }
export function readSettingsPack(txt: string): SettingsPack {
  let raw: any;
  try { raw = JSON.parse(txt); } catch { throw new Error('الملف مو ملف إعدادات من التطبيق'); }
  if (raw?.mark !== SETTINGS_MARK) {
    if (raw?.mark === BACKUP_MARK) throw new Error('هذا ملف نسخة احتياطية كاملة، استرجعه من "استرجاع نسخة كاملة"');
    throw new Error('الملف مو ملف إعدادات من التطبيق');
  }
  return {
    from: raw.from, createdAt: raw.createdAt, raw,
    counts: { stamp: (raw.logos || []).length, templates: (raw.tplLib || []).length + (raw.team || []).length, places: (raw.places || []).length, companies: (raw.companies || []).length, project: 1 },
  };
}

const mergeById = <T extends { id: string }>(mine: T[], theirs: T[]) => {
  const map = new Map(mine.map(x => [x.id, x]));
  for (const t of theirs || []) map.set(t.id, { ...(map.get(t.id) || {}), ...t });
  return Array.from(map.values());
};

/** يدمج الإعدادات المستوردة مع البيانات الحالية (ما يحذف شي، وما يلمس الملاحظات والصور والمفتاح والاسم) */
export async function applySettings(d: AppData, p: SettingsPack, parts: SharePart[]): Promise<AppData> {
  const r = p.raw;
  let out: AppData = { ...d, settings: { ...d.settings } };
  if (parts.includes('stamp')) {
    await ensureDir(LOGO_DIR);
    const newLogos: StampLogo[] = [];
    for (const l of r.logos || []) {
      const uri = LOGO_DIR + (l.id || uid()) + '_' + Date.now() % 100000 + '.' + (l.ext || 'png');
      await FS.writeAsStringAsync(uri, l.b64, { encoding: FS.EncodingType.Base64 });
      newLogos.push({ id: l.id, uri, scale: l.scale || 1 });
    }
    const keep = stampLogos(d.settings.stamp).filter(x => !newLogos.some(n => n.id === x.id));
    out.settings.stamp = { ...d.settings.stamp, ...(r.stamp || {}), logos: [...newLogos, ...keep], logoUri: null };
  }
  if (parts.includes('templates')) {
    out.settings.tplLib = mergeById(d.settings.tplLib || [], r.tplLib || []);
    out.settings.tplDefault = { ...(d.settings.tplDefault || {}), ...(r.tplDefault || {}) };
    out.settings.team = mergeById(d.settings.team || [], r.team || []);
  }
  if (parts.includes('places')) out.places = mergeById(d.places, r.places || []);
  if (parts.includes('companies')) out.companies = mergeById(d.companies, r.companies || []);
  if (parts.includes('project') && r.project) out.settings = { ...out.settings, projectName: r.project.projectName || out.settings.projectName, areaName: r.project.areaName || out.settings.areaName };
  return out;
}

// ———————————————— النسخة الاحتياطية الكاملة ————————————————

type Step = (s: string) => void;

/** يطلب من المستخدم يختار مجلد (افتراضياً التنزيلات) ويحفظ فيه كل البيانات والصور */
export async function backupFull(d: AppData, step: Step): Promise<{ folder: string; files: number; skipped: number }> {
  const perm = await SAF.requestDirectoryPermissionsAsync(SAF.getUriForDirectoryInRoot('Download'));
  if (!perm.granted) throw new Error('ما اخترت مجلد. اختر مجلد التنزيلات (Download) واضغط "استخدام هذا المجلد".');
  const now = new Date();
  const folder = `SiteSupervisor_Backup_${fmtDate(now.getTime())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const dir = await SAF.makeDirectoryAsync(perm.directoryUri, folder);
  const map = { photos: {} as Record<string, string>, logos: {} as Record<string, string>, docs: {} as Record<string, string> };
  let files = 0, skipped = 0;
  const put = async (name: string, mime: string, localUri: string) => {
    try {
      const b64 = await FS.readAsStringAsync(localUri, { encoding: FS.EncodingType.Base64 });
      const u = await SAF.createFileAsync(dir, name, mime);
      await FS.writeAsStringAsync(u, b64, { encoding: FS.EncodingType.Base64 });
      files++;
      return true;
    } catch { skipped++; return false; }
  };
  for (const [i, p] of d.photos.entries()) {
    step(`الصور ${i + 1} / ${d.photos.length}`);
    const n = 'ph_' + p.id;
    if (await put(n, 'image/jpeg', p.uri)) map.photos[p.id] = n;
  }
  for (const l of stampLogos(d.settings.stamp)) {
    const ext = extOf(l.uri); const n = 'lg_' + l.id;
    if (await put(n, mimeOf(ext), l.uri)) map.logos[l.id] = n + '.' + (ext === 'jpeg' ? 'jpg' : ext);
  }
  for (const [i, doc] of d.docs.entries()) {
    step(`الملفات ${i + 1} / ${d.docs.length}`);
    const n = 'doc_' + doc.id;
    if (await put(n, doc.mime || 'application/octet-stream', doc.uri)) map.docs[doc.id] = n;
  }
  step('حفظ البيانات…');
  // المفتاح ما ينحفظ في النسخة (المجلد ممكن ينشارك)
  const data = { ...d, settings: { ...d.settings, apiKey: '' } };
  const j = await SAF.createFileAsync(dir, 'data', 'application/json');
  await FS.writeAsStringAsync(j, JSON.stringify({ mark: BACKUP_MARK, v: 1, createdAt: Date.now(), map, data }));
  return { folder: 'Download/' + folder, files: files + 1, skipped };
}

const nameOf = (u: string) => decodeURIComponent(u).split('/').pop() || '';

/** يقرأ نسخة من مجلد يختاره المستخدم (مجلد النسخة نفسه، أو مجلد التنزيلات وياخذ آخر نسخة فيه) */
export async function readBackup(step: Step): Promise<{ data: AppData; createdAt: number; list: string[]; map: any; folder: string }> {
  const perm = await SAF.requestDirectoryPermissionsAsync(SAF.getUriForDirectoryInRoot('Download'));
  if (!perm.granted) throw new Error('ما اخترت مجلد');
  step('قراءة المجلد…');
  let list = await SAF.readDirectoryAsync(perm.directoryUri);
  let folder = nameOf(perm.directoryUri);
  if (!list.some(u => nameOf(u) === 'data.json')) {
    const subs = list.filter(u => nameOf(u).startsWith('SiteSupervisor_Backup_')).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    if (!subs.length) throw new Error('ما لقيت نسخة احتياطية في هذا المجلد. اختر مجلد SiteSupervisor_Backup_… أو مجلد التنزيلات اللي فيه.');
    const last = subs[subs.length - 1];
    folder = nameOf(last);
    list = await SAF.readDirectoryAsync(last);
  }
  const j = list.find(u => nameOf(u) === 'data.json');
  if (!j) throw new Error('النسخة ناقصة (ما فيها data.json). يمكن انقطعت وقت الحفظ.');
  const raw = JSON.parse(await FS.readAsStringAsync(j));
  if (raw.mark !== BACKUP_MARK) throw new Error('هذا المجلد مو نسخة احتياطية من التطبيق');
  return { data: raw.data, createdAt: raw.createdAt, list, map: raw.map || {}, folder };
}

/** يرجّع الملفات من النسخة ويعدل مساراتها (يحتفظ بالمفتاح الحالي) */
export async function restoreFull(cur: AppData, b: { data: AppData; list: string[]; map: any }, step: Step): Promise<AppData> {
  await ensureDir(PHOTO_DIR); await ensureDir(LOGO_DIR); await ensureDir(DOC_DIR);
  const find = (n: string) => b.list.find(u => { const x = nameOf(u); return x === n || x.startsWith(n + '.'); });
  const copy = async (n: string, dest: string) => {
    const src = find(n);
    if (!src) return false;
    try { await FS.writeAsStringAsync(dest, await FS.readAsStringAsync(src, { encoding: FS.EncodingType.Base64 }), { encoding: FS.EncodingType.Base64 }); return true; } catch { return false; }
  };
  const d = b.data;
  const photos = [];
  for (const [i, p] of d.photos.entries()) {
    step(`استرجاع الصور ${i + 1} / ${d.photos.length}`);
    const n = b.map.photos?.[p.id];
    const dest = PHOTO_DIR + p.id + '.jpg';
    if (n && (await copy(n, dest))) photos.push({ ...p, uri: dest });
    else photos.push(p);
  }
  const logos = [];
  for (const l of stampLogos(d.settings.stamp)) {
    const n = b.map.logos?.[l.id];
    const dest = LOGO_DIR + l.id + '_r.' + (n ? n.split('.').pop() : 'png');
    if (n && (await copy(n.replace(/\.\w+$/, ''), dest))) logos.push({ ...l, uri: dest }); else logos.push(l);
  }
  const docs = [];
  for (const doc of d.docs) {
    const n = b.map.docs?.[doc.id];
    const dest = DOC_DIR + doc.id + '_' + safeName(doc.name);
    if (n && (await copy(n, dest))) docs.push({ ...doc, uri: dest }); else docs.push(doc);
  }
  return { ...d, photos, docs, settings: { ...d.settings, apiKey: cur.settings.apiKey, stamp: { ...d.settings.stamp, logos, logoUri: null } } };
}
