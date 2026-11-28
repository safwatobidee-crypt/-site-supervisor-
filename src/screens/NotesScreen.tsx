import React, { useMemo, useState } from 'react';
import { View, Text, FlatList, Image, TextInput } from 'react-native';
import { useStore } from '../store';
import { Btn, Row, Chip, Card, Badge, s, Muted, C } from '../ui';
import { PlacePicker } from '../PlacePicker';
import { ExportSheet } from '../ExportSheet';
import { placePath, placeShort, statusLabel, statusColor, fmtDateTime, descendants } from '../util';
import { NoteStatus } from '../types';

export default function NotesScreen({ navigation }: any) {
  const { data } = useStore();
  const [status, setStatus] = useState<NoteStatus | 'all'>('all');
  const [place, setPlace] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(false);
  const [exp, setExp] = useState(false);

  const notes = useMemo(() => {
    let n = [...data.notes].sort((a, b) => b.createdAt - a.createdAt);
    if (status !== 'all') n = n.filter(x => x.status === status);
    if (place) { const ds = descendants(data.places, place); n = n.filter(x => x.placeId && ds.has(x.placeId)); }
    if (companyId) n = n.filter(x => x.companyId === companyId);
    if (q.trim()) { const t = q.trim().toLowerCase(); n = n.filter(x => (x.textAr + x.textEn + x.textUr + x.number + placePath(data.places, x.placeId)).toLowerCase().includes(t)); }
    return n;
  }, [data, status, place, companyId, q]);

  const counts = useMemo(() => ({
    open: data.notes.filter(n => n.status === 'open').length,
    commented: data.notes.filter(n => n.status === 'commented').length,
    closed: data.notes.filter(n => n.status === 'closed').length,
  }), [data.notes]);

  return (
    <View style={s.screen}>
      <View style={{ padding: 8, gap: 6 }}>
        <Row>
          <Btn small title="ملاحظة جديدة" icon="＋" onPress={() => navigation.navigate('NoteEdit', {})} />
          <Btn small kind="light" title="استيراد Excel" onPress={() => navigation.navigate('Import')} />
          <Btn small kind="light" title={`تصدير / إرسال (${notes.length})`} disabled={!notes.length} onPress={() => setExp(true)} />
        </Row>
        <TextInput value={q} onChangeText={setQ} placeholder="بحث في الملاحظات" placeholderTextColor="#999" style={s.input} />
        <Row>
          <Chip label={`الكل ${data.notes.length}`} active={status === 'all'} onPress={() => setStatus('all')} />
          <Chip label={`مفتوحة ${counts.open}`} active={status === 'open'} color={statusColor.open} onPress={() => setStatus('open')} />
          <Chip label={`تعليق ${counts.commented}`} active={status === 'commented'} color={statusColor.commented} onPress={() => setStatus('commented')} />
          <Chip label={`مغلقة ${counts.closed}`} active={status === 'closed'} color={statusColor.closed} onPress={() => setStatus('closed')} />
        </Row>
        <Row>
          <Chip label={place ? '📍 ' + placeShort(data.places, place) + ' ✕' : '📍 الموقع'} active={!!place} onPress={() => (place ? setPlace(null) : setPick(true))} />
          {data.companies.map(c => <Chip key={c.id} label={c.name} active={companyId === c.id} onPress={() => setCompanyId(companyId === c.id ? null : c.id)} />)}
        </Row>
      </View>
      <FlatList
        data={notes}
        keyExtractor={n => n.id}
        contentContainerStyle={{ padding: 8, paddingBottom: 40 }}
        ListEmptyComponent={<Muted style={{ textAlign: 'center', marginTop: 40 }}>لا توجد ملاحظات</Muted>}
        renderItem={({ item: n }) => {
          const ph = data.photos.find(p => p.id === n.photoIds[0]);
          return (
            <Card onPress={() => navigation.navigate('NoteEdit', { id: n.id })}>
              <Row style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                {ph && <Image source={{ uri: ph.uri }} style={{ width: 64, height: 64, borderRadius: 6 }} />}
                <View style={{ flex: 1 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={{ fontWeight: '700', color: C.primary }}>#{n.number}</Text>
                    <Badge label={statusLabel[n.status]} color={statusColor[n.status]} />
                  </Row>
                  <Text numberOfLines={3} style={{ fontSize: 15, marginVertical: 3 }}>{n.textAr || n.textEn}</Text>
                  <Muted>{placePath(data.places, n.placeId) || 'بدون موقع'}</Muted>
                  <Muted>{data.companies.find(c => c.id === n.companyId)?.name || ''} {fmtDateTime(n.createdAt)} {n.photoIds.length ? `📷${n.photoIds.length}` : ''}</Muted>
                </View>
              </Row>
            </Card>
          );
        }}
      />
      <PlacePicker visible={pick} onClose={() => setPick(false)} onPick={setPlace} title="تصفية حسب الموقع" />
      <ExportSheet visible={exp} onClose={() => setExp(false)} notes={notes} />
    </View>
  );
}
