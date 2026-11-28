import React, { useEffect, useRef, useState, useCallback } from 'react';
import { View, Text, TouchableOpacity, Image, useWindowDimensions, StyleSheet, Linking } from 'react-native';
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

interface Pending { id: string; rawUri: string; w: number; h: number; info: StampInfo; placeId: string | null }

export default function CameraScreen({ navigation }: any) {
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
        id: uid(), rawUri: pic.uri, w: pic.width, h: pic.height, placeId: st.currentPlaceId,
        info: {
          takenAt, lat: l?.coords.latitude, lng: l?.coords.longitude, accuracy: l?.coords.accuracy ?? undefined,
          placeText, project: st.projectName, area: st.areaName, supervisor: st.supervisorName,
        },
      };
      setQueue(q => [...q, p]);
    } catch (e: any) { console.warn(e); }
    finally { setBusyShot(false); }
  }, [busyShot, st, placeText]);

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
      await new Promise<void>(res => { imgLoaded.current = res; setTimeout(res, 2500); });
      await new Promise(r => setTimeout(r, 120));
      if (cancelled) return;
      let finalTmp = current.rawUri;
      try {
        if (st.stamp.enabled) {
          finalTmp = await captureRef(stampRef, { format: 'jpg', quality: 0.9, result: 'tmpfile', width: outW, height: Math.round((outW * current.h) / current.w) });
        }
      } catch (e) { console.warn('stamp failed, saving raw', e); }
      try {
        const uri = await persistPhoto(finalTmp, current.id, st.saveToGallery);
        update(d => ({
          ...d,
          photos: [{ id: current.id, uri, takenAt: current.info.takenAt, lat: current.info.lat, lng: current.info.lng, accuracy: current.info.accuracy, placeId: current.placeId, width: current.w, height: current.h }, ...d.photos],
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
      {current && (
        <View ref={stampRef} collapsable={false} style={{ position: 'absolute', left: 0, top: 0, width: viewW, height: viewH, backgroundColor: '#000' }}>
          <Image source={{ uri: current.rawUri }} style={{ width: viewW, height: viewH }} onLoad={onStampImageLoad} />
          <StampOverlay st={st.stamp} info={current.info} width={viewW} />
        </View>
      )}

      {focused && <CameraView ref={cam} style={{ flex: 1 }} facing={facing} flash={flash} animateShutter />}

      {/* معاينة الختم على الشاشة */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 110, height: 160 }}>
        <StampOverlay st={{ ...st.stamp, position: 'bottom' }} info={previewInfo} width={SW} />
      </View>

      {/* الشريط العلوي */}
      <View style={styles.top}>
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
        <TouchableOpacity onPress={shoot} style={styles.shutter} activeOpacity={0.6}>
          <View style={[styles.shutterInner, busyShot && { backgroundColor: '#ccc' }]} />
        </TouchableOpacity>
        <View style={{ gap: 10, alignItems: 'center' }}>
          <TouchableOpacity onPress={() => setFlash(f => (f === 'off' ? 'on' : f === 'on' ? 'auto' : 'off'))}>
            <Text style={{ color: '#fff', fontSize: 13 }}>⚡ {flash === 'off' ? 'إيقاف' : flash === 'on' ? 'تشغيل' : 'تلقائي'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setFacing(f => (f === 'back' ? 'front' : 'back'))}>
            <Text style={{ color: '#fff', fontSize: 13 }}>🔄 قلب</Text>
          </TouchableOpacity>
        </View>
      </View>
      {queue.length > 0 && <Text style={styles.saving}>جاري الحفظ… ({queue.length})</Text>}

      <PlacePicker visible={pickPlace} onClose={() => setPickPlace(false)} allowNone
        onPick={id => update(d => ({ ...d, settings: { ...d.settings, currentPlaceId: id } }))} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', top: 40, left: 12, right: 12, alignItems: 'center' },
  placeBtn: { backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, maxWidth: '100%' },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 110, backgroundColor: 'rgba(0,0,0,0.5)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff' },
  thumb: { width: 58, height: 58, borderRadius: 10, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  counter: { position: 'absolute', top: -6, right: -6, backgroundColor: C.primary, borderRadius: 10, minWidth: 20, alignItems: 'center', paddingHorizontal: 4 },
  saving: { position: 'absolute', bottom: 118, alignSelf: 'center', color: '#fff', backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 10, borderRadius: 8 },
});
