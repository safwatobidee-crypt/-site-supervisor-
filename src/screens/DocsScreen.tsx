import React, { useState } from 'react';
import { View, Text, ScrollView, Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FS from 'expo-file-system/legacy';
import { useStore, DOC_DIR } from '../store';
import { Btn, Row, Field, H, s, Muted, Card, C, KScroll } from '../ui';
import { uid, fmtDateTime } from '../util';
import { analyzeDocs, extractNotes } from '../ai';
import { shareFile } from '../exporter';
import { Note } from '../types';

export default function DocsScreen({ navigation }: any) {
  const { data, update } = useStore();
  const [sel, setSel] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');

  const add = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
    if (r.canceled) return;
    const docs: any[] = [];
    for (const a of r.assets) {
      const id = uid();
      const safe = a.name.replace(/[^\w.\-؀-ۿ ]/g, '_');
      const dest = DOC_DIR + id + '_' + safe;
      await FS.copyAsync({ from: a.uri, to: dest });
      docs.push({ id, name: a.name, uri: dest, mime: a.mimeType || '', size: a.size, addedAt: Date.now() });
    }
    update(d => ({ ...d, docs: [...docs, ...d.docs] }));
    setSel(docs.map(d => d.id));
    if (docs.length === 1 && /\.(xlsx|xlsm|xls|csv)$/i.test(docs[0].name)) setTimeout(() => navigation.navigate('ExcelWork', { docId: docs[0].id }), 300);
  };

  const chosen = data.docs.filter(d => sel.includes(d.id));
  const run = async () => {
    if (!chosen.length) return Alert.alert('اختر ملف أو أكثر');
    setBusy('analyze'); setAnswer('');
    try {
      const a = await analyzeDocs(data.settings.apiKey, chosen, q);
      setAnswer(a);
      if (!q.trim()) update(d => ({ ...d, docs: d.docs.map(x => (sel.includes(x.id) ? { ...x, analysis: a } : x)) }));
    } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setBusy(null);
  };
  const extract = async () => {
    if (!chosen.length) return Alert.alert('اختر ملف أو أكثر');
    setBusy('extract');
    try {
      const items = await extractNotes(data.settings.apiKey, chosen);
      update(d => {
        let c = d.counters.note;
        const notes: Note[] = items.map(it => {
          c += 1;
          const t = (it.location || '').toLowerCase();
          const place = d.places.find(p => (p.code && t.includes(p.code.toLowerCase())) || (p.kind !== 'area' && p.kind !== 'site' && t.includes(p.name.toLowerCase())));
          const comp = d.companies.find(x => it.company && (it.company.toLowerCase().includes(x.name.toLowerCase()) || x.name.toLowerCase().includes(it.company.toLowerCase())));
          return { id: uid(), number: c, placeId: place?.id || null, companyId: comp?.id || null, textAr: it.textAr, textEn: it.textEn, textUr: '', category: '', priority: it.priority, status: it.status, response: '', photoIds: [], createdAt: Date.now(), updatedAt: Date.now(), source: 'ai', extra: { 'الموقع حسب الملف': it.location, 'الشركة حسب الملف': it.company } };
        });
        return { ...d, counters: { ...d.counters, note: c }, notes: [...notes, ...d.notes] };
      });
      Alert.alert('تم', `أضيفت ${items.length} ملاحظة إلى قائمة الملاحظات`, [{ text: 'عرض', onPress: () => navigation.navigate('Tabs', { screen: 'الملاحظات' }) }, { text: 'حسناً' }]);
    } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setBusy(null);
  };

  return (
    <KScroll style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Muted>ارفع ملفات PDF أو Excel أو Word أو صور (مخططات، تقارير، سناق لست…)، والذكاء الاصطناعي يقرأها ويحللها ويجاوب على أسئلتك أو يحولها لملاحظات.</Muted>
      <Muted style={{ marginTop: 4, color: C.primary }}>ملفات Excel تنفتح في "مساحة Excel": مع صورها، وتطلع منها نسخ، وتقارن، وتصدّر، وتحولها لملاحظات وأوامر عمل.</Muted>
      <Btn title="رفع ملفات" icon="📎" onPress={add} style={{ marginVertical: 10 }} />
      {data.docs.map(d => {
        const on = sel.includes(d.id);
        const isXls = /\.(xlsx|xlsm|xls|csv)$/i.test(d.name);
        return (
          <Card key={d.id} onPress={() => setSel(x => (on ? x.filter(i => i !== d.id) : [...x, d.id]))} style={on ? { borderColor: C.primary, borderWidth: 2 } : undefined}>
            <Text style={{ fontWeight: '600' }}>{on ? '☑ ' : '☐ '}{d.name}</Text>
            {isXls && <Btn small title="📊 فتح في مساحة Excel (صور، فلترة، نسخ، مقارنة، تحويل)" onPress={() => navigation.navigate('ExcelWork', { docId: d.id })} style={{ marginVertical: 6 }} />}
            <Muted>{fmtDateTime(d.addedAt)}{d.size ? ` • ${(d.size / 1024 / 1024).toFixed(1)} MB` : ''}{d.analysis ? ' • تم تحليله' : ''}</Muted>
            {on && (
              <Row style={{ marginTop: 6 }}>
                <Btn small kind="light" title="فتح / مشاركة" onPress={() => shareFile(d.uri, d.mime || '*/*', d.name)} />
                {d.analysis ? <Btn small kind="light" title="آخر تحليل" onPress={() => setAnswer(d.analysis!)} /> : null}
                <Btn small kind="danger" title="حذف" onPress={() => { FS.deleteAsync(d.uri, { idempotent: true }); update(x => ({ ...x, docs: x.docs.filter(y => y.id !== d.id) })); setSel(x => x.filter(i => i !== d.id)); }} />
              </Row>
            )}
          </Card>
        );
      })}
      {data.docs.length > 0 && (
        <>
          <H>{`اسأل عن الملفات المحددة (${chosen.length})`}</H>
          <Field value={q} onChangeText={setQ} multiline placeholder="مثال: وش الملاحظات المفتوحة في زون 3؟ أو اتركه فاضي للتلخيص" />
          <Row>
            <Btn title="تحليل" icon="🤖" loading={busy === 'analyze'} onPress={run} style={{ flex: 1 }} />
            <Btn title="تحويل لملاحظات" kind="ok" loading={busy === 'extract'} onPress={extract} style={{ flex: 1 }} />
          </Row>
        </>
      )}
      {answer ? <Card style={{ marginTop: 12 }}><Text selectable style={{ fontSize: 15, lineHeight: 24 }}>{answer}</Text></Card> : null}
    </KScroll>
  );
}
