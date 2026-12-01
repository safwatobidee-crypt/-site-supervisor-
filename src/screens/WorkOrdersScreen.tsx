import React, { useMemo, useState } from 'react';
import { View, Text, FlatList, Alert, TouchableOpacity } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FS from 'expo-file-system/legacy';
import { useStore } from '../store';
import { Btn, Row, Chip, Card, Badge, s, Muted, C } from '../ui';
import { placePath, statusLabel, statusColor, woTypeLabel, fmtDateTime } from '../util';
import { parseTaskPage, mergeReply } from '../taskPage';
import { feat } from '../features';

export default function WorkOrdersScreen({ navigation }: any) {
  const { data, update } = useStore();
  const [f, setF] = useState<string>('all');
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<Set<string> | null>(null); // null = وضع التحديد مقفل
  const list = useMemo(() => [...data.workOrders].sort((a, b) => b.createdAt - a.createdAt).filter(w => f === 'all' || w.status === f || w.type === f), [data.workOrders, f]);

  const selecting = sel !== null;
  const chosen = selecting ? list.filter(w => sel!.has(w.id)) : [];
  const allOn = selecting && list.length > 0 && list.every(w => sel!.has(w.id));
  const toggle = (id: string) => setSel(p => { const x = new Set(p || []); x.has(id) ? x.delete(id) : x.add(id); return x; });
  const del = (ids: string[]) => {
    const removed = data.workOrders.filter(w => ids.includes(w.id));
    Alert.alert(ids.length === 1 ? 'حذف أمر العمل؟' : `حذف ${ids.length} أمر عمل؟`, 'الصور المرتبطة تبقى في تبويب الصور.', [
      { text: 'إلغاء' },
      { text: 'حذف', style: 'destructive', onPress: () => {
        const s2 = new Set(ids);
        update(d => ({ ...d, workOrders: d.workOrders.filter(w => !s2.has(w.id)) }));
        setSel(null);
        Alert.alert('تم الحذف', `انحذف ${removed.length} أمر عمل.`, [
          { text: 'تراجع', onPress: () => update(d => ({ ...d, workOrders: [...removed, ...d.workOrders.filter(w => !s2.has(w.id))] })) },
          { text: 'تمام' },
        ]);
      } },
    ]);
  };

  const importReply = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['text/html', '*/*'], copyToCacheDirectory: true, multiple: true });
    if (r.canceled) return;
    setBusy(true);
    const msgs: string[] = [];
    let d = data;
    for (const a of r.assets) {
      try {
        const reply = parseTaskPage(await FS.readAsStringAsync(a.uri));
        const res = await mergeReply(d, reply);
        d = { ...d, photos: [...res.photos, ...d.photos.map(ph => (ph.id in res.placeUpdates ? { ...ph, placeId: res.placeUpdates[ph.id] } : ph))], workOrders: d.workOrders.map(x => (x.id === res.wo.id ? res.wo : x)) };
        const add = res;
        update(dd => ({ ...dd, photos: [...add.photos, ...dd.photos.map(ph => (ph.id in add.placeUpdates ? { ...ph, placeId: add.placeUpdates[ph.id] } : ph))], workOrders: dd.workOrders.map(x => (x.id === add.wo.id ? add.wo : x)) }));
        msgs.push(`أمر #${reply.number}: ${res.changed} مهمة محدثة، ${res.newPhotos} صورة`);
      } catch (e: any) { msgs.push(`${a.name}: ${e.message || e}`); }
    }
    setBusy(false);
    Alert.alert('استيراد الردود', msgs.join('\n'));
  };

  return (
    <View style={s.screen}>
      <View style={{ padding: 8, gap: 6 }}>
        {selecting ? (
          <View style={{ backgroundColor: C.primaryLight, borderRadius: 10, padding: 8, gap: 6 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: C.primary }}>محدد {chosen.length} من {list.length}</Text>
              <Row>
                <Chip label={allOn ? 'إلغاء الكل' : 'تحديد الكل'} active={allOn} onPress={() => setSel(allOn ? new Set() : new Set(list.map(w => w.id)))} />
                <Chip label="إغلاق ✕" onPress={() => setSel(null)} />
              </Row>
            </Row>
            <Btn small kind="danger" title={`حذف المحدد (${chosen.length})`} disabled={!chosen.length} onPress={() => del(chosen.map(w => w.id))} />
          </View>
        ) : (
        <Row>
          <Btn small title="أمر نظافة" icon="🧹" onPress={() => navigation.navigate('WorkOrderEdit', { type: 'cleaning' })} />
          <Btn small title="أمر صيانة" icon="🔧" onPress={() => navigation.navigate('WorkOrderEdit', { type: 'maintenance' })} />
          <Btn small kind="light" title="أمر آخر" onPress={() => navigation.navigate('WorkOrderEdit', { type: 'other' })} />
          <Btn small kind="light" title="☑ تحديد" disabled={!list.length} onPress={() => setSel(new Set())} />
        </Row>
        )}
        {feat(data.settings, 'supervisorPage') && <Btn small kind="light" title="استيراد رد المشرف (ملف HTML)" icon="📥" loading={busy} onPress={importReply} />}
        <Row>
          {['all', 'cleaning', 'maintenance', 'new', 'sent', 'in_progress', 'done'].map(k => (
            <Chip key={k} label={k === 'all' ? 'الكل' : woTypeLabel[k] || statusLabel[k]} active={f === k} onPress={() => setF(k)} />
          ))}
        </Row>
      </View>
      <FlatList data={list} keyExtractor={w => w.id} contentContainerStyle={{ padding: 8 }}
        ListEmptyComponent={<Muted style={{ textAlign: 'center', marginTop: 40 }}>لا توجد أوامر عمل</Muted>}
        ListHeaderComponent={!selecting && list.length > 0 ? <Muted style={{ marginBottom: 4 }}>اضغط مطولاً على أي أمر للتحديد المتعدد</Muted> : undefined}
        renderItem={({ item: w }) => {
          const tasks = w.tasks || [];
          const done = tasks.filter(t => t.status === 'done').length;
          const pct = tasks.length ? Math.round(done * 100 / tasks.length) : 0;
          return (
            <TouchableOpacity activeOpacity={0.7}
              onPress={() => (selecting ? toggle(w.id) : navigation.navigate('WorkOrderEdit', { id: w.id }))}
              onLongPress={() => (selecting ? toggle(w.id) : setSel(new Set([w.id])))}>
            <Card style={selecting && sel!.has(w.id) ? { borderColor: C.primary, borderWidth: 2, backgroundColor: '#fffaf3' } : undefined}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Row>
                  {selecting && <Text style={{ fontSize: 20 }}>{sel!.has(w.id) ? '☑' : '☐'}</Text>}
                  <Text style={{ fontWeight: '700', color: C.primary }}>{woTypeLabel[w.type]} #{w.number}</Text>
                </Row>
                <Row>
                  <Badge label={statusLabel[w.status]} color={statusColor[w.status]} />
                  {!selecting && <TouchableOpacity hitSlop={10} onPress={() => del([w.id])}><Text style={{ fontSize: 18 }}>🗑</Text></TouchableOpacity>}
                </Row>
              </Row>
              <Text numberOfLines={2} style={{ marginVertical: 3 }}>{tasks.length ? tasks.map(t => t.text).join(' • ') : w.description}</Text>
              {tasks.length > 0 && (
                <>
                  <View style={{ height: 6, backgroundColor: '#eee', borderRadius: 3, overflow: 'hidden', marginVertical: 4 }}>
                    <View style={{ width: `${pct}%`, height: '100%', backgroundColor: C.ok }} />
                  </View>
                  <Muted>منجز {done} من {tasks.length}{w.lastReplyAt ? `  •  آخر رد ${fmtDateTime(w.lastReplyAt)}` : ''}</Muted>
                </>
              )}
              <Muted>{placePath(data.places, w.placeId)}</Muted>
              <Muted>{data.companies.find(c => c.id === w.companyId)?.name || w.assigneeName} | {fmtDateTime(w.createdAt)}</Muted>
            </Card>
            </TouchableOpacity>
          );
        }} />
    </View>
  );
}
