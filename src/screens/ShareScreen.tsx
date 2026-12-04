import React, { useState } from 'react';
import { View, Text, ScrollView, Alert, Switch, ActivityIndicator } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FS from 'expo-file-system/legacy';
import { useStore } from '../store';
import { Btn, Row, s, Muted, Card, C, H, Sheet, KScroll } from '../ui';
import { exportSettings, readSettingsPack, applySettings, SettingsPack, SharePart, SHARE_PARTS, backupFull, readBackup, restoreFull } from '../sharing';
import { shareFile } from '../exporter';
import { fmtDateTime } from '../util';

export default function ShareScreen() {
  const { data, update, replaceAll } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const [pack, setPack] = useState<SettingsPack | null>(null);
  const [parts, setParts] = useState<SharePart[]>(SHARE_PARTS.map(p => p.key));

  const share = async () => {
    setBusy('تجهيز ملف الإعدادات…');
    try { await shareFile(await exportSettings(data), 'application/json', 'أرسل الإعدادات لزميلك'); } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setBusy(null);
  };

  const pickSettings = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', '*/*'], copyToCacheDirectory: true });
    if (r.canceled) return;
    try {
      const p = readSettingsPack(await FS.readAsStringAsync(r.assets[0].uri));
      setParts(SHARE_PARTS.map(x => x.key)); setPack(p);
    } catch (e: any) { Alert.alert('تعذر قراءة الملف', e.message || String(e)); }
  };

  const apply = async () => {
    if (!pack) return;
    setBusy('تطبيق الإعدادات…');
    try {
      const next = await applySettings(data, pack, parts);
      update(() => next);
      setPack(null);
      Alert.alert('تم', 'انضافت الإعدادات. ملاحظاتك وصورك واسمك ومفتاحك ما تغيرت.');
    } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setBusy(null);
  };

  const backup = async () => {
    setBusy('اختر مجلد الحفظ…');
    try {
      const r = await backupFull(data, setBusy);
      Alert.alert('تم حفظ النسخة', `المجلد: ${r.folder}\nعدد الملفات: ${r.files}${r.skipped ? `\nملفات ما انحفظت (مفقودة): ${r.skipped}` : ''}\n\nالنسخة باقية حتى لو انحذف التطبيق. مفتاح Claude ما ينحفظ فيها.`);
    } catch (e: any) { Alert.alert('النسخة الاحتياطية', e.message || String(e)); }
    setBusy(null);
  };

  const restore = async () => {
    setBusy('اختر مجلد النسخة…');
    try {
      const b = await readBackup(setBusy);
      setBusy(null);
      Alert.alert('استرجاع نسخة كاملة', `النسخة: ${b.folder}\nبتاريخ ${fmtDateTime(b.createdAt)}\n${b.data.notes.length} ملاحظة • ${b.data.photos.length} صورة • ${b.data.workOrders.length} أمر عمل\n\nهذا يستبدل كل البيانات الحالية في التطبيق بالنسخة. متأكد؟`, [
        { text: 'إلغاء' },
        { text: 'استرجاع', style: 'destructive', onPress: async () => {
          setBusy('استرجاع…');
          try { replaceAll(await restoreFull(data, b, setBusy)); Alert.alert('تم الاسترجاع', 'رجعت كل البيانات والصور من النسخة.'); } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
          setBusy(null);
        } },
      ]);
    } catch (e: any) { Alert.alert('الاسترجاع', e.message || String(e)); setBusy(null); }
  };

  return (
    <View style={s.screen}>
      <KScroll contentContainerStyle={s.pad}>
        <Card>
          <H>📦 مشاركة الإعدادات مع زميل</H>
          <Muted>ملف واحد فيه الشعارات والختم، والقوالب وفريق العمل، والمواقع، والشركات. زميلك يستورده وتصير تقاريره بنفس شكل تقاريرك.</Muted>
          <Muted style={{ marginTop: 4 }}>ما ينتقل: الملاحظات، الصور، أوامر العمل، اسمك، مفتاح Claude.</Muted>
          <Btn title="إرسال إعداداتي" icon="📤" onPress={share} style={{ marginTop: 10 }} disabled={!!busy} />
          <Btn kind="light" title="استيراد إعدادات من زميل" icon="📥" onPress={pickSettings} style={{ marginTop: 8 }} disabled={!!busy} />
        </Card>

        <Card>
          <H>💾 نسخة احتياطية كاملة مع الصور</H>
          <Muted>تحفظ كل شي (الملاحظات، أوامر العمل، الصور، الشعارات، الإعدادات) في مجلد داخل التنزيلات. المجلد يبقى حتى لو حذفت التطبيق، وتقدر تنقله لجوال ثاني.</Muted>
          <Muted style={{ marginTop: 4 }}>لما يطلب منك تختار مجلد: اختر "Download" واضغط "استخدام هذا المجلد" ثم "سماح".</Muted>
          <Btn kind="ok" title={`حفظ نسخة كاملة (${data.photos.length} صورة)`} icon="💾" onPress={backup} style={{ marginTop: 10 }} disabled={!!busy} />
          <Btn kind="light" title="استرجاع نسخة كاملة" icon="♻️" onPress={restore} style={{ marginTop: 8 }} disabled={!!busy} />
          <Muted style={{ marginTop: 6 }}>للاسترجاع: اختر مجلد النسخة (SiteSupervisor_Backup_…)، أو مجلد التنزيلات وياخذ آخر نسخة فيه.</Muted>
        </Card>
        <Muted>نصيحة: احفظ نسخة كاملة قبل أي تحديث كبير.</Muted>
      </KScroll>

      <Sheet visible={!!pack} onClose={() => setPack(null)} title="استيراد إعدادات">
        {pack && (
          <>
            <Muted style={{ marginBottom: 8 }}>من: {pack.from || 'زميل'} • {fmtDateTime(pack.createdAt)}</Muted>
            <Muted style={{ marginBottom: 8 }}>اختر وش تبي تاخذ. الموجود عندك ما ينحذف، والعناصر المتشابهة تتحدث.</Muted>
            {SHARE_PARTS.map(p => (
              <Row key={p.key} style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <Text>{p.title}{p.key !== 'project' ? ` (${pack.counts[p.key]})` : ''}</Text>
                <Switch value={parts.includes(p.key)} onValueChange={v => setParts(x => (v ? [...x, p.key] : x.filter(k => k !== p.key)))} />
              </Row>
            ))}
            <Btn kind="ok" title="استيراد" icon="✓" onPress={apply} disabled={!parts.length || !!busy} style={{ marginTop: 8 }} />
          </>
        )}
      </Sheet>

      {busy && (
        <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center' } as any}>
          <View style={{ backgroundColor: '#fff', padding: 22, borderRadius: 14, alignItems: 'center', minWidth: 220 }}>
            <ActivityIndicator size="large" color={C.primary} />
            <Text style={{ marginTop: 10 }}>{busy}</Text>
          </View>
        </View>
      )}
    </View>
  );
}
