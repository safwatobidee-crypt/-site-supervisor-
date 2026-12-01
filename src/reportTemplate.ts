/**
 * تنسيقات التقارير: ترويسة بالشعارات + جدول فريق العمل + تذييل، لكل نوع تقرير تنسيقه.
 * كل ملفات PDF تمر من هنا عشان يكون شكلها موحد.
 */
import * as FS from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { AppData, ReportTemplate, Settings, TplKey } from './types';
import { EXPORT_DIR } from './store';
import { fmtDate } from './util';
import { safeName } from './i18n';
import { stampLogos } from './stamp';

export const TPL_LABEL: Record<TplKey, string> = {
  notes: 'الملاحظات (سناق لست)',
  workorder: 'أوامر العمل وتقارير الإنجاز',
  daily: 'التقرير اليومي',
  ai: 'تقارير الذكاء الاصطناعي',
};

export const DEFAULT_TPL: ReportTemplate = {
  logoIds: 'all', logoLayout: 'spread', logoHeight: 60, color: '#7a4b1f', title: '', subtitle: '',
  showInfo: true, teamTable: 'bottom', teamIds: 'all', signatures: true, photoCols: 3, footer: '', fontScale: 1,
};

export const getTpl = (S: Settings, k: TplKey): ReportTemplate => ({ ...DEFAULT_TPL, ...((S.templates || {})[k] || {}) });

type Lg = 'ar' | 'en' | 'ur';
const W: Record<Lg, Record<string, string>> = {
  ar: { team: 'فريق العمل', name: 'الاسم', title: 'المسمى الوظيفي', sign: 'التوقيع', date: 'التاريخ', project: 'المشروع' },
  en: { team: 'Project team', name: 'Name', title: 'Position', sign: 'Signature', date: 'Date', project: 'Project' },
  ur: { team: 'ٹیم', name: 'نام', title: 'عہدہ', sign: 'دستخط', date: 'تاریخ', project: 'پروجیکٹ' },
};

const cache: Record<string, string> = {};
async function b64(uri: string, w: number): Promise<string | null> {
  const key = uri + '@' + w;
  if (cache[key]) return cache[key];
  try {
    // PNG حتى تبقى خلفية الشعار شفافة
    const r = await manipulateAsync(uri, [{ resize: { width: w } }], { compress: 0.9, format: SaveFormat.PNG, base64: true });
    if (r.base64) cache[key] = r.base64;
    return r.base64 || null;
  } catch { return null; }
}

const esc = (t: string) => (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br/>');

/** CSS مشترك لكل التقارير (الكلاسات اللي تستخدمها أجسام التقارير) */
function css(t: ReportTemplate) {
  const c = t.color || '#7a4b1f';
  const pct = t.photoCols === 2 ? 48 : t.photoCols === 4 ? 23 : 31;
  return `
  body{font-family:sans-serif;font-size:${12 * t.fontScale}px;color:#222;margin:18px;line-height:1.45}
  .rh{border-bottom:3px solid ${c};padding-bottom:8px;margin-bottom:10px}
  .logos{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:6px}
  .logos.spread{justify-content:space-between}.logos.center{justify-content:center}
  .logos img{height:${t.logoHeight}px;max-width:30%;object-fit:contain}
  h1{font-size:${19 * t.fontScale}px;margin:4px 0 2px;color:${c}} .sub{color:#555}
  h2,h3,h4{color:${c};margin:12px 0 4px}
  table{border-collapse:collapse;width:100%;margin:8px 0} td,th{border:1px solid #ccc;padding:5px;vertical-align:top}
  th{background:${c};color:#fff;font-weight:600}
  .team td.sg{width:28%;height:${26 * t.fontScale}px}
  .note,.task{border:1px solid #ddd;border-radius:6px;padding:8px;margin-bottom:10px;page-break-inside:avoid}
  .th{display:flex;justify-content:space-between;gap:8px}.st{display:inline-block;color:#fff;border-radius:8px;padding:1px 8px;font-size:11px;white-space:nowrap}
  .meta{color:#555;font-size:${11 * t.fontScale}px}.lb{color:${c};font-weight:bold;margin-top:6px;font-size:${11 * t.fontScale}px}.loc{font-size:11px;color:#1c7ed6;margin-top:4px}
  .ph{display:flex;flex-wrap:wrap}.ph figure{width:${pct}%;margin:1%}.ph>img{width:${pct}%;margin:1%;border-radius:4px}.ph img{width:100%;border-radius:4px}
  .ph figcaption{font-size:9px;color:#777;text-align:center}
  .en{direction:ltr;text-align:left;color:#333}.tr{font-family:monospace;white-space:pre;font-size:11px}
  .foot{margin-top:18px;border-top:1px solid #ddd;padding-top:6px;color:#666;font-size:10px;text-align:center}
  `;
}

export interface ShellOpts { title: string; subtitle?: string; lang?: Lg; body: string; dateText?: string }

/** يبني ملف HTML كامل بالترويسة والجدول والتذييل حسب تنسيق النوع */
export async function shellHtml(d: AppData, k: TplKey, o: ShellOpts, override?: ReportTemplate): Promise<string> {
  const S = d.settings;
  const t = override || getTpl(S, k);
  const lang: Lg = o.lang || 'ar';
  const all = stampLogos(S.stamp);
  const chosen = t.logoIds === 'none' ? [] : t.logoIds === 'all' ? all : all.filter(l => (t.logoIds as string[]).includes(l.id));
  const logos: string[] = [];
  for (const l of chosen) { const b = await b64(l.uri, 360); if (b) logos.push(`<img src="data:image/png;base64,${b}"/>`); }
  const team = (S.team || []).filter(m => t.teamIds === 'all' || (t.teamIds as string[]).includes(m.id));
  const w = W[lang];
  const teamHtml = t.teamTable !== 'none' && team.length ? `
    <table class="team"><tr><th colspan="${t.signatures ? 3 : 2}">${w.team}</th></tr>
    <tr><th>${w.name}</th><th>${w.title}</th>${t.signatures ? `<th>${w.sign}</th>` : ''}</tr>
    ${team.map(m => `<tr><td>${esc(m.name)}</td><td>${esc(m.title)}</td>${t.signatures ? '<td class="sg"></td>' : ''}</tr>`).join('')}</table>` : '';
  const info = t.showInfo ? `<div class="sub">${esc([S.projectName, S.areaName].filter(Boolean).join(' - '))} | ${o.dateText || fmtDate(Date.now())}</div>` : '';
  const sub = t.subtitle || o.subtitle;
  return `<!DOCTYPE html><html dir="${lang === 'en' ? 'ltr' : 'rtl'}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><style>${css(t)}</style></head><body>
  <div class="rh">
    ${logos.length ? `<div class="logos ${t.logoLayout}">${logos.join('')}</div>` : ''}
    <h1>${esc(t.title || o.title)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}${info}
  </div>
  ${t.teamTable === 'top' ? teamHtml : ''}
  ${o.body}
  ${t.teamTable === 'bottom' ? teamHtml : ''}
  ${t.footer ? `<div class="foot">${esc(t.footer)}</div>` : ''}
  </body></html>`;
}

/** طباعة HTML إلى PDF باسم معين */
export async function printPdf(html: string, name: string): Promise<string> {
  const { uri } = await Print.printToFileAsync({ html });
  const dest = EXPORT_DIR + safeName(name) + '.pdf';
  await FS.deleteAsync(dest, { idempotent: true });
  await FS.moveAsync({ from: uri, to: dest });
  return dest;
}

/** جسم تجريبي للمعاينة */
export function sampleBody(k: TplKey): string {
  const ph = '<div class="ph">' + [1, 2, 3, 4].map(() => '<figure><div style="height:70px;background:#ddd;border-radius:4px"></div><figcaption>2026-12-01 10:30</figcaption></figure>').join('') + '</div>';
  if (k === 'notes') return [1, 2].map(i => `<div class="note"><div class="meta"><b>#${i}</b> | زون 3 / السكن الملكي | ProFM <span class="st" style="background:#d9480f">مفتوحة</span></div><div>باب الوحدة غير محاذي ويحتاج ضبط القفل.</div><div class="en">Door panel misaligned; lock needs adjustment.</div>${ph}</div>`).join('');
  if (k === 'workorder') return `<table><tr><td><b>الجهة المنفذة</b></td><td>ProFM</td><td><b>نسبة الإنجاز</b></td><td>1 من 2 (50%)</td></tr></table>
    <div class="task"><div class="th"><b>1. رش المواقع بالمبيد</b><span class="st" style="background:#2b8a3e">تم</span></div><div class="lb">تعليق المشرف</div><div>تم الرش كامل</div><div class="lb">صور الإنجاز من المشرف</div>${ph}</div>`;
  if (k === 'daily') return `<h3>ملخص اليوم</h3><p>جولة على زون 1 و QC، متابعة النظافة والصيانة.</p><h3>📍 زون 1</h3>${ph}<h3>الملاحظات (2)</h3><div class="note"><b>#12</b> تسريب مياه عند الصهريج</div>`;
  return '<h2>الملخص</h2><p>إجمالي الملاحظات 173، مفتوحة 4.</p><li>زون 3: 2 عالية الأولوية</li>';
}
