import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput } from 'react-native';
import { useStore } from './store';
import { Sheet, C, s, Row } from './ui';
import { kindLabel, placePath } from './util';
import { Place } from './types';

/** نافذة اختيار موقع من الشجرة مع بحث */
export function PlacePicker({ visible, onClose, onPick, title = 'اختر الموقع', allowNone }: {
  visible: boolean; onClose: () => void; onPick: (id: string | null) => void; title?: string; allowNone?: boolean;
}) {
  const { data } = useStore();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const children = useMemo(() => {
    const m: Record<string, Place[]> = {};
    for (const p of data.places) (m[p.parentId || 'root'] ||= []).push(p);
    return m;
  }, [data.places]);

  const pick = (id: string | null) => { onPick(id); onClose(); setQ(''); };

  const renderNode = (p: Place, depth: number): React.ReactNode => {
    const kids = children[p.id] || [];
    const isOpen = open[p.id] ?? depth < 2;
    return (
      <View key={p.id}>
        <Row style={{ paddingVertical: 7, paddingStart: depth * 14, flexWrap: 'nowrap' }}>
          <TouchableOpacity onPress={() => setOpen(o => ({ ...o, [p.id]: !isOpen }))} style={{ width: 24 }}>
            <Text style={{ color: C.muted, fontSize: 16 }}>{kids.length ? (isOpen ? '▾' : '◂') : '•'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => pick(p.id)} style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, color: C.text }}>{p.name}{p.code && p.code !== p.name ? `  (${p.code})` : ''}
              <Text style={{ color: C.muted, fontSize: 12 }}>  {kindLabel[p.kind]}{p.side ? (p.side === 'inside' ? ' داخلي' : ' خارجي') : ''}</Text></Text>
          </TouchableOpacity>
        </Row>
        {isOpen && kids.map(k => renderNode(k, depth + 1))}
      </View>
    );
  };

  const results = q.trim()
    ? data.places.filter(p => (p.name + ' ' + (p.code || '') + ' ' + (p.nameEn || '')).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60)
    : null;

  return (
    <Sheet visible={visible} onClose={onClose} title={title} tall>
      <TextInput value={q} onChangeText={setQ} placeholder="ابحث بالاسم أو الكود مثل Q-C05" placeholderTextColor="#999" style={[s.input, { marginBottom: 8 }]} />
      {allowNone && <TouchableOpacity onPress={() => pick(null)}><Text style={{ padding: 8, color: C.danger }}>بدون موقع</Text></TouchableOpacity>}
      {results
        ? results.map(p => (
          <TouchableOpacity key={p.id} onPress={() => pick(p.id)} style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: C.border }}>
            <Text style={{ fontSize: 15 }}>{p.name}{p.code && p.code !== p.name ? ` (${p.code})` : ''}</Text>
            <Text style={{ fontSize: 12, color: C.muted }}>{placePath(data.places, p.parentId)}</Text>
          </TouchableOpacity>
        ))
        : (children['root'] || []).map(p => renderNode(p, 0))}
    </Sheet>
  );
}
