import * as FS from 'expo-file-system/legacy';
import * as XLSX from 'xlsx';

export interface ParsedSheet { sheetNames: string[]; sheet: string; headers: string[]; rows: Record<string, string>[] }

export async function readExcel(uri: string, sheet?: string): Promise<ParsedSheet> {
  const b64 = await FS.readAsStringAsync(uri, { encoding: FS.EncodingType.Base64 });
  const wb = XLSX.read(b64, { type: 'base64', cellDates: true });
  const sn = sheet && wb.SheetNames.includes(sheet) ? sheet : wb.SheetNames[0];
  const ws = wb.Sheets[sn];
  // نبحث عن صف العناوين (أول صف فيه 3 خلايا نصية على الأقل)
  const matrix: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
  let hi = 0;
  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    if (matrix[i].filter((c: any) => String(c).trim() && isNaN(Number(c))).length >= 3) { hi = i; break; }
  }
  const headers = (matrix[hi] || []).map((h: any, i: number) => String(h).trim() || `عمود ${i + 1}`);
  const rows = matrix.slice(hi + 1)
    .filter(r => r.some((c: any) => String(c).trim()))
    .map(r => Object.fromEntries(headers.map((h, i) => [h, String(r[i] ?? '').trim()])));
  return { sheetNames: wb.SheetNames, sheet: sn, headers, rows };
}

export type MapKey = 'text' | 'textEn' | 'location' | 'company' | 'status' | 'response' | 'number';
export const MAP_LABELS: Record<MapKey, string> = {
  text: 'نص الملاحظة', textEn: 'الملاحظة بالإنجليزي', location: 'الموقع', company: 'الشركة / المقاول', status: 'الحالة', response: 'الرد / التعليق', number: 'رقم الملاحظة',
};
const GUESS: Record<MapKey, RegExp> = {
  text: /ملاحظ|وصف|description|remark|observation|snag|issue|comment(?!s? by)|البند/i,
  textEn: /english|انجليزي|إنجليزي/i,
  location: /موقع|location|zone|area|زون|منطقة|مرفق|unit|وحدة|building/i,
  company: /شركة|مقاول|contractor|company|responsible|مسؤول|operator/i,
  status: /حالة|status|closed|open/i,
  response: /رد|response|reply|action taken|إجراء|contractor comment/i,
  number: /^(no\.?|#|م|رقم|s\.?n|item|ref)/i,
};

export function guessMapping(headers: string[]): Partial<Record<MapKey, string>> {
  const m: Partial<Record<MapKey, string>> = {};
  const used = new Set<string>();
  (['number', 'status', 'response', 'company', 'location', 'textEn', 'text'] as MapKey[]).forEach(k => {
    const h = headers.find(h => !used.has(h) && GUESS[k].test(h));
    if (h) { m[k] = h; used.add(h); }
  });
  return m;
}

export function parseStatus(v: string): 'open' | 'closed' | 'commented' {
  const t = (v || '').toLowerCase();
  if (/close|مغلق|تم|done|complete|منته/.test(t)) return 'closed';
  if (/comment|تعليق|ملاحظ|pending|قيد/.test(t)) return 'commented';
  return 'open';
}
