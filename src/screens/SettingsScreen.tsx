import React, { useState } from 'react';
import { View, Text, ScrollView, Image, Switch, Alert, useWindowDimensions } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FS from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import { useStore, EXPORT_DIR } from '../store';
import { Btn, Row, Chip, Field, H, s, Muted, Card, C, KScroll } from '../ui';
import { StampOverlay, stampLogos } from '../stamp';
import { StampSettings, Settings, StampLogo } from '../types';
import { placePath, fmtDate, uid } from '../util';
import { shareFile } from '../exporter';
import { checkUpdate, downloadAndInstall, currentBuild } from '../updater';
import { cleanKey, testKey } from '../ai';

const COLORS = ['#000000', '#ffffff', '#7a4b1f', '#1c3d5a', '#2b8a3e', '#c92a2a', '#f08c00', '#495057', '#1971c2', '#e8d5b5'];

function Stepper({ label, value, onChange, step, min, max, fmt }: { label: string; value: number; onChange: (v: number) => void; step: number; min: number; max: number; fmt?: (v: number) => string }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginBottom: 8, flexWrap: 'nowrap' }}>
      <Text style={{ flex: 1 }}>{label}</Text>
      <Btn small kind="light" title="−" onPress={() => onChange(Math.max(min, +(value - step).toFixed(2)))} />
      <Text style={{ width: 54, textAlign: 'center' }}>{fmt ? fmt(value) : value}</Text>
      <Btn small kind="light" title="+" onPress={() => onChange(Math.min(max, +(value + step).toFixed(2)))} />
    </Row>
  );
}

export default function SettingsScreen() {
  const { data, update, replaceAll } = useStore();
  const { width } = useWindowDimensions();
  const S = data.settings;
  const st = S.stamp;
  const setS = (p: Partial<Settings>) => update(d => ({ ...d, settings: { ...d.settings, ...p } }));
  const setSt = (p: Partial<StampSettings>) => update(d => ({ ...d, settings: { ...d.settings, stamp: { ...d.settings.stamp, ...p } } }));
  const [showKey, setShowKey] = useState(false);
  const [hexBg, setHexBg] = useState(st.bgColor);
  const [hexTx, setHexTx] = useState(st.textColor);
  const applyHex = (v: string, k: 'bgColor' | 'textColor') => {
    const h = v.trim().startsWith('#') ? v.trim() : '#' + v.trim();
    if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(h)) return Alert.alert('لون غير صحيح', 'اكتب اللون مثل #1c3d5a');
    setSt({ [k]: h } as any);
  };

  const logos = stampLogos(st);
  const setLogos = (l: StampLogo[]) => setSt({ logos: l, logoUri: null });
  const addLogos = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsMultipleSelection: true, selectionLimit: 6 });
    if (r.canceled) return;
    const added: StampLogo[] = [];
    for (const a of r.assets) {
      const id = uid();
      const dest = FS.documentDirectory + 'logo_' + id + '.png';
      await FS.copyAsync({ from: a.uri, to: dest });
      added.push({ id, uri: dest, scale: 1 });
    }
    setSt({ logos: [...logos, ...added], logoUri: null, showLogo: true });
  };
  const moveLogo = (i: number, dir: -1 | 1) => {
    const j = i + dir; if (j < 0 || j >= logos.length) return;
    const l = [...logos]; [l[i], l[j]] = [l[j], l[i]]; setLogos(l);
  };

  const backup = async () => {
    const uri = EXPORT_DIR + `backup_${fmtDate(Date.now())}.json`;
    await FS.writeAsStringAsync(uri, JSON.stringify(data));
    await shareFile(uri, 'application/json', 'نسخة احتياطية');
  };
  const restore = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (r.canceled) return;
    try {
      const d = JSON.parse(await FS.readAsStringAsync(r.assets[0].uri));
      if (!d.places || !d.settings) throw new Error('ملف غير صالح');
      Alert.alert('استرجاع', 'سيتم استبدال كل البيانات الحالية (الصور نفسها لا تُنقل بالنسخة). متأكد؟', [{ text: 'إلغاء' }, { text: 'استرجاع', onPress: () => replaceAll(d) }]);
    } catch (e: any) { Alert.alert('خطأ', e.message); }
  };

  const pw = width - 24;
  return (
    <KScroll style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <H>البيانات الأساسية</H>
      <Field label="اسم المشرف" value={S.supervisorName} onChangeText={t => setS({ supervisorName: t })} />
      <Field label="اسم المشروع" value={S.projectName} onChangeText={t => setS({ projectName: t })} />
      <Field label="المنطقة" value={S.areaName} onChangeText={t => setS({ areaName: t })} />

      <H>الختم على الصور</H>
      <View style={{ width: pw, height: pw * 0.75, backgroundColor: '#8a9a7b', borderRadius: 8, overflow: 'hidden', marginBottom: 10 }}>
        <Text style={{ color: '#fff', textAlign: 'center', marginTop: 40 }}>معاينة</Text>
        <StampOverlay st={st} width={pw} info={{ takenAt: Date.now(), lat: 22.123456, lng: 39.123456, accuracy: 4, placeText: placePath(data.places, S.currentPlaceId) || 'زون 3 - الملكية / السكن الملكي', project: S.projectName, area: S.areaName, supervisor: S.supervisorName }} />
      </View>
      <Row style={{ justifyContent: 'space-between' }}><Text>تفعيل الختم</Text><Switch value={st.enabled} onValueChange={v => setSt({ enabled: v })} /></Row>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontWeight: '700' }}>الشعارات ({logos.length})</Text>
          <Btn small title="+ إضافة شعار" onPress={addLogos} />
        </Row>
        {logos.length === 0 && <Muted>لا يوجد شعار. تقدر تضيف أكثر من شعار (مثلاً شعار الجهة وشعار الشركة).</Muted>}
        {logos.map((l, i) => (
          <Row key={l.id} style={{ marginTop: 8, flexWrap: 'nowrap' }}>
            <Image source={{ uri: l.uri }} style={{ width: 48, height: 48, resizeMode: 'contain', backgroundColor: '#eee', borderRadius: 6 }} />
            <Btn small kind="light" title="−" onPress={() => setLogos(logos.map(x => x.id === l.id ? { ...x, scale: Math.max(0.3, +(x.scale - 0.1).toFixed(2)) } : x))} />
            <Text style={{ width: 44, textAlign: 'center' }}>{Math.round(l.scale * 100)}%</Text>
            <Btn small kind="light" title="+" onPress={() => setLogos(logos.map(x => x.id === l.id ? { ...x, scale: Math.min(3, +(x.scale + 0.1).toFixed(2)) } : x))} />
            <Btn small kind="light" title="▶" onPress={() => moveLogo(i, -1)} />
            <Btn small kind="light" title="◀" onPress={() => moveLogo(i, 1)} />
            <Btn small kind="ghost" title="حذف" onPress={() => setLogos(logos.filter(x => x.id !== l.id))} />
          </Row>
        ))}
        <Muted style={{ marginTop: 6 }}>يفضّل صور PNG بخلفية شفافة. الأسهم ترتّب الشعارات.</Muted>
      </Card>
      <Text style={s.label}>مكان الشعارات</Text>
      <Row style={{ marginBottom: 8 }}>
        <Chip label="يمين النص" active={(st.logoSide || 'start') === 'start'} onPress={() => setSt({ logoSide: 'start' })} />
        <Chip label="يسار النص" active={st.logoSide === 'end'} onPress={() => setSt({ logoSide: 'end' })} />
      </Row>
      <Text style={s.label}>محاذاة النص</Text>
      <Row style={{ marginBottom: 8 }}>
        <Chip label="يمين" active={(st.textAlign || 'right') === 'right'} onPress={() => setSt({ textAlign: 'right' })} />
        <Chip label="وسط" active={st.textAlign === 'center'} onPress={() => setSt({ textAlign: 'center' })} />
        <Chip label="يسار" active={st.textAlign === 'left'} onPress={() => setSt({ textAlign: 'left' })} />
      </Row>
      <Text style={s.label}>شكل الختم</Text>
      <Row style={{ marginBottom: 8 }}>
        <Chip label="شريط بعرض الصورة" active={!st.floating} onPress={() => setSt({ floating: false })} />
        <Chip label="بطاقة بحواف دائرية" active={!!st.floating} onPress={() => setSt({ floating: true })} />
      </Row>
      {st.floating && <>
        <Stepper label="استدارة الحواف" value={st.cornerRadius ?? 12} step={2} min={0} max={30} onChange={v => setSt({ cornerRadius: v })} />
        <Stepper label="البعد عن الحافة" value={st.margin ?? 12} step={2} min={0} max={40} onChange={v => setSt({ margin: v })} />
      </>}
      <Text style={s.label}>نوع الخط</Text>
      <Row style={{ marginBottom: 8 }}>
        {[['sans-serif', 'عادي'], ['sans-serif-medium', 'متوسط'], ['sans-serif-condensed', 'مضغوط'], ['serif', 'نسخ'], ['sans-serif-light', 'رفيع']].map(([f, l]) => (
          <Chip key={f} label={l} active={st.fontFamily === f} onPress={() => setSt({ fontFamily: f })} />
        ))}
      </Row>
      <Row style={{ marginBottom: 8 }}>
        <Chip label="خط عريض" active={st.bold} onPress={() => setSt({ bold: !st.bold })} />
        <Chip label="ظل للنص" active={st.shadow} onPress={() => setSt({ shadow: !st.shadow })} />
      </Row>
      <Text style={s.label}>مكان الختم</Text>
      <Row style={{ marginBottom: 8 }}>
        <Chip label="أسفل الصورة" active={st.position === 'bottom'} onPress={() => setSt({ position: 'bottom' })} />
        <Chip label="أعلى الصورة" active={st.position === 'top'} onPress={() => setSt({ position: 'top' })} />
      </Row>
      <Stepper label="حجم الخط" value={st.fontScale} step={0.1} min={0.5} max={2} onChange={v => setSt({ fontScale: v })} fmt={v => Math.round(v * 100) + '%'} />
      <Stepper label="حجم السطر الأول" value={st.titleScale ?? 1.1} step={0.1} min={1} max={1.8} onChange={v => setSt({ titleScale: v })} fmt={v => Math.round(v * 100) + '%'} />
      <Stepper label="حجم كل الشعارات" value={st.logoScale} step={0.1} min={0.4} max={2.5} onChange={v => setSt({ logoScale: v })} fmt={v => Math.round(v * 100) + '%'} />
      <Stepper label="شفافية الشعارات" value={st.logoOpacity ?? 1} step={0.1} min={0.2} max={1} onChange={v => setSt({ logoOpacity: v })} fmt={v => Math.round(v * 100) + '%'} />
      <Stepper label="شفافية الخلفية" value={st.bgOpacity} step={0.1} min={0} max={1} onChange={v => setSt({ bgOpacity: v })} fmt={v => Math.round(v * 100) + '%'} />
      <Text style={s.label}>لون الخلفية</Text>
      <Row style={{ marginBottom: 8 }}>{COLORS.map(c => <Chip key={c} label={c === st.bgColor ? '✓' : ' '} active={c === st.bgColor} color={c} onPress={() => setSt({ bgColor: c })} />)}</Row>
      <Text style={s.label}>لون النص</Text>
      <Row style={{ marginBottom: 8 }}>{COLORS.map(c => <Chip key={c} label={c === st.textColor ? '✓' : ' '} active={c === st.textColor} color={c} onPress={() => setSt({ textColor: c })} />)}</Row>
      <Text style={s.label}>المعلومات الظاهرة</Text>
      <Row style={{ marginBottom: 8 }}>
        <Chip label="الشعار" active={st.showLogo} onPress={() => setSt({ showLogo: !st.showLogo })} />
        <Chip label="المشروع والمنطقة" active={st.showProject} onPress={() => setSt({ showProject: !st.showProject })} />
        <Chip label="الموقع / الزون" active={st.showPlace} onPress={() => setSt({ showPlace: !st.showPlace })} />
        <Chip label="التاريخ" active={st.showDate} onPress={() => setSt({ showDate: !st.showDate })} />
        <Chip label="الوقت" active={st.showTime} onPress={() => setSt({ showTime: !st.showTime })} />
        <Chip label="الإحداثيات" active={st.showCoords} onPress={() => setSt({ showCoords: !st.showCoords })} />
        <Chip label="دقة GPS (±م)" active={st.showAccuracy !== false} onPress={() => setSt({ showAccuracy: st.showAccuracy === false })} />
        <Chip label="اسم المشرف" active={st.showSupervisor !== false} onPress={() => setSt({ showSupervisor: st.showSupervisor === false })} />
      </Row>
      <Field label="نص إضافي في الختم (كل سطر لحاله)" value={st.customText} onChangeText={t => setSt({ customText: t })} placeholder="مثال: إدارة الإشراف - سيلا" multiline />
      <Text style={s.label}>لون مخصص (HEX)</Text>
      <Row style={{ marginBottom: 8, flexWrap: 'nowrap' }}>
        <Field style={{ width: 110 }} value={hexBg} onChangeText={setHexBg} placeholder="#000000" autoCapitalize="none" />
        <Btn small kind="light" title="للخلفية" onPress={() => applyHex(hexBg, 'bgColor')} />
        <Field style={{ width: 110 }} value={hexTx} onChangeText={setHexTx} placeholder="#ffffff" autoCapitalize="none" />
        <Btn small kind="light" title="للنص" onPress={() => applyHex(hexTx, 'textColor')} />
      </Row>

      <H>الكاميرا</H>
      <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}><Text>حفظ نسخة في معرض الجوال (ألبوم على خطاه)</Text><Switch value={S.saveToGallery} onValueChange={v => setS({ saveToGallery: v })} /></Row>
      <Stepper label="جودة الصورة" value={S.photoQuality} step={0.1} min={0.3} max={1} onChange={v => setS({ photoQuality: v })} fmt={v => Math.round(v * 100) + '%'} />

      <H>الذكاء الاصطناعي (الترجمة وقراءة الملفات)</H>
      <Field label="مفتاح Claude API" value={S.apiKey} onChangeText={t => setS({ apiKey: cleanKey(t) })} secureTextEntry={!showKey} autoCapitalize="none" placeholder="sk-ant-…" />
      <Row style={{ marginBottom: 6 }}>
        <Btn small kind="ghost" title={showKey ? 'إخفاء' : 'إظهار'} onPress={() => setShowKey(v => !v)} />
        <Btn small kind="light" title="اختبار المفتاح" onPress={async () => {
          try { await testKey(S.apiKey); Alert.alert('تمام ✓', 'المفتاح شغال'); } catch (e: any) { Alert.alert('خطأ', e.message); }
        }} />
      </Row>
      <Muted>تحصل عليه من console.anthropic.com ← API Keys. المفتاح يُحفظ في جوالك فقط.</Muted>

      <H>{'\n'}النسخ الاحتياطي</H>
      <Row>
        <Btn small kind="light" title="تصدير نسخة احتياطية" onPress={backup} />
        <Btn small kind="light" title="استرجاع نسخة" onPress={restore} />
      </Row>
      <H>{'\n'}التحديثات</H>
      <Btn small kind="light" title={`البحث عن تحديث (النسخة الحالية ${currentBuild})`} onPress={async () => {
        try {
          const u = await checkUpdate();
          if (!u) return Alert.alert('التحديث', 'عندك آخر نسخة');
          Alert.alert('تحديث جديد', u.name, [{ text: 'لاحقاً' }, { text: 'تثبيت', onPress: () => downloadAndInstall().catch(e => Alert.alert('خطأ', e.message)) }]);
        } catch (e: any) { Alert.alert('خطأ', e.message); }
      }} />
      <Muted style={{ marginTop: 20, textAlign: 'center' }}>{`${data.photos.length} صورة • ${data.notes.length} ملاحظة • ${data.workOrders.length} أمر عمل`}</Muted>
    </KScroll>
  );
}
