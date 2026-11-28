import React, { useMemo, useState } from 'react';
import { View, Text, FlatList } from 'react-native';
import { useStore } from '../store';
import { Btn, Row, Chip, Card, Badge, s, Muted, C } from '../ui';
import { placePath, statusLabel, statusColor, woTypeLabel, fmtDateTime } from '../util';

export default function WorkOrdersScreen({ navigation }: any) {
  const { data } = useStore();
  const [f, setF] = useState<string>('all');
  const list = useMemo(() => [...data.workOrders].sort((a, b) => b.createdAt - a.createdAt).filter(w => f === 'all' || w.status === f || w.type === f), [data.workOrders, f]);
  return (
    <View style={s.screen}>
      <View style={{ padding: 8, gap: 6 }}>
        <Row>
          <Btn small title="أمر نظافة" icon="🧹" onPress={() => navigation.navigate('WorkOrderEdit', { type: 'cleaning' })} />
          <Btn small title="أمر صيانة" icon="🔧" onPress={() => navigation.navigate('WorkOrderEdit', { type: 'maintenance' })} />
          <Btn small kind="light" title="أمر آخر" onPress={() => navigation.navigate('WorkOrderEdit', { type: 'other' })} />
        </Row>
        <Row>
          {['all', 'cleaning', 'maintenance', 'new', 'sent', 'in_progress', 'done'].map(k => (
            <Chip key={k} label={k === 'all' ? 'الكل' : woTypeLabel[k] || statusLabel[k]} active={f === k} onPress={() => setF(k)} />
          ))}
        </Row>
      </View>
      <FlatList data={list} keyExtractor={w => w.id} contentContainerStyle={{ padding: 8 }}
        ListEmptyComponent={<Muted style={{ textAlign: 'center', marginTop: 40 }}>لا توجد أوامر عمل</Muted>}
        renderItem={({ item: w }) => (
          <Card onPress={() => navigation.navigate('WorkOrderEdit', { id: w.id })}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: C.primary }}>{woTypeLabel[w.type]} #{w.number}</Text>
              <Badge label={statusLabel[w.status]} color={statusColor[w.status]} />
            </Row>
            <Text numberOfLines={2} style={{ marginVertical: 3 }}>{w.description}</Text>
            <Muted>{placePath(data.places, w.placeId)}</Muted>
            <Muted>{data.companies.find(c => c.id === w.companyId)?.name || w.assigneeName} | {fmtDateTime(w.createdAt)}</Muted>
          </Card>
        )} />
    </View>
  );
}
