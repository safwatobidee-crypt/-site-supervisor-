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

/** تنسيق تقرير PDF */
export interface ReportTemplate {
  logoIds: string[] | 'all' | 'none'; // شعارات الختم اللي تظهر بالترويسة
  logoLayout: 'spread' | 'start' | 'center'; // توزيع الشعارات
  logoHeight: number; // 30 - 110
  color: string; // اللون الرئيسي
  title: string; // عنوان مخصص (فارغ = حسب نوع التقرير)
  subtitle: string;
  showInfo: boolean; // سطر المشروع والتاريخ
  teamTable: 'none' | 'top' | 'bottom'; // جدول فريق العمل
  teamIds: string[] | 'all';
  signatures: boolean; // عمود توقيع بجدول الفريق
  photoCols: 2 | 3 | 4;
  footer: string;
  fontScale: number; // 0.85 - 1.3
}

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
  templates?: Partial<Record<TplKey, Partial<ReportTemplate>>>;
}

export interface AppData {
  version: number;
  places: Place[];
  companies: Company[];
  photos: Photo[];
  notes: Note[];
  workOrders: WorkOrder[];
  docs: DocFile[];
  settings: Settings;
  counters: { note: number; workOrder: number };
}
