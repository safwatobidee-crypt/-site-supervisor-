import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Image, Alert, TouchableOpacity, TextInput } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FS from 'expo-file-system/legacy';
import { useStore } from '../store';
import { Btn, Row, Chip, Field, H, s, Muted, Card, Badge, C, Sheet } from '../ui';
import { PlacePicker } from '../PlacePicker';
import { WorkOrder, WorkOrderStatus, WOTask, Photo } from '../types';
import { uid, placePath, companyForPlace, statusLabel, statusColor, woTypeLabel, taskStatusLabel, taskStatusColor, fmtDateTime } from '../util';
import { exportWorkOrder, shareFile, whatsappText, workOrderText, exportWOReport } from '../exporter';
import { buildTaskPage, newTask, parseTaskPage, mergeReply } from '../taskPage';
import { pickPhotos, saveToGallery } from '../photoService';

/** صف صور مع إمكانية الاستبعاد من التقرير (وضع التقرير) أو الحذف (ضغط مطول) */
function Photos({ ids, photos, exclude, onToggle, onRemove, size = 84 }: { ids: string[]; photos: Photo[]; exclude?: string[]; onToggle?: (id: string) => void; onRemove?: (id: string) => void; size?: number }) {
  const list = ids.map(id => photos.find(p => p.id === id)).filter(Boolean) as Photo[];
  if (!list.length) return null;
  return (
    <ScrollView horizontal style={{ marginVertical: 4 }}>
      {list.map(p => {
        const off = exclude?.includes(p.id);
        return (
          <TouchableOpacity key={p.id} onPress={() => onToggle?.(p.id)} onLongPress={() => onRemove && Alert.alert('إزالة الصورة؟', '', [{ text: 'إلغاء' }, { text: 'إزالة', style: 'destructive', onPress: () => onRemove(p.id) }])}>
            <Image source={{ uri: p.uri }} style={{ width: size, height: size, borderRadius: 6, marginEnd: 6, opacity: off ? 0.25 : 1 }} />
            {onToggle && <Text style={{ position: 'absolute', top: 2, start: 4, fontSize: 16 }}>{off ? '⬜' : '✅'}</Text>}
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

export default function WorkOrderEditScreen({ route, navigation }: any) {
  const { data, update } = useStore();
  const P = route.params || {};
  const existing = data.workOrders.find(w => w.id === P.id);
  const [w, setW] = useState<WorkOrder>(() => {
    if (existing) return { ...existing, tasks: existing.tasks || [] };
    // من ملاحظات محددة: كل ملاحظة (وكل بند داخلها) تصير مهمة
    const fromNotes: WOTask[] = [];
    for (const nid of (P.noteIds || []) as string[]) {
      const n = data.notes.find(x => x.id === nid);
      if (!n) continue;
      const base = n.textAr || n.textEn;
      if (n.items && n.items.length) n.items.forEach((it, i) => fromNotes.push(newTask(it.text, { noteId: n.id, placeId: n.placeId, photoIds: i === 0 ? n.photoIds : [] })));
      else fromNotes.push(newTask(base, { noteId: n.id, placeId: n.placeId, photoIds: n.photoIds }));
    }
    const firstNote = data.notes.find(x => x.id === (P.noteIds || [])[0]);
    return {
      id: uid(), number: 0, type: P.type || 'cleaning', companyId: P.companyId ?? firstNote?.companyId ?? null, assigneeName: '', assigneePhone: '',
      placeId: P.placeId ?? firstNote?.placeId ?? data.settings.currentPlaceId, description: fromNotes.length ? '' : (P.description || ''), dueDate: '', status: 'new',
      photoIds: fromNotes.length ? [] : (P.photoIds || []), noteIds: P.noteIds || [], createdAt: Date.now(), updatedAt: Date.now(),
      tasks: fromNotes.length ? fromNotes : (P.description ? [newTask(P.description, { photoIds: P.photoIds || [] })] : []),
    };
  });
  const [pick, setPick] = useState<null | 'wo' | string>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [newText, setNewText] = useState('');
  const [reportMode, setReportMode] = useState(false);
  const [sendSheet, setSendSheet] = useState(false);
  const set = (p: Partial<WorkOrder>) => setW(x => ({ ...x, ...p }));
  const setTask = (id: string, p: Partial<WOTask>) => setW(x => ({ ...x, tasks: (x.tasks || []).map(t => (t.id === id ? { ...t, ...p } : t)) }));
  const tasks = w.tasks || [];

  useEffect(() => {
    navigation.setOptions({ title: existing ? `أمر عمل #${existing.number}` : 'أمر عمل جديد' });
    if (!existing && !w.companyId) set({ companyId: companyForPlace(data, w.placeId) });
  }, []);
  // لو وصل رد جديد وأنا فاتح الشاشة نحدّث من المخزن
  const stored = data.workOrders.find(x => x.id === w.id);
  useEffect(() => { if (stored && stored.lastReplyAt && stored.lastReplyAt !== w.lastReplyAt) setW({ ...stored, tasks: stored.tasks || [] }); }, [stored?.lastReplyAt]);
  const comp = data.companies.find(c => c.id === w.companyId);
  useEffect(() => { if (comp && !w.assigneePhone) set({ assigneeName: w.assigneeName || comp.contactName, assigneePhone: comp.phone }); }, [w.companyId]);

  const save = (patch: Partial<WorkOrder> = {}): WorkOrder => {
    const isNew = !data.workOrders.some(x => x.id === w.id) && w.number === 0;
    const saved: WorkOrder = { ...w, ...patch, number: isNew ? data.counters.workOrder + 1 : w.number, updatedAt: Date.now() };
    update(d => {
      const exists = d.workOrders.some(x => x.id === saved.id);
      return {
        ...d,
        counters: exists ? d.counters : { ...d.counters, workOrder: Math.max(d.counters.workOrder, saved.number) },
        workOrders: exists ? d.workOrders.map(x => (x.id === saved.id ? saved : x)) : [saved, ...d.workOrders],
      };
    });
    setW(saved);
    return saved;
  };

  const addPhotos = async (camera: boolean, taskId: string, field: 'photoIds' | 'myPhotoIds') => {
    const t = tasks.find(x => x.id === taskId);
    const ph = await pickPhotos(camera, { placeId: t?.placeId ?? w.placeId, by: 'me' });
    if (!ph.length) return;
    update(d => ({ ...d, photos: [...ph, ...d.photos] }));
    setW(x => ({ ...x, tasks: (x.tasks || []).map(tt => (tt.id === taskId ? { ...tt, [field]: [...tt[field], ...ph.map(p => p.id)] } : tt)) }));
  };

  const addTask = () => {
    const lines = newText.split('\n').map(l => l.replace(/^\s*[-*•\d.)]+\s*/, '').trim()).filter(Boolean);
    if (!lines.length) return;
    set({ tasks: [...tasks, ...lines.map(l => newTask(l, { placeId: w.placeId }))] });
    setNewText('');
  };

  const markSent = (wo: WorkOrder) => {
    const sent: WorkOrder = { ...wo, status: wo.status === 'new' ? 'sent' : wo.status, sentAt: Date.now() };
    update(d => ({ ...d, workOrders: d.workOrders.map(x => (x.id === sent.id ? sent : x)) }));
    setW(sent);
  };

  const sendPage = async () => {
    if (!tasks.length) return Alert.alert('أضف مهمة وحدة على الأقل');
    const saved = save();
    setBusy('page');
    try {
      const uri = await buildTaskPage(data, saved);
      markSent(saved);
      await shareFile(uri, 'text/html', 'أرسل صفحة المهام (اختر واتساب ثم المشرف)');
    } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setBusy(null);
  };

  const sendIntro = async () => {
    const saved = save();
    const txt = `السلام عليكم ${saved.assigneeName || ''}\nأرسلت لك ملف أوامر العمل (${tasks.length} مهمة) - ${data.settings.projectName}.\n\nطريقة الاستخدام:\n1) افتح الملف بمتصفح Chrome\n2) لكل مهمة: اختر الحالة (جاري / تم / متعذر) واكتب وش اللي تم وأضف صور\n3) اضغط "حفظ وإرسال التحديث" وأرسل الملف لي هنا\n\nتقدر تحدّث نفس الملف أكثر من مرة.`;
    try { await whatsappText(saved.assigneePhone, txt); } catch (e: any) { Alert.alert('خطأ', e.message); }
  };

  const importReply = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['text/html', '*/*'], copyToCacheDirectory: true });
    if (r.canceled) return;
    setBusy('reply');
    try {
      const html = await FS.readAsStringAsync(r.assets[0].uri);
      const reply = parseTaskPage(html);
      if (reply.woId !== w.id) throw new Error(`هذا الرد لأمر عمل رقم ${reply.number} مو هذا الأمر. استورده من قائمة أوامر العمل.`);
      const current = save();
      const res = await mergeReply({ ...data, workOrders: data.workOrders.map(x => (x.id === current.id ? current : x)) }, reply);
      update(d => ({ ...d, photos: [...res.photos, ...d.photos], workOrders: d.workOrders.map(x => (x.id === res.wo.id ? res.wo : x)) }));
      setW(res.wo);
      Alert.alert('تم استيراد الرد', `تحدثت ${res.changed} مهمة، و${res.newPhotos} صورة جديدة من ${reply.supervisorName || 'المشرف'}`);
    } catch (e: any) { Alert.alert('تعذر قراءة الرد', e.message || String(e)); }
    setBusy(null);
  };

  const report = async (fmt: 'pdf' | 'xlsx') => {
    const saved = save();
    setBusy(fmt);
    try {
      const uri = await exportWOReport(data, saved, fmt);
      await shareFile(uri, fmt === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'تقرير الإنجاز');
    } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setBusy(null);
  };

  const saveSupPhotos = async () => {
    const uris = tasks.flatMap(t => t.supPhotoIds).map(id => data.photos.find(p => p.id === id)?.uri).filter(Boolean) as string[];
    if (!uris.length) return Alert.alert('ما فيه صور من المشرف');
    try { const n = await saveToGallery(uris); Alert.alert('تم', `انحفظت ${n} صورة في ألبوم "على خطاه"`); } catch (e: any) { Alert.alert('خطأ', e.message); }
  };

  const toggleEx = (t: WOTask, id: string) => {
    const ex = t.reportExclude || [];
    setTask(t.id, { reportExclude: ex.includes(id) ? ex.filter(x => x !== id) : [...ex, id] });
  };

  const done = tasks.filter(t => t.status === 'done').length;
  const hasReply = tasks.some(t => t.supUpdatedAt || t.supPhotoIds.length || t.supComment);

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <H>النوع</H>
      <Row style={{ marginBottom: 10 }}>{(['cleaning', 'maintenance', 'other'] as const).map(t => <Chip key={t} label={woTypeLabel[t]} active={w.type === t} onPress={() => set({ type: t })} />)}</Row>
      <Card onPress={() => setPick('wo')}><Muted>الموقع العام</Muted><Text>📍 {placePath(data.places, w.placeId) || 'اختر الموقع'}</Text></Card>
      <H>الجهة المنفذة</H>
      <Row style={{ marginBottom: 10 }}>{data.companies.map(c => <Chip key={c.id} label={`${c.name}${c.role ? ' (' + c.role + ')' : ''}`} active={w.companyId === c.id} onPress={() => set({ companyId: c.id, assigneeName: c.contactName, assigneePhone: c.phone })} />)}</Row>
      <Field label="اسم المسؤول (مشرف العمال / مدير الشركة)" value={w.assigneeName} onChangeText={t => set({ assigneeName: t })} />
      <Field label="جوال / واتساب" value={w.assigneePhone} onChangeText={t => set({ assigneePhone: t })} keyboardType="phone-pad" />
      <Field label="ملاحظة عامة (اختياري)" value={w.description} onChangeText={t => set({ description: t })} multiline />
      <Field label="موعد التنفيذ" value={w.dueDate} onChangeText={t => set({ dueDate: t })} placeholder="مثال: اليوم قبل الساعة 4 العصر" />

      <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
        <H>المهام ({tasks.length}){tasks.length ? `  •  منجز ${done}` : ''}</H>
        {tasks.length > 0 && <Chip label={reportMode ? '✓ اختيار التقرير' : '📑 اختيار محتوى التقرير'} active={reportMode} onPress={() => setReportMode(!reportMode)} />}
      </Row>
      {reportMode && <Muted style={{ marginBottom: 6 }}>اضغط على أي صورة لإدخالها أو استبعادها من التقرير، وتقدر تخفي أي تعليق.</Muted>}
      {w.lastReplyAt ? <Muted style={{ marginBottom: 6 }}>آخر رد من {w.supervisorName || 'المشرف'}: {fmtDateTime(w.lastReplyAt)}</Muted> : null}

      {tasks.map((t, i) => (
        <Card key={t.id} style={{ borderRightWidth: 4, borderRightColor: taskStatusColor[t.status] }}>
          <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <Text style={{ fontWeight: '700', color: C.primary }}>{i + 1}.</Text>
            <TextInput value={t.text} onChangeText={v => setTask(t.id, { text: v })} multiline style={{ flex: 1, fontSize: 15, color: C.text, textAlign: 'right', padding: 0 }} />
            <Badge label={taskStatusLabel[t.status]} color={taskStatusColor[t.status]} />
          </Row>
          {(t.placeId && t.placeId !== w.placeId) ? <Muted>📍 {placePath(data.places, t.placeId)}</Muted> : null}
          <Photos ids={t.photoIds} photos={data.photos} exclude={reportMode ? t.reportExclude || [] : undefined} onToggle={reportMode ? id => toggleEx(t, id) : undefined} onRemove={reportMode ? undefined : id => setTask(t.id, { photoIds: t.photoIds.filter(x => x !== id) })} />
          {!reportMode && (
            <Row style={{ marginTop: 4 }}>
              <Btn small kind="light" title="📷 صورة للمطلوب" onPress={() => addPhotos(true, t.id, 'photoIds')} />
              <Btn small kind="light" title="🖼" onPress={() => addPhotos(false, t.id, 'photoIds')} />
              <Btn small kind="light" title="📍" onPress={() => setPick(t.id)} />
              <Row>{(['pending', 'in_progress', 'done', 'blocked'] as const).map(st => <Chip key={st} label={taskStatusLabel[st]} color={taskStatusColor[st]} active={t.status === st} onPress={() => setTask(t.id, { status: st })} />)}</Row>
              <Btn small kind="ghost" title="حذف" textColor={C.danger} onPress={() => Alert.alert('حذف المهمة؟', t.text, [{ text: 'إلغاء' }, { text: 'حذف', style: 'destructive', onPress: () => set({ tasks: tasks.filter(x => x.id !== t.id) }) }])} />
            </Row>
          )}

          {(t.supComment || t.supPhotoIds.length > 0) && (
            <View style={{ backgroundColor: '#eef5ff', borderRadius: 8, padding: 8, marginTop: 8, opacity: reportMode && t.hideSupComment && !t.supPhotoIds.length ? 0.4 : 1 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '700', color: '#1c7ed6' }}>👷 المشرف{t.supUpdatedAt ? ' • ' + fmtDateTime(t.supUpdatedAt) : ''}</Text>
                {reportMode && t.supComment ? <Chip label={t.hideSupComment ? 'التعليق مخفي' : 'التعليق ظاهر'} active={!t.hideSupComment} onPress={() => setTask(t.id, { hideSupComment: !t.hideSupComment })} /> : null}
              </Row>
              {t.supComment ? <Text style={{ opacity: reportMode && t.hideSupComment ? 0.35 : 1 }}>{t.supComment}</Text> : null}
              <Photos ids={t.supPhotoIds} photos={data.photos} exclude={reportMode ? t.reportExclude || [] : undefined} onToggle={reportMode ? id => toggleEx(t, id) : undefined} size={96} />
            </View>
          )}

          <View style={{ backgroundColor: '#f3f9f1', borderRadius: 8, padding: 8, marginTop: 8 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: C.ok }}>🧭 جولتي الميدانية</Text>
              {reportMode && t.myComment ? <Chip label={t.hideMyComment ? 'التعليق مخفي' : 'التعليق ظاهر'} active={!t.hideMyComment} onPress={() => setTask(t.id, { hideMyComment: !t.hideMyComment })} /> : null}
            </Row>
            <TextInput value={t.myComment} onChangeText={v => setTask(t.id, { myComment: v })} placeholder="تعليقي بعد المعاينة…" placeholderTextColor="#999" multiline
              style={[s.input, { marginTop: 4, minHeight: 44, opacity: reportMode && t.hideMyComment ? 0.35 : 1 }]} />
            <Photos ids={t.myPhotoIds} photos={data.photos} exclude={reportMode ? t.reportExclude || [] : undefined} onToggle={reportMode ? id => toggleEx(t, id) : undefined} onRemove={reportMode ? undefined : id => setTask(t.id, { myPhotoIds: t.myPhotoIds.filter(x => x !== id) })} size={96} />
            {!reportMode && <Row><Btn small kind="light" title="📷 صوّر" onPress={() => addPhotos(true, t.id, 'myPhotoIds')} /><Btn small kind="light" title="🖼 من المعرض" onPress={() => addPhotos(false, t.id, 'myPhotoIds')} /></Row>}
          </View>
        </Card>
      ))}

      {!reportMode && (
        <Card>
          <Field label="إضافة مهام (كل سطر = مهمة)" value={newText} onChangeText={setNewText} multiline placeholder={'تنظيف دورات مياه زون 2\nإزالة المخلفات عند البوابة\nتنظيف الممرات'} />
          <Btn small title="إضافة" icon="＋" onPress={addTask} disabled={!newText.trim()} />
        </Card>
      )}

      <H>الحالة العامة</H>
      <Row style={{ marginBottom: 10 }}>{(['new', 'sent', 'in_progress', 'done'] as WorkOrderStatus[]).map(st => <Chip key={st} label={statusLabel[st]} color={statusColor[st]} active={w.status === st} onPress={() => set({ status: st })} />)}</Row>

      <Btn title="حفظ" icon="💾" onPress={() => { save(); navigation.goBack(); }} />
      <Btn kind="ok" style={{ marginTop: 8 }} title="إرسال للمشرف…" icon="📤" onPress={() => setSendSheet(true)} />
      <Btn kind="light" style={{ marginTop: 8 }} title="استيراد رد المشرف (ملف HTML)" icon="📥" loading={busy === 'reply'} onPress={importReply} />

      {tasks.length > 0 && (
        <Card style={{ marginTop: 12 }}>
          <H>تقرير الإنجاز</H>
          <Muted>{hasReply ? 'يشمل تعليقات وصور المشرف وتعليقاتك وصورك. حدد المحتوى من "اختيار محتوى التقرير".' : 'لسا ما وصل رد من المشرف، التقرير بيكون فيه بياناتك فقط.'}</Muted>
          <Row style={{ marginTop: 8 }}>
            <Btn title="PDF" icon="📑" loading={busy === 'pdf'} onPress={() => report('pdf')} style={{ flex: 1 }} />
            <Btn kind="light" title="Excel" loading={busy === 'xlsx'} onPress={() => report('xlsx')} style={{ flex: 1 }} />
          </Row>
          {tasks.some(t => t.supPhotoIds.length) && <Btn small kind="ghost" style={{ marginTop: 8 }} title="حفظ صور المشرف في معرض الجوال" onPress={saveSupPhotos} />}
        </Card>
      )}

      {existing && <Btn kind="danger" style={{ marginTop: 12 }} title="حذف أمر العمل" onPress={() => Alert.alert('حذف أمر العمل؟', '', [{ text: 'إلغاء' }, { text: 'حذف', style: 'destructive', onPress: () => { update(d => ({ ...d, workOrders: d.workOrders.filter(x => x.id !== w.id) })); navigation.goBack(); } }])} />}

      <Sheet visible={sendSheet} onClose={() => setSendSheet(false)} title="إرسال أمر العمل">
        <Btn title="صفحة مهام تفاعلية (HTML)" icon="🌐" loading={busy === 'page'} onPress={async () => { setSendSheet(false); await sendPage(); }} />
        <Muted style={{ marginVertical: 6 }}>المشرف يفتحها بـ Chrome، يحدّث كل مهمة (الحالة + تعليق + صور) ويرجّع لك الملف. بعدها اضغط "استيراد رد المشرف".</Muted>
        <Btn kind="light" title="رسالة واتساب للمشرف بطريقة الاستخدام" icon="💬" disabled={!w.assigneePhone} onPress={sendIntro} />
        <Muted style={{ marginVertical: 6 }}>{w.assigneePhone ? 'تفتح محادثته مباشرة، وبعدها أرسل له الملف.' : 'أضف رقم الجوال فوق أولاً.'}</Muted>
        <Row>
          <Btn kind="ghost" title="PDF للطباعة" style={{ flex: 1 }} onPress={async () => { setSendSheet(false); const sv = save(); try { const u = await exportWorkOrder(data, sv); markSent(sv); await shareFile(u, 'application/pdf', 'أمر العمل'); } catch (e: any) { Alert.alert('خطأ', e.message); } }} />
          <Btn kind="ghost" title="نص واتساب" style={{ flex: 1 }} onPress={async () => { setSendSheet(false); const sv = save(); markSent(sv); await whatsappText(sv.assigneePhone, workOrderText(data, sv)); }} />
        </Row>
      </Sheet>
      <PlacePicker visible={!!pick} onClose={() => setPick(null)} allowNone onPick={id => (pick === 'wo' ? set({ placeId: id }) : pick && setTask(pick, { placeId: id }))} />
    </ScrollView>
  );
}
