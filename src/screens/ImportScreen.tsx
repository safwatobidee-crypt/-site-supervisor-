import React, { useRef, useState } from 'react';
import { View, Text, ScrollView, Alert, ActivityIndicator } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useStore } from '../store';
import { Btn, Row, Chip, H, s, Muted, Card, Field, C, KScroll } from '../ui';
import { PlacePicker } from '../PlacePicker';
import { openBook, readSheet, guessMapping, MAP_LABELS, MapKey, ParsedSheet, parseStatus, OpenBook, saveZipImage, sheetToCsv } from '../importer';
import { importWithCommand, sheetReport, CommandNote } from '../ai';
import { exportTextReport, shareFile } from '../exporter';
import { TemplatePicker } from '../TemplatePicker';
import { feat } from '../features';
import { uid, placePath } from '../util';
import { Note, Photo } from '../types';

const SUGGEST = [
  'استورد المفتوحة فقط',
  'ترجم كل الملاحظات للعربي والإنجليزي',
  'ادمج ملاحظات نفس الموقع في ملاحظة وحدة فيها بنود',
  'استورد ملاحظات النظافة فقط',
  'رتب حسب الأولوية وحدد العالية',
];
const REPORTS = [
  'ملخص شامل بالأرقام حسب الموقع والحالة',
  'أهم 10 ملاحظات عاجلة مع التوصية',
  'تقرير لكل شركة بالملاحظات المطلوبة منها',
];

interface Draft { rowIdx: number[]; textAr: string; textEn: string; location: string; company: string; status: Note['status']; priority: Note['priority']; response: string; items: string[]; extra: Record<string, string> }

export default function ImportScreen({ navigation }: any) {
  const { data, update } = useStore();
  const book = useRef<OpenBook | null>(null);
  const [file, setFile] = useState<{ uri: string; name: string } | null>(null);
  const [sheet, setSheet] = useState<ParsedSheet | null>(null);
  const [map, setMap] = useState<Partial<Record<MapKey, string>>>({});
  const [editing, setEditing] = useState<MapKey | null>(null);
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [pick, setPick] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [withImages, setWithImages] = useState(true);
  const [cmd, setCmd] = useState('');
  const [aiDrafts, setAiDrafts] = useState<{ drafts: Draft[]; summary: string } | null>(null);
  const [report, setReport] = useState('');
  const [showMap, setShowMap] = useState(!feat(data.settings, 'aiImport'));
  const [tplId, setTplId] = useState<string | null>(null);

  const choose = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', '*/*'], copyToCacheDirectory: true });
    if (r.canceled) return;
    const a = r.assets[0];
    setAiDrafts(null); setReport('');
    try {
      book.current = await openBook(a.uri, a.name, setStep);
      setStep('قراءة الصفوف والصور…');
      const ps = await readSheet(book.current);
      setFile({ uri: a.uri, name: a.name }); setSheet(ps); setMap(guessMapping(ps.headers));
    } catch (e: any) { Alert.alert('تعذر قراءة الملف', e.message || String(e)); }
    setStep(null);
  };

  const changeSheet = async (sn: string) => {
    if (!book.current) return;
    setStep('قراءة الورقة…'); setAiDrafts(null);
    try { const ps = await readSheet(book.current, sn); setSheet(ps); setMap(guessMapping(ps.headers)); } catch (e: any) { Alert.alert('خطأ', e.message); }
    setStep(null);
  };

  const matchPlace = (txt: string): string | null => {
    if (!txt) return placeId;
    const t = txt.toLowerCase();
    const codeHit = data.places.find(p => p.code && t.includes(p.code.toLowerCase()));
    if (codeHit) return codeHit.id;
    const nameHit = data.places.filter(p => p.kind !== 'area' && p.kind !== 'site').find(p => t.includes(p.name.toLowerCase()) || (p.nameEn && t.includes(p.nameEn.toLowerCase())));
    return nameHit?.id || placeId;
  };
  const matchCompany = (txt: string): string | null => {
    if (!txt) return companyId;
    const t = txt.toLowerCase();
    return data.companies.find(c => t.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(t))?.id || companyId;
  };

  /** ينشئ الملاحظات ويحفظ صور الصفوف المرتبطة */
  const commit = async (drafts: Draft[]) => {
    if (!sheet) return;
    const zip = book.current?.zip;
    const photos: Photo[] = [];
    const photoIdsPer: string[][] = [];
    const total = withImages && zip ? drafts.reduce((a, d) => a + d.rowIdx.reduce((b, i) => b + (sheet.images[sheet.rowNums[i]] || []).length, 0), 0) : 0;
    let saved = 0;
    for (const dr of drafts) {
      const ids: string[] = [];
      if (withImages && zip) {
        for (const ri of dr.rowIdx) {
          for (const p of sheet.images[sheet.rowNums[ri]] || []) {
            saved++;
            if (saved % 3 === 1 || saved === total) setStep(`حفظ الصور ${saved} / ${total}`);
            const id = uid();
            const uri = await saveZipImage(zip, p, id);
            if (uri) { photos.push({ id, uri, takenAt: Date.now(), placeId: matchPlace(dr.location), by: 'import' }); ids.push(id); }
          }
        }
      }
      photoIdsPer.push(ids);
    }
    setStep('حفظ الملاحظات…');
    update(d => {
      let counter = d.counters.note;
      const notes: Note[] = drafts.map((dr, i) => {
        counter += 1;
        return {
          id: uid(), number: counter, placeId: matchPlace(dr.location), companyId: matchCompany(dr.company),
          textAr: dr.textAr, textEn: dr.textEn, textUr: '', category: '', priority: dr.priority, status: dr.status,
          response: dr.response, photoIds: photoIdsPer[i], createdAt: Date.now(), updatedAt: Date.now(),
          source: 'import', extra: dr.extra, items: dr.items.length ? dr.items.map(t => ({ id: uid(), text: t, done: false })) : undefined,
        };
      });
      return { ...d, counters: { ...d.counters, note: counter }, photos: [...photos, ...d.photos], notes: [...notes, ...d.notes] };
    });
    setStep(null);
    Alert.alert('تم الاستيراد', `أضيفت ${drafts.length} ملاحظة${photos.length ? ` و ${photos.length} صورة` : ''}`, [{ text: 'تمام', onPress: () => navigation.goBack() }]);
  };

  const doImport = () => {
    if (!sheet || !map.text) return Alert.alert('حدد عمود نص الملاحظة');
    const mappedCols = new Set(Object.values(map));
    const drafts: Draft[] = [];
    sheet.rows.forEach((r, i) => {
      if (!(r[map.text!] || '').trim()) return;
      const extra: Record<string, string> = {};
      for (const h of sheet.headers) if (!mappedCols.has(h) && r[h]) extra[h] = r[h];
      if (map.number && r[map.number]) extra['الرقم في الملف'] = r[map.number];
      if (map.location && r[map.location]) extra['الموقع في الملف'] = r[map.location];
      drafts.push({
        rowIdx: [i], textAr: r[map.text!] || '', textEn: map.textEn ? r[map.textEn] || '' : '',
        location: map.location ? r[map.location] : '', company: map.company ? r[map.company] : '',
        status: map.status ? parseStatus(r[map.status]) : 'open', priority: 'medium', response: map.response ? r[map.response] || '' : '', items: [], extra,
      });
    });
    commit(drafts);
  };

  const runCommand = async () => {
    if (!sheet || !file) return;
    setStep('الذكاء الاصطناعي يحلل الملف وينفذ أمرك…'); setReport('');
    try {
      const placeNames = data.places.filter(p => p.kind !== 'area' && p.kind !== 'site').map(p => p.code ? `${p.name} (${p.code})` : p.name);
      const res = await importWithCommand(data.settings.apiKey, file.name, sheetToCsv(sheet), cmd, placeNames, data.companies.map(c => c.name));
      const drafts: Draft[] = res.notes.map((n: CommandNote) => ({
        rowIdx: n.rows.filter(i => i >= 0 && i < sheet.rows.length), textAr: n.textAr, textEn: n.textEn, location: n.location, company: n.company,
        status: n.status, priority: n.priority, response: n.response, items: n.items || [],
        extra: n.rows.length ? { 'صفوف الملف': n.rows.map(i => String((sheet.rowNums[i] ?? i) + 1)).join('، ') } : {} as Record<string, string>,
      }));
      setAiDrafts({ drafts, summary: res.summary });
    } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setStep(null);
  };

  const runReport = async () => {
    if (!sheet || !file) return;
    setStep('الذكاء الاصطناعي يكتب التقرير…'); setAiDrafts(null);
    try { setReport(await sheetReport(data.settings.apiKey, file.name, sheetToCsv(sheet), cmd)); } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setStep(null);
  };

  const reportPdf = async () => {
    try {
      const uri = await exportTextReport(data, `تقرير: ${file?.name || ''}`, report, undefined, tplId);
      await shareFile(uri, 'application/pdf', 'التقرير');
    } catch (e: any) { Alert.alert('خطأ', e.message); }
  };

  const busy = !!step;
  const thumbsFor = (i: number) => (sheet?.images[sheet.rowNums[i]] || []).length;

  return (
    <View style={s.screen}>
      <KScroll contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
        <Muted>استورد ملف سناق لست (Excel أو CSV) مع صوره، أو أعطِ الذكاء الاصطناعي أمر ينفذه على الملف قبل الاستيراد أو يسوي منه تقرير.</Muted>
        <Btn title={file ? `تغيير الملف (${file.name})` : 'اختيار ملف Excel'} icon="📂" onPress={choose} disabled={busy} style={{ marginVertical: 10 }} />
        {sheet && (
          <>
            <Card>
              <Text style={{ fontWeight: '700' }}>{sheet.rows.length} صف  •  {sheet.headers.length} عمود  •  {sheet.imageCount} صورة</Text>
              {sheet.imageCount > 0 && <Row style={{ marginTop: 6 }}><Chip label={withImages ? '✓ استيراد الصور مع الملاحظات' : 'بدون صور'} active={withImages} onPress={() => setWithImages(!withImages)} /></Row>}
              {sheet.imageCount === 0 && <Muted>ما لقيت صور داخل هذي الورقة.</Muted>}
            </Card>
            {sheet.sheetNames.length > 1 && (<><H>الورقة</H><Row style={{ marginBottom: 10 }}>{sheet.sheetNames.map(n => <Chip key={n} label={n} active={sheet.sheet === n} onPress={() => changeSheet(n)} />)}</Row></>)}

            {feat(data.settings, 'aiImport') && <Card style={{ borderColor: C.primary }}>
              <H>🤖 أمرك للذكاء الاصطناعي</H>
              <Field value={cmd} onChangeText={setCmd} multiline placeholder="مثال: استورد ملاحظات زون 3 المفتوحة فقط وترجمها للإنجليزي" />
              <Muted>للاستيراد:</Muted>
              <Row style={{ marginVertical: 6 }}>{SUGGEST.map(t => <Chip key={t} label={t} onPress={() => setCmd(t)} />)}</Row>
              <Muted>للتقارير:</Muted>
              <Row style={{ marginVertical: 6 }}>{REPORTS.map(t => <Chip key={t} label={t} onPress={() => setCmd(t)} />)}</Row>
              <Row>
                <Btn title="نفّذ الأمر وجهّز الاستيراد" icon="⚡" disabled={busy || !data.settings.apiKey} onPress={runCommand} style={{ flex: 1 }} />
                <Btn kind="light" title="اعمل تقرير" icon="📊" disabled={busy || !data.settings.apiKey} onPress={runReport} style={{ flex: 1 }} />
              </Row>
              {!data.settings.apiKey && <Muted style={{ marginTop: 6 }}>يحتاج مفتاح Claude API من الإعدادات.</Muted>}
            </Card>}

            {aiDrafts && (
              <Card style={{ backgroundColor: '#f3f9f1' }}>
                <H>نتيجة الأمر: {aiDrafts.drafts.length} ملاحظة</H>
                {aiDrafts.summary ? <Text style={{ marginBottom: 6 }}>{aiDrafts.summary}</Text> : null}
                {aiDrafts.drafts.slice(0, 8).map((d, i) => (
                  <View key={i} style={{ borderTopWidth: 1, borderColor: C.border, paddingVertical: 6 }}>
                    <Text numberOfLines={3}>{i + 1}. {d.textAr}</Text>
                    {d.items.length > 0 && <Muted>📋 {d.items.length} بند</Muted>}
                    <Muted>{d.location} {d.rowIdx.reduce((a, r) => a + thumbsFor(r), 0) ? `📷${d.rowIdx.reduce((a, r) => a + thumbsFor(r), 0)}` : ''}</Muted>
                  </View>
                ))}
                {aiDrafts.drafts.length > 8 && <Muted>… و {aiDrafts.drafts.length - 8} غيرها</Muted>}
                <Row style={{ marginTop: 8 }}>
                  <Btn kind="ok" title={`استيراد ${aiDrafts.drafts.length}`} disabled={busy || !aiDrafts.drafts.length} onPress={() => commit(aiDrafts.drafts)} style={{ flex: 1 }} />
                  <Btn kind="ghost" title="إلغاء" onPress={() => setAiDrafts(null)} />
                </Row>
              </Card>
            )}

            {report ? (
              <Card>
                <H>📊 التقرير</H>
                <Text selectable style={{ lineHeight: 22 }}>{report}</Text>
                <TemplatePicker kind="ai" value={tplId} onChange={setTplId} />
                <Row style={{ marginTop: 8 }}>
                  <Btn title="PDF ومشاركة" icon="📑" onPress={reportPdf} style={{ flex: 1 }} />
                  <Btn kind="ghost" title="إغلاق" onPress={() => setReport('')} />
                </Row>
              </Card>
            ) : null}

            <Card onPress={() => setShowMap(!showMap)}>
              <Text style={{ fontWeight: '700' }}>{showMap ? '▾' : '▸'} استيراد مباشر بدون ذكاء اصطناعي (ربط الأعمدة)</Text>
            </Card>
            {showMap && (
              <>
                {(Object.keys(MAP_LABELS) as MapKey[]).map(k => (
                  <Card key={k} onPress={() => setEditing(editing === k ? null : k)}>
                    <Text>{MAP_LABELS[k]}{k === 'text' ? ' *' : ''}: <Text style={{ fontWeight: '700' }}>{map[k] || '—'}</Text></Text>
                    {editing === k && (
                      <Row style={{ marginTop: 8 }}>
                        <Chip label="بدون" onPress={() => { setMap(m => ({ ...m, [k]: undefined })); setEditing(null); }} />
                        {sheet.headers.map(h => <Chip key={h} label={h} active={map[k] === h} onPress={() => { setMap(m => ({ ...m, [k]: h })); setEditing(null); }} />)}
                      </Row>
                    )}
                  </Card>
                ))}
                <H>الافتراضي إذا ما تعرّف على الموقع / الشركة</H>
                <Card onPress={() => setPick(true)}><Text>📍 {placePath(data.places, placeId) || 'بدون موقع'}</Text></Card>
                <Row style={{ marginBottom: 10 }}>{data.companies.map(c => <Chip key={c.id} label={c.name} active={companyId === c.id} onPress={() => setCompanyId(companyId === c.id ? null : c.id)} />)}</Row>
                <H>معاينة</H>
                {sheet.rows.slice(0, 3).map((r, i) => (
                  <Card key={i}><Text numberOfLines={3}>{map.text ? r[map.text] : JSON.stringify(r)}</Text><Muted>{map.location ? r[map.location] : ''} {thumbsFor(i) ? `📷${thumbsFor(i)}` : ''}</Muted></Card>
                ))}
                <Btn title={`استيراد ${sheet.rows.length} ملاحظة`} kind="ok" disabled={busy} onPress={doImport} />
              </>
            )}
          </>
        )}
        <PlacePicker visible={pick} onClose={() => setPick(false)} allowNone onPick={setPlaceId} />
      </KScroll>
      {busy && (
        <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center' } as any}>
          <View style={{ backgroundColor: '#fff', padding: 22, borderRadius: 14, alignItems: 'center', minWidth: 220 }}>
            <ActivityIndicator size="large" color={C.primary} />
            <Text style={{ marginTop: 10, fontSize: 15 }}>{step}</Text>
          </View>
        </View>
      )}
    </View>
  );
}
