import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Image, TouchableOpacity, Alert, TextInput } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useStore } from '../store';
import { Btn, Row, Chip, Field, H, s, Muted, C, Card, KScroll } from '../ui';
import { PlacePicker } from '../PlacePicker';
import { ExportSheet } from '../ExportSheet';
import { Note, NoteStatus } from '../types';
import { uid, placePath, companyForPlace, statusColor, statusLabel, priorityLabel, fmtCoord, fmtDateTime } from '../util';
import { translate, polishArabic } from '../ai';
import { persistPhoto } from '../photoService';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { AppPhotoPicker } from '../AppPhotoPicker';

export default function NoteEditScreen({ route, navigation }: any) {
  const { data, update } = useStore();
  const existing = data.notes.find(n => n.id === route.params?.id);
  const initPhotos: string[] = route.params?.photoIds || [];
  const firstPhoto = data.photos.find(p => p.id === initPhotos[0]);
  const [n, setN] = useState<Note>(() => existing || {
    id: uid(), number: 0, placeId: firstPhoto?.placeId ?? data.settings.currentPlaceId, companyId: null,
    textAr: route.params?.textAr || '', textEn: route.params?.textEn || '', textUr: '', category: '', priority: 'medium', status: 'open', response: '',
    photoIds: initPhotos, lat: firstPhoto?.lat, lng: firstPhoto?.lng, createdAt: Date.now(), updatedAt: Date.now(), source: 'app',
  });
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [exp, setExp] = useState(false);
  const [newItem, setNewItem] = useState('');
  const [appPick, setAppPick] = useState(false);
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

  // الترجمة من أي خانة فيها نص: العربي أولاً، ولو فاضي من الإنجليزي أو الأردو
  const doTranslate = async (target: 'ar' | 'en' | 'ur', from?: string) => {
    const src = (from ?? (target === 'ar' ? n.textEn || n.textUr : n.textAr || n.textEn || n.textUr)).trim();
    if (!src) return Alert.alert('اكتب النص أولاً', target === 'ar' ? 'اكتب أو الصق النص الإنجليزي (أو الأردو) وبعدين اضغط ترجم للعربي.' : 'اكتب الملاحظة بالعربي أو الإنجليزي أولاً.');
    setBusy(target);
    try {
      const t = await translate(data.settings.apiKey, src, target);
      setN(x => ({ ...x, ...(target === 'ar' ? { textAr: t } : target === 'en' ? { textEn: t } : { textUr: t }) }));
    } catch (e: any) { Alert.alert('الترجمة', e.message || String(e)); }
    setBusy(null);
  };
  const doBoth = async () => { await doTranslate('en'); await doTranslate('ur'); };
  const trResponse = async () => {
    if (!n.response.trim()) return;
    setBusy('resp');
    try {
      const t = await translate(data.settings.apiKey, n.response, 'ar');
      Alert.alert('ترجمة الرد', t, [
        { text: 'إلغاء', style: 'cancel' },
        { text: 'إضافة تحت الأصل', onPress: () => setN(x => ({ ...x, response: `${x.response}\n\n— الترجمة:\n${t}` })) },
        { text: 'استبدال', onPress: () => setN(x => ({ ...x, response: t })) },
      ]);
    } catch (e: any) { Alert.alert('الترجمة', e.message || String(e)); }
    setBusy(null);
  };

  const addPhoto = async (camera: boolean) => {
    const r = camera
      ? await ImagePicker.launchCameraAsync({ quality: 0.85 })
      : await ImagePicker.launchImageLibraryAsync({ quality: 1, allowsMultipleSelection: true, selectionLimit: 0, orderedSelection: true, mediaTypes: ['images'] });
    if (r.canceled || !r.assets?.length) return;
    const newPhotos: any[] = [];
    for (const [i, a] of r.assets.entries()) {
      setBusy(`photos:${i + 1}/${r.assets.length}`);
      try {
        const id = uid();
        // نصغّر الصور الكبيرة حتى تتحمل عشرات الصور بدون ما يثقل التطبيق
        let src = a.uri;
        if ((a.width || 0) > 2000 || (a.height || 0) > 2000) {
          const big = Math.max(a.width || 0, a.height || 0);
          const m = await manipulateAsync(a.uri, [{ resize: (a.width || 0) >= (a.height || 0) ? { width: Math.round((a.width! * 2000) / big) } : { height: Math.round((a.height! * 2000) / big) } }], { compress: 0.85, format: SaveFormat.JPEG });
          src = m.uri;
        }
        const uri = await persistPhoto(src, id, false);
        newPhotos.push({ id, uri, takenAt: Date.now(), placeId: n.placeId, lat: n.lat, lng: n.lng, width: a.width, height: a.height });
      } catch (e) { console.warn('note photo', e); }
    }
    setBusy(null);
    update(d => ({ ...d, photos: [...newPhotos, ...d.photos] }));
    setN(x => ({ ...x, photoIds: [...x.photoIds, ...newPhotos.map(p => p.id)] }));
  };

  const photos = n.photoIds.map(id => data.photos.find(p => p.id === id)).filter(Boolean) as any[];

  return (
    <KScroll style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <ScrollView horizontal style={{ marginBottom: 8 }}>
        {photos.map(p => (
          <TouchableOpacity key={p.id} onLongPress={() => set({ photoIds: n.photoIds.filter(x => x !== p.id) })}>
            <Image source={{ uri: p.thumbUri || p.uri }} style={{ width: 110, height: 110, borderRadius: 8, marginEnd: 6 }} />
          </TouchableOpacity>
        ))}
      </ScrollView>
      <Row style={{ marginBottom: 10 }}>
        <Btn small kind="light" title="📷 صورة" onPress={() => addPhoto(true)} />
        <Btn small kind="light" title="🖼 من المعرض" onPress={() => addPhoto(false)} />
        <Btn small kind="light" title="🗃 من صور التطبيق" onPress={() => setAppPick(true)} />
        {busy?.startsWith('photos:') && <Muted>جاري إضافة الصور {busy.slice(7)}</Muted>}
        {photos.length > 0 && <Muted>{photos.length} صورة — اضغط مطولاً على الصورة لإزالتها</Muted>}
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
      <Field label="English" value={n.textEn} onChangeText={t => set({ textEn: t })} multiline style={{ textAlign: 'left', writingDirection: 'ltr' }} placeholder="Type or paste English text…" />
      {!!n.textEn.trim() && <Row style={{ marginTop: -4, marginBottom: 10 }}><Btn small kind="light" icon="⬆️" title="ترجم الإنجليزي للعربي" loading={busy === 'ar'} onPress={() => (n.textAr.trim() ? Alert.alert('ترجمة للعربي', 'خانة العربي فيها نص. أستبدله بترجمة الإنجليزي؟', [{ text: 'إلغاء' }, { text: 'استبدال', onPress: () => doTranslate('ar', n.textEn) }]) : doTranslate('ar', n.textEn))} /></Row>}
      <Field label="اردو" value={n.textUr} onChangeText={t => set({ textUr: t })} multiline />
      {!!n.textUr.trim() && !n.textAr.trim() && <Row style={{ marginTop: -4, marginBottom: 10 }}><Btn small kind="light" icon="⬆️" title="ترجم الأردو للعربي" loading={busy === 'ar'} onPress={() => doTranslate('ar', n.textUr)} /></Row>}

      <H>البنود / الأوامر داخل الملاحظة ({(n.items || []).length})</H>
      {(n.items || []).map((it, i) => (
        <Row key={it.id} style={{ flexWrap: 'nowrap', marginBottom: 6 }}>
          <TouchableOpacity onPress={() => set({ items: (n.items || []).map(x => (x.id === it.id ? { ...x, done: !x.done } : x)) })}><Text style={{ fontSize: 22 }}>{it.done ? '☑' : '☐'}</Text></TouchableOpacity>
          <TextInput value={it.text} multiline onChangeText={t => set({ items: (n.items || []).map(x => (x.id === it.id ? { ...x, text: t } : x)) })}
            style={[s.input, { flex: 1, maxHeight: 220, textDecorationLine: it.done ? 'line-through' : 'none' }]} />
          <TouchableOpacity hitSlop={8} onPress={() => set({ items: (n.items || []).filter(x => x.id !== it.id) })}><Text style={{ fontSize: 18 }}>🗑</Text></TouchableOpacity>
        </Row>
      ))}
      <Row style={{ flexWrap: 'nowrap', marginBottom: 12 }}>
        <TextInput value={newItem} onChangeText={setNewItem} placeholder="أضف بند (كل سطر بند)" placeholderTextColor="#999" multiline style={[s.input, { flex: 1, maxHeight: 220 }]} />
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
      {!!n.response.trim() && <Row style={{ marginTop: -4, marginBottom: 10 }}><Btn small kind="light" icon="🌐" title="ترجم الرد للعربي" loading={busy === 'resp'} onPress={trResponse} /></Row>}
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

      <AppPhotoPicker visible={appPick} onClose={() => setAppPick(false)} exclude={n.photoIds}
        onPick={ids => setN(x => ({ ...x, photoIds: [...x.photoIds, ...ids.filter(i => !x.photoIds.includes(i))] }))} />
      <PlacePicker visible={pick} onClose={() => setPick(false)} allowNone onPick={id => set({ placeId: id, companyId: n.companyId || companyForPlace(data, id) })} />
      <ExportSheet visible={exp} onClose={() => setExp(false)} notes={[n]} title={`ملاحظة #${n.number}`} />
    </KScroll>
  );
}
