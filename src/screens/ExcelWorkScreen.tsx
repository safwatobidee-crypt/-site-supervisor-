import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, FlatList, Image, ScrollView, Alert, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useStore } from '../store';
import { Btn, Row, Chip, Field, H, s, Muted, Card, C, Sheet } from '../ui';
import { openBook, readSheet, OpenBook, ParsedSheet, MAP_LABELS, MapKey } from '../importer';
import { versionCommand, compareTables, sheetReport } from '../ai';
import { SheetVersion } from '../types';
import { baseVersion, tableText, applyPlan, filterVersion, pickColumns, rowImagePaths, thumb, exportVersionXlsx, exportVersionPdf, guessCols, versionToNotes, versionToWorkOrder, defaultName } from '../workbook';
import { exportTextReport, shareFile } from '../exporter';
import { TemplatePicker } from '../TemplatePicker';
import { feat } from '../features';
import { fmtDateTime } from '../util';

const books: Record<string, OpenBook> = {}; // كاش: الملف ما ينقرأ مرتين
type Panel = null | 'cmd' | 'filter' | 'cols' | 'compare' | 'analyze' | 'export' | 'convert' | 'ver' | 'row';
const CMD_SUGGEST = ['المفتوحة فقط', 'رتب حسب الموقع ثم الأولوية', 'ترجم الوصف للعربي في عمود جديد', 'صنّف كل ملاحظة (نظافة/صيانة/سلامة) في عمود جديد', 'ادمج الملاحظات المكررة', 'ملاحظات زون 3 فقط'];

export default function ExcelWorkScreen({ route, navigation }: any) {
  const { data, update } = useStore();
  const doc = data.docs.find(x => x.id === route.params?.docId);
  const [ps, setPs] = useState<ParsedSheet | null>(null);
  const book = useRef<OpenBook | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [verId, setVerId] = useState('base');
  const [panel, setPanel] = useState<Panel>(null);
  const [cmd, setCmd] = useState('');
  const [q, setQ] = useState('');
  const [qCol, setQCol] = useState<string | null>(null);
  const [keepCols, setKeepCols] = useState<string[]>([]);
  const [report, setReport] = useState<{ title: string; text: string } | null>(null);
  const [cmpWith, setCmpWith] = useState<string | null>(null);
  const [fmt, setFmt] = useState<'xlsx' | 'pdf'>('xlsx');
  const [withImgs, setWithImgs] = useState(true);
  const [pdfCols, setPdfCols] = useState<string[]>([]);
  const [tplId, setTplId] = useState<string | null>(null);
  const [expName, setExpName] = useState('');
  const [conv, setConv] = useState<'notes' | 'wo'>('notes');
  const [map, setMap] = useState<Partial<Record<MapKey, string>>>({});
  const [woType, setWoType] = useState<'cleaning' | 'maintenance' | 'other'>('cleaning');
  const [rowIdx, setRowIdx] = useState<number | null>(null);
  const [rowThumbs, setRowThumbs] = useState<string[]>([]);
  const [rename, setRename] = useState('');

  const load = async (sheet?: string) => {
    if (!doc) return;
    try {
      setStep('فتح الملف…');
      if (!books[doc.id]) books[doc.id] = await openBook(doc.uri, doc.name, setStep);
      book.current = books[doc.id];
      setStep('قراءة الصفوف والصور…');
      setPs(await readSheet(book.current, sheet));
      setVerId('base');
    } catch (e: any) { Alert.alert('تعذر فتح الملف', e.message || String(e)); }
    setStep(null);
  };
  useEffect(() => { navigation.setOptions({ title: doc?.name || 'مساحة Excel' }); load(); }, []);

  const versions = useMemo(() => (data.versions || []).filter(v => v.docId === doc?.id && v.sheet === ps?.sheet).sort((a, b) => a.createdAt - b.createdAt), [data.versions, doc?.id, ps?.sheet]);
  const base = useMemo(() => (doc && ps ? baseVersion(doc, ps) : null), [doc, ps]);
  const v: SheetVersion | null = verId === 'base' ? base : versions.find(x => x.id === verId) || base;
  const imgCount = (src: number[]) => (ps ? rowImagePaths(ps, src).length : 0);
  const textCol = useMemo(() => (v ? guessCols(v).text : undefined), [v?.id]);

  const saveVersion = (nv: SheetVersion) => {
    update(d => ({ ...d, versions: [...(d.versions || []), nv] }));
    setVerId(nv.id); setPanel(null);
  };
  const ai = () => {
    if (!data.settings.apiKey) { Alert.alert('يحتاج مفتاح Claude API من الإعدادات'); return false; }
    return true;
  };

  const runCmd = async () => {
    if (!v || !cmd.trim() || !ai()) return;
    const t = tableText(v);
    setStep('الذكاء الاصطناعي ينفذ الأمر…');
    try { saveVersion(applyPlan(v, await versionCommand(data.settings.apiKey, t.text, v.columns, cmd), cmd)); if (t.truncated) Alert.alert('تنبيه', 'الجدول كبير وانرسل جزء منه فقط. فلتره أو قلل الأعمدة وجرب مرة ثانية للنتيجة الكاملة.'); }
    catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setStep(null);
  };
  const runAnalyze = async () => {
    if (!v || !ai()) return;
    setStep('تحليل…'); setPanel(null);
    try { setReport({ title: `تحليل: ${v.name}`, text: await sheetReport(data.settings.apiKey, doc!.name, tableText(v).text, cmd, 'low') }); } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setStep(null);
  };
  const runCompare = async () => {
    if (!v || !cmpWith || !ai()) return;
    const other = cmpWith === 'base' ? base! : versions.find(x => x.id === cmpWith);
    if (!other) return;
    setStep('مقارنة…'); setPanel(null);
    try { setReport({ title: `مقارنة: ${v.name} ↔ ${other.name}`, text: await compareTables(data.settings.apiKey, v.name, tableText(v, 60000).text, other.name, tableText(other, 60000).text, cmd) }); } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setStep(null);
  };
  const runExport = async () => {
    if (!v) return;
    const name = expName.trim() || defaultName(v, doc!.name);
    setPanel(null); setStep('تجهيز…');
    try {
      const uri = fmt === 'xlsx'
        ? await exportVersionXlsx(v, book.current, ps, name, withImgs, setStep)
        : await exportVersionPdf(data, v, withImgs ? book.current : null, ps, name, tplId, pdfCols.length ? pdfCols : v.columns.slice(0, 5), setStep);
      setStep(null);
      await shareFile(uri, fmt === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf', name);
    } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setStep(null);
  };
  const runConvert = async () => {
    if (!v) return;
    if (!map.text) return Alert.alert('حدد عمود النص');
    setPanel(null); setStep('تحويل…');
    try {
      if (conv === 'notes') {
        const r = await versionToNotes(data, v, book.current, ps, map, setStep);
        update(d => ({ ...d, counters: { ...d.counters, note: d.counters.note + r.notes.length }, photos: [...r.photos, ...d.photos], notes: [...r.notes, ...d.notes] }));
        Alert.alert('تم', `أضيفت ${r.notes.length} ملاحظة و ${r.photos.length} صورة`, [{ text: 'عرض الملاحظات', onPress: () => navigation.navigate('Tabs', { screen: 'الملاحظات' }) }, { text: 'تمام' }]);
      } else {
        const r = await versionToWorkOrder(data, v, book.current, ps, map.text, map.location || null, woType, setStep);
        update(d => ({ ...d, counters: { ...d.counters, workOrder: Math.max(d.counters.workOrder, r.wo.number) }, photos: [...r.photos, ...d.photos], workOrders: [r.wo, ...d.workOrders] }));
        navigation.navigate('WorkOrderEdit', { id: r.wo.id });
      }
    } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setStep(null);
  };
  const openRow = async (i: number) => {
    setRowIdx(i); setRowThumbs([]); setPanel('row');
    if (!v || !ps || !book.current) return;
    const out: string[] = [];
    for (const p of rowImagePaths(ps, v.rows[i].src)) { const t = await thumb(book.current, p, 700); if (t) { out.push(t.uri); setRowThumbs([...out]); } }
  };

  if (!doc) return <View style={s.screen}><Muted style={{ margin: 20 }}>الملف مو موجود</Muted></View>;
  const open = (p: Panel) => {
    if (!v) return;
    if (p === 'cols') setKeepCols(v.columns);
    if (p === 'export') { setExpName(defaultName(v, doc.name)); setPdfCols(v.columns.slice(0, 5)); }
    if (p === 'convert') setMap(guessCols(v));
    if (p === 'ver') setRename(v.name);
    setPanel(p);
  };

  return (
    <View style={s.screen}>
      {ps && v && (
        <View style={{ padding: 8, gap: 6, borderBottomWidth: 1, borderColor: C.border }}>
          {ps.sheetNames.length > 1 && <ScrollView horizontal><Row style={{ flexWrap: 'nowrap' }}>{ps.sheetNames.map(n => <Chip key={n} label={'📄 ' + n} active={ps.sheet === n} onPress={() => load(n)} />)}</Row></ScrollView>}
          <ScrollView horizontal><Row style={{ flexWrap: 'nowrap' }}>
            <Chip label={`الأصل (${base!.rows.length})`} active={verId === 'base'} onPress={() => setVerId('base')} />
            {versions.map(x => <Chip key={x.id} label={`${x.name} (${x.rows.length})`} active={verId === x.id} color="#1c7ed6" onPress={() => setVerId(x.id)} />)}
          </Row></ScrollView>
          <Muted>{v.rows.length} صف • {v.columns.length} عمود • 📷 {v.rows.reduce((a, r) => a + imgCount(r.src), 0)}{v.command ? ` • الأمر: ${v.command}` : ''}</Muted>
          {v.summary ? <Muted>{v.summary}</Muted> : null}
          <ScrollView horizontal><Row style={{ flexWrap: 'nowrap' }}>
            {feat(data.settings, 'aiImport') && <Btn small title="🤖 أمر" onPress={() => open('cmd')} />}
            <Btn small kind="light" title="🔎 فلترة" onPress={() => open('filter')} />
            <Btn small kind="light" title="🧩 الأعمدة" onPress={() => open('cols')} />
            {feat(data.settings, 'aiImport') && <Btn small kind="light" title="📊 تحليل" onPress={() => open('analyze')} />}
            {feat(data.settings, 'aiImport') && <Btn small kind="light" title="⚖️ مقارنة" onPress={() => open('compare')} />}
            <Btn small kind="ok" title="📤 تصدير" onPress={() => open('export')} />
            <Btn small kind="ok" title="➡️ تحويل" onPress={() => open('convert')} />
            {verId !== 'base' && <Btn small kind="ghost" title="⚙️ النسخة" onPress={() => open('ver')} />}
          </Row></ScrollView>
        </View>
      )}

      {report && (
        <Card style={{ margin: 8, maxHeight: 280 }}>
          <Row style={{ justifyContent: 'space-between' }}><H>{report.title}</H><Chip label="✕" onPress={() => setReport(null)} /></Row>
          <ScrollView nestedScrollEnabled><Text selectable style={{ lineHeight: 21 }}>{report.text}</Text></ScrollView>
          <Btn small title="PDF ومشاركة" icon="📑" style={{ marginTop: 6 }} onPress={async () => { try { await shareFile(await exportTextReport(data, report.title, report.text), 'application/pdf', report.title); } catch (e: any) { Alert.alert('خطأ', e.message); } }} />
        </Card>
      )}

      {v && (
        <FlatList data={v.rows} keyExtractor={(_, i) => String(i)} initialNumToRender={20} windowSize={7} contentContainerStyle={{ padding: 8 }}
          renderItem={({ item, index }) => {
            const ti = textCol ? v.columns.indexOf(textCol) : 0;
            const others = v.columns.map((c, j) => ({ c, j })).filter(x => x.j !== ti && item.cells[x.j]).slice(0, 3);
            const n = imgCount(item.src);
            return (
              <TouchableOpacity onPress={() => openRow(index)}>
                <Card>
                  <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                    <Text style={{ fontWeight: '700', color: C.primary }}>{index + 1}</Text>
                    <Text numberOfLines={2} style={{ flex: 1, marginHorizontal: 6 }}>{item.cells[ti] || '—'}</Text>
                    {n > 0 && <Text>📷{n}</Text>}
                  </Row>
                  {others.length > 0 && <Text numberOfLines={1} style={{ color: C.muted, fontSize: 12 }}>{others.map(x => `${x.c}: ${item.cells[x.j]}`).join('  •  ')}</Text>}
                </Card>
              </TouchableOpacity>
            );
          }} />
      )}

      <Sheet visible={panel === 'cmd'} onClose={() => setPanel(null)} title="أمر على هذي النسخة">
        <Field value={cmd} onChangeText={setCmd} multiline placeholder="مثال: الملاحظات المفتوحة في زون 3 مرتبة حسب الأولوية" />
        <Row style={{ marginBottom: 8 }}>{CMD_SUGGEST.map(t => <Chip key={t} label={t} onPress={() => setCmd(t)} />)}</Row>
        <Muted style={{ marginBottom: 8 }}>النتيجة تنحفظ كنسخة جديدة والأصل ما يتغير. الصور تبقى مع صفوفها.</Muted>
        <Btn title="نفّذ" icon="⚡" disabled={!cmd.trim()} onPress={runCmd} />
      </Sheet>

      <Sheet visible={panel === 'filter'} onClose={() => setPanel(null)} title="فلترة بدون ذكاء اصطناعي (فورية)">
        <Field value={q} onChangeText={setQ} placeholder="كلمة البحث (مثل: Zone 3 أو Open)" />
        <Text style={{ marginBottom: 4 }}>في عمود:</Text>
        <Row style={{ marginBottom: 8 }}><Chip label="كل الأعمدة" active={!qCol} onPress={() => setQCol(null)} />{v?.columns.map(c => <Chip key={c} label={c} active={qCol === c} onPress={() => setQCol(c)} />)}</Row>
        <Btn title={v && q.trim() ? `حفظ كنسخة (${filterVersion(v, q, qCol).rows.length} صف)` : 'اكتب كلمة'} disabled={!q.trim()} onPress={() => v && saveVersion(filterVersion(v, q, qCol))} />
      </Sheet>

      <Sheet visible={panel === 'cols'} onClose={() => setPanel(null)} title="اختيار الأعمدة">
        <Row style={{ marginBottom: 8 }}>{v?.columns.map(c => <Chip key={c} label={c} active={keepCols.includes(c)} onPress={() => setKeepCols(k => (k.includes(c) ? k.filter(x => x !== c) : [...k, c]))} />)}</Row>
        <Muted style={{ marginBottom: 8 }}>أعمدة أقل = تحليل أسرع وأرخص وما يوصل حد المفتاح.</Muted>
        <Btn title={`حفظ كنسخة (${keepCols.length} عمود)`} disabled={!keepCols.length} onPress={() => v && saveVersion(pickColumns(v, v.columns.filter(c => keepCols.includes(c))))} />
      </Sheet>

      <Sheet visible={panel === 'analyze'} onClose={() => setPanel(null)} title="تحليل النسخة">
        <Field value={cmd} onChangeText={setCmd} multiline placeholder="سؤالك (أو اتركه فاضي لتقرير شامل)" />
        <Btn title="حلّل" icon="📊" onPress={runAnalyze} />
      </Sheet>

      <Sheet visible={panel === 'compare'} onClose={() => setPanel(null)} title={`مقارنة "${v?.name}" مع:`}>
        <Row style={{ marginBottom: 8 }}>
          {verId !== 'base' && <Chip label="الأصل" active={cmpWith === 'base'} onPress={() => setCmpWith('base')} />}
          {versions.filter(x => x.id !== verId).map(x => <Chip key={x.id} label={x.name} active={cmpWith === x.id} onPress={() => setCmpWith(x.id)} />)}
        </Row>
        <Muted style={{ marginBottom: 6 }}>لمقارنة ملفين مختلفين: افتح الملف الثاني بنفس الطريقة، أو ارفعهم في نفس الملف كورقتين.</Muted>
        <Field value={cmd} onChangeText={setCmd} multiline placeholder="وش تبي تعرف؟ (اختياري)" />
        <Btn title="قارن" icon="⚖️" disabled={!cmpWith} onPress={runCompare} />
      </Sheet>

      <Sheet visible={panel === 'export'} onClose={() => setPanel(null)} title={`تصدير "${v?.name}"`}>
        <Row style={{ marginBottom: 8 }}><Chip label="Excel" active={fmt === 'xlsx'} onPress={() => setFmt('xlsx')} /><Chip label="PDF" active={fmt === 'pdf'} onPress={() => setFmt('pdf')} /></Row>
        {ps && ps.imageCount > 0 && <Row style={{ marginBottom: 8 }}><Chip label={withImgs ? '✓ مع الصور داخل الملف' : 'بدون صور'} active={withImgs} onPress={() => setWithImgs(!withImgs)} /></Row>}
        {fmt === 'pdf' && v && (
          <>
            <Text style={{ marginBottom: 4 }}>أعمدة الجدول في PDF:</Text>
            <Row style={{ marginBottom: 8 }}>{v.columns.map(c => <Chip key={c} label={c} active={pdfCols.includes(c)} onPress={() => setPdfCols(k => (k.includes(c) ? k.filter(x => x !== c) : [...k, c]))} />)}</Row>
            <TemplatePicker kind="notes" value={tplId} onChange={setTplId} onNavigate={() => setPanel(null)} />
          </>
        )}
        <Field label="اسم الملف" value={expName} onChangeText={setExpName} />
        <Btn kind="ok" title="تصدير ومشاركة" icon="📤" onPress={runExport} />
      </Sheet>

      <Sheet visible={panel === 'convert'} onClose={() => setPanel(null)} title={`تحويل "${v?.name}" (${v?.rows.length} صف)`}>
        <Row style={{ marginBottom: 8 }}><Chip label="إلى ملاحظات" active={conv === 'notes'} onPress={() => setConv('notes')} /><Chip label="إلى أمر عمل" active={conv === 'wo'} onPress={() => setConv('wo')} /></Row>
        {(conv === 'notes' ? (['text', 'textEn', 'location', 'company', 'status', 'response'] as MapKey[]) : (['text', 'location'] as MapKey[])).map(k => (
          <View key={k} style={{ marginBottom: 6 }}>
            <Text>{conv === 'wo' && k === 'text' ? 'نص المهمة' : MAP_LABELS[k]}{k === 'text' ? ' *' : ''}</Text>
            <ScrollView horizontal><Row style={{ flexWrap: 'nowrap' }}>
              {k !== 'text' && <Chip label="بدون" active={!map[k]} onPress={() => setMap(m => ({ ...m, [k]: undefined }))} />}
              {v?.columns.map(c => <Chip key={c} label={c} active={map[k] === c} onPress={() => setMap(m => ({ ...m, [k]: c }))} />)}
            </Row></ScrollView>
          </View>
        ))}
        {conv === 'wo' && <Row style={{ marginBottom: 8 }}>{(['cleaning', 'maintenance', 'other'] as const).map(t => <Chip key={t} label={{ cleaning: 'نظافة', maintenance: 'صيانة', other: 'أخرى' }[t]} active={woType === t} onPress={() => setWoType(t)} />)}</Row>}
        <Muted style={{ marginBottom: 8 }}>{conv === 'notes' ? 'كل صف يصير ملاحظة مع صوره.' : 'كل صف يصير مهمة مع صوره، وتنفتح لك شاشة الأمر تكمل وترسله للمشرف.'}</Muted>
        <Btn kind="ok" title="تحويل" icon="➡️" onPress={runConvert} />
      </Sheet>

      <Sheet visible={panel === 'ver'} onClose={() => setPanel(null)} title="إدارة النسخة">
        <Field label="اسم النسخة" value={rename} onChangeText={setRename} />
        <Btn title="حفظ الاسم" onPress={() => { update(d => ({ ...d, versions: (d.versions || []).map(x => (x.id === verId ? { ...x, name: rename.trim() || x.name } : x)) })); setPanel(null); }} />
        <Row style={{ marginTop: 8 }}>
          <Btn kind="light" title="نسخ" onPress={() => v && saveVersion({ ...v, id: Math.random().toString(36).slice(2), name: v.name + ' (نسخة)', createdAt: Date.now(), parentId: v.id })} style={{ flex: 1 }} />
          <Btn kind="danger" title="حذف النسخة" style={{ flex: 1 }} onPress={() => Alert.alert('حذف النسخة؟', v?.name, [{ text: 'إلغاء' }, { text: 'حذف', style: 'destructive', onPress: () => { update(d => ({ ...d, versions: (d.versions || []).filter(x => x.id !== verId) })); setVerId('base'); setPanel(null); } }])} />
        </Row>
        {v && v.id !== 'base' && <Muted style={{ marginTop: 8 }}>انعملت {fmtDateTime(v.createdAt)}</Muted>}
      </Sheet>

      <Sheet visible={panel === 'row'} onClose={() => setPanel(null)} title={rowIdx != null ? `صف ${rowIdx + 1}` : ''}>
        {v && rowIdx != null && v.rows[rowIdx] && (
          <>
            {rowThumbs.length > 0 && <ScrollView horizontal style={{ marginBottom: 8 }}>{rowThumbs.map(u => <Image key={u} source={{ uri: u }} style={{ width: 200, height: 150, borderRadius: 8, marginEnd: 6 }} />)}</ScrollView>}
            {imgCount(v.rows[rowIdx].src) > rowThumbs.length && <ActivityIndicator color={C.primary} />}
            {v.columns.map((c, j) => v.rows[rowIdx].cells[j] ? <View key={c} style={{ marginBottom: 6 }}><Muted>{c}</Muted><Text selectable>{v.rows[rowIdx].cells[j]}</Text></View> : null)}
          </>
        )}
      </Sheet>

      {step && (
        <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center' } as any}>
          <View style={{ backgroundColor: '#fff', padding: 22, borderRadius: 14, alignItems: 'center', minWidth: 220 }}>
            <ActivityIndicator size="large" color={C.primary} />
            <Text style={{ marginTop: 10 }}>{step}</Text>
          </View>
        </View>
      )}
    </View>
  );
}
