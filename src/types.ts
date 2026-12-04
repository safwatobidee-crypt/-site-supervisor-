export type PlaceKind = 'area' | 'site' | 'zone' | 'facility' | 'part' | 'group';
export type Side = 'inside' | 'outside' | '';

export interface Place {
  id: string;
  parentId: string | null;
  kind: PlaceKind;
  name: string;
  nameEn?: string;
  code?: string;
  side?: Side;
  notes?: string;
  companyIds?: string[];
}

export interface Company {
  id: string;
  name: string;
  role: string; // تشغيل، نظافة، صيانة، أمن ...
  responsibilities: string;
  contactName: string;
  phone: string; // رقم واتساب بصيغة دولية 9665xxxxxxx
  groupLink: string; // رابط قروب الواتساب
  placeIds: string[];
}

export interface Photo {
  id: string;
  uri: string; // الصورة المختومة داخل التطبيق
  rawUri?: string;
  lat?: number;
  lng?: number;
  accuracy?: number;
  takenAt: number;
  placeId?: string | null;
  width?: number;
  height?: number;
  by?: 'me' | 'supervisor' | 'import'; // مين صوّرها
  caption?: string;
  lightFixed?: boolean; // تم فحص/إصلاح الإضاءة
  kind?: 'video'; // فيديو بدل صورة
  thumbUri?: string; // صورة مصغرة للفيديو
  duration?: number; // مدة الفيديو بالثواني
}

export type NoteStatus = 'open' | 'commented' | 'closed';

export interface Note {
  id: string;
  number: number;
  placeId: string | null;
  companyId: string | null;
  textAr: string;
  textEn: string;
  textUr: string;
  category: string;
  priority: 'low' | 'medium' | 'high';
  status: NoteStatus;
  response: string; // رد الشركة
  photoIds: string[];
  lat?: number;
  lng?: number;
  createdAt: number;
  updatedAt: number;
  source: 'app' | 'import' | 'ai';
  extra?: Record<string, string>; // أعمدة إضافية من ملف السناق لست المستورد
  items?: NoteItem[]; // ملاحظة فيها أكثر من بند / أمر
}

export interface NoteItem { id: string; text: string; done: boolean }

export type WorkOrderType = 'cleaning' | 'maintenance' | 'other';
export type WorkOrderStatus = 'new' | 'sent' | 'in_progress' | 'done';

export type TaskStatus = 'pending' | 'in_progress' | 'done' | 'blocked';

/** مهمة داخل أمر العمل: المشرف يحدثها من صفحة HTML وأنا أضيف تعليقي وصوري */
export interface WOTask {
  id: string;
  text: string;
  photoIds: string[]; // صور توضيحية مني للمهمة
  noteId?: string;
  placeId?: string | null;
  status: TaskStatus;
  supComment: string; // تعليق المشرف
  supPhotoIds: string[]; // صور المشرف
  supUpdatedAt?: number;
  myComment: string; // تعليقي بعد النزول الميداني
  myPhotoIds: string[]; // صوري الميدانية
  // اختيارات التقرير
  reportExclude?: string[]; // صور مستبعدة من التقرير
  hideSupComment?: boolean;
  hideMyComment?: boolean;
  tr?: Record<string, string>; // ترجمات: 'text.en' و 'sup.ar' و 'my.ur' …
}

export interface WorkOrder {
  id: string;
  number: number;
  type: WorkOrderType;
  companyId: string | null;
  assigneeName: string;
  assigneePhone: string;
  placeId: string | null;
  description: string;
  dueDate: string;
  status: WorkOrderStatus;
  photoIds: string[];
  noteIds: string[];
  createdAt: number;
  updatedAt: number;
  tasks?: WOTask[];
  supervisorName?: string; // اسم المشرف من آخر رد
  lastReplyAt?: number;
  sentAt?: number;
  pageLangs?: ('ar' | 'en' | 'ur')[]; // لغات صفحة المشرف
  reportLang?: 'ar' | 'en' | 'ur';
}

export interface DocFile {
  id: string;
  name: string;
  uri: string;
  mime: string;
  size?: number;
  addedAt: number;
  analysis?: string;
}

export type StampPosition = 'bottom' | 'top';

export interface StampLogo {
  id: string;
  uri: string;
  scale: number; // 0.4 - 2.5
}

export interface StampSettings {
  enabled: boolean;
  position: StampPosition;
  fontScale: number; // 0.6 - 1.6
  bgOpacity: number; // 0 - 1
  bgColor: string;
  textColor: string;
  logoUri: string | null; // قديم: يُنقل تلقائياً إلى logos
  logos: StampLogo[]; // أكثر من شعار
  logoScale: number; // حجم عام لكل الشعارات 0.4 - 2.5
  logoSide: 'start' | 'end'; // الشعارات يمين أو يسار النص
  logoOpacity: number; // 0.2 - 1
  showLogo: boolean;
  showAccuracy: boolean;
  showSupervisor: boolean;
  textAlign: 'right' | 'center' | 'left';
  titleScale: number; // حجم السطر الأول نسبة للباقي 1 - 1.8
  floating: boolean; // ختم كبطاقة بحواف دائرية بدل شريط كامل العرض
  cornerRadius: number; // 0 - 30
  margin: number; // بعد الختم عن حافة الصورة 0 - 40
  showCoords: boolean;
  showDate: boolean;
  showTime: boolean;
  showPlace: boolean;
  showProject: boolean;
  customText: string;
  fontFamily: string;
  bold: boolean;
  shadow: boolean;
}

export type TplKey = 'notes' | 'workorder' | 'daily' | 'ai';

/** شخص في جدول فريق العمل الثابت (مدير الموقع، المشرفين…) */
export interface TeamMember { id: string; name: string; title: string; phone?: string }

/** تنسيق تقرير PDF (قالب محفوظ باسم) */
export interface ReportTemplate {
  // الصفحة
  page: 'A4' | 'A3' | 'Letter';
  landscape: boolean;
  marginMm: number; // 5 - 30
  // الترويسة
  logoIds: string[] | 'all' | 'none';
  logoPos: 'above' | 'beside'; // فوق العنوان أو بجانبه
  logoLayout: 'spread' | 'start' | 'center' | 'end';
  logoHeight: number; // 30 - 120
  headerStyle: 'line' | 'band' | 'boxed' | 'plain'; // خط تحت / شريط ملون / إطار / بدون
  titleAlign: 'start' | 'center' | 'end';
  titleSize: number; // 14 - 32
  title: string;
  subtitle: string;
  showInfo: boolean;
  // الألوان والخط
  color: string;
  textColor: string;
  font: 'sans' | 'naskh' | 'kufi' | 'serif';
  fontScale: number;
  // المحتوى
  layout: 'cards' | 'table'; // بطاقات أو جدول
  border: 'rounded' | 'square' | 'none';
  zebra: boolean;
  photoCols: 2 | 3 | 4;
  photoHeight: number; // 0 = حسب الصورة، أو ارتفاع ثابت
  capDate: boolean;
  capPlace: boolean;
  // فريق العمل
  teamTable: 'none' | 'top' | 'bottom';
  teamIds: string[] | 'all';
  signatures: boolean;
  footer: string;
}

/** قالب محفوظ: اسم + أنواع التقارير اللي يظهر لها */
export interface TemplateDef extends ReportTemplate { id: string; name: string; kinds: TplKey[] }

export interface Settings {
  supervisorName: string;
  projectName: string;
  areaName: string;
  apiKey: string;
  saveToGallery: boolean;
  photoQuality: number;
  stamp: StampSettings;
  currentPlaceId: string | null;
  team?: TeamMember[];
  templates?: Partial<Record<TplKey, Partial<ReportTemplate>>>; // قديم
  tplLib?: TemplateDef[];
  tplDefault?: Partial<Record<TplKey, string>>;
  features?: Record<string, boolean>; // مفاتيح تشغيل/إطفاء المزايا
  removeImportStamp?: boolean; // آخر اختيار: إزالة الختم الموجود من صور المعرض المستوردة
}

/** نسخة من جدول Excel (نتيجة فلترة أو أمر ذكاء اصطناعي)، كل صف يعرف صفوف الأصل حتى نجيب صوره */
export interface SheetVersion {
  id: string; name: string; docId: string; sheet: string; createdAt: number;
  columns: string[];
  rows: { cells: string[]; src: number[] }[]; // src = أرقام الصفوف في الأصل
  command?: string; summary?: string; parentId?: string;
}

export interface AppData {
  version: number;
  places: Place[];
  companies: Company[];
  photos: Photo[];
  notes: Note[];
  workOrders: WorkOrder[];
  docs: DocFile[];
  versions?: SheetVersion[];
  settings: Settings;
  counters: { note: number; workOrder: number };
}
