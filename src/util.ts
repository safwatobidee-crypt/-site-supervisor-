import { Place, AppData } from './types';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const pad = (n: number) => (n < 10 ? '0' + n : '' + n);
export const fmtDate = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const fmtTime = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
export const fmtDateTime = (t: number) => `${fmtDate(t)} ${fmtTime(t)}`;
export const fmtCoord = (lat?: number, lng?: number) =>
  lat == null || lng == null ? 'بدون موقع' : `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
export const mapsLink = (lat?: number, lng?: number) =>
  lat == null || lng == null ? '' : `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;

export function placePath(places: Place[], id: string | null | undefined, sep = ' / '): string {
  if (!id) return '';
  const out: string[] = [];
  let cur = places.find(p => p.id === id);
  let guard = 0;
  while (cur && guard++ < 20) {
    if (cur.kind !== 'area' && cur.kind !== 'site') out.unshift(cur.code ? `${cur.name} (${cur.code})` : cur.name);
    cur = cur.parentId ? places.find(p => p.id === cur!.parentId) : undefined;
  }
  return out.join(sep);
}

/** مسار الموقع بالإنجليزي إذا متوفر الاسم الإنجليزي */
export function placePathEn(places: Place[], id: string | null | undefined, sep = ' / '): string {
  if (!id) return '';
  const out: string[] = [];
  let cur = places.find(p => p.id === id);
  let guard = 0;
  while (cur && guard++ < 20) {
    const nm = cur.nameEn || cur.name;
    if (cur.kind !== 'area' && cur.kind !== 'site') out.unshift(cur.code && !nm.includes(cur.code) ? `${nm} (${cur.code})` : nm);
    cur = cur.parentId ? places.find(p => p.id === cur!.parentId) : undefined;
  }
  return out.join(sep);
}

export function placeShort(places: Place[], id: string | null | undefined): string {
  if (!id) return '';
  const p = places.find(x => x.id === id);
  if (!p) return '';
  return p.code ? `${p.name} (${p.code})` : p.name;
}

/** كل المواقع تحت موقع معين (للتصفية) */
export function descendants(places: Place[], id: string): Set<string> {
  const s = new Set<string>([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of places) if (p.parentId && s.has(p.parentId) && !s.has(p.id)) { s.add(p.id); changed = true; }
  }
  return s;
}

/** الشركة المسؤولة عن موقع (تبحث في الموقع ثم آبائه) */
export function companyForPlace(data: AppData, placeId: string | null): string | null {
  let cur = placeId ? data.places.find(p => p.id === placeId) : undefined;
  let guard = 0;
  while (cur && guard++ < 20) {
    const c = data.companies.find(c => c.placeIds.includes(cur!.id));
    if (c) return c.id;
    cur = cur.parentId ? data.places.find(p => p.id === cur!.parentId) : undefined;
  }
  return null;
}

export const statusLabel: Record<string, string> = {
  open: 'مفتوحة', commented: 'عليها تعليق', closed: 'مغلقة',
  new: 'جديد', sent: 'مرسل', in_progress: 'قيد التنفيذ', done: 'منفذ',
};
export const statusLabelEn: Record<string, string> = {
  open: 'Open', commented: 'Commented', closed: 'Closed',
  new: 'New', sent: 'Sent', in_progress: 'In progress', done: 'Done',
};
export const statusColor: Record<string, string> = {
  open: '#d9480f', commented: '#1c7ed6', closed: '#2b8a3e',
  new: '#868e96', sent: '#1c7ed6', in_progress: '#f08c00', done: '#2b8a3e',
};
export const priorityLabel: Record<string, string> = { low: 'منخفضة', medium: 'متوسطة', high: 'عالية' };
export const woTypeLabel: Record<string, string> = { cleaning: 'نظافة', maintenance: 'صيانة', other: 'أخرى' };

export const kindLabel: Record<string, string> = {
  area: 'منطقة', site: 'سايت', zone: 'زون', facility: 'مرفق', part: 'جزء', group: 'مجموعة',
};

export function cleanPhone(p: string) {
  let d = (p || '').replace(/[^\d]/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('05') && d.length === 10) d = '966' + d.slice(1);
  if (d.startsWith('5') && d.length === 9) d = '966' + d;
  return d;
}

export const taskStatusLabel: Record<string, string> = { pending: 'لم يبدأ', in_progress: 'جاري', done: 'تم', blocked: 'متعذر' };
export const taskStatusColor: Record<string, string> = { pending: '#868e96', in_progress: '#f08c00', done: '#2b8a3e', blocked: '#c92a2a' };
