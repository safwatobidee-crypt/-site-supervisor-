import React, { useEffect, useState } from 'react';
import { Text, ScrollView, Image, Alert } from 'react-native';
import { useStore } from '../store';
import { Btn, Row, Chip, Field, H, s, Muted, Card } from '../ui';
import { PlacePicker } from '../PlacePicker';
import { WorkOrder, WorkOrderStatus } from '../types';
import { uid, placePath, companyForPlace, statusLabel, statusColor, woTypeLabel } from '../util';
import { exportWorkOrder, shareFile, whatsappText, workOrderText } from '../exporter';

export default function WorkOrderEditScreen({ route, navigation }: any) {
  const { data, update } = useStore();
  const P = route.params || {};
  const existing = data.workOrders.find(w => w.id === P.id);
  const [w, setW] = useState<WorkOrder>(() => existing || {
    id: uid(), number: 0, type: P.type || 'maintenance', companyId: P.companyId ?? null, assigneeName: '', assigneePhone: '',
    placeId: P.placeId ?? data.settings.currentPlaceId, description: P.description || '', dueDate: '', status: 'new',
    photoIds: P.photoIds || [], noteIds: P.noteIds || [], createdAt: Date.now(), updatedAt: Date.now(),
  });
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<WorkOrder>) => setW(x => ({ ...x, ...p }));

  useEffect(() => {
    navigation.setOptions({ title: existing ? `أمر عمل #${existing.number}` : 'أمر عمل جديد' });
    if (!existing && !w.companyId) set({ companyId: companyForPlace(data, w.placeId) });
  }, []);
  const comp = data.companies.find(c => c.id === w.companyId);
  useEffect(() => { if (comp && !w.assigneePhone) set({ assigneeName: w.assigneeName || comp.contactName, assigneePhone: comp.phone }); }, [w.companyId]);

  const save = (): WorkOrder => {
    const isNew = !data.workOrders.some(x => x.id === w.id) && w.number === 0;
    const saved: WorkOrder = { ...w, number: isNew ? data.counters.workOrder + 1 : w.number, updatedAt: Date.now() };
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

  const send = async (pdf: boolean) => {
    const saved = save();
    const sent = { ...saved, status: saved.status === 'new' ? 'sent' as WorkOrderStatus : saved.status };
    update(d => ({ ...d, workOrders: d.workOrders.map(x => (x.id === sent.id ? sent : x)) }));
    setW(sent);
    try {
      if (pdf) { setBusy(true); const uri = await exportWorkOrder(data, sent); await shareFile(uri, 'application/pdf', 'إرسال أمر العمل'); }
      else await whatsappText(sent.assigneePhone, workOrderText(data, sent));
    } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setBusy(false);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <H>النوع</H>
      <Row style={{ marginBottom: 10 }}>{(['cleaning', 'maintenance', 'other'] as const).map(t => <Chip key={t} label={woTypeLabel[t]} active={w.type === t} onPress={() => set({ type: t })} />)}</Row>
      <Card onPress={() => setPick(true)}><Muted>الموقع</Muted><Text>📍 {placePath(data.places, w.placeId) || 'اختر الموقع'}</Text></Card>
      <H>الجهة المنفذة</H>
      <Row style={{ marginBottom: 10 }}>{data.companies.map(c => <Chip key={c.id} label={`${c.name}${c.role ? ' (' + c.role + ')' : ''}`} active={w.companyId === c.id} onPress={() => set({ companyId: c.id, assigneeName: c.contactName, assigneePhone: c.phone })} />)}</Row>
      <Field label="اسم المسؤول (مشرف العمال)" value={w.assigneeName} onChangeText={t => set({ assigneeName: t })} />
      <Field label="جوال / واتساب" value={w.assigneePhone} onChangeText={t => set({ assigneePhone: t })} keyboardType="phone-pad" />
      <Field label="المطلوب تنفيذه" value={w.description} onChangeText={t => set({ description: t })} multiline />
      <Field label="موعد التنفيذ" value={w.dueDate} onChangeText={t => set({ dueDate: t })} placeholder="مثال: اليوم قبل الساعة 4 العصر" />
      <ScrollView horizontal>{w.photoIds.map(id => data.photos.find(p => p.id === id)).filter(Boolean).map((p: any) => <Image key={p.id} source={{ uri: p.uri }} style={{ width: 90, height: 90, borderRadius: 6, marginEnd: 6 }} />)}</ScrollView>
      <H>الحالة</H>
      <Row style={{ marginBottom: 10 }}>{(['new', 'sent', 'in_progress', 'done'] as WorkOrderStatus[]).map(st => <Chip key={st} label={statusLabel[st]} color={statusColor[st]} active={w.status === st} onPress={() => set({ status: st })} />)}</Row>
      <Btn title="حفظ" icon="💾" onPress={() => { save(); navigation.goBack(); }} />
      <Row style={{ marginTop: 8 }}>
        <Btn kind="ok" title="إرسال PDF" loading={busy} onPress={() => send(true)} style={{ flex: 1 }} />
        <Btn kind="ok" title="رسالة واتساب" onPress={() => send(false)} style={{ flex: 1 }} />
      </Row>
      {existing && <Btn kind="danger" style={{ marginTop: 8 }} title="حذف" onPress={() => { update(d => ({ ...d, workOrders: d.workOrders.filter(x => x.id !== w.id) })); navigation.goBack(); }} />}
      <PlacePicker visible={pick} onClose={() => setPick(false)} allowNone onPick={id => set({ placeId: id })} />
    </ScrollView>
  );
}
