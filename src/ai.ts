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
  if (st === 429) return new Error('طلبات كثيرة بنفس الوقت، جرّب بعد دقيقة');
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

/** ترجمة نص ملاحظة موقع إنشائي */
export async function translate(apiKey: string, text: string, target: 'en' | 'ur'): Promise<string> {
  const lang = target === 'en' ? 'English' : 'Urdu (اردو script)';
  return ask(apiKey,
    `You translate construction site inspection notes (snag list items) written by a site supervisor in Saudi Arabia. Translate into clear, professional ${lang} suitable for contractors and workers. Keep unit codes (like Q-C05-03, Zone 3) unchanged. Reply with the translation only.`,
    [{ type: 'text', text }], 'low', 4000);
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
    const wb = XLSX.read(b64, { type: 'base64' });
    const parts = wb.SheetNames.map(sn => `### ورقة: ${sn}\n` + XLSX.utils.sheet_to_csv(wb.Sheets[sn]));
    return [{ type: 'text', text: `محتوى ملف Excel "${doc.name}":\n` + parts.join('\n\n') }];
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
export async function sheetReport(apiKey: string, fileName: string, csv: string, command: string): Promise<string> {
  return ask(apiKey, SYS + '\nاكتب التقرير بتنسيق Markdown بسيط (عناوين #، نقاط -، **عريض**). لا تستخدم جداول معقدة.', [{ type: 'text', text:
`ملف السناق لست "${fileName}":
${csv}

المطلوب: ${command || 'اعمل تقرير شامل: ملخص الأرقام، التوزيع حسب الموقع والشركة والحالة، أهم الملاحظات العالية الأولوية، والتوصيات.'}` }], 'medium', 32000);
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
