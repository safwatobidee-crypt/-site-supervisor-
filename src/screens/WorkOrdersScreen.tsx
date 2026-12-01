import React, { useMemo, useState } from 'react';
import { View, Text, FlatList, Alert } from 'react-native';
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
  const list = useMemo(() => [...data.workOrders].sort((a, b) => b.createdAt - a.createdAt).filter(w => f === 'all' || w.status === f || w.type === f), [data.workOrders, f]);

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
        <Row>
          <Btn small title="أمر نظافة" icon="🧹" onPress={() => navigation.navigate('WorkOrderEdit', { type: 'cleaning' })} />
          <Btn small title="أمر صيانة" icon="🔧" onPress={() => navigation.navigate('WorkOrderEdit', { type: 'maintenance' })} />
          <Btn small kind="light" title="أمر آخر" onPress={() => navigation.navigate('WorkOrderEdit', { type: 'other' })} />
        </Row>
        {feat(data.settings, 'supervisorPage') && <Btn small kind="light" title="استيراد رد المشرف (ملف HTML)" icon="📥" loading={busy} onPress={importReply} />}
        <Row>
          {['all', 'cleaning', 'maintenance', 'new', 'sent', 'in_progress', 'done'].map(k => (
            <Chip key={k} label={k === 'all' ? 'الكل' : woTypeLabel[k] || statusLabel[k]} active={f === k} onPress={() => setF(k)} />
          ))}
        </Row>
      </View>
      <FlatList data={list} keyExtractor={w => w.id} contentContainerStyle={{ padding: 8 }}
        ListEmptyComponent={<Muted style={{ textAlign: 'center', marginTop: 40 }}>لا توجد أوامر عمل</Muted>}
        renderItem={({ item: w }) => {
          const tasks = w.tasks || [];
          const done = tasks.filter(t => t.status === 'done').length;
          const pct = tasks.length ? Math.round(done * 100 / tasks.length) : 0;
          return (
            <Card onPress={() => navigation.navigate('WorkOrderEdit', { id: w.id })}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '700', color: C.primary }}>{woTypeLabel[w.type]} #{w.number}</Text>
                <Badge label={statusLabel[w.status]} color={statusColor[w.status]} />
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
          );
        }} />
    </View>
  );
}
