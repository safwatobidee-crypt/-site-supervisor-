import React, { useMemo, useState } from 'react';
import { View, Text, FlatList, Image, TextInput, TouchableOpacity, Alert } from 'react-native';
import { useStore } from '../store';
import { Btn, Row, Chip, Card, Badge, s, Muted, C } from '../ui';
import { PlacePicker } from '../PlacePicker';
import { ExportSheet } from '../ExportSheet';
import { placePath, placeShort, statusLabel, statusColor, fmtDateTime, descendants, uid } from '../util';
import { Note, NoteStatus } from '../types';

export default function NotesScreen({ navigation }: any) {
  const { data, update } = useStore();
  const [status, setStatus] = useState<NoteStatus | 'all'>('all');
  const [place, setPlace] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(false);
  const [exp, setExp] = useState(false);
  const [sel, setSel] = useState<Set<string> | null>(null); // null = وضع التحديد مقفل

  const notes = useMemo(() => {
    let n = [...data.notes].sort((a, b) => b.createdAt - a.createdAt);
    if (status !== 'all') n = n.filter(x => x.status === status);
    if (place) { const ds = descendants(data.places, place); n = n.filter(x => x.placeId && ds.has(x.placeId)); }
    if (companyId) n = n.filter(x => x.companyId === companyId);
    if (q.trim()) { const t = q.trim().toLowerCase(); n = n.filter(x => (x.textAr + x.textEn + x.textUr + x.number + placePath(data.places, x.placeId) + (x.items || []).map(i => i.text).join(' ')).toLowerCase().includes(t)); }
    return n;
  }, [data, status, place, companyId, q]);

  const counts = useMemo(() => ({
    open: data.notes.filter(n => n.status === 'open').length,
    commented: data.notes.filter(n => n.status === 'commented').length,
    closed: data.notes.filter(n => n.status === 'closed').length,
  }), [data.notes]);

  const selecting = sel !== null;
  const exportTitle = [
    'ملاحظات',
    status !== 'all' ? statusLabel[status] : '',
    place ? placeShort(data.places, place) : '',
    companyId ? data.companies.find(c => c.id === companyId)?.name || '' : '',
  ].filter(Boolean).join(' - ');
  const chosen = selecting ? notes.filter(n => sel!.has(n.id)) : [];
  const toggle = (id: string) => setSel(p => { const x = new Set(p || []); x.has(id) ? x.delete(id) : x.add(id); return x; });
  const allOn = selecting && notes.length > 0 && notes.every(n => sel!.has(n.id));

  const del = (ids: string[]) => {
    Alert.alert(ids.length === 1 ? 'حذف الملاحظة؟' : `حذف ${ids.length} ملاحظة؟`, 'ما تقدر ترجعها بعد الحذف', [
      { text: 'إلغاء' },
      { text: 'حذف', style: 'destructive', onPress: () => { const s2 = new Set(ids); update(d => ({ ...d, notes: d.notes.filter(n => !s2.has(n.id)) })); setSel(null); } },
    ]);
  };

  const merge = () => {
    if (chosen.length < 2) return Alert.alert('حدد ملاحظتين أو أكثر للدمج');
    const ordered = [...chosen].sort((a, b) => a.number - b.number);
    const doMerge = (removeOld: boolean) => {
      const first = ordered[0];
      const items = ordered.flatMap(n => (n.items && n.items.length ? n.items : [{ id: uid(), text: n.textAr || n.textEn, done: n.status === 'closed' }]));
      const samePlace = ordered.every(n => n.placeId === first.placeId);
      const sameComp = ordered.every(n => n.companyId === first.companyId);
      update(d => {
        const number = d.counters.note + 1;
        const merged: Note = {
          id: uid(), number, placeId: samePlace ? first.placeId : null, companyId: sameComp ? first.companyId : null,
          textAr: `ملاحظة مدموجة من ${ordered.length} ملاحظات (${ordered.map(n => '#' + n.number).join('، ')})`,
          textEn: '', textUr: '', category: '', priority: ordered.some(n => n.priority === 'high') ? 'high' : 'medium',
          status: 'open', response: ordered.map(n => n.response).filter(Boolean).join('\n'),
          photoIds: Array.from(new Set(ordered.flatMap(n => n.photoIds))), lat: first.lat, lng: first.lng,
          createdAt: Date.now(), updatedAt: Date.now(), source: 'app', items,
        };
        const ids = new Set(ordered.map(n => n.id));
        return { ...d, counters: { ...d.counters, note: number }, notes: [merged, ...(removeOld ? d.notes.filter(n => !ids.has(n.id)) : d.notes)] };
      });
      setSel(null);
    };
    Alert.alert(`دمج ${ordered.length} ملاحظات`, 'بتنعمل ملاحظة وحدة فيها كل البنود والصور.', [
      { text: 'إلغاء' },
      { text: 'دمج وإبقاء الأصل', onPress: () => doMerge(false) },
      { text: 'دمج وحذف الأصل', style: 'destructive', onPress: () => doMerge(true) },
    ]);
  };

  return (
    <View style={s.screen}>
      <View style={{ padding: 8, gap: 6 }}>
        {!selecting ? (
          <Row>
            <Btn small title="ملاحظة جديدة" icon="＋" onPress={() => navigation.navigate('NoteEdit', {})} />
            <Btn small kind="light" title="استيراد Excel" onPress={() => navigation.navigate('Import')} />
            <Btn small kind="light" title="☑ تحديد" disabled={!notes.length} onPress={() => setSel(new Set())} />
            <Btn small kind="light" title={`تصدير / إرسال (${notes.length})`} disabled={!notes.length} onPress={() => setExp(true)} />
          </Row>
        ) : (
          <View style={{ backgroundColor: C.primaryLight, borderRadius: 10, padding: 8, gap: 6 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: C.primary }}>محدد {chosen.length} من {notes.length}</Text>
              <Row>
                <Chip label={allOn ? 'إلغاء الكل' : 'تحديد الكل'} active={allOn} onPress={() => setSel(allOn ? new Set() : new Set(notes.map(n => n.id)))} />
                <Chip label="إغلاق ✕" onPress={() => setSel(null)} />
              </Row>
            </Row>
            <Row>
              <Btn small kind="danger" title={`حذف (${chosen.length})`} disabled={!chosen.length} onPress={() => del(chosen.map(n => n.id))} />
              <Btn small title="دمج" icon="🔗" disabled={chosen.length < 2} onPress={merge} />
              <Btn small kind="ok" title="أمر عمل" icon="🧰" disabled={!chosen.length} onPress={() => { const ids = chosen.map(n => n.id); setSel(null); navigation.navigate('WorkOrderEdit', { noteIds: ids, type: 'cleaning' }); }} />
              <Btn small kind="light" title="تصدير" disabled={!chosen.length} onPress={() => setExp(true)} />
            </Row>
          </View>
        )}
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
        {!selecting && notes.length > 0 && <Muted>اضغط مطولاً على أي ملاحظة للتحديد المتعدد</Muted>}
      </View>
      <FlatList
        data={notes}
        keyExtractor={n => n.id}
        contentContainerStyle={{ padding: 8, paddingBottom: 40 }}
        ListEmptyComponent={<Muted style={{ textAlign: 'center', marginTop: 40 }}>لا توجد ملاحظات</Muted>}
        renderItem={({ item: n }) => {
          const ph = data.photos.find(p => p.id === n.photoIds[0]);
          const on = selecting && sel!.has(n.id);
          return (
            <TouchableOpacity activeOpacity={0.7}
              onPress={() => (selecting ? toggle(n.id) : navigation.navigate('NoteEdit', { id: n.id }))}
              onLongPress={() => { if (!selecting) setSel(new Set([n.id])); else toggle(n.id); }}>
              <Card style={on ? { borderColor: C.primary, borderWidth: 2, backgroundColor: '#fffaf3' } : undefined}>
                <Row style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                  {selecting && <Text style={{ fontSize: 22 }}>{on ? '☑' : '☐'}</Text>}
                  {ph && <Image source={{ uri: ph.uri }} style={{ width: 64, height: 64, borderRadius: 6 }} />}
                  <View style={{ flex: 1 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Text style={{ fontWeight: '700', color: C.primary }}>#{n.number}</Text>
                      <Row>
                        <Badge label={statusLabel[n.status]} color={statusColor[n.status]} />
                        {!selecting && <TouchableOpacity hitSlop={10} onPress={() => del([n.id])}><Text style={{ fontSize: 18 }}>🗑</Text></TouchableOpacity>}
                      </Row>
                    </Row>
                    <Text numberOfLines={3} style={{ fontSize: 15, marginVertical: 3 }}>{n.textAr || n.textEn}</Text>
                    {n.items && n.items.length > 0 && <Muted>📋 {n.items.length} بند ({n.items.filter(i => i.done).length} منجز)</Muted>}
                    <Muted>{placePath(data.places, n.placeId) || 'بدون موقع'}</Muted>
                    <Muted>{data.companies.find(c => c.id === n.companyId)?.name || ''} {fmtDateTime(n.createdAt)} {n.photoIds.length ? `📷${n.photoIds.length}` : ''}</Muted>
                  </View>
                </Row>
              </Card>
            </TouchableOpacity>
          );
        }}
      />
      <PlacePicker visible={pick} onClose={() => setPick(false)} onPick={setPlace} title="تصفية حسب الموقع" />
      <ExportSheet visible={exp} onClose={() => setExp(false)} notes={selecting && chosen.length ? chosen : notes} title={exportTitle} />
    </View>
  );
}
