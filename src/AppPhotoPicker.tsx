import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Text, TouchableOpacity, useWindowDimensions } from 'react-native';
import { useStore } from './store';
import { Btn, Chip, Muted, Row, Sheet } from './ui';
import { fmtDate, placeShort } from './util';

/** اختيار عدة صور من صور التطبيق نفسها (المختومة) */
export function AppPhotoPicker({ visible, onClose, onPick, exclude = [] }: { visible: boolean; onClose: () => void; onPick: (ids: string[]) => void; exclude?: string[] }) {
  const { data } = useStore();
  const { width } = useWindowDimensions();
  const [sel, setSel] = useState<string[]>([]);
  const [today, setToday] = useState(true);
  useEffect(() => { if (visible) setSel([]); }, [visible]);
  const list = useMemo(() => {
    const t = fmtDate(Date.now());
    return data.photos.filter(p => !exclude.includes(p.id) && (!today || fmtDate(p.takenAt) === t));
  }, [data.photos, exclude, today, visible]);
  const size = (width - 40) / 4 - 4;
  const toggle = (id: string) => setSel(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id]));
  return (
    <Sheet visible={visible} onClose={onClose} title="اختيار من صور التطبيق" tall>
      <Row style={{ marginBottom: 8 }}>
        <Chip label="صور اليوم" active={today} onPress={() => setToday(true)} />
        <Chip label="كل الصور" active={!today} onPress={() => setToday(false)} />
        <Muted>{list.length} صورة</Muted>
      </Row>
      <Row style={{ marginBottom: 8 }}>
        <Btn small title={`إضافة ${sel.length} صورة`} disabled={!sel.length} onPress={() => { onPick(sel); onClose(); }} />
        <Btn small kind="light" title="تحديد الكل" onPress={() => setSel(list.map(p => p.id))} />
        {sel.length > 0 && <Btn small kind="ghost" title="إلغاء التحديد" onPress={() => setSel([])} />}
      </Row>
      <FlatList data={list.slice(0, 400)} keyExtractor={p => p.id} numColumns={4} scrollEnabled={false}
        renderItem={({ item }) => {
          const on = sel.includes(item.id);
          return (
            <TouchableOpacity onPress={() => toggle(item.id)} style={{ margin: 2 }}>
              <Image source={{ uri: item.thumbUri || item.uri }} style={{ width: size, height: size, borderRadius: 6, opacity: on ? 0.5 : 1 }} />
              {on && <Text style={{ position: 'absolute', top: 2, right: 4, fontSize: 18 }}>✅</Text>}
              {!!item.placeId && <Text numberOfLines={1} style={{ position: 'absolute', bottom: 0, left: 0, right: 0, color: '#fff', fontSize: 9, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 2 }}>{placeShort(data.places, item.placeId)}</Text>}
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={<Muted style={{ textAlign: 'center', marginTop: 20 }}>ما فيه صور</Muted>} />
    </Sheet>
  );
}
