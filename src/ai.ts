import Anthropic from '@anthropic-ai/sdk';
import * as FS from 'expo-file-system/legacy';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { DocFile } from './types';

const MODEL = 'claude-opus-5-5';

/** ينظف المفتاح من المسافات والرموز المخفية (مثل علامات الاتجاه RTL) اللي تنضاف عند النسخ واللصق */
export function cleanKey(raw: string): string {
  return (raw || '').replace(/[^A-Za-z0-9_-]/g, '');
}

function client(apiKey: string) {
  const key = cleanKey(apiKey);
  if (!key) throw new Error('أضف مفتاح Claude API من الإعدادات أولاً');
  if (!key.startsWith('sk-ant-')) throw new Error('المفتاح غير صحيح: لازم يبدأ بـ sk-ant- . انسخه كامل من console.anthropic.com ← API Keys');
  return new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
}

/** يحول أخطاء الـ API لرسائل عربية واضحة */
function friendly(e: any): Error {
  const st = e?.status;
  if (st === 401) return new Error('مفتاح Claude API غير صالح أو ملغى.\nأنشئ مفتاح جديد من console.anthropic.com ← API Keys والصقه في الإعدادات، ثم اضغط "اختبار المفتاح".');
  if (st === 403) return new Error('المفتاح ما عنده صلاحية لهذا الطلب. تأكد من الحساب في console.anthropic.com');
  if (st === 400 && /credit|balance|billing/i.test(e?.message || '')) return new Error('رصيد حساب Claude API خلص. اشحن الرصيد من console.anthropic.com ← Billing');
  if (st === 429) {
    const msg = String(e?.error?.error?.message || e?.message || '');
    const lim = (msg.match(/rate limit of ([\d,]+) input tokens per minute/i) || [])[1];
    if (/input tokens per minute/i.test(msg)) return new Error(`الملف أكبر من حد مفتاحك${lim ? ` (${lim} توكن بالدقيقة)` : ''}.\nقلّل البيانات: اختر الأعمدة المهمة أو فلتر الصفوف قبل الأمر، أو قسّم الملف. وتقدر ترفع الحد من console.anthropic.com ← Limits.`);
    if (/output tokens per minute/i.test(msg)) return new Error('النتيجة المطلوبة كبيرة على حد مفتاحك بالدقيقة. اطلب جزء أصغر أو جرّب بعد دقيقة.');
    return new Error('وصلت حد الطلبات بالدقيقة لمفتاحك، جرّب بعد دقيقة.');
  }
  if (st === 529 || st === 503) return new Error('خدمة Claude مزدحمة الحين، جرّب بعد شوي');
  if (!st && /network|fetch|connection/i.test(e?.message || '')) return new Error('ما فيه اتصال بالإنترنت');
  return e instanceof Error ? e : new Error(String(e));
}

/** اختبار المفتاح بطلب خفيف */
export async function testKey(apiKey: string): Promise<void> {
  try { await client(apiKey).models.list({ limit: 1 } as any); } catch (e) { throw friendly(e); }
}

async function ask(apiKey: string, system: string, content: any[], effort: 'low' | 'medium' | 'high', maxTokens = 16000): Promise<string> {
  const res: any = await client(apiKey).beta.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort },
    system,
    messages: [{ role: 'user', content }],
  } as any).catch((e: any) => { throw friendly(e); });
  if (res.stop_reason === 'refusal') throw new Error('رفض النموذج الطلب');
  return (res.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
}

/** ترجمة نص (ملاحظة، رد شركة، رسالة) لأي لغة من الثلاث — يكتشف لغة الأصل لحاله */
export async function translate(apiKey: string, text: string, target: 'ar' | 'en' | 'ur'): Promise<string> {
  const lang = target === 'ar' ? 'Arabic (clear professional Saudi Arabic, as a site supervisor would write it)' : target === 'en' ? 'English' : 'Urdu (اردو script)';
  return ask(apiKey,
    `You translate construction site supervision texts (snag list items, contractor replies, work orders, messages) for a project in Saudi Arabia. Detect the source language automatically and translate into clear, professional ${lang}. Keep unit codes (like Q-C05-03, Zone 3), numbers, dates and names unchanged. Keep line breaks and list numbering. Reply with the translation only.`,
    [{ type: 'text', text }], 'low', 8000);
}

/** تحسين صياغة الملاحظة بالعربي */
export async function polishArabic(apiKey: string, text: string): Promise<string> {
  return ask(apiKey,
    'أعد صياغة ملاحظة الإشراف الميداني التالية بلغة عربية مهنية واضحة ومختصرة مناسبة لقائمة الملاحظات (Snag List)، بدون إضافة معلومات جديدة. أرجع النص فقط.',
    [{ type: 'text', text }], 'low', 4000);
}

function b64ToBytes(b64: string) {
  const bin = global.atob ? global.atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** تحويل الملف إلى محتوى يفهمه النموذج */
export async function docToContent(doc: DocFile): Promise<any[]> {
  const name = doc.name.toLowerCase();
  const b64 = await FS.readAsStringAsync(doc.uri, { encoding: FS.EncodingType.Base64 });
  if (name.endsWith('.pdf') || doc.mime === 'application/pdf') {
    return [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 }, title: doc.name }];
  }
  if (/\.(jpe?g|png|webp|gif)$/.test(name)) {
    const mt = name.endsWith('.png') ? 'image/png' : name.endsWith('.webp') ? 'image/webp' : name.endsWith('.gif') ? 'image/gif' : 'image/jpeg';
    return [{ type: 'image', source: { type: 'base64', media_type: mt, data: b64 } }];
  }
  if (/\.(xlsx|xls|xlsm|csv)$/.test(name)) {
    const wb = XLSX.read(b64, { type: 'base64', dense: true, cellStyles: false, cellHTML: false } as any);
    const parts = wb.SheetNames.map(sn => `### ورقة: ${sn}\n` + compactSheet(wb.Sheets[sn]));
    let text = parts.join('\n\n');
    if (text.length > 150000) text = text.slice(0, 150000) + '\n…(باقي الملف ما انرسل لأنه كبير. افتحه في "مساحة Excel" وفلتره)';
    return [{ type: 'text', text: `محتوى ملف Excel "${doc.name}":\n` + text }];
  }
  if (name.endsWith('.docx')) {
    const zip = await JSZip.loadAsync(b64ToBytes(b64));
    const xml = (await zip.file('word/document.xml')?.async('string')) || '';
    const text = xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    return [{ type: 'text', text: `محتوى ملف Word "${doc.name}":\n` + text }];
  }
  const text = await FS.readAsStringAsync(doc.uri);
  return [{ type: 'text', text: `محتوى الملف "${doc.name}":\n` + text }];
}

/** نص مختصر للورقة: بدون الصفوف والأعمدة الفاضية (كانت ترسل آلاف الفواصل الفاضية وتكسر حد المفتاح) */
export function compactSheet(ws: XLSX.WorkSheet): string {
  const m: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: false });
  const rows = m.map(r => r.map(c => String(c ?? '').replace(/\s+/g, ' ').trim().slice(0, 400))).filter(r => r.some(Boolean));
  const width = rows.reduce((w, r) => { let n = r.length; while (n && !r[n - 1]) n--; return Math.max(w, n); }, 0);
  return rows.map(r => r.slice(0, width).join(' | ')).join('\n');
}

const SYS = `أنت مساعد ذكي لمشرف موقع إنشائي في مشروع "على خطاه" بمنطقة القاحة. الموقع مقسم إلى زونات (1، 2، 3 الملكية، 4، QC المنطقة التجارية والمرافق العامة) ومرافق خارج حدود السايت (مواقف الباصات وشركة الوثبة). تقرأ الملفات المرفوعة (مخططات، تقارير، سناق لست، عقود) وتجيب بالعربي بشكل عملي ومنظم ومختصر.`;

export async function analyzeDocs(apiKey: string, docs: DocFile[], question: string): Promise<string> {
  const content: any[] = [];
  for (const d of docs) content.push(...(await docToContent(d)));
  content.push({ type: 'text', text: question || 'لخّص هذه الملفات، واستخرج أهم الملاحظات والمخاطر والمهام المطلوبة ومن المسؤول عنها، ورتبها حسب الأولوية.' });
  return ask(apiKey, SYS, content, 'medium');
}

export interface ExtractedNote { location: string; company: string; textAr: string; textEn: string; priority: 'low' | 'medium' | 'high'; status: 'open' | 'closed' | 'commented' }

/** استخراج ملاحظات (سناق لست) من الملفات كقائمة جاهزة للإضافة */
export async function extractNotes(apiKey: string, docs: DocFile[]): Promise<ExtractedNote[]> {
  const content: any[] = [];
  for (const d of docs) content.push(...(await docToContent(d)));
  content.push({ type: 'text', text: 'استخرج كل الملاحظات / البنود المطلوب معالجتها من هذه الملفات. أرجع JSON فقط.' });
  const res: any = await client(apiKey).beta.messages.create({
    model: MODEL,
    max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: {
      effort: 'medium',
      format: {
        type: 'json_schema',
        schema: {
          type: 'object', additionalProperties: false, required: ['notes'],
          properties: {
            notes: {
              type: 'array', items: {
                type: 'object', additionalProperties: false,
                required: ['location', 'company', 'textAr', 'textEn', 'priority', 'status'],
                properties: {
                  location: { type: 'string' }, company: { type: 'string' }, textAr: { type: 'string' }, textEn: { type: 'string' },
                  priority: { type: 'string', enum: ['low', 'medium', 'high'] }, status: { type: 'string', enum: ['open', 'closed', 'commented'] },
                },
              },
            },
          },
        },
      },
    },
    system: SYS,
    messages: [{ role: 'user', content }],
  } as any).catch((e: any) => { throw friendly(e); });
  if (res.stop_reason === 'refusal') throw new Error('رفض النموذج الطلب');
  const txt = (res.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
  return JSON.parse(txt).notes || [];
}

export interface CommandNote { rows: number[]; textAr: string; textEn: string; location: string; company: string; priority: 'low' | 'medium' | 'high'; status: 'open' | 'closed' | 'commented'; response: string; items: string[] }

/** تنفيذ أمر المستخدم على جدول السناق لست قبل الاستيراد (تصفية، ترجمة، دمج، تقسيم…) */
export async function importWithCommand(apiKey: string, fileName: string, csv: string, command: string, places: string[], companies: string[]): Promise<{ notes: CommandNote[]; summary: string }> {
  const content = [{ type: 'text', text:
`ملف: "${fileName}"
الجدول (عمود ROW رقم الصف، IMAGES عدد الصور المرفقة بالصف):
${csv}

المواقع المعروفة في التطبيق: ${places.slice(0, 200).join(' | ')}
الشركات المعروفة: ${companies.join(' | ') || 'لا يوجد'}

أمر المستخدم: ${command || 'استورد كل الملاحظات كما هي'}

نفّذ الأمر وأرجع الملاحظات اللي لازم تنضاف للتطبيق. لكل ملاحظة اذكر أرقام الصفوف (ROW) اللي جات منها في rows حتى تنربط صورها. لو الأمر يطلب دمج عدة صفوف في ملاحظة وحدة حط البنود في items. textAr بالعربي دائماً (ترجم لو الأصل إنجليزي) و textEn بالإنجليزي. location و company اكتبها بأقرب اسم من القوائم المعروفة إذا تطابقت. summary: جملة أو جملتين عن اللي سويته.` }];
  const res: any = await client(apiKey).beta.messages.create({
    model: MODEL,
    max_tokens: 64000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: {
      effort: 'medium',
      format: {
        type: 'json_schema',
        schema: {
          type: 'object', additionalProperties: false, required: ['notes', 'summary'],
          properties: {
            summary: { type: 'string' },
            notes: {
              type: 'array', items: {
                type: 'object', additionalProperties: false,
                required: ['rows', 'textAr', 'textEn', 'location', 'company', 'priority', 'status', 'response', 'items'],
                properties: {
                  rows: { type: 'array', items: { type: 'integer' } },
                  textAr: { type: 'string' }, textEn: { type: 'string' }, location: { type: 'string' }, company: { type: 'string' },
                  priority: { type: 'string', enum: ['low', 'medium', 'high'] }, status: { type: 'string', enum: ['open', 'closed', 'commented'] },
                  response: { type: 'string' }, items: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        },
      },
    },
    system: SYS,
    messages: [{ role: 'user', content }],
  } as any).catch((e: any) => { throw friendly(e); });
  if (res.stop_reason === 'refusal') throw new Error('رفض النموذج الطلب');
  if (res.stop_reason === 'max_tokens') throw new Error('الملف كبير جداً على أمر واحد. جرّب تقسمه (مثلاً: "الزون 1 فقط") أو استورد بدون أمر.');
  const txt = (res.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
  const j = JSON.parse(txt);
  return { notes: j.notes || [], summary: j.summary || '' };
}

/** تحليل ملف السناق لست وكتابة تقرير حسب أمر المستخدم */
export async function sheetReport(apiKey: string, fileName: string, csv: string, command: string, effort: 'low' | 'medium' = 'medium'): Promise<string> {
  return ask(apiKey, SYS + '\nاكتب التقرير بتنسيق Markdown بسيط (عناوين #، نقاط -، **عريض**). لا تستخدم جداول معقدة.', [{ type: 'text', text:
`ملف السناق لست "${fileName}":
${csv}

المطلوب: ${command || 'اعمل تقرير شامل: ملخص الأرقام، التوزيع حسب الموقع والشركة والحالة، أهم الملاحظات العالية الأولوية، والتوصيات.'}` }], effort, 32000);
}

/** ترجمة مجموعة نصوص دفعة وحدة (أسرع وأرخص من وحدة وحدة) */
export async function translateBatch(apiKey: string, texts: string[], target: 'ar' | 'en' | 'ur'): Promise<string[]> {
  if (!texts.length) return [];
  const lang = target === 'ar' ? 'Arabic (clear Saudi professional Arabic)' : target === 'en' ? 'English' : 'Urdu (اردو script)';
  const out: string[] = [];
  for (let i = 0; i < texts.length; i += 60) {
    const chunk = texts.slice(i, i + 60);
    const res: any = await client(apiKey).beta.messages.create({
      model: MODEL, max_tokens: 16000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: { type: 'string' } } } } } },
      system: `You translate site supervision texts (work orders, snag items, supervisor comments) for a project in Saudi Arabia into ${lang}. Keep unit codes (Q-C05-03, Zone 3) and names unchanged. If a text is already in ${lang}, return it as is. Return exactly one translation per input, same order.`,
      messages: [{ role: 'user', content: [{ type: 'text', text: JSON.stringify(chunk) }] }],
    } as any).catch((e: any) => { throw friendly(e); });
    const txt = (res.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    const items: string[] = JSON.parse(txt).items || [];
    chunk.forEach((t, j) => out.push(items[j] ?? t));
  }
  return out;
}

export interface VersionPlan { name: string; summary: string; rows: number[]; columns: { name: string; source: string; values: string[] }[] }

/**
 * أمر على جدول: النموذج يرجع أرقام الصفوف المطلوبة وترتيبها والأعمدة (من الأصل أو أعمدة جديدة بقيمها)
 * بدل ما يعيد كتابة الجدول كامل، فالرد سريع حتى مع الجداول الكبيرة.
 */
export async function versionCommand(apiKey: string, table: string, columns: string[], command: string): Promise<VersionPlan> {
  const res: any = await client(apiKey).beta.messages.create({
    model: MODEL, max_tokens: 32000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: {
      effort: 'low',
      format: { type: 'json_schema', schema: {
        type: 'object', additionalProperties: false, required: ['name', 'summary', 'rows', 'columns'],
        properties: {
          name: { type: 'string' }, summary: { type: 'string' },
          rows: { type: 'array', items: { type: 'integer' } },
          columns: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'source', 'values'], properties: {
            name: { type: 'string' }, source: { type: 'string' }, values: { type: 'array', items: { type: 'string' } },
          } } },
        },
      } },
    },
    system: SYS + `\nتشتغل على جدول. كل سطر يبدأ برقم الصف ROW. نفّذ أمر المستخدم وأرجع:
- rows: أرقام الصفوف (ROW) المطلوبة بالترتيب المطلوب (للفلترة والترتيب).
- columns: الأعمدة بالترتيب. لعمود موجود حط اسمه في source و values فاضية []. لعمود جديد أو معدّل (ترجمة، تصنيف، تلخيص، دمج) خل source فاضي "" وحط values بنفس عدد rows وترتيبها.
- name: اسم قصير للنسخة. summary: جملة عن اللي سويته.
لا تعيد كتابة أعمدة موجودة بدون داعي.`,
    messages: [{ role: 'user', content: [{ type: 'text', text: `الأعمدة: ${columns.join(' | ')}\n\n${table}\n\nالأمر: ${command}` }] }],
  } as any).catch((e: any) => { throw friendly(e); });
  if (res.stop_reason === 'refusal') throw new Error('رفض النموذج الطلب');
  if (res.stop_reason === 'max_tokens') throw new Error('النتيجة كبيرة. فلتر الصفوف أو اطلب أعمدة جديدة أقل.');
  const txt = (res.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
  return JSON.parse(txt);
}

/** مقارنة جدولين (نسختين أو ملفين) */
export async function compareTables(apiKey: string, aName: string, a: string, bName: string, b: string, command: string): Promise<string> {
  return ask(apiKey, SYS + '\nاكتب بتنسيق Markdown بسيط (عناوين #، نقاط -، **عريض**).', [{ type: 'text', text:
`الجدول الأول "${aName}":\n${a}\n\nالجدول الثاني "${bName}":\n${b}\n\nالمطلوب: ${command || 'قارن بين الجدولين: وش اللي انضاف، وش اللي انحذف، وش اللي تغيّر (الحالة، الموقع، الوصف)، مع أرقام، ثم الخلاصة.'}` }], 'low', 16000);
}

/** خطة ترتيب تقرير Word / Excel يقترحها الذكاء الاصطناعي */
export interface OfficePlan { title: string; columns: { key: string; title: string }[]; groupBy: string; sortBy: string; sortDesc: boolean; photoCols: number; layout: 'table' | 'cards' }

export async function officePlan(apiKey: string, fields: { key: string; title: string; samples: string[] }[], rowCount: number, photoCount: number, command: string, groups: string[], sorts: string[]): Promise<OfficePlan> {
  const res: any = await client(apiKey).beta.messages.create({
    model: MODEL, max_tokens: 4000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: {
      type: 'object', additionalProperties: false, required: ['title', 'columns', 'groupBy', 'sortBy', 'sortDesc', 'photoCols', 'layout'],
      properties: {
        title: { type: 'string' },
        columns: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['key', 'title'], properties: { key: { type: 'string', enum: fields.map(f => f.key) }, title: { type: 'string' } } } },
        groupBy: { type: 'string', enum: ['', ...groups] },
        sortBy: { type: 'string', enum: sorts },
        sortDesc: { type: 'boolean' },
        photoCols: { type: 'integer', enum: [1, 2, 3, 4] },
        layout: { type: 'string', enum: ['table', 'cards'] },
      },
    } } },
    system: `You arrange a site-supervision report (snag list / work report) that will be exported to Excel and Word with photos, for a project in Saudi Arabia. Choose which columns to show, their order (most important first: number, location, the observation text, status…), short clear column titles in the report language, optional grouping and sorting, how many photos per line (1-4), and Word layout (table = compact grid, cards = one block per item with bigger photos). Skip columns that are empty or useless. Follow the user's instruction exactly when given. Title: short report title, or empty to keep the current one.`,
    messages: [{ role: 'user', content: [{ type: 'text', text: `Rows: ${rowCount}, photos: ${photoCount}\nAvailable columns (key | current title | sample values):\n${fields.map(f => `${f.key} | ${f.title} | ${f.samples.filter(Boolean).slice(0, 3).map(s => s.replace(/\s+/g, ' ').slice(0, 80)).join(' ¦ ')}`).join('\n')}\n\nGroup options: ${groups.join(', ')}\nSort options: ${sorts.join(', ')}\n\nInstruction: ${command || 'رتّب التقرير بشكل احترافي ومنطقي'}` }] }],
  } as any).catch((e: any) => { throw friendly(e); });
  const txt = (res.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
  return JSON.parse(txt);
}
