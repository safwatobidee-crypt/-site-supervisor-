import { Settings } from './types';

/** المزايا اللي تقدر تطفيها لو طلع فيها خطأ (يرجع السلوك القديم) */
export type FeatureKey = 'supervisorPage' | 'autoTranslate' | 'templates' | 'dailyReport' | 'aiImport' | 'multiSelect' | 'lightFix' | 'photoLocations' | 'stampErase';

export const FEATURES: { key: FeatureKey; title: string; desc: string; build: number }[] = [
  { key: 'supervisorPage', title: 'صفحة المشرف (HTML)', desc: 'إرسال صفحة المهام للمشرف واستيراد رده. لو انطفت: الإرسال يصير PDF ونص واتساب فقط.', build: 5 },
  { key: 'multiSelect', title: 'التحديد المتعدد والدمج', desc: 'تحديد عدة ملاحظات، حذف جماعي، دمج، وتحويلها لأمر عمل.', build: 5 },
  { key: 'aiImport', title: 'الاستيراد بأوامر الذكاء الاصطناعي', desc: 'مربع الأمر والتقرير في شاشة الاستيراد. الاستيراد العادي يبقى.', build: 5 },
  { key: 'autoTranslate', title: 'اللغات والترجمة التلقائية', desc: 'اختيار لغة صفحة المشرف والتقرير وترجمة الردود. لو انطفت: كل شي بالعربي.', build: 6 },
  { key: 'photoLocations', title: 'تحديد مواقع الصور في أوامر العمل', desc: 'وضع "مواقع الصور" وتجميع الصور حسب الموقع.', build: 6 },
  { key: 'templates', title: 'قوالب التقارير', desc: 'القوالب المحفوظة واختيارها. لو انطفت: كل PDF يطلع بالشكل الأساسي.', build: 8 },
  { key: 'dailyReport', title: 'التقرير اليومي', desc: 'شاشة التقرير اليومي من "المزيد".', build: 7 },
  { key: 'lightFix', title: 'إصلاح الصور الداكنة', desc: 'زر إصلاح الإضاءة في شاشة الصور.', build: 7 },
  { key: 'stampErase', title: 'إزالة الختم من الصور المستوردة', desc: 'خيار مسح أي ختم أو علامة موجودة على صور المعرض وقت الاستيراد. لو انطفت: الاستيراد يرجع زي قبل.', build: 12 },
];

/** هل الميزة شغالة؟ (الافتراضي: شغالة) */
export const feat = (S: Settings, k: FeatureKey) => (S.features || {})[k] !== false;
export const allOff = (): Record<string, boolean> => Object.fromEntries(FEATURES.map(f => [f.key, false]));
