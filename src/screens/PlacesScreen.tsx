import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { useStore } from '../store';
import { Btn, Row, Chip, Field, s, Muted, C, Sheet, KScroll } from '../ui';
import { PlacePicker } from '../PlacePicker';
import { Place, PlaceKind, Side } from '../types';
import { uid, kindLabel, descendants } from '../util';
import { DEFAULT_PARTS_INSIDE, DEFAULT_PARTS_OUTSIDE } from '../seed';

const KINDS: PlaceKind[] = ['area', 'site', 'zone', 'group', 'facility', 'part'];

export default function PlacesScreen() {
  const { data, update } = useStore();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [edit, setEdit] = useState<Place | null>(null);
  const [move, setMove] = useState(false);
  const kids = useMemo(() => {
    const m: Record<string, Place[]> = {};
    for (const p of data.places) (m[p.parentId || 'root'] ||= []).push(p);
    return m;
  }, [data.places]);

  const savePlace = (p: Place) => {
    update(d => ({ ...d, places: d.places.some(x => x.id === p.id) ? d.places.map(x => (x.id === p.id ? p : x)) : [...d.places, p] }));
    setEdit(null);
  };
  const addChild = (parent: Place | null) => {
    const kind: PlaceKind = !parent ? 'area' : parent.kind === 'area' ? 'site' : parent.kind === 'site' ? 'zone' : parent.kind === 'facility' ? 'part' : 'facility';
    setEdit({ id: uid(), parentId: parent?.id ?? null, kind, name: '', side: '' });
  };
  const addDefaultParts = (f: Place) => {
    const parts: Place[] = [
      ...DEFAULT_PARTS_INSIDE.map(n => ({ id: uid(), parentId: f.id, kind: 'part' as PlaceKind, name: n, side: 'inside' as Side })),
      ...DEFAULT_PARTS_OUTSIDE.map(n => ({ id: uid(), parentId: f.id, kind: 'part' as PlaceKind, name: n, side: 'outside' as Side })),
    ];
    update(d => ({ ...d, places: [...d.places, ...parts] }));
    setOpen(o => ({ ...o, [f.id]: true }));
  };
  const remove = (p: Place) => {
    const ds = descendants(data.places, p.id);
    Alert.alert('حذف', `حذف "${p.name}" وكل ما تحته (${ds.size - 1})؟`, [{ text: 'إلغاء' }, {
      text: 'حذف', style: 'destructive', onPress: () => { update(d => ({ ...d, places: d.places.filter(x => !ds.has(x.id)) })); setEdit(null); },
    }]);
  };

  const node = (p: Place, depth: number): React.ReactNode => {
    const k = kids[p.id] || [];
    const isOpen = open[p.id] ?? depth < 2;
    return (
      <View key={p.id}>
        <Row style={{ paddingVertical: 8, paddingStart: depth * 14, borderBottomWidth: 1, borderColor: C.border, flexWrap: 'nowrap' }}>
          <TouchableOpacity style={{ width: 26 }} onPress={() => setOpen(o => ({ ...o, [p.id]: !isOpen }))}>
            <Text style={{ fontSize: 16, color: C.muted }}>{k.length ? (isOpen ? '▾' : '◂') : '•'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setEdit(p)}>
            <Text style={{ fontSize: 15 }}>{p.name}{p.code && p.code !== p.name ? ` (${p.code})` : ''}</Text>
            <Muted>{kindLabel[p.kind]}{p.side ? (p.side === 'inside' ? ' • داخلي' : ' • خارجي') : ''}{k.length ? ` • ${k.length}` : ''}</Muted>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => addChild(p)}><Text style={{ fontSize: 22, color: C.primary, paddingHorizontal: 8 }}>＋</Text></TouchableOpacity>
        </Row>
        {isOpen && k.map(c => node(c, depth + 1))}
      </View>
    );
  };

  return (
    <View style={s.screen}>
      <KScroll contentContainerStyle={s.pad}>
        <Muted>الهيكل: منطقة ← سايت ← زون ← مرفق ← أجزاء (داخلي / خارجي). اضغط على أي عنصر لتعديله أو نقله، و＋ لإضافة عنصر تحته.</Muted>
        <Btn small kind="light" title="إضافة منطقة جديدة" style={{ marginVertical: 8 }} onPress={() => addChild(null)} />
        {(kids['root'] || []).map(p => node(p, 0))}
      </KScroll>
      <Sheet visible={!!edit} onClose={() => setEdit(null)} title={edit && data.places.some(x => x.id === edit.id) ? 'تعديل' : 'إضافة'}>
        {edit && (
          <>
            <Field label="الاسم" value={edit.name} onChangeText={t => setEdit({ ...edit, name: t })} />
            <Field label="الاسم بالإنجليزي" value={edit.nameEn || ''} onChangeText={t => setEdit({ ...edit, nameEn: t })} />
            <Field label="الكود (مثل Q-C05-03)" value={edit.code || ''} onChangeText={t => setEdit({ ...edit, code: t })} autoCapitalize="characters" />
            <Text style={s.label}>النوع</Text>
            <Row style={{ marginBottom: 10 }}>{KINDS.map(k => <Chip key={k} label={kindLabel[k]} active={edit.kind === k} onPress={() => setEdit({ ...edit, kind: k })} />)}</Row>
            <Text style={s.label}>داخلي / خارجي</Text>
            <Row style={{ marginBottom: 10 }}>
              <Chip label="غير محدد" active={!edit.side} onPress={() => setEdit({ ...edit, side: '' })} />
              <Chip label="داخلي" active={edit.side === 'inside'} onPress={() => setEdit({ ...edit, side: 'inside' })} />
              <Chip label="خارجي" active={edit.side === 'outside'} onPress={() => setEdit({ ...edit, side: 'outside' })} />
            </Row>
            <Field label="ملاحظات" value={edit.notes || ''} onChangeText={t => setEdit({ ...edit, notes: t })} multiline />
            <Btn title="حفظ" disabled={!edit.name.trim()} onPress={() => savePlace(edit)} />
            {data.places.some(x => x.id === edit.id) && (
              <Row style={{ marginTop: 8 }}>
                <Btn small kind="light" title="نقل تحت…" onPress={() => setMove(true)} />
                {edit.kind === 'facility' && <Btn small kind="light" title="إضافة الأجزاء الافتراضية" onPress={() => { addDefaultParts(edit); setEdit(null); }} />}
                <Btn small kind="danger" title="حذف" onPress={() => remove(edit)} />
              </Row>
            )}
          </>
        )}
      </Sheet>
      <PlacePicker visible={move} onClose={() => setMove(false)} title="انقل إلى" allowNone onPick={id => {
        if (!edit) return;
        if (id && descendants(data.places, edit.id).has(id)) return Alert.alert('ما يصير تنقله تحت نفسه');
        savePlace({ ...edit, parentId: id });
      }} />
    </View>
  );
}
