import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Image, TouchableOpacity, Alert, TextInput } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useStore } from '../store';
import { Btn, Row, Chip, Field, H, s, Muted, C, Card } from '../ui';
import { PlacePicker } from '../PlacePicker';
import { ExportSheet } from '../ExportSheet';
import { Note, NoteStatus } from '../types';
import { uid, placePath, companyForPlace, statusColor, statusLabel, priorityLabel, fmtCoord, fmtDateTime } from '../util';
import { translate, polishArabic } from '../ai';
import { persistPhoto } from '../photoService';

export default function NoteEditScreen({ route, navigation }: any) {
  const { data, update } = useStore();
  const existing = data.notes.find(n => n.id === route.params?.id);
  const initPhotos: string[] = route.params?.photoIds || [];
  const firstPhoto = data.photos.find(p => p.id === initPhotos[0]);
  const [n, setN] = useState<Note>(() => existing || {
    id: uid(), number: 0, placeId: firstPhoto?.placeId ?? data.settings.currentPlaceId, companyId: null,
    textAr: '', textEn: '', textUr: '', category: '', priority: 'medium', status: 'open', response: '',
    photoIds: initPhotos, lat: firstPhoto?.lat, lng: firstPhoto?.lng, createdAt: Date.now(), updatedAt: Date.now(), source: 'app',
  });
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [exp, setExp] = useState(false);
  const [newItem, setNewItem] = useState('');
  const set = (p: Partial<Note>) => setN(x => ({ ...x, ...p }));

  useEffect(() => {
    if (!existing && !n.companyId) set({ companyId: companyForPlace(data, n.placeId) });
    if (!existing && n.lat == null) {
      Location.getLastKnownPositionAsync().then(l => l && setN(x => (x.lat == null ? { ...x, lat: l.coords.latitude, lng: l.coords.longitude } : x))).catch(() => {});
    }
    navigation.setOptions({ title: existing ? `ملاحظة #${existing.number}` : 'ملاحظة جديدة' });
  }, []);

  const save = (goBack = true): Note => {
    const isNew = !data.notes.some(x => x.id === n.id) && n.number === 0;
    const saved: Note = { ...n, number: isNew ? data.counters.note + 1 : n.number, updatedAt: Date.now() };
    update(d => {
      const exists = d.notes.some(x => x.id === saved.id);
      return {
        ...d,
        counters: exists ? d.counters : { ...d.counters, note: Math.max(d.counters.note, saved.number) },
        notes: exists ? d.notes.map(x => (x.id === saved.id ? saved : x)) : [saved, ...d.notes],
      };
    });
    setN(saved);
    if (goBack) navigation.goBack();
    return saved;
  };

  const doTranslate = async (target: 'en' | 'ur') => {
    if (!n.textAr.trim()) return Alert.alert('اكتب الملاحظة بالعربي أولاً');
    setBusy(target);
    try {
      const t = await translate(data.settings.apiKey, n.textAr, target);
      set(target === 'en' ? { textEn: t } : { textUr: t });
    } catch (e: any) { Alert.alert('الترجمة', e.message || String(e)); }
    setBusy(null);
  };
  const doBoth = async () => { await doTranslate('en'); await doTranslate('ur'); };

  const addPhoto = async (camera: boolean) => {
    const r = camera
      ? await ImagePicker.launchCameraAsync({ quality: 0.8 })
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.8, allowsMultipleSelection: true, mediaTypes: ['images'] });
    if (r.canceled) return;
    const newPhotos: any[] = [];
    for (const a of r.assets) {
      const id = uid();
      const uri = await persistPhoto(a.uri, id, false);
      newPhotos.push({ id, uri, takenAt: Date.now(), placeId: n.placeId, lat: n.lat, lng: n.lng, width: a.width, height: a.height });
    }
    update(d => ({ ...d, photos: [...newPhotos, ...d.photos] }));
    set({ photoIds: [...n.photoIds, ...newPhotos.map(p => p.id)] });
  };

  const photos = n.photoIds.map(id => data.photos.find(p => p.id === id)).filter(Boolean) as any[];

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <ScrollView horizontal style={{ marginBottom: 8 }}>
        {photos.map(p => (
          <TouchableOpacity key={p.id} onLongPress={() => set({ photoIds: n.photoIds.filter(x => x !== p.id) })}>
            <Image source={{ uri: p.uri }} style={{ width: 110, height: 110, borderRadius: 8, marginEnd: 6 }} />
          </TouchableOpacity>
        ))}
      </ScrollView>
      <Row style={{ marginBottom: 10 }}>
        <Btn small kind="light" title="📷 صورة" onPress={() => addPhoto(true)} />
        <Btn small kind="light" title="🖼 من المعرض" onPress={() => addPhoto(false)} />
        {photos.length > 0 && <Muted>اضغط مطولاً على الصورة لإزالتها</Muted>}
      </Row>

      <Card onPress={() => setPick(true)}>
        <Muted>الموقع</Muted>
        <Text style={{ fontSize: 15 }}>📍 {placePath(data.places, n.placeId) || 'اختر الموقع'}</Text>
        <Muted>{fmtCoord(n.lat, n.lng)}</Muted>
      </Card>

      <H>الشركة المسؤولة</H>
      <Row style={{ marginBottom: 10 }}>
        {data.companies.length === 0 && <Muted>أضف الشركات من تبويب "المزيد"</Muted>}
        {data.companies.map(c => <Chip key={c.id} label={c.name} active={n.companyId === c.id} onPress={() => set({ companyId: n.companyId === c.id ? null : c.id })} />)}
      </Row>

      <Field label="الملاحظة بالعربي" value={n.textAr} onChangeText={t => set({ textAr: t })} multiline placeholder="اكتب ملاحظتك…" />
      <Row style={{ marginBottom: 10 }}>
        <Btn small title="ترجم للإنجليزي" loading={busy === 'en'} onPress={() => doTranslate('en')} />
        <Btn small title="ترجم للأردو" loading={busy === 'ur'} onPress={() => doTranslate('ur')} />
        <Btn small kind="light" title="الاثنين" onPress={doBoth} />
        <Btn small kind="ghost" title="تحسين الصياغة" loading={busy === 'polish'} onPress={async () => {
          if (!n.textAr.trim()) return; setBusy('polish');
          try { set({ textAr: await polishArabic(data.settings.apiKey, n.textAr) }); } catch (e: any) { Alert.alert('خطأ', e.message); }
          setBusy(null);
        }} />
      </Row>
      <Field label="English" value={n.textEn} onChangeText={t => set({ textEn: t })} multiline style={{ textAlign: 'left', writingDirection: 'ltr' }} />
      <Field label="اردو" value={n.textUr} onChangeText={t => set({ textUr: t })} multiline />

      <H>البنود / الأوامر داخل الملاحظة ({(n.items || []).length})</H>
      {(n.items || []).map((it, i) => (
        <Row key={it.id} style={{ flexWrap: 'nowrap', marginBottom: 6 }}>
          <TouchableOpacity onPress={() => set({ items: (n.items || []).map(x => (x.id === it.id ? { ...x, done: !x.done } : x)) })}><Text style={{ fontSize: 22 }}>{it.done ? '☑' : '☐'}</Text></TouchableOpacity>
          <TextInput value={it.text} multiline onChangeText={t => set({ items: (n.items || []).map(x => (x.id === it.id ? { ...x, text: t } : x)) })}
            style={[s.input, { flex: 1, textDecorationLine: it.done ? 'line-through' : 'none' }]} />
          <TouchableOpacity hitSlop={8} onPress={() => set({ items: (n.items || []).filter(x => x.id !== it.id) })}><Text style={{ fontSize: 18 }}>🗑</Text></TouchableOpacity>
        </Row>
      ))}
      <Row style={{ flexWrap: 'nowrap', marginBottom: 12 }}>
        <TextInput value={newItem} onChangeText={setNewItem} placeholder="أضف بند (كل سطر بند)" placeholderTextColor="#999" multiline style={[s.input, { flex: 1 }]} />
        <Btn small title="＋" disabled={!newItem.trim()} onPress={() => {
          const lines = newItem.split('\n').map(l => l.trim()).filter(Boolean);
          set({ items: [...(n.items || []), ...lines.map(t => ({ id: uid(), text: t, done: false }))] }); setNewItem('');
        }} />
      </Row>

      <H>الأولوية</H>
      <Row style={{ marginBottom: 10 }}>
        {(['low', 'medium', 'high'] as const).map(p => <Chip key={p} label={priorityLabel[p]} active={n.priority === p} onPress={() => set({ priority: p })} />)}
      </Row>
      <H>الحالة</H>
      <Row style={{ marginBottom: 10 }}>
        {(['open', 'commented', 'closed'] as NoteStatus[]).map(st => <Chip key={st} label={statusLabel[st]} color={statusColor[st]} active={n.status === st} onPress={() => set({ status: st })} />)}
      </Row>
      <Field label="رد الشركة / التعليق" value={n.response} onChangeText={t => set({ response: t })} multiline placeholder="مثال: تم الإصلاح بتاريخ… / ملاحظة المقاول…" />
      {n.extra && Object.keys(n.extra).length > 0 && (
        <Card>
          <Muted>بيانات من الملف المستورد</Muted>
          {Object.entries(n.extra).map(([k, v]) => v ? <Text key={k} style={{ fontSize: 13 }}>{k}: {v}</Text> : null)}
        </Card>
      )}
      {existing && <Muted>أُنشئت {fmtDateTime(n.createdAt)} | آخر تعديل {fmtDateTime(n.updatedAt)}</Muted>}

      <Row style={{ marginTop: 14 }}>
        <Btn title="حفظ" icon="💾" onPress={() => save(true)} style={{ flex: 1 }} />
        <Btn title="حفظ وإرسال" kind="ok" onPress={() => { save(false); setExp(true); }} style={{ flex: 1 }} />
      </Row>
      <Row style={{ marginTop: 8 }}>
        <Btn kind="light" title="أمر عمل من هذه الملاحظة" onPress={() => { save(false); navigation.navigate('WorkOrderEdit', { noteIds: [n.id], placeId: n.placeId, companyId: n.companyId }); }} />
        {existing && <Btn kind="danger" title="حذف" onPress={() => Alert.alert('حذف الملاحظة؟', '', [{ text: 'إلغاء' }, { text: 'حذف', style: 'destructive', onPress: () => { update(d => ({ ...d, notes: d.notes.filter(x => x.id !== n.id) })); navigation.goBack(); } }])} />}
      </Row>

      <PlacePicker visible={pick} onClose={() => setPick(false)} allowNone onPick={id => set({ placeId: id, companyId: n.companyId || companyForPlace(data, id) })} />
      <ExportSheet visible={exp} onClose={() => setExp(false)} notes={[n]} title={`ملاحظة #${n.number}`} />
    </ScrollView>
  );
}
