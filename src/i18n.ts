import { WOTask } from './types';

export type L3 = 'ar' | 'en' | 'ur';
export const LANG_NAME: Record<L3, string> = { ar: 'عربي', en: 'English', ur: 'اردو' };
export const isRtl = (l: L3) => l !== 'en';

/** نص حقل في مهمة بلغة معينة: الترجمة لو موجودة وإلا الأصل */
export type TField = 'text' | 'sup' | 'my';
const orig = (t: WOTask, f: TField) => (f === 'text' ? t.text : f === 'sup' ? t.supComment : t.myComment);
export const trOf = (t: WOTask, f: TField, l: L3) => (t.tr || {})[`${f}.${l}`] || orig(t, f);
/** هل الأصل نفسه بهذي اللغة؟ (تقريبي: عربي/أردو بالحروف العربية، إنجليزي باللاتيني) */
export function looksLike(text: string, l: L3) {
  const ar = (text.match(/[؀-ۿ]/g) || []).length, la = (text.match(/[A-Za-z]/g) || []).length;
  if (!text.trim()) return true;
  if (l === 'en') return la >= ar;
  if (l === 'ur') return /[ٹڈڑںےۓہھ]/.test(text);
  return ar > la && !/[ٹڈڑںےۓ]/.test(text);
}
/** الحقول اللي تحتاج ترجمة للغة l */
export function missing(tasks: WOTask[], fields: TField[], l: L3): { id: string; f: TField; text: string }[] {
  const out: { id: string; f: TField; text: string }[] = [];
  for (const t of tasks) for (const f of fields) {
    const o = orig(t, f);
    if (!o.trim() || (t.tr || {})[`${f}.${l}`] || looksLike(o, l)) continue;
    out.push({ id: t.id, f, text: o });
  }
  return out;
}

/** عناوين التقرير وصفحة المشرف */
export const T: Record<L3, Record<string, string>> = {
  ar: {
    task: 'المهمة', location: 'الموقع', status: 'الحالة', updated: 'آخر تحديث',
    report: 'تقرير إنجاز', wo: 'أمر عمل', no: 'رقم', company: 'الجهة المنفذة', supervisor: 'المشرف المسؤول', date: 'تاريخ الأمر', progress: 'نسبة الإنجاز', of: 'من',
    general: 'وصف عام', before: 'قبل / المطلوب', supComment: 'تعليق المشرف', supPhotos: 'صور الإنجاز من المشرف', myComment: 'ملاحظة الجولة الميدانية', myPhotos: 'صور الجولة الميدانية',
    sign: 'المشرف العام', signature: 'التوقيع', noLoc: 'بدون موقع',
    pending: 'لم يبدأ', in_progress: 'جاري', done: 'تم', blocked: 'متعذر',
    cleaning: 'نظافة', maintenance: 'صيانة', other: 'أخرى',
  },
  en: {
    task: 'Task', location: 'Location', status: 'Status', updated: 'Last update',
    report: 'Completion Report', wo: 'Work Order', no: 'No.', company: 'Contractor', supervisor: 'Responsible supervisor', date: 'Order date', progress: 'Progress', of: 'of',
    general: 'General notes', before: 'Before / required', supComment: 'Supervisor comment', supPhotos: 'Completion photos (supervisor)', myComment: 'Site inspection note', myPhotos: 'Site inspection photos',
    sign: 'Site supervisor', signature: 'Signature', noLoc: 'No location',
    pending: 'Not started', in_progress: 'In progress', done: 'Done', blocked: 'Blocked',
    cleaning: 'Cleaning', maintenance: 'Maintenance', other: 'Other',
  },
  ur: {
    task: 'کام', location: 'مقام', status: 'حالت', updated: 'آخری اپ ڈیٹ',
    report: 'تکمیل رپورٹ', wo: 'ورک آرڈر', no: 'نمبر', company: 'کمپنی', supervisor: 'ذمہ دار سپروائزر', date: 'آرڈر کی تاریخ', progress: 'پیش رفت', of: 'میں سے',
    general: 'عمومی نوٹ', before: 'پہلے / مطلوبہ کام', supComment: 'سپروائزر کا تبصرہ', supPhotos: 'سپروائزر کی تصاویر', myComment: 'معائنہ نوٹ', myPhotos: 'معائنہ کی تصاویر',
    sign: 'سائٹ سپروائزر', signature: 'دستخط', noLoc: 'مقام نہیں',
    pending: 'شروع نہیں ہوا', in_progress: 'جاری', done: 'مکمل', blocked: 'ممکن نہیں',
    cleaning: 'صفائی', maintenance: 'مرمت', other: 'دیگر',
  },
};

/** نصوص صفحة المشرف */
export const PAGE_T: Record<L3, Record<string, string>> = {
  ar: { company: 'الجهة', due: 'موعد التنفيذ', from: 'من المشرف العام', name: 'اسمك (المشرف المسؤول)', done: 'منجز', of: 'من', reqPhotos: 'صور المطلوب', comment: 'تعليقك / وش اللي تم', ph: 'مثال: تم التنظيف وإزالة المخلفات', photos: 'صور الإنجاز', add: '📷 إضافة صور', save: '💾 حفظ وإرسال التحديث', hint: 'بعد الحفظ أرسل الملف لنفس المحادثة في واتساب', del: 'حذف الصورة؟', prep: 'جاري تجهيز الصور…', added: 'تمت إضافة الصور', saved: 'انحفظ الملف في التنزيلات — أرسله في واتساب', pending: 'لم يبدأ', in_progress: 'جاري', st_done: 'تم ✓', blocked: 'متعذر', reply: 'رد', noLoc: 'بدون موقع', allLoc: '📍 تحديد موقع كل صور هذي المهمة' },
  en: { company: 'Contractor', due: 'Due', from: 'From', name: 'Your name (responsible supervisor)', done: 'Done', of: 'of', reqPhotos: 'Reference photos', comment: 'Your comment / what was done', ph: 'e.g. Area cleaned and waste removed', photos: 'Completion photos', add: '📷 Add photos', save: '💾 Save & send update', hint: 'After saving, send the file back in the same WhatsApp chat', del: 'Delete photo?', prep: 'Preparing photos…', added: 'Photos added', saved: 'File saved to Downloads — send it on WhatsApp', pending: 'Not started', in_progress: 'In progress', st_done: 'Done ✓', blocked: 'Blocked', reply: 'reply', noLoc: 'No location', allLoc: '📍 Set location for all photos of this task' },
  ur: { company: 'کمپنی', due: 'آخری وقت', from: 'منجانب', name: 'آپ کا نام (ذمہ دار سپروائزر)', done: 'مکمل', of: 'میں سے', reqPhotos: 'حوالہ تصاویر', comment: 'آپ کا تبصرہ / کیا کام ہوا', ph: 'مثال: صفائی مکمل اور کچرا ہٹا دیا', photos: 'کام مکمل ہونے کی تصاویر', add: '📷 تصاویر شامل کریں', save: '💾 محفوظ کریں اور بھیجیں', hint: 'محفوظ کرنے کے بعد فائل اسی واٹس ایپ چیٹ میں واپس بھیجیں', del: 'تصویر حذف کریں؟', prep: 'تصاویر تیار ہو رہی ہیں…', added: 'تصاویر شامل ہو گئیں', saved: 'فائل ڈاؤن لوڈز میں محفوظ ہو گئی — واٹس ایپ پر بھیجیں', pending: 'شروع نہیں ہوا', in_progress: 'جاری', st_done: 'مکمل ✓', blocked: 'ممکن نہیں', reply: 'جواب', noLoc: 'مقام نہیں', allLoc: '📍 اس کام کی تمام تصاویر کا مقام' },
};

/** اسم ملف آمن (يسمح بالعربي) */
export const safeName = (s: string) => (s || 'file').replace(/[\\/:*?"<>|#%\n\r\t]+/g, ' ').replace(/\s+/g, '_').replace(/^_+|_+$/g, '').slice(0, 90) || 'file';
