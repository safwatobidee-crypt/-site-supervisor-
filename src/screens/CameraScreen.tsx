import React, { useEffect, useRef, useState, useCallback } from 'react';
import { View, Text, TouchableOpacity, Image, useWindowDimensions, StyleSheet, Linking, Modal, Switch } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import * as MediaLibrary from 'expo-media-library/legacy';
import { captureRef } from 'react-native-view-shot';
import * as FS from 'expo-file-system/legacy';
import { useIsFocused } from '@react-navigation/native';
import { useStore } from '../store';
import { StampOverlay, StampInfo } from '../stamp';
import { PlacePicker } from '../PlacePicker';
import { persistPhoto } from '../photoService';
import { uid, placePath } from '../util';
import { Btn, C } from '../ui';
import { feat } from '../features';
import { StampEraseModal } from '../StampEraseModal';

interface Pending { id: string; rawUri: string; w: number; h: number; info: StampInfo; placeId: string | null; stamp: boolean; fromGallery?: boolean; cleaned?: boolean }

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
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 0, exif: true, quality: 1 });
    if (r.canceled || !r.assets?.length) return;
    const items: Pending[] = [];
    for (const a of r.assets) {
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
    if (removeStamp) setEraseJob(items);
    else setQueue(q => [...q, ...items]);
  }, [st, placeText, canErase]);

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
  const outW = current ? Math.min(1920, current.w) : 0;
  const viewW = SW;
  const viewH = current ? (viewW * current.h) / current.w : 0;

  const onStampImageLoad = () => imgLoaded.current();

  useEffect(() => {
    if (!current) return;
    let cancelled = false;
    (async () => {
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
        setLastUri(uri);
        setCount(c => c + 1);
        FS.deleteAsync(current.rawUri, { idempotent: true }).catch(() => {});
        if (finalTmp !== current.rawUri) FS.deleteAsync(finalTmp, { idempotent: true }).catch(() => {});
      } catch (e) { console.warn('save failed', e); }
      if (!cancelled) setQueue(q => q.slice(1));
    })();
    return () => { cancelled = true; };
  }, [current?.id]);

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
        <View ref={stampRef} collapsable={false} style={{ position: 'absolute', left: 0, top: 0, width: viewW, height: viewH, backgroundColor: '#000' }}>
          <Image source={{ uri: current.rawUri }} style={{ width: viewW, height: viewH, opacity: 1 }} fadeDuration={0} onLoad={onStampImageLoad} />
          <StampOverlay st={st.stamp} info={current.info} width={viewW} />
        </View>
      )}

      {focused ? <CameraView ref={cam} style={{ flex: 1 }} facing={facing} flash={flash} animateShutter /> : <View style={{ flex: 1 }} />}

      {/* معاينة الختم على الشاشة */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 110, height: 160 }}>
        <StampOverlay st={{ ...st.stamp, position: 'bottom' }} info={previewInfo} width={SW} />
      </View>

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
          {lastUri ? <Image source={{ uri: lastUri }} style={{ width: 54, height: 54, borderRadius: 8 }} /> : <Text style={{ color: '#fff' }}>الصور</Text>}
          {count > 0 && <View style={styles.counter}><Text style={{ color: '#fff', fontSize: 11 }}>{count}</Text></View>}
        </TouchableOpacity>
        <TouchableOpacity onPress={() => importGallery()} style={styles.side}>
          <Text style={{ fontSize: 22 }}>🗂</Text>
          <Text style={styles.sideTxt}>المعرض</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={shoot} style={styles.shutter} activeOpacity={0.6}>
          <View style={[styles.shutterInner, busyShot && { backgroundColor: '#ccc' }]} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setFlash(f => (f === 'off' ? 'on' : f === 'on' ? 'auto' : 'off'))} style={styles.side}>
          <Text style={{ fontSize: 22 }}>⚡</Text>
          <Text style={styles.sideTxt}>{flash === 'off' ? 'إيقاف' : flash === 'on' ? 'تشغيل' : 'تلقائي'}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setFacing(f => (f === 'back' ? 'front' : 'back'))} style={styles.side}>
          <Text style={{ fontSize: 22 }}>🔄</Text>
          <Text style={styles.sideTxt}>قلب</Text>
        </TouchableOpacity>
      </View>
      {queue.length > 0 && <Text style={styles.saving}>جاري الحفظ… ({queue.length})</Text>}

      {/* سؤال الاستيراد من المعرض */}
      <Modal visible={askImport} transparent animationType="fade" onRequestClose={() => setAskImport(false)}>
        <View style={styles.dim}>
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
                <Btn title="بالختم" onPress={() => pickImport(true)} />
                <Btn kind="light" title="بدون ختم" onPress={() => pickImport(false)} />
              </>
            ) : (
              <Btn title="اختيار الصور" onPress={() => pickImport(false)} />
            )}
            <Btn kind="ghost" title="إلغاء" onPress={() => setAskImport(false)} />
          </View>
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
  saving: { position: 'absolute', bottom: 118, alignSelf: 'center', color: '#fff', backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 10, borderRadius: 8 },
});
