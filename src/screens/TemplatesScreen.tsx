import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Image, Switch, Alert, TextInput, TouchableOpacity } from 'react-native';
import { WebView } from 'react-native-webview';
import { useStore } from '../store';
import { Btn, Row, Chip, Field, H, s, Muted, Card, C } from '../ui';
import { ReportTemplate, TplKey, TeamMember } from '../types';
import { TPL_LABEL, getTpl, DEFAULT_TPL, shellHtml, sampleBody, printPdf } from '../reportTemplate';
import { stampLogos } from '../stamp';
import { shareFile } from '../exporter';
import { uid } from '../util';

const COLORS = ['#7a4b1f', '#1c3d5a', '#2b8a3e', '#c92a2a', '#1971c2', '#495057', '#000000', '#b08d57', '#5f3dc4', '#0b7285'];
const KEYS: TplKey[] = ['notes', 'workorder', 'daily', 'ai'];
const SAMPLE_TITLE: Record<TplKey, string> = { notes: 'قائمة الملاحظات', workorder: 'تقرير إنجاز - أمر عمل نظافة رقم 3', daily: 'التقرير اليومي 2026-12-01', ai: 'تقرير تحليل السناق لست' };

function Stepper({ label, value, set, step, min, max }: { label: string; value: number; set: (v: number) => void; step: number; min: number; max: number }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginBottom: 8, flexWrap: 'nowrap' }}>
      <Text style={{ flex: 1 }}>{label}</Text>
      <Btn small kind="light" title="−" onPress={() => set(Math.max(min, +(value - step).toFixed(2)))} />
      <Text style={{ width: 50, textAlign: 'center' }}>{value}</Text>
      <Btn small kind="light" title="+" onPress={() => set(Math.min(max, +(value + step).toFixed(2)))} />
    </Row>
  );
}

export default function TemplatesScreen({ route }: any) {
  const { data, update } = useStore();
  const S = data.settings;
  const [key, setKey] = useState<TplKey | 'team'>(route?.params?.key || 'notes');
  const [html, setHtml] = useState('');
  const [busy, setBusy] = useState(false);
  const k: TplKey = key === 'team' ? 'notes' : key;
  const t = getTpl(S, k);
  const team = S.team || [];
  const logos = stampLogos(S.stamp);

  const setT = (p: Partial<ReportTemplate>) => update(d => ({ ...d, settings: { ...d.settings, templates: { ...(d.settings.templates || {}), [k]: { ...getTpl(d.settings, k), ...p } } } }));
  const setTeam = (tm: TeamMember[]) => update(d => ({ ...d, settings: { ...d.settings, team: tm } }));

  // معاينة حية
  useEffect(() => {
    let live = true;
    const h = setTimeout(async () => {
      const out = await shellHtml(data, k, { title: SAMPLE_TITLE[k], body: sampleBody(k) });
      if (live) setHtml(out);
    }, 250);
    return () => { live = false; clearTimeout(h); };
  }, [k, JSON.stringify(t), JSON.stringify(team), S.stamp.logos?.length, S.projectName]);

  const logoOn = (id: string) => t.logoIds === 'all' || (Array.isArray(t.logoIds) && t.logoIds.includes(id));
  const toggleLogo = (id: string) => {
    const cur = t.logoIds === 'all' ? logos.map(l => l.id) : t.logoIds === 'none' ? [] : t.logoIds;
    const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id];
    setT({ logoIds: next.length === logos.length ? 'all' : next.length ? logos.filter(l => next.includes(l.id)).map(l => l.id) : 'none' });
  };
  const memberOn = (id: string) => t.teamIds === 'all' || t.teamIds.includes(id);
  const toggleMember = (id: string) => {
    const cur = t.teamIds === 'all' ? team.map(m => m.id) : t.teamIds;
    const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id];
    setT({ teamIds: next.length === team.length ? 'all' : next });
  };

  const pdfPreview = async () => {
    setBusy(true);
    try { const u = await printPdf(html, `معاينة ${TPL_LABEL[k]}`); await shareFile(u, 'application/pdf', 'معاينة'); } catch (e: any) { Alert.alert('خطأ', e.message); }
    setBusy(false);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Row style={{ marginBottom: 10 }}>
        {KEYS.map(x => <Chip key={x} label={TPL_LABEL[x]} active={key === x} onPress={() => setKey(x)} />)}
        <Chip label="👥 فريق العمل" active={key === 'team'} color="#1c7ed6" onPress={() => setKey('team')} />
      </Row>

      {key === 'team' ? (
        <>
          <Muted style={{ marginBottom: 8 }}>الأسماء هنا تطلع في جدول ثابت داخل التقارير (مدير الموقع، المشرفين…). تختار من كل تنسيق مين يظهر وهل فيه عمود توقيع.</Muted>
          {team.map((m, i) => (
            <Card key={m.id}>
              <Row style={{ flexWrap: 'nowrap' }}>
                <TextInput value={m.name} placeholder="الاسم" placeholderTextColor="#999" onChangeText={v => setTeam(team.map(x => (x.id === m.id ? { ...x, name: v } : x)))} style={[s.input, { flex: 1 }]} />
                <TextInput value={m.title} placeholder="المسمى (مدير الموقع…)" placeholderTextColor="#999" onChangeText={v => setTeam(team.map(x => (x.id === m.id ? { ...x, title: v } : x)))} style={[s.input, { flex: 1 }]} />
              </Row>
              <Row style={{ marginTop: 6 }}>
                <Btn small kind="light" title="▲" disabled={i === 0} onPress={() => { const l = [...team]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; setTeam(l); }} />
                <Btn small kind="light" title="▼" disabled={i === team.length - 1} onPress={() => { const l = [...team]; [l[i + 1], l[i]] = [l[i], l[i + 1]]; setTeam(l); }} />
                <Btn small kind="ghost" title="حذف" textColor={C.danger} onPress={() => setTeam(team.filter(x => x.id !== m.id))} />
              </Row>
            </Card>
          ))}
          <Btn title="إضافة شخص" icon="＋" onPress={() => setTeam([...team, { id: uid(), name: '', title: team.length ? 'مشرف' : 'مدير الموقع' }])} />
        </>
      ) : (
        <>
          <H>المعاينة</H>
          <View style={{ height: 430, borderWidth: 1, borderColor: C.border, borderRadius: 10, overflow: 'hidden', backgroundColor: '#fff', marginBottom: 6 }}>
            {html ? <WebView originWhitelist={['*']} source={{ html }} style={{ flex: 1 }} nestedScrollEnabled /> : null}
          </View>
          <Btn small kind="light" title="معاينة كملف PDF" icon="📄" loading={busy} onPress={pdfPreview} style={{ marginBottom: 12 }} />

          <H>الشعارات في بداية التقرير</H>
          {logos.length === 0 ? <Muted>أضف الشعارات من الإعدادات ← الختم، وتطلع هنا.</Muted> : (
            <Row style={{ marginBottom: 6 }}>
              {logos.map(l => (
                <TouchableOpacity key={l.id} onPress={() => toggleLogo(l.id)} style={{ borderWidth: 2, borderColor: logoOn(l.id) ? C.primary : C.border, borderRadius: 8, padding: 4, backgroundColor: '#fff' }}>
                  <Image source={{ uri: l.uri }} style={{ width: 56, height: 56, resizeMode: 'contain', opacity: logoOn(l.id) ? 1 : 0.25 }} />
                  <Text style={{ position: 'absolute', top: 0, start: 2 }}>{logoOn(l.id) ? '✅' : '⬜'}</Text>
                </TouchableOpacity>
              ))}
            </Row>
          )}
          <Row style={{ marginBottom: 6 }}>
            <Chip label="موزعة على العرض" active={t.logoLayout === 'spread'} onPress={() => setT({ logoLayout: 'spread' })} />
            <Chip label="بجانب بعض" active={t.logoLayout === 'start'} onPress={() => setT({ logoLayout: 'start' })} />
            <Chip label="بالوسط" active={t.logoLayout === 'center'} onPress={() => setT({ logoLayout: 'center' })} />
          </Row>
          <Stepper label="ارتفاع الشعارات" value={t.logoHeight} set={v => setT({ logoHeight: v })} step={5} min={30} max={110} />

          <H>العنوان والألوان</H>
          <Field label="عنوان ثابت (فاضي = حسب التقرير)" value={t.title} onChangeText={v => setT({ title: v })} />
          <Field label="سطر تحت العنوان" value={t.subtitle} onChangeText={v => setT({ subtitle: v })} />
          <Row style={{ marginBottom: 8 }}>{COLORS.map(c => <Chip key={c} label="  " color={c} active onPress={() => setT({ color: c })} />)}</Row>
          <Muted style={{ marginBottom: 8 }}>اللون الحالي: {t.color}</Muted>
          <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}><Text>سطر المشروع والتاريخ</Text><Switch value={t.showInfo} onValueChange={v => setT({ showInfo: v })} /></Row>
          <Stepper label="حجم الخط" value={t.fontScale} set={v => setT({ fontScale: v })} step={0.05} min={0.8} max={1.3} />
          <H>الصور</H>
          <Row style={{ marginBottom: 10 }}>{([2, 3, 4] as const).map(n => <Chip key={n} label={`${n} صور بالسطر`} active={t.photoCols === n} onPress={() => setT({ photoCols: n })} />)}</Row>

          <H>جدول فريق العمل</H>
          <Row style={{ marginBottom: 6 }}>
            <Chip label="بدون" active={t.teamTable === 'none'} onPress={() => setT({ teamTable: 'none' })} />
            <Chip label="أعلى التقرير" active={t.teamTable === 'top'} onPress={() => setT({ teamTable: 'top' })} />
            <Chip label="آخر التقرير" active={t.teamTable === 'bottom'} onPress={() => setT({ teamTable: 'bottom' })} />
          </Row>
          {t.teamTable !== 'none' && (
            <>
              {team.length === 0 ? <Btn small kind="light" title="أضف الأسماء من فريق العمل" onPress={() => setKey('team')} /> : (
                <Row style={{ marginBottom: 6 }}>{team.map(m => <Chip key={m.id} label={`${m.name || '—'} (${m.title})`} active={memberOn(m.id)} onPress={() => toggleMember(m.id)} />)}</Row>
              )}
              <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}><Text>عمود التوقيع</Text><Switch value={t.signatures} onValueChange={v => setT({ signatures: v })} /></Row>
            </>
          )}
          <Field label="تذييل (آخر التقرير)" value={t.footer} onChangeText={v => setT({ footer: v })} placeholder="مثال: سري - للاستخدام الداخلي" />

          <Row style={{ marginTop: 6 }}>
            <Btn kind="light" title="طبّق هذا التنسيق على كل الأنواع" onPress={() => Alert.alert('تطبيق على الكل؟', 'نفس الشعارات والألوان والجدول لكل التقارير', [{ text: 'إلغاء' }, { text: 'تطبيق', onPress: () => update(d => ({ ...d, settings: { ...d.settings, templates: Object.fromEntries(KEYS.map(x => [x, { ...t }])) } })) }])} />
            <Btn kind="ghost" title="الافتراضي" onPress={() => setT({ ...DEFAULT_TPL })} />
          </Row>
        </>
      )}
    </ScrollView>
  );
}
