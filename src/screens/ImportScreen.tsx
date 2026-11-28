import React, { useState } from 'react';
import { View, Text, ScrollView, Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useStore } from '../store';
import { Btn, Row, Chip, H, s, Muted, Card } from '../ui';
import { PlacePicker } from '../PlacePicker';
import { readExcel, guessMapping, MAP_LABELS, MapKey, ParsedSheet, parseStatus } from '../importer';
import { uid, placePath } from '../util';
import { Note } from '../types';

export default function ImportScreen({ navigation }: any) {
  const { data, update } = useStore();
  const [file, setFile] = useState<{ uri: string; name: string } | null>(null);
  const [sheet, setSheet] = useState<ParsedSheet | null>(null);
  const [map, setMap] = useState<Partial<Record<MapKey, string>>>({});
  const [editing, setEditing] = useState<MapKey | null>(null);
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [pick, setPick] = useState(false);

  const choose = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', '*/*'], copyToCacheDirectory: true });
    if (r.canceled) return;
    const a = r.assets[0];
    try {
      const ps = await readExcel(a.uri);
      setFile({ uri: a.uri, name: a.name }); setSheet(ps); setMap(guessMapping(ps.headers));
    } catch (e: any) { Alert.alert('تعذر قراءة الملف', e.message || String(e)); }
  };

  const changeSheet = async (sn: string) => {
    if (!file) return;
    const ps = await readExcel(file.uri, sn); setSheet(ps); setMap(guessMapping(ps.headers));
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

  const doImport = () => {
    if (!sheet || !map.text) return Alert.alert('حدد عمود نص الملاحظة');
    const mappedCols = new Set(Object.values(map));
    update(d => {
      let counter = d.counters.note;
      const notes: Note[] = sheet.rows.filter(r => (r[map.text!] || '').trim()).map(r => {
        counter += 1;
        const extra: Record<string, string> = {};
        for (const h of sheet.headers) if (!mappedCols.has(h) && r[h]) extra[h] = r[h];
        if (map.number && r[map.number]) extra['الرقم في الملف'] = r[map.number];
        if (map.location && r[map.location]) extra['الموقع في الملف'] = r[map.location];
        return {
          id: uid(), number: counter,
          placeId: matchPlace(map.location ? r[map.location] : ''),
          companyId: matchCompany(map.company ? r[map.company] : ''),
          textAr: r[map.text!] || '', textEn: map.textEn ? r[map.textEn] || '' : '', textUr: '',
          category: '', priority: 'medium', status: map.status ? parseStatus(r[map.status]) : 'open',
          response: map.response ? r[map.response] || '' : '', photoIds: [], createdAt: Date.now(), updatedAt: Date.now(),
          source: 'import', extra,
        };
      });
      Alert.alert('تم الاستيراد', `أضيفت ${notes.length} ملاحظة`);
      return { ...d, counters: { ...d.counters, note: counter }, notes: [...notes, ...d.notes] };
    });
    navigation.goBack();
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Muted>استورد ملف سناق لست (Excel أو CSV) وبعدها تقدر تعدل الملاحظات وتضيف صور وترسلها.</Muted>
      <Btn title={file ? `تغيير الملف (${file.name})` : 'اختيار ملف Excel'} icon="📂" onPress={choose} style={{ marginVertical: 10 }} />
      {sheet && (
        <>
          {sheet.sheetNames.length > 1 && (<><H>الورقة</H><Row style={{ marginBottom: 10 }}>{sheet.sheetNames.map(n => <Chip key={n} label={n} active={sheet.sheet === n} onPress={() => changeSheet(n)} />)}</Row></>)}
          <H>ربط الأعمدة ({sheet.rows.length} صف)</H>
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
            <Card key={i}><Text numberOfLines={3}>{map.text ? r[map.text] : JSON.stringify(r)}</Text><Muted>{map.location ? r[map.location] : ''}</Muted></Card>
          ))}
          <Btn title={`استيراد ${sheet.rows.length} ملاحظة`} kind="ok" onPress={doImport} />
        </>
      )}
      <PlacePicker visible={pick} onClose={() => setPick(false)} allowNone onPick={setPlaceId} />
    </ScrollView>
  );
}
