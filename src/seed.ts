import { AppData, Place } from './types';

// أكواد الوحدات المستخرجة من مخطط Tenant Mix (06 TM-AK_Qaha 29/10/2026)
const CODES = `Q-A01 Q-A02 Q-A03 Q-A04 Q-A05 Q-A06 Q-A07 Q-C03 Q-C03-01 Q-C03-02 Q-C03-03 Q-C03-04 Q-C04 Q-C04-01 Q-C04-02 Q-C04-03 Q-C04-04 Q-C05 Q-C05-01 Q-C05-02 Q-C05-03 Q-C05-04 Q-C05-05 Q-C05-06 Q-C05-07 Q-C05-08 Q-C06 Q-C06-01 Q-C06-02 Q-C06-03 Q-C06-04 Q-C06-05 Q-C06-06 Q-C06-07 Q-C06-08 Q-C07 Q-C07-01 Q-C07-02 Q-C08 Q-C08-01 Q-C08-02 Q-C09-02 Q-C09-03 Q-C09-04 Q-C10-01 Q-C10-02 Q-C10-03 Q-C11-01 Q-C11-02 Q-C11-03 Q-C12-01 Q-C12-02 Q-C12-03 Q-C13-01 Q-C13-02 Q-C13-03 Q-C14-02 Q-C14-03 Q-C14-04 Q-C15-01 Q-C15-02 Q-C15-03 Q-C16-01 Q-C16-02 Q-C16-03 Q-C18 Q-E01 Q-E02 Q-E04 Q-FA03 Q-G01 Q-G02 Q-G08 Q-G09 Q-GA01 Q-GA02 Q-GA05 Q-GA06 Q-GA13 Q-GA14 Q-GA17 Q-GA18 Q-K01 Q-K02 Q-K03 Q-K04 Q-K1 Q-K2 Q-K3 Q-K10 Q-K23 Q-P01 Q-P02 Q-P03 Q-PR01 Q-R01 Q-R03 Q-R04 Q-R05 Q-R05-01 Q-R05-02 Q-R05-03 Q-R05-04 Q-R05-05 Q-VF01 Q-VF02 Q-VF03 Q-VF04 Q-VF05 Q-VF17 Q-VF18 Q-VF19 Q-VF20 Q-VF21 Q-VS01 Q-VS02 Q-VS03 Q-VS04 Q-VS09 Q-VS10 Q-VS19 Q-VS20 Q-VS33 Q-VS34 Q-VS35 Q-VS36 Q-VV01`.split(/\s+/);

const FAMILY: Record<string, string> = {
  A: 'وحدات A', C: 'محلات / وحدات C', E: 'وحدات E', FA: 'وحدات FA', G: 'وحدات G', GA: 'وحدات GA',
  K: 'أكشاك K', P: 'وحدات P', PR: 'وحدات PR', R: 'مطاعم / وحدات R', VF: 'سكن VIP (VF)', VS: 'سكن (VS)', VV: 'سكن (VV)',
};

export const DEFAULT_PARTS_INSIDE = ['دورات المياه', 'الإضاءة', 'التكييف', 'الأرضيات', 'الجدران والسقف', 'الأبواب والنوافذ', 'الكهرباء والأفياش', 'الأثاث', 'النظافة الداخلية'];
export const DEFAULT_PARTS_OUTSIDE = ['الواجهة', 'الممرات والأرصفة', 'اللوحات الإرشادية', 'التشجير', 'الإنارة الخارجية', 'النظافة والحاويات', 'السلامة وطفايات الحريق'];

export function buildSeed(): AppData {
  const places: Place[] = [];
  let n = 0;
  const add = (parentId: string | null, kind: Place['kind'], name: string, extra: Partial<Place> = {}) => {
    const id = 'p' + (++n);
    places.push({ id, parentId, kind, name, ...extra });
    return id;
  };
  const area = add(null, 'area', 'القاحة', { nameEn: 'Al Qaha' });
  const site = add(area, 'site', 'على خطاه', { nameEn: 'Ala Khotah (Qaha)' });
  add(site, 'zone', 'زون 1', { nameEn: 'Zone 1' });
  const z2 = add(site, 'zone', 'زون 2', { nameEn: 'Zone 2' });
  add(z2, 'facility', 'كشك YP18', { nameEn: 'Kiosk YP18' });
  const z3 = add(site, 'zone', 'زون 3 - الملكية', { nameEn: 'Zone 3 - Royal' });
  add(z3, 'facility', 'السكن الملكي', { nameEn: 'Royal Accommodation' });
  add(site, 'zone', 'زون 4', { nameEn: 'Zone 4' });
  const qc = add(site, 'zone', 'QC - المنطقة التجارية والمرافق', { nameEn: 'QC - Commercial & Public Facilities', code: 'QC' });
  add(qc, 'group', 'المحلات التجارية', { nameEn: 'Commercial Shops' });
  add(qc, 'group', 'المرافق العامة', { nameEn: 'Public Facilities' });
  add(qc, 'group', 'الباحات', { nameEn: 'Plazas' });
  add(qc, 'facility', 'الإسطبلات ومحطة الهجن', { nameEn: 'Horse Stables & Camel Station' });
  const facilities = add(site, 'group', 'مرافق المخطط العامة', { nameEn: 'Site Plan Facilities' });
  [
    ['البوابة الرئيسية', 'Main Gate'], ['المسجد المركزي', 'Central Mosque'], ['مواقف 4x4 (الشمالية)', '4x4 Parking North'],
    ['مواقف 4x4 (الجنوبية)', '4x4 Parking South'], ['مسار الشاتل', 'Shuttle Track'], ['سكن VIP', 'VIP Unit Accommodation'],
    ['سكن الوحدات الفردية', 'Single Unit Accommodation'], ['سكن المجموعات', 'Group Accommodation'], ['اللاونج', 'Lounge'],
    ['تجربة الديان', 'Al Diayan Experience'], ['تجربة A100', 'A100 Experience'], ['الزاوية', 'Zawiyah'],
    ['الإسعافات الأولية', 'First Aid'], ['الأمن', 'Security'], ['المفقودات', 'Lost & Found'], ['ملعب الأطفال', 'Playground'],
  ].forEach(([a, e]) => add(facilities, 'facility', a, { nameEn: e }));
  const outside = add(area, 'zone', 'خارج حدود السايت', { nameEn: 'Outside Site Boundary' });
  add(outside, 'facility', 'مواقف الباصات / محطة الباصات', { nameEn: 'Bus Parking / Bus Station' });
  add(outside, 'facility', 'شركة الوثبة', { nameEn: 'Al Wathba Company' });

  const unsorted = add(site, 'group', 'وحدات المخطط (انقلها للزون الصحيح)', { nameEn: 'Plan Units (unsorted)' });
  const famIds: Record<string, string> = {};
  for (const code of CODES) {
    const fam = (code.match(/^Q-([A-Z]+)/) || [])[1] || 'X';
    if (!famIds[fam]) famIds[fam] = add(unsorted, 'group', FAMILY[fam] || `وحدات ${fam}`, { code: `Q-${fam}` });
    add(famIds[fam], 'facility', code, { code });
  }

  return {
    version: 1,
    places,
    companies: [],
    photos: [],
    notes: [],
    workOrders: [],
    docs: [],
    counters: { note: 0, workOrder: 0 },
    settings: {
      supervisorName: '',
      projectName: 'على خطاه',
      areaName: 'القاحة',
      apiKey: '',
      saveToGallery: true,
      photoQuality: 0.8,
      currentPlaceId: null,
      stamp: {
        enabled: true,
        position: 'bottom',
        fontScale: 1,
        bgOpacity: 0.55,
        bgColor: '#000000',
        textColor: '#ffffff',
        logoUri: null,
        logos: [],
        logoScale: 1,
        logoSide: 'start',
        logoOpacity: 1,
        showLogo: true,
        showAccuracy: true,
        showSupervisor: true,
        textAlign: 'right',
        titleScale: 1.1,
        floating: false,
        cornerRadius: 12,
        margin: 12,
        showCoords: true,
        showDate: true,
        showTime: true,
        showPlace: true,
        showProject: true,
        customText: '',
        fontFamily: 'sans-serif',
        bold: true,
        shadow: true,
      },
    },
  };
}
