/**
 * قوالب التقارير: مكتبة قوالب محفوظة بأسماء، كل قالب يحدد لأي أنواع تقارير يطلع،
 * وكل ملفات PDF تتبنى من هنا (الترويسة، الشعارات، جدول الفريق، الصفحة، الخط، شكل المحتوى).
 */
import * as FS from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { AppData, ReportTemplate, Settings, TemplateDef, TplKey } from './types';
import { EXPORT_DIR } from './store';
import { fmtDate, uid } from './util';
import { safeName } from './i18n';
import { stampLogos } from './stamp';

export const TPL_LABEL: Record<TplKey, string> = {
  notes: 'الملاحظات',
  workorder: 'أوامر العمل والإنجاز',
  daily: 'التقرير اليومي',
  ai: 'تقارير الذكاء الاصطناعي',
};
export const TPL_KEYS: TplKey[] = ['notes', 'workorder', 'daily', 'ai'];

export const BASE_TPL: ReportTemplate = {
  page: 'A4', landscape: false, marginMm: 12,
  logoIds: 'all', logoPos: 'above', logoLayout: 'spread', logoHeight: 60, headerStyle: 'line', titleAlign: 'start', titleSize: 20, title: '', subtitle: '', showInfo: true,
  color: '#7a4b1f', textColor: '#222222', font: 'sans', fontScale: 1,
  layout: 'cards', border: 'rounded', zebra: true, photoCols: 3, photoHeight: 160, capDate: true, capPlace: true,
  teamTable: 'none', teamIds: 'all', signatures: true, footer: '',
};

/** مكتبة القوالب (مع ترحيل الإعدادات القديمة) */
export function templates(S: Settings): TemplateDef[] {
  if (S.tplLib && S.tplLib.length) return S.tplLib.map(t => ({ ...BASE_TPL, ...t }));
  const out: TemplateDef[] = [{ ...BASE_TPL, id: 'default', name: 'القالب الأساسي', kinds: [...TPL_KEYS] }];
  for (const k of TPL_KEYS) {
    const old = (S.templates || {})[k];
    if (old && Object.keys(old).length) out.push({ ...BASE_TPL, ...(old as any), teamTable: 'none', id: 'old_' + k, name: `قالب ${TPL_LABEL[k]}`, kinds: [k] });
  }
  return out;
}
export const templatesFor = (S: Settings, k: TplKey) => templates(S).filter(t => t.kinds.includes(k));
/** القالب المختار لنوع تقرير (أو الافتراضي له) */
export function resolveTpl(S: Settings, k: TplKey, id?: string | null): TemplateDef {
  if ((S.features || {}).templates === false) return { ...BASE_TPL, id: 'basic', name: 'أساسي', kinds: [...TPL_KEYS] };
  const all = templates(S);
  return all.find(t => t.id === id) || all.find(t => t.id === (S.tplDefault || {})[k] && t.kinds.includes(k)) || all.find(t => t.kinds.includes(k)) || all[0];
}
export const newTemplate = (name: string, from?: ReportTemplate, kinds: TplKey[] = [...TPL_KEYS]): TemplateDef => ({ ...BASE_TPL, ...(from || {}), id: uid(), name, kinds });

type Lg = 'ar' | 'en' | 'ur';
const W: Record<Lg, Record<string, string>> = {
  ar: { team: 'فريق العمل', name: 'الاسم', title: 'المسمى الوظيفي', sign: 'التوقيع' },
  en: { team: 'Project team', name: 'Name', title: 'Position', sign: 'Signature' },
  ur: { team: 'ٹیم', name: 'نام', title: 'عہدہ', sign: 'دستخط' },
};
const FONTS: Record<ReportTemplate['font'], string> = {
  sans: "'Noto Sans Arabic','Roboto',sans-serif",
  naskh: "'Noto Naskh Arabic','Noto Serif',serif",
  kufi: "'Noto Kufi Arabic','Noto Sans Arabic',sans-serif",
  serif: "'Noto Serif','Noto Naskh Arabic',serif",
};
const PAGE: Record<ReportTemplate['page'], [number, number]> = { A4: [595, 842], A3: [842, 1191], Letter: [612, 792] };

const cache: Record<string, string> = {};
async function logoB64(uri: string): Promise<string | null> {
  if (cache[uri]) return cache[uri];
  try {
    const r = await manipulateAsync(uri, [{ resize: { width: 360 } }], { compress: 0.9, format: SaveFormat.PNG, base64: true });
    if (r.base64) cache[uri] = r.base64;
    return r.base64 || null;
  } catch { return null; }
}

/** تاريخ/أرقام داخل نص عربي: نثبت اتجاهها حتى ما تنقلب */
export const ltr = (t: string) => (t ? `<span dir="ltr" style="unicode-bidi:isolate">${t}</span>` : '');
export const esc = (t: string) => (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br/>');

/** شبكة صور حسب القالب. items: صورة base64 + تعليق اختياري */
export function photoGrid(items: { b64: string; date?: string; place?: string }[], t: ReportTemplate): string {
  if (!items.length) return '';
  return `<div class="ph">${items.map(i => {
    const cap = [t.capPlace && i.place ? '📍 ' + esc(i.place) : '', t.capDate && i.date ? ltr(esc(i.date)) : ''].filter(Boolean).join(' • ');
    return `<figure><img src="data:image/jpeg;base64,${i.b64}"/>${cap ? `<figcaption>${cap}</figcaption>` : ''}</figure>`;
  }).join('')}</div>`;
}

function css(t: ReportTemplate, rtl: boolean) {
  const c = t.color;
  const pct = t.photoCols === 2 ? 48 : t.photoCols === 4 ? 23 : 31.3;
  const r = t.border === 'rounded' ? 8 : 0;
  const bd = t.border === 'none' ? 'none' : '1px solid #d9d4cc';
  const head = t.headerStyle === 'band'
    ? `background:${c};color:#fff;padding:12px 14px;border-radius:${r}px;margin-bottom:12px`
    : t.headerStyle === 'boxed' ? `border:2px solid ${c};padding:10px 12px;border-radius:${r}px;margin-bottom:12px`
      : t.headerStyle === 'line' ? `border-bottom:3px solid ${c};padding-bottom:8px;margin-bottom:12px` : 'margin-bottom:12px';
  const hc = t.headerStyle === 'band' ? '#fff' : c;
  const al = t.titleAlign === 'center' ? 'center' : (t.titleAlign === 'start') === rtl ? 'right' : 'left';
  const just = { spread: 'space-between', start: 'flex-start', center: 'center', end: 'flex-end' }[t.logoLayout];
  return `
  @page{margin:${t.marginMm}mm}
  *{box-sizing:border-box}
  body{font-family:${FONTS[t.font]};font-size:${12 * t.fontScale}px;color:${t.textColor};margin:0;line-height:1.5}
  .rh{${head}}
  .rh .top{display:flex;align-items:center;gap:14px}
  .rh .ttl{flex:1;text-align:${al}}
  .logos{display:flex;align-items:center;gap:14px;flex-wrap:wrap;justify-content:${just}}
  .rh>.logos{margin-bottom:8px}
  .logos img{height:${t.logoHeight}px;max-width:${t.logoPos === 'beside' ? 22 : 30}%;object-fit:contain}
  h1{font-size:${t.titleSize * t.fontScale}px;margin:2px 0;color:${hc}} .sub{opacity:.85;color:${t.headerStyle === 'band' ? '#fff' : '#555'}}
  h2,h3,h4{color:${c};margin:14px 0 6px}
  h3.sec{border-bottom:2px solid ${c};padding-bottom:3px}
  table{border-collapse:collapse;width:100%;margin:8px 0;page-break-inside:auto} tr{page-break-inside:avoid}
  td,th{border:1px solid #ccc;padding:5px;vertical-align:top;text-align:start}
  th{background:${c};color:#fff;font-weight:600}
  ${t.zebra ? 'table.data tr:nth-child(even) td{background:#f6f3ef}' : ''}
  .team td.sg{width:28%;height:${28 * t.fontScale}px}
  .note,.task,.card{border:${bd};border-radius:${r}px;padding:9px;margin-bottom:10px;page-break-inside:avoid}
  .th{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
  .st{display:inline-block;color:#fff;border-radius:${r ? 9 : 2}px;padding:1px 8px;font-size:11px;white-space:nowrap}
  .meta{color:#666;font-size:${11 * t.fontScale}px}.lb{color:${c};font-weight:bold;margin-top:6px;font-size:${11 * t.fontScale}px}
  .loc{font-size:${12 * t.fontScale}px;color:${c};font-weight:bold;margin:8px 0 2px}
  .ph{display:flex;flex-wrap:wrap;margin:0 -1%}
  .ph figure{width:${pct}%;margin:1%;page-break-inside:avoid}
  .ph img{width:100%;border-radius:${Math.min(r, 6)}px;display:block;${t.photoHeight ? `height:${t.photoHeight}px;object-fit:cover` : ''}}
  .ph figcaption{font-size:9px;color:#666;text-align:center;margin-top:2px}
  td .ph figure{width:48%}
  .en{direction:ltr;text-align:left;color:#333}.tr{font-family:monospace;white-space:pre;font-size:11px}
  .foot{margin-top:18px;border-top:1px solid #ddd;padding-top:6px;color:#666;font-size:10px;text-align:center}
  `;
}

export interface ShellOpts { title: string; subtitle?: string; lang?: Lg; body: string; dateText?: string }

/** HTML كامل بالقالب */
export async function shellHtml(d: AppData, k: TplKey, o: ShellOpts, tpl?: ReportTemplate | string | null): Promise<string> {
  const S = d.settings;
  const t: ReportTemplate = tpl && typeof tpl === 'object' ? { ...BASE_TPL, ...tpl } : resolveTpl(S, k, tpl as string | undefined);
  const lang: Lg = o.lang || 'ar';
  const rtl = lang !== 'en';
  const all = stampLogos(S.stamp);
  const chosen = t.logoIds === 'none' ? [] : t.logoIds === 'all' ? all : all.filter(l => (t.logoIds as string[]).includes(l.id));
  const imgs: string[] = [];
  for (const l of chosen) { const b = await logoB64(l.uri); if (b) imgs.push(`<img src="data:image/png;base64,${b}"/>`); }
  const logos = imgs.length ? `<div class="logos">${imgs.join('')}</div>` : '';
  const team = (S.team || []).filter(m => t.teamIds === 'all' || (t.teamIds as string[]).includes(m.id));
  const w = W[lang];
  const teamHtml = t.teamTable !== 'none' && team.length ? `
    <table class="team"><tr><th colspan="${t.signatures ? 3 : 2}">${w.team}</th></tr>
    <tr><th>${w.name}</th><th>${w.title}</th>${t.signatures ? `<th>${w.sign}</th>` : ''}</tr>
    ${team.map(m => `<tr><td>${esc(m.name)}</td><td>${esc(m.title)}</td>${t.signatures ? '<td class="sg"></td>' : ''}</tr>`).join('')}</table>` : '';
  const info = t.showInfo ? `<div class="sub">${esc([S.projectName, S.areaName].filter(Boolean).join(' - '))} | ${ltr(o.dateText || fmtDate(Date.now()))}</div>` : '';
  const sub = t.subtitle || o.subtitle;
  const ttl = `<div class="ttl"><h1>${esc(t.title || o.title)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}${info}</div>`;
  const header = t.logoPos === 'beside' && logos ? `<div class="top">${t.logoLayout === 'end' ? ttl + logos : logos + ttl}</div>` : `${logos}${ttl}`;
  return `<!DOCTYPE html><html dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><style>${css(t, rtl)}</style></head><body>
  <div class="rh">${header}</div>
  ${t.teamTable === 'top' ? teamHtml : ''}
  ${o.body}
  ${t.teamTable === 'bottom' ? teamHtml : ''}
  ${t.footer ? `<div class="foot">${esc(t.footer)}</div>` : ''}
  </body></html>`;
}

/** طباعة إلى PDF بمقاس الصفحة واتجاهها من القالب */
export async function printPdf(html: string, name: string, tpl?: ReportTemplate): Promise<string> {
  const [pw, ph] = PAGE[tpl?.page || 'A4'];
  const land = !!tpl?.landscape;
  const { uri } = await Print.printToFileAsync({ html, width: land ? ph : pw, height: land ? pw : ph });
  const dest = EXPORT_DIR + safeName(name) + '.pdf';
  await FS.deleteAsync(dest, { idempotent: true });
  await FS.moveAsync({ from: uri, to: dest });
  return dest;
}

/** HTML + PDF بخطوة وحدة */
export async function renderPdf(d: AppData, k: TplKey, o: ShellOpts, name: string, tplId?: string | null): Promise<string> {
  const t = resolveTpl(d.settings, k, tplId);
  return printPdf(await shellHtml(d, k, o, t), name, t);
}

/** جسم تجريبي للمعاينة */
export function sampleBody(k: TplKey, t: ReportTemplate): string {
  const box = '<div style="height:70px;background:linear-gradient(135deg,#d8cbb8,#a89880);border-radius:4px"></div>';
  const ph = `<div class="ph">${[1, 2, 3, 4].slice(0, t.photoCols === 2 ? 2 : t.photoCols).map(() => `<figure>${box}<figcaption>${[t.capPlace ? '📍 زون 1' : '', t.capDate ? '2026-12-01 10:30' : ''].filter(Boolean).join(' • ')}</figcaption></figure>`).join('')}</div>`;
  const st = (c: string, l: string) => `<span class="st" style="background:${c}">${l}</span>`;
  if (k === 'notes' && t.layout === 'table') return `<table class="data"><tr><th>#</th><th>الموقع</th><th>الملاحظة</th><th>الحالة</th><th>الصور</th></tr>
    ${[1, 2, 3].map(i => `<tr><td>${i}</td><td>زون 3</td><td>باب الوحدة غير محاذي ويحتاج ضبط القفل.</td><td>${st('#d9480f', 'مفتوحة')}</td><td><div class="ph"><figure>${box}</figure><figure>${box}</figure></div></td></tr>`).join('')}</table>`;
  if (k === 'notes') return [1, 2].map(i => `<div class="note"><div class="th"><b>#${i} | زون 3 / السكن الملكي</b>${st('#d9480f', 'مفتوحة')}</div><div>باب الوحدة غير محاذي ويحتاج ضبط القفل.</div><div class="en">Door panel misaligned; lock needs adjustment.</div>${ph}</div>`).join('');
  if (k === 'workorder') return `<table class="data"><tr><td><b>الجهة المنفذة</b></td><td>ProFM</td><td><b>نسبة الإنجاز</b></td><td>1 من 2 (50%)</td></tr></table>
    <div class="task"><div class="th"><b>1. رش المواقع بالمبيد</b>${st('#2b8a3e', 'تم')}</div><div class="lb">تعليق المشرف</div><div>تم الرش كامل</div><div class="lb">صور الإنجاز</div>${ph}</div>`;
  if (k === 'daily') return `<table class="data"><tr><th>الموقع</th><th>ملاحظات</th><th>مهام</th><th>صور</th></tr><tr><td>زون 1</td><td>2</td><td>1</td><td>6</td></tr><tr><td>QC</td><td>1</td><td>0</td><td>3</td></tr></table>
    <h3 class="sec">📍 زون 1</h3><div class="note"><div class="th"><b>ملاحظة #12: تسريب مياه عند الصهريج</b>${st('#d9480f', 'مفتوحة')}</div>${ph}</div>`;
  return '<h2>الملخص</h2><p>إجمالي الملاحظات 173، مفتوحة 4.</p><ul><li>زون 3: 2 عالية الأولوية</li></ul>';
}
