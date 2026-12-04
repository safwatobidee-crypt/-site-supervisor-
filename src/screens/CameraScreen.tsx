import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { View, Text, TouchableOpacity, Image, useWindowDimensions, StyleSheet, Linking, Modal, Switch, PanResponder, Alert, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import * as Location from 'expo-location';
import * as MediaLibrary from 'expo-media-library/legacy';
import { captureRef } from 'react-native-view-shot';
import * as FS from 'expo-file-system/legacy';
import { useIsFocused } from '@react-navigation/native';
import { useStore } from '../store';
import { StampOverlay, StampInfo } from '../stamp';
import { PlacePicker } from '../PlacePicker';
import { persistPhoto, persistVideo } from '../photoService';
import VideoStamp from '../../modules/video-stamp';
import { StampTimeBox, StampTimeOpt, applyStampTime, defaultStampTime } from '../StampTime';
import { uid, placePath } from '../util';
import { Btn, C } from '../ui';
import { feat } from '../features';
import { StampEraseModal } from '../StampEraseModal';

interface Pending { id: string; rawUri: string; w: number; h: number; info: StampInfo; placeId: string | null; stamp: boolean; fromGallery?: boolean; cleaned?: boolean; video?: boolean; duration?: number }

/** مقاس الفيديو كما يظهر (بعد الدوران) */
async function videoDims(uri: string, w?: number, h?: number) {
  try { const i = await VideoStamp?.info(uri); if (i && i.width && i.height) return { w: i.width, h: i.height, dur: Math.round(i.duration / 1000) }; } catch {}
  return { w: w || 1080, h: h || 1920, dur: 0 };
}

/** يقرأ قيمة GPS من EXIF سواء كانت رقم أو كسور "23/1,25/1,1234/100" */
function exifCoord(v: any, ref: any): number | undefined {
  if (v == null) return undefined;
  let n: number;
  if (typeof v === 'number') n = v;
  else if (Array.isArray(v)) n = (+v[0] || 0) + (+v[1] || 0) / 60 + (+v[2] || 0) / 3600;
  else {
    const parts = String(v).split(',').map(p => { const [a, b] = p.trim().split('/'); return b ? +a / +b : +a; });
    if (parts.some(isNaN)) return undefined;
    n = (parts[0] || 0) + (parts[1] || 0) / 60 + (parts[2] || 0) / 3600;
  }
  if (ref === 'S' || ref === 'W') n = -Math.abs(n);
  return isFinite(n) && n !== 0 ? n : undefined;
}
function exifDate(e: any): number | undefined {
  const v = e?.DateTimeOriginal || e?.DateTimeDigitized || e?.DateTime;
  const m = v && String(v).match(/(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return undefined;
  const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
  return isNaN(t) ? undefined : t;
}
const imageSize = (uri: string) => new Promise<{ w: number; h: number }>(res => Image.getSize(uri, (w, h) => res({ w, h }), () => res({ w: 0, h: 0 })));

export default function CameraScreen({ navigation, route }: any) {
  const ins = useSafeAreaInsets();
  const { data, update } = useStore();
  const st = data.settings;
  const focused = useIsFocused();
  const { width: SW } = useWindowDimensions();
  const [camPerm, reqCam] = useCameraPermissions();
  const [locOk, setLocOk] = useState(false);
  const loc = useRef<Location.LocationObject | null>(null);
  const [gps, setGps] = useState<string>('جاري تحديد الموقع…');
  const cam = useRef<CameraView>(null);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [flash, setFlash] = useState<'off' | 'on' | 'auto'>('off');
  const [pickPlace, setPickPlace] = useState(false);
  const [queue, setQueue] = useState<Pending[]>([]);
  const [lastUri, setLastUri] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [busyShot, setBusyShot] = useState(false);
  const stampRef = useRef<any>(null);
  const [askImport, setAskImport] = useState(false);
  const [eraseJob, setEraseJob] = useState<Pending[] | null>(null);
  const canErase = feat(st, 'stampErase');
  const removeOld = canErase && !!st.removeImportStamp;
  const imgLoaded = useRef<() => void>(() => {});
  // التكبير (قرصة بإصبعين أو شريط التكبير) والفيديو
  const [zoom, setZoom] = useState(0);
  const zoomRef = useRef(0);
  zoomRef.current = zoom;
  const [mode, setMode] = useState<'picture' | 'video'>('picture');
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [micPerm, reqMic] = useMicrophonePermissions();
  const [videoNote, setVideoNote] = useState<string | null>(null);
  const [lastIsVideo, setLastIsVideo] = useState(false);
  const [stampTime, setStampTime] = useState<StampTimeOpt>(defaultStampTime);
  const pinch = useRef({ d0: 0, z0: 0 });
  const dist = (t: any[]) => Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);
  const pinchPan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: e => e.nativeEvent.touches.length >= 2,
    onMoveShouldSetPanResponder: e => e.nativeEvent.touches.length >= 2,
    onPanResponderGrant: e => { const t = e.nativeEvent.touches; pinch.current = { d0: t.length >= 2 ? dist(t as any) : 0, z0: zoomRef.current }; },
    onPanResponderMove: e => {
      const t = e.nativeEvent.touches as any;
      if (t.length < 2) return;
      if (!pinch.current.d0) { pinch.current = { d0: dist(t), z0: zoomRef.current }; return; }
      const z = Math.max(0, Math.min(1, pinch.current.z0 + (dist(t) - pinch.current.d0) / 600));
      setZoom(Math.round(z * 100) / 100);
    },
    onPanResponderRelease: () => { pinch.current.d0 = 0; },
    onPanResponderTerminationRequest: () => true,
  }), []);
  // شريط التكبير: تلمس أو تسحب على الشريط
  const barW = useRef(1);
  const barX = useRef(0);
  const barRef = useRef<any>(null);
  const barPan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: e => setZoom(Math.max(0, Math.min(1, Math.round(((e.nativeEvent.pageX - barX.current) / barW.current) * 100) / 100))),
    onPanResponderMove: e => setZoom(Math.max(0, Math.min(1, Math.round(((e.nativeEvent.pageX - barX.current) / barW.current) * 100) / 100))),
  }), []);

  useEffect(() => {
    if (!recording) return;
    setRecSec(0);
    const t = setInterval(() => setRecSec(x => x + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);
  useEffect(() => { if (!focused && recording) cam.current?.stopRecording(); }, [focused]);

  const switchMode = async (m: 'picture' | 'video') => {
    if (recording) return;
    if (m === 'video' && !micPerm?.granted && micPerm?.canAskAgain !== false) await reqMic();
    setMode(m);
  };

  const record = async () => {
    if (!cam.current) return;
    if (recording) { cam.current.stopRecording(); return; }
    setRecording(true);
    const startedAt = Date.now();
    try {
      const r = await cam.current.recordAsync({ maxDuration: 900 });
      setRecording(false);
      if (!r?.uri) return;
      // الفيديو يدخل نفس طابور الصور: يتختم ثم ينحفظ في صور التطبيق والمعرض
      const l = loc.current;
      const dm = await videoDims(r.uri);
      setQueue(q => [...q, {
        id: uid(), rawUri: r.uri, w: dm.w, h: dm.h, duration: dm.dur, video: true, placeId: st.currentPlaceId, stamp: st.stamp.enabled,
        info: { takenAt: startedAt, lat: l?.coords.latitude, lng: l?.coords.longitude, accuracy: l?.coords.accuracy ?? undefined, placeText, project: st.projectName, area: st.areaName, supervisor: st.supervisorName },
      }]);
    } catch (e: any) {
      setRecording(false);
      Alert.alert('الفيديو', String(e?.message || e));
    }
  };

  // الصلاحيات تُطلب مرة واحدة فقط عند أول فتح
  useEffect(() => {
    (async () => {
      if (!camPerm?.granted) await reqCam();
      const l = await Location.requestForegroundPermissionsAsync();
      setLocOk(l.granted);
      if (st.saveToGallery) { try { await MediaLibrary.requestPermissionsAsync(true); } catch {} }
    })();
  }, []);

  // تتبع الموقع بشكل مستمر حتى يكون جاهز لحظة التصوير
  useEffect(() => {
    if (!locOk || !focused) return;
    let sub: Location.LocationSubscription | null = null;
    (async () => {
      const last = await Location.getLastKnownPositionAsync();
      if (last) { loc.current = last; setGps(`±${Math.round(last.coords.accuracy || 0)}m`); }
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Highest, timeInterval: 2000, distanceInterval: 1 }, p => {
        loc.current = p;
        setGps(`${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}  ±${Math.round(p.coords.accuracy || 0)}m`);
      });
    })();
    return () => { sub?.remove(); };
  }, [locOk, focused]);

  const placeText = placePath(data.places, st.currentPlaceId);

  const shoot = useCallback(async () => {
    if (!cam.current || busyShot) return;
    setBusyShot(true);
    try {
      const pic = await cam.current.takePictureAsync({ quality: st.photoQuality, exif: false });
      const l = loc.current;
      const takenAt = Date.now();
      const p: Pending = {
        id: uid(), rawUri: pic.uri, w: pic.width, h: pic.height, placeId: st.currentPlaceId, stamp: st.stamp.enabled,
        info: {
          takenAt, lat: l?.coords.latitude, lng: l?.coords.longitude, accuracy: l?.coords.accuracy ?? undefined,
          placeText, project: st.projectName, area: st.areaName, supervisor: st.supervisorName,
        },
      };
      setQueue(q => [...q, p]);
    } catch (e: any) { console.warn(e); }
    finally { setBusyShot(false); }
  }, [busyShot, st, placeText]);

  // استيراد صور من معرض الجوال (مع الختم أو بدونه، ومع إزالة الختم القديم اللي عليها أو بدون)
  const importGallery = useCallback(async (withStamp?: boolean, removeStamp?: boolean) => {
    if (withStamp === undefined) {
      if (!st.stamp.enabled && !canErase) return importGallery(false, false);
      setAskImport(true);
      return;
    }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: 0, exif: true, quality: 1 });
    if (r.canceled || !r.assets?.length) return;
    const items: Pending[] = [];
    for (const a of r.assets) {
      if (a.type === 'video') {
        const dm = await videoDims(a.uri, a.width, a.height);
        items.push({
          id: uid(), rawUri: a.uri, w: dm.w, h: dm.h, duration: dm.dur || Math.round((a.duration || 0) / 1000), video: true, placeId: st.currentPlaceId, stamp: withStamp, fromGallery: true,
          info: { takenAt: Date.now(), placeText, project: st.projectName, area: st.areaName, supervisor: st.supervisorName },
        });
        continue;
      }
      let w = a.width, h = a.height;
      if (!w || !h) ({ w, h } = await imageSize(a.uri));
      const e: any = a.exif || {};
      const lat = exifCoord(e.GPSLatitude, e.GPSLatitudeRef);
      const lng = exifCoord(e.GPSLongitude, e.GPSLongitudeRef);
      items.push({
        id: uid(), rawUri: a.uri, w: w || 1080, h: h || 1440, placeId: st.currentPlaceId, stamp: withStamp, fromGallery: true,
        info: {
          takenAt: exifDate(e) ?? Date.now(), lat, lng, accuracy: undefined,
          placeText, project: st.projectName, area: st.areaName, supervisor: st.supervisorName,
        },
      });
    }
    const timed = withStamp ? applyStampTime(items, stampTime) : items;
    // إزالة الختم القديم للصور فقط، الفيديو يروح مباشرة
    const imgs = timed.filter(p => !p.video), vids = timed.filter(p => p.video);
    if (removeStamp && imgs.length) { setEraseJob(imgs); if (vids.length) setQueue(q => [...q, ...vids]); }
    else setQueue(q => [...q, ...timed]);
  }, [st, placeText, canErase, stampTime]);

  // بعد شاشة إزالة الختم: الصور اللي انمسح ختمها تاخذ النسخة النظيفة
  const eraseDone = (out: (string | null)[]) => {
    const items = (eraseJob || []).map((p, i) => {
      const u = out[i];
      if (!u) return p;
      FS.deleteAsync(p.rawUri, { idempotent: true }).catch(() => {});
      return { ...p, rawUri: u, cleaned: true };
    });
    setEraseJob(null);
    setQueue(q => [...q, ...items]);
  };
  const eraseCancel = () => {
    (eraseJob || []).forEach(p => FS.deleteAsync(p.rawUri, { idempotent: true }).catch(() => {}));
    setEraseJob(null);
  };
  const pickImport = (withStamp: boolean) => { setAskImport(false); importGallery(withStamp, removeOld); };

  // طلب استيراد قادم من شاشة الصور
  useEffect(() => {
    if (route?.params?.importGallery) {
      navigation.setParams({ importGallery: undefined });
      importGallery();
    }
  }, [route?.params?.importGallery]);

  // معالجة الصور بالتسلسل: رسم الختم ثم الحفظ مباشرة بدون سؤال
  const current = queue[0];
  const outW = current ? Math.min(current.video ? 1080 : 1920, current.w) : 0;
  const viewW = SW;
  const viewH = current ? (viewW * current.h) / current.w : 0;

  const onStampImageLoad = () => imgLoaded.current();

  useEffect(() => {
    if (!current) return;
    let cancelled = false;
    (async () => {
      if (current.video) { await processVideo(current, () => cancelled); if (!cancelled) setQueue(q => q.slice(1)); return; }
      if (current.stamp) {
        await new Promise<void>(res => { imgLoaded.current = res; setTimeout(res, 2500); });
        // نعطي أندرويد وقت يرسم الصورة كاملة قبل الالتقاط (كانت تنلقط وهي لسا شفافة فتطلع داكنة)
        await new Promise(r => setTimeout(r, 350));
      }
      if (cancelled) return;
      let finalTmp = current.rawUri;
      try {
        if (current.stamp) {
          finalTmp = await captureRef(stampRef, { format: 'jpg', quality: 0.9, result: 'tmpfile', width: outW, height: Math.round((outW * current.h) / current.w) });
        }
      } catch (e) { console.warn('stamp failed, saving raw', e); }
      try {
        // صورة من المعرض بدون ختم ولا تعديل موجودة أصلاً بالمعرض، فلا نكررها
        const uri = await persistPhoto(finalTmp, current.id, st.saveToGallery && !(current.fromGallery && !current.stamp && !current.cleaned));
        update(d => ({
          ...d,
          photos: [{ id: current.id, uri, takenAt: current.info.takenAt, lat: current.info.lat, lng: current.info.lng, accuracy: current.info.accuracy, placeId: current.placeId, width: current.w, height: current.h, lightFixed: true }, ...d.photos],
        }));
        setLastUri(uri); setLastIsVideo(false);
        setCount(c => c + 1);
        FS.deleteAsync(current.rawUri, { idempotent: true }).catch(() => {});
        if (finalTmp !== current.rawUri) FS.deleteAsync(finalTmp, { idempotent: true }).catch(() => {});
      } catch (e) { console.warn('save failed', e); }
      if (!cancelled) setQueue(q => q.slice(1));
    })();
    return () => { cancelled = true; };
  }, [current?.id]);

  /** فيديو: نرسم الختم كصورة شفافة بمقاس الفيديو، ونطبعها على كل الإطارات، ثم نحفظه في صور التطبيق والمعرض */
  async function processVideo(cur: Pending, isCancelled: () => boolean) {
    let final = cur.rawUri;
    let stamped = false;
    if (cur.stamp) {
      if (!VideoStamp) {
        Alert.alert('ختم الفيديو', 'أداة ختم الفيديو مو موجودة في هذي النسخة. حدّث التطبيق. الفيديو بينحفظ بدون ختم.');
      } else {
        try {
          setVideoNote('جاري ختم الفيديو… (يأخذ وقت حسب طوله)');
          await new Promise(r => setTimeout(r, 450));
          if (isCancelled()) return;
          const png = await captureRef(stampRef, { format: 'png', quality: 1, result: 'tmpfile', width: outW, height: Math.round((outW * cur.h) / cur.w) });
          const out = FS.cacheDirectory + cur.id + '_s.mp4';
          final = await VideoStamp.stamp(cur.rawUri, png, out);
          stamped = true;
          FS.deleteAsync(png, { idempotent: true }).catch(() => {});
        } catch (e: any) {
          console.warn('video stamp', e);
          Alert.alert('ختم الفيديو', 'ما قدرت أختم هذا الفيديو، انحفظ بدون ختم.\n' + String(e?.message || e));
        }
      }
    }
    try {
      setVideoNote('جاري حفظ الفيديو…');
      const saved = await persistVideo(final, cur.id, (st.saveToGallery || !cur.fromGallery) && !(cur.fromGallery && !stamped));
      update(d => ({
        ...d,
        photos: [{ id: cur.id, uri: saved.uri, thumbUri: saved.thumbUri, kind: 'video', duration: cur.duration, takenAt: cur.info.takenAt, lat: cur.info.lat, lng: cur.info.lng, accuracy: cur.info.accuracy, placeId: cur.placeId, width: cur.w, height: cur.h, lightFixed: true }, ...d.photos],
      }));
      setLastUri(saved.thumbUri || null); setLastIsVideo(!saved.thumbUri);
      setCount(c => c + 1);
      setVideoNote(stamped ? '✅ انحفظ الفيديو بالختم في صور التطبيق والمعرض' : '✅ انحفظ الفيديو في صور التطبيق');
      setTimeout(() => setVideoNote(null), 3500);
      if (!cur.fromGallery || stamped) FS.deleteAsync(cur.rawUri, { idempotent: true }).catch(() => {});
      if (final !== cur.rawUri) FS.deleteAsync(final, { idempotent: true }).catch(() => {});
    } catch (e: any) {
      setVideoNote(null);
      Alert.alert('الفيديو', 'ما انحفظ الفيديو: ' + String(e?.message || e));
    }
  }

  if (!camPerm) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  if (!camPerm.granted) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 12 }}>
        <Text style={{ fontSize: 16, textAlign: 'center' }}>التطبيق يحتاج صلاحية الكاميرا مرة واحدة فقط</Text>
        <Btn title="السماح بالكاميرا" onPress={reqCam} />
        <Btn title="فتح الإعدادات" kind="ghost" onPress={() => Linking.openSettings()} />
      </View>
    );
  }

  const previewInfo: StampInfo = {
    takenAt: Date.now(), lat: loc.current?.coords.latitude, lng: loc.current?.coords.longitude, accuracy: loc.current?.coords.accuracy ?? undefined,
    placeText, project: st.projectName, area: st.areaName, supervisor: st.supervisorName,
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {/* منطقة رسم الختم (خارج الشاشة) */}
      {current?.stamp && (
        <View ref={stampRef} collapsable={false} style={{ position: 'absolute', left: 0, top: 0, width: viewW, height: viewH, backgroundColor: current.video ? 'transparent' : '#000' }}>
          {!current.video && <Image source={{ uri: current.rawUri }} style={{ width: viewW, height: viewH, opacity: 1 }} fadeDuration={0} onLoad={onStampImageLoad} />}
          <StampOverlay st={st.stamp} info={current.info} width={viewW} />
        </View>
      )}

      <View style={{ flex: 1 }} {...pinchPan.panHandlers}>
        {focused ? <CameraView ref={cam} style={{ flex: 1 }} facing={facing} flash={flash} animateShutter zoom={zoom} mode={mode}
          mute={mode === 'video' && !micPerm?.granted} videoQuality="1080p" /> : <View style={{ flex: 1 }} />}
      </View>

      {/* معاينة الختم على الشاشة */}
      {/* الختم يبان دائماً: صورة أو فيديو (وفي الفيديو ينطبع على كل الإطارات بعد التسجيل) */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 200, height: 160 }}>
        <StampOverlay st={{ ...st.stamp, position: 'bottom' }} info={previewInfo} width={SW} />
      </View>

      {/* التكبير + صورة/فيديو */}
      <View style={styles.controls}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, direction: 'ltr' }}>
          <TouchableOpacity onPress={() => setZoom(z => Math.max(0, Math.round((z - 0.1) * 100) / 100))} hitSlop={8} style={styles.zbtn}><Text style={styles.zt}>−</Text></TouchableOpacity>
          <View ref={barRef} collapsable={false} style={styles.bar} {...barPan.panHandlers}
            onLayout={e => { barW.current = e.nativeEvent.layout.width || 1; barRef.current?.measureInWindow((x: number) => { barX.current = x; }); }}>
            <View style={[styles.barFill, { width: `${zoom * 100}%` }]} />
            <View style={[styles.knob, { left: `${zoom * 100}%` }]} />
          </View>
          <TouchableOpacity onPress={() => setZoom(z => Math.min(1, Math.round((z + 0.1) * 100) / 100))} hitSlop={8} style={styles.zbtn}><Text style={styles.zt}>+</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => setZoom(0)} style={[styles.zbtn, { width: 44 }]}><Text style={{ color: '#ffd43b', fontSize: 12, fontWeight: '700' }}>{zoom ? Math.round(zoom * 100) + '%' : '1×'}</Text></TouchableOpacity>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 8 }}>
          <TouchableOpacity onPress={() => switchMode('picture')} style={[styles.modeBtn, mode === 'picture' && styles.modeOn]}><Text style={[styles.modeT, mode === 'picture' && { color: '#000' }]}>📷 صورة</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => switchMode('video')} style={[styles.modeBtn, mode === 'video' && styles.modeOn]}><Text style={[styles.modeT, mode === 'video' && { color: '#000' }]}>🎥 فيديو</Text></TouchableOpacity>
        </View>
      </View>
      {recording && <View style={[styles.rec, { top: ins.top + 70 }]}><View style={styles.recDot} /><Text style={{ color: '#fff', fontWeight: '700' }}>{String(Math.floor(recSec / 60)).padStart(2, '0')}:{String(recSec % 60).padStart(2, '0')}</Text></View>}
      {videoNote && <Text style={[styles.saving, { bottom: 210 }]}>{videoNote}</Text>}
      <Text pointerEvents="none" style={styles.hint}>{mode === 'video' && !micPerm?.granted ? 'الفيديو بدون صوت (ما فيه صلاحية المايك)' : 'قرّب بإصبعين للتكبير'}</Text>

      {/* الشريط العلوي */}
      <View style={[styles.top, { top: ins.top + 8 }]}>
        <TouchableOpacity onPress={() => setPickPlace(true)} style={styles.placeBtn}>
          <Text style={{ color: '#fff', fontSize: 14 }} numberOfLines={1}>📍 {placeText || 'اختر الموقع (الزون / المرفق)'}</Text>
        </TouchableOpacity>
        <Text style={{ color: locOk ? '#b2f2bb' : '#ffa8a8', fontSize: 12, marginTop: 4 }}>{locOk ? 'GPS ' + gps : 'صلاحية الموقع غير مفعلة'}</Text>
      </View>

      {/* الأزرار السفلية */}
      <View style={styles.bottom}>
        <TouchableOpacity onPress={() => navigation.navigate('الصور')} style={styles.thumb}>
          {lastUri && !lastIsVideo ? <Image source={{ uri: lastUri }} style={{ width: 54, height: 54, borderRadius: 8 }} /> : <Text style={{ color: '#fff', fontSize: lastIsVideo ? 24 : 14 }}>{lastIsVideo ? '🎬' : 'الصور'}</Text>}
          {count > 0 && <View style={styles.counter}><Text style={{ color: '#fff', fontSize: 11 }}>{count}</Text></View>}
        </TouchableOpacity>
        <TouchableOpacity onPress={() => importGallery()} style={[styles.side, recording && { opacity: 0.3 }]} disabled={recording}>
          <Text style={{ fontSize: 22 }}>🗂</Text>
          <Text style={styles.sideTxt}>المعرض</Text>
        </TouchableOpacity>
        {mode === 'picture' ? (
          <TouchableOpacity onPress={shoot} style={styles.shutter} activeOpacity={0.6}>
            <View style={[styles.shutterInner, busyShot && { backgroundColor: '#ccc' }]} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={record} style={styles.shutter} activeOpacity={0.6}>
            <View style={recording ? styles.stopInner : styles.recInner} />
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={() => setFlash(f => (f === 'off' ? 'on' : f === 'on' ? 'auto' : 'off'))} style={styles.side}>
          <Text style={{ fontSize: 22 }}>⚡</Text>
          <Text style={styles.sideTxt}>{flash === 'off' ? 'إيقاف' : flash === 'on' ? 'تشغيل' : 'تلقائي'}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => { setZoom(0); setFacing(f => (f === 'back' ? 'front' : 'back')); }} style={[styles.side, recording && { opacity: 0.3 }]} disabled={recording}>
          <Text style={{ fontSize: 22 }}>🔄</Text>
          <Text style={styles.sideTxt}>قلب</Text>
        </TouchableOpacity>
      </View>
      {queue.length > 0 && <Text style={styles.saving}>جاري الحفظ… ({queue.length})</Text>}

      {/* سؤال الاستيراد من المعرض */}
      <Modal visible={askImport} transparent animationType="fade" onRequestClose={() => setAskImport(false)} statusBarTranslucent navigationBarTranslucent>
        <View style={styles.dim}>
          <ScrollView style={{ flexGrow: 0, maxHeight: '100%' }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: ins.top + 10 }} keyboardShouldPersistTaps="handled">
          <View style={styles.sheet}>
            <Text style={{ fontSize: 17, fontWeight: '700', marginBottom: 4 }}>استيراد من المعرض</Text>
            {canErase && (
              <TouchableOpacity activeOpacity={0.7} onPress={() => update(d => ({ ...d, settings: { ...d.settings, removeImportStamp: !d.settings.removeImportStamp } }))}
                style={[styles.opt, removeOld && { borderColor: C.primary, backgroundColor: C.primaryLight }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: '600' }}>🧽 إزالة أي ختم موجود بالصورة</Text>
                  <Text style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>يمسح التاريخ والموقع والشعارات اللي على الصورة من قبل، وتقدر تعدّل مكان المسح قبل الحفظ</Text>
                </View>
                <Switch value={removeOld} onValueChange={v => update(d => ({ ...d, settings: { ...d.settings, removeImportStamp: v } }))} />
              </TouchableOpacity>
            )}
            {st.stamp.enabled ? (
              <>
                <Text style={{ color: C.muted, marginTop: 6 }}>تبغى تضيف ختمك على الصور المستوردة؟</Text>
                <StampTimeBox value={stampTime} onChange={setStampTime} />
                <Btn title="بالختم" onPress={() => pickImport(true)} />
                <Btn kind="light" title="بدون ختم" onPress={() => pickImport(false)} />
              </>
            ) : (
              <Btn title="اختيار الصور" onPress={() => pickImport(false)} />
            )}
            <Btn kind="ghost" title="إلغاء" onPress={() => setAskImport(false)} />
          </View>
          </ScrollView>
        </View>
      </Modal>

      {eraseJob && <StampEraseModal items={eraseJob.map(p => ({ uri: p.rawUri, w: p.w, h: p.h }))} onDone={eraseDone} onCancel={eraseCancel} />}

      <PlacePicker visible={pickPlace} onClose={() => setPickPlace(false)} allowNone
        onPick={id => update(d => ({ ...d, settings: { ...d.settings, currentPlaceId: id } }))} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  side: { alignItems: 'center', justifyContent: 'center', minWidth: 56, minHeight: 56 },
  sideTxt: { color: '#fff', fontSize: 11, marginTop: 2 },
  placeBtn: { backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, maxWidth: '100%' },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 110, backgroundColor: 'rgba(0,0,0,0.5)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff' },
  thumb: { width: 58, height: 58, borderRadius: 10, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  counter: { position: 'absolute', top: -6, right: -6, backgroundColor: C.primary, borderRadius: 10, minWidth: 20, alignItems: 'center', paddingHorizontal: 4 },
  dim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: '#fff', borderRadius: 14, padding: 16, gap: 10 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 10 },
  controls: { position: 'absolute', left: 0, right: 0, bottom: 112 },
  bar: { flex: 1, height: 28, justifyContent: 'center' },
  barFill: { position: 'absolute', left: 0, height: 4, borderRadius: 2, backgroundColor: '#ffd43b' },
  knob: { position: 'absolute', width: 18, height: 18, borderRadius: 9, marginLeft: -9, backgroundColor: '#fff', borderWidth: 2, borderColor: '#ffd43b' },
  zbtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  zt: { color: '#fff', fontSize: 20, fontWeight: '700' },
  modeBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)' },
  modeOn: { backgroundColor: '#ffd43b' },
  modeT: { color: '#fff', fontSize: 13, fontWeight: '600' },
  recInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#e03131' },
  stopInner: { width: 30, height: 30, borderRadius: 5, backgroundColor: '#e03131' },
  rec: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 14 },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#e03131' },
  hint: { position: 'absolute', bottom: 190, alignSelf: 'center', color: 'rgba(255,255,255,0.7)', fontSize: 11 },
  saving: { position: 'absolute', bottom: 222, alignSelf: 'center', color: '#fff', backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 10, borderRadius: 8 },
});
