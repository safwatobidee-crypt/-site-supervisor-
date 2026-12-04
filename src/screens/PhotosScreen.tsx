import React, { useMemo, useState } from 'react';
import { View, Text, FlatList, Image, TouchableOpacity, useWindowDimensions, Alert, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../store';
import { Btn, Row, Chip, C, s, Muted } from '../ui';
import { PlacePicker } from '../PlacePicker';
import { fmtDate, fmtDateTime, placePath, placeShort, fmtCoord, descendants } from '../util';
import { shareFile } from '../exporter';
import { deletePhotoFile, saveToGallery } from '../photoService';
import * as FS from 'expo-file-system/legacy';
import { PHOTO_DIR } from '../store';
import { fixLight } from '../lightFix';
import { feat } from '../features';
import { Photo } from '../types';
import { useVideoPlayer, VideoView } from 'expo-video';

function VideoPlayerView({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, p => { p.loop = false; p.play(); });
  return <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls />;
}

export default function PhotosScreen({ navigation }: any) {
  const { data, update } = useStore();
  const { width } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const [sel, setSel] = useState<string[]>([]);
  const [filterPlace, setFilterPlace] = useState<string | null>(null);
  const [pick, setPick] = useState(false);
  const [assign, setAssign] = useState(false);
  const [view, setView] = useState<string | null>(null);
  const [onlyFree, setOnlyFree] = useState(false);
  const [fixing, setFixing] = useState<string | null>(null);
  const cols = 3;
  // صور الكاميرا الملتقطة قبل الإصلاح (ممكن تكون داكنة)
  const darkCandidates = useMemo(() => data.photos.filter(p => !p.lightFixed && !p.by && p.kind !== 'video'), [data.photos]);

  const runFix = async (list: Photo[], toGallery: boolean) => {
    let fixed = 0, done = 0;
    const galleryUris: string[] = [];
    for (const p of list) {
      done++;
      setFixing(`${done} / ${list.length}`);
      try {
        const b64 = await FS.readAsStringAsync(p.uri, { encoding: FS.EncodingType.Base64 });
        const r = await fixLight(b64);
        if (r.b64) {
          const nu = PHOTO_DIR + p.id + '_l' + Date.now() % 10000 + '.jpg';
          await FS.writeAsStringAsync(nu, r.b64, { encoding: FS.EncodingType.Base64 });
          update(d => ({ ...d, photos: d.photos.map(x => (x.id === p.id ? { ...x, uri: nu, lightFixed: true } : x)) }));
          deletePhotoFile(p.uri);
          galleryUris.push(nu);
          fixed++;
        } else update(d => ({ ...d, photos: d.photos.map(x => (x.id === p.id ? { ...x, lightFixed: true } : x)) }));
      } catch (e) { console.warn('fix', e); }
    }
    if (toGallery && galleryUris.length) { setFixing('حفظ في المعرض…'); try { await saveToGallery(galleryUris); } catch {} }
    setFixing(null);
    Alert.alert('تم', `انصلحت إضاءة ${fixed} صورة${list.length - fixed ? `، و${list.length - fixed} صورة كانت سليمة` : ''}.${toGallery && fixed ? '\nونسخة مصلحة انحفظت في ألبوم "على خطاه".' : ''}`);
  };
  const askFix = (list: Photo[]) => Alert.alert('إصلاح الصور الداكنة', `بفحص ${list.length} صورة وأرجّع إضاءة الداكنة منها. الصور السليمة ما تتغير.`, [
    { text: 'إلغاء' },
    { text: 'إصلاح', onPress: () => runFix(list, false) },
    { text: 'إصلاح + حفظ في المعرض', onPress: () => runFix(list, true) },
  ]);
  const size = (width - 16) / cols - 4;

  const usedIds = useMemo(() => new Set(data.notes.flatMap(n => n.photoIds)), [data.notes]);
  const photos = useMemo(() => {
    let p = data.photos;
    if (filterPlace) { const ds = descendants(data.places, filterPlace); p = p.filter(x => x.placeId && ds.has(x.placeId)); }
    if (onlyFree) p = p.filter(x => !usedIds.has(x.id));
    return p;
  }, [data.photos, filterPlace, onlyFree, usedIds]);

  const toggle = (id: string) => setSel(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id]));
  const viewing = data.photos.find(p => p.id === view);

  return (
    <View style={s.screen}>
      <View style={{ padding: 8, gap: 6 }}>
        <Row>
          <Chip label={filterPlace ? '📍 ' + placeShort(data.places, filterPlace) : '📍 كل المواقع'} active={!!filterPlace} onPress={() => (filterPlace ? setFilterPlace(null) : setPick(true))} />
          <Chip label="بدون ملاحظة فقط" active={onlyFree} onPress={() => setOnlyFree(v => !v)} />
          <Muted>{photos.length} صورة وفيديو</Muted>
        </Row>
        <Row>
          <Btn small kind="light" icon="🗂" title="استيراد من معرض الجوال" onPress={() => navigation.navigate('الكاميرا', { importGallery: Date.now() })} />
          {darkCandidates.length > 0 && feat(data.settings, 'lightFix') && <Btn small kind="ok" icon="🔆" title={`إصلاح الصور الداكنة (${darkCandidates.length})`} loading={!!fixing} onPress={() => askFix(darkCandidates)} />}
        </Row>
        {fixing && <Muted>جاري الإصلاح {fixing}</Muted>}
        {sel.length > 0 && (
          <Row>
            <Btn small title={`ملاحظة جديدة (${sel.length})`} onPress={() => { navigation.navigate('NoteEdit', { photoIds: sel }); setSel([]); }} />
            <Btn small kind="light" title="تحديد الموقع" onPress={() => setAssign(true)} />
            <Btn small kind="light" title="أمر عمل" onPress={() => { navigation.navigate('WorkOrderEdit', { photoIds: sel }); setSel([]); }} />
            {feat(data.settings, 'lightFix') && <Btn small kind="light" title="🔆 تفتيح" disabled={!!fixing} onPress={() => { const l = data.photos.filter(p => sel.includes(p.id) && p.kind !== 'video'); setSel([]); if (l.length) askFix(l); }} />}
            <Btn small kind="danger" title="حذف" onPress={() => Alert.alert('حذف الصور', `حذف ${sel.length} صورة من التطبيق؟ (تبقى نسخة المعرض)`, [
              { text: 'إلغاء' },
              { text: 'حذف', style: 'destructive', onPress: () => {
                const ids = new Set(sel);
                data.photos.filter(p => ids.has(p.id)).forEach(p => { deletePhotoFile(p.uri); if (p.thumbUri) deletePhotoFile(p.thumbUri); });
                update(d => ({ ...d, photos: d.photos.filter(p => !ids.has(p.id)), notes: d.notes.map(n => ({ ...n, photoIds: n.photoIds.filter(x => !ids.has(x)) })) }));
                setSel([]);
              } },
            ])} />
            <Btn small kind="ghost" title="إلغاء" onPress={() => setSel([])} />
          </Row>
        )}
      </View>
      <FlatList
        data={photos}
        keyExtractor={p => p.id}
        numColumns={cols}
        contentContainerStyle={{ padding: 6 }}
        ListEmptyComponent={<Muted style={{ textAlign: 'center', marginTop: 40 }}>لا توجد صور. صوّر من تبويب الكاميرا (صورة أو فيديو) وتنحفظ هنا تلقائياً.</Muted>}
        renderItem={({ item, index }) => {
          const showDate = index === 0 || fmtDate(photos[index - 1].takenAt) !== fmtDate(item.takenAt);
          const on = sel.includes(item.id);
          return (
            <TouchableOpacity onPress={() => (sel.length ? toggle(item.id) : setView(item.id))} onLongPress={() => toggle(item.id)} style={{ margin: 2 }}>
              <Image source={{ uri: item.thumbUri || item.uri }} style={{ width: size, height: size, borderRadius: 6, opacity: on ? 0.5 : 1, backgroundColor: '#222' }} />
              {item.kind === 'video' && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 26, color: '#fff', textShadowColor: '#000', textShadowRadius: 4 }}>▶</Text></View>}
              {item.kind === 'video' && !!item.duration && <Text style={{ position: 'absolute', bottom: 4, right: 6, color: '#fff', fontSize: 11, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 4, borderRadius: 4 }}>{Math.floor(item.duration / 60)}:{String(item.duration % 60).padStart(2, '0')}</Text>}
              {on && <Text style={{ position: 'absolute', top: 4, right: 6, fontSize: 20 }}>✅</Text>}
              {usedIds.has(item.id) && <Text style={{ position: 'absolute', bottom: 4, left: 6, fontSize: 12 }}>📝</Text>}
              {showDate && <Text style={{ position: 'absolute', top: 2, left: 4, color: '#fff', fontSize: 10, backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 3 }}>{fmtDate(item.takenAt)}</Text>}
            </TouchableOpacity>
          );
        }}
      />
      <Muted style={{ textAlign: 'center', padding: 4 }}>اضغط مطولاً لتحديد عدة صور</Muted>

      <Modal visible={!!viewing} onRequestClose={() => setView(null)} statusBarTranslucent navigationBarTranslucent>
        {viewing && (
          <View style={{ flex: 1, backgroundColor: '#000', paddingTop: ins.top }}>
            {viewing.kind === 'video' ? <VideoPlayerView uri={viewing.uri} /> : <Image source={{ uri: viewing.uri }} style={{ flex: 1, resizeMode: 'contain' }} />}
            <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: ins.bottom + 12, backgroundColor: '#111' }}>
              <Text style={{ color: '#fff' }}>{fmtDateTime(viewing.takenAt)} | {fmtCoord(viewing.lat, viewing.lng)}</Text>
              <Text style={{ color: '#ccc' }}>{placePath(data.places, viewing.placeId) || 'بدون موقع'}</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <Btn title="ملاحظة جديدة" style={{ flex: 1 }} onPress={() => { setView(null); navigation.navigate('NoteEdit', { photoIds: [viewing.id] }); }} />
                <Btn title="مشاركة" kind="light" style={{ flex: 1 }} onPress={() => shareFile(viewing.uri, viewing.kind === 'video' ? 'video/mp4' : 'image/jpeg', viewing.kind === 'video' ? 'مشاركة الفيديو' : 'مشاركة الصورة')} />
                <Btn title="إغلاق" kind="light" style={{ flex: 1, backgroundColor: '#333' }} textColor="#fff" onPress={() => setView(null)} />
              </View>
            </View>
          </View>
        )}
      </Modal>

      <PlacePicker visible={pick} onClose={() => setPick(false)} onPick={setFilterPlace} title="تصفية حسب الموقع" />
      <PlacePicker visible={assign} onClose={() => setAssign(false)} allowNone title="نقل الصور لموقع"
        onPick={id => { const ids = new Set(sel); update(d => ({ ...d, photos: d.photos.map(p => (ids.has(p.id) ? { ...p, placeId: id } : p)) })); setSel([]); }} />
    </View>
  );
}
