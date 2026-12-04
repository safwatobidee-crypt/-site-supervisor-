import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Image, Switch, Alert, TextInput, TouchableOpacity } from 'react-native';
import { WebView } from 'react-native-webview';
import { useStore } from '../store';
import { Btn, Row, Chip, Field, s, Muted, Card, C, Badge, KScroll, useKeyboardOpen } from '../ui';
import { ReportTemplate, TplKey, TeamMember, TemplateDef } from '../types';
import { TPL_LABEL, TPL_KEYS, templates, newTemplate, shellHtml, sampleBody, printPdf, BASE_TPL } from '../reportTemplate';
import { stampLogos } from '../stamp';
import { shareFile } from '../exporter';
import { uid } from '../util';

const COLORS = ['#7a4b1f', '#1c3d5a', '#2b8a3e', '#c92a2a', '#1971c2', '#495057', '#000000', '#b08d57', '#5f3dc4', '#0b7285', '#d9480f', '#087f5b'];
const SAMPLE_TITLE: Record<TplKey, string> = { notes: 'قائمة الملاحظات', workorder: 'تقرير إنجاز - أمر عمل نظافة رقم 3', daily: 'التقرير اليومي 2026-12-01', ai: 'تقرير تحليل السناق لست' };

function Stepper({ label, value, set, step, min, max, unit = '' }: { label: string; value: number; set: (v: number) => void; step: number; min: number; max: number; unit?: string }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginBottom: 8, flexWrap: 'nowrap' }}>
      <Text style={{ flex: 1 }}>{label}</Text>
      <Btn small kind="light" title="−" onPress={() => set(Math.max(min, +(value - step).toFixed(2)))} />
      <Text style={{ width: 58, textAlign: 'center' }}>{value}{unit}</Text>
      <Btn small kind="light" title="+" onPress={() => set(Math.min(max, +(value + step).toFixed(2)))} />
    </Row>
  );
}
function Opt<T extends string | number | boolean>({ label, value, options, set }: { label: string; value: T; options: [T, string][]; set: (v: T) => void }) {
  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={{ marginBottom: 4 }}>{label}</Text>
      <Row>{options.map(([v, l]) => <Chip key={String(v)} label={l} active={value === v} onPress={() => set(v)} />)}</Row>
    </View>
  );
}
function Sw({ label, value, set }: { label: string; value: boolean; set: (v: boolean) => void }) {
  return <Row style={{ justifyContent: 'space-between', marginBottom: 6 }}><Text>{label}</Text><Switch value={value} onValueChange={set} /></Row>;
}
function Section({ title, open, toggle, children }: { title: string; open: boolean; toggle: () => void; children: React.ReactNode }) {
  return (
    <Card>
      <TouchableOpacity onPress={toggle}><Text style={{ fontWeight: '700', fontSize: 16, color: C.primary }}>{open ? '▾' : '◂'}  {title}</Text></TouchableOpacity>
      {open && <View style={{ marginTop: 10 }}>{children}</View>}
    </Card>
  );
}

export default function TemplatesScreen({ route, navigation }: any) {
  const { data, update } = useStore();
  const S = data.settings;
  const lib = templates(S);
  const [editId, setEditId] = useState<string | null>(route?.params?.edit || null);
  const [tab, setTab] = useState<'lib' | 'team'>('lib');
  const [pk, setPk] = useState<TplKey>(route?.params?.kind || 'notes');
  const [open, setOpen] = useState<string>('header');
  const [html, setHtml] = useState('');
  const kbOpen = useKeyboardOpen();
  const [busy, setBusy] = useState(false);
  const team = S.team || [];
  const logos = stampLogos(S.stamp);
  const t = lib.find(x => x.id === editId);

  const saveLib = (l: TemplateDef[]) => update(d => ({ ...d, settings: { ...d.settings, tplLib: l } }));
  const setT = (p: Partial<TemplateDef>) => saveLib(lib.map(x => (x.id === editId ? { ...x, ...p } : x)));
  const setTeam = (tm: TeamMember[]) => update(d => ({ ...d, settings: { ...d.settings, team: tm } }));
  const isDefault = (id: string, k: TplKey) => (S.tplDefault || {})[k] === id;
  const setDefault = (id: string, k: TplKey) => update(d => ({ ...d, settings: { ...d.settings, tplLib: lib, tplDefault: { ...(d.settings.tplDefault || {}), [k]: id } } }));

  useEffect(() => { navigation.setOptions({ title: t ? `قالب: ${t.name}` : 'قوالب التقارير' }); }, [t?.name]);
  useEffect(() => { if (t && !t.kinds.includes(pk) && t.kinds.length) setPk(t.kinds[0]); }, [editId]);

  useEffect(() => {
    if (!t) return;
    let live = true;
    const h = setTimeout(async () => {
      const out = await shellHtml(data, pk, { title: SAMPLE_TITLE[pk], body: sampleBody(pk, t) }, t);
      if (live) setHtml(out);
    }, 300);
    return () => { live = false; clearTimeout(h); };
  }, [JSON.stringify(t), pk, JSON.stringify(team), logos.length]);

  const add = (from?: TemplateDef) => {
    const n = newTemplate(from ? from.name + ' (نسخة)' : `قالب ${lib.length + 1}`, from || BASE_TPL, from ? from.kinds : [pk]);
    saveLib([...lib, n]); setEditId(n.id);
  };
  const del = (id: string) => {
    if (lib.length === 1) return Alert.alert('لازم يبقى قالب واحد على الأقل');
    Alert.alert('حذف القالب؟', lib.find(x => x.id === id)?.name, [{ text: 'إلغاء' }, { text: 'حذف', style: 'destructive', onPress: () => { saveLib(lib.filter(x => x.id !== id)); setEditId(null); } }]);
  };

  // ———— قائمة القوالب ————
  if (!t) return (
    <KScroll style={s.screen} contentContainerStyle={s.pad}>
      <Row style={{ marginBottom: 10 }}>
        <Chip label="🎨 القوالب" active={tab === 'lib'} onPress={() => setTab('lib')} />
        <Chip label="👥 فريق العمل (جدول الأسماء)" active={tab === 'team'} onPress={() => setTab('team')} />
      </Row>
      {tab === 'lib' ? (
        <>
          <Muted style={{ marginBottom: 8 }}>اعمل أكثر من قالب واحفظه باسم، وحدد كل قالب لأي تقارير يطلع. وقت التصدير تختار القالب اللي تبيه.</Muted>
          {lib.map(x => (
            <Card key={x.id} onPress={() => setEditId(x.id)}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '700', fontSize: 16, color: x.color }}>{x.name}</Text>
                <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: x.color }} />
              </Row>
              <Row style={{ marginTop: 6 }}>
                {x.kinds.map(k => <Badge key={k} label={(isDefault(x.id, k) ? '★ ' : '') + TPL_LABEL[k]} color={isDefault(x.id, k) ? C.ok : '#868e96'} />)}
              </Row>
              <Muted style={{ marginTop: 4 }}>{x.page}{x.landscape ? ' عرضي' : ''} • {x.layout === 'table' ? 'جدول' : 'بطاقات'} • {x.photoCols} صور بالسطر • {x.teamTable === 'none' ? 'بدون أسماء' : 'مع جدول الأسماء'}</Muted>
              <Row style={{ marginTop: 6 }}>
                <Btn small kind="light" title="تعديل" onPress={() => setEditId(x.id)} />
                <Btn small kind="light" title="نسخ" onPress={() => add(x)} />
                <Btn small kind="ghost" title="حذف" textColor={C.danger} onPress={() => del(x.id)} />
              </Row>
            </Card>
          ))}
          <Btn title="قالب جديد" icon="＋" onPress={() => add()} />
          <Muted style={{ marginTop: 8 }}>★ = القالب الافتراضي لهذا النوع.</Muted>
        </>
      ) : (
        <>
          <Muted style={{ marginBottom: 8 }}>هذي الأسماء ما تطلع إلا في القوالب اللي تفعّل فيها "جدول فريق العمل"، وتختار من كل قالب مين يظهر.</Muted>
          {team.map((m, i) => (
            <Card key={m.id}>
              <Row style={{ flexWrap: 'nowrap' }}>
                <TextInput value={m.name} placeholder="الاسم" placeholderTextColor="#999" onChangeText={v => setTeam(team.map(x => (x.id === m.id ? { ...x, name: v } : x)))} style={[s.input, { flex: 1 }]} />
                <TextInput value={m.title} placeholder="المسمى" placeholderTextColor="#999" onChangeText={v => setTeam(team.map(x => (x.id === m.id ? { ...x, title: v } : x)))} style={[s.input, { flex: 1 }]} />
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
      )}
    </KScroll>
  );

  // ———— محرر القالب ————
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
  const sec = (k: string) => ({ open: open === k, toggle: () => setOpen(open === k ? '' : k) });
  const P = (p: Partial<ReportTemplate>) => setT(p);

  return (
    <View style={s.screen}>
      <View style={{ height: kbOpen ? 0 : 330, backgroundColor: '#fff', borderBottomWidth: 1, borderColor: C.border, overflow: 'hidden' }}>
        {html ? <WebView originWhitelist={['*']} source={{ html }} style={{ flex: 1 }} /> : null}
      </View>
      <Row style={{ padding: 6, backgroundColor: C.primaryLight }}>
        <Text style={{ fontSize: 12 }}>معاينة:</Text>
        {TPL_KEYS.map(k => <Chip key={k} label={TPL_LABEL[k]} active={pk === k} onPress={() => setPk(k)} />)}
      </Row>
      <KScroll contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
        <Field label="اسم القالب" value={t.name} onChangeText={v => setT({ name: v })} />
        <Text style={{ marginBottom: 4 }}>يطلع في تقارير:</Text>
        <Row style={{ marginBottom: 6 }}>{TPL_KEYS.map(k => <Chip key={k} label={TPL_LABEL[k]} active={t.kinds.includes(k)} onPress={() => setT({ kinds: t.kinds.includes(k) ? (t.kinds.length > 1 ? t.kinds.filter(x => x !== k) : t.kinds) : [...t.kinds, k] })} />)}</Row>
        <Text style={{ marginBottom: 4 }}>افتراضي لـ:</Text>
        <Row style={{ marginBottom: 12 }}>{t.kinds.map(k => <Chip key={k} label={(isDefault(t.id, k) ? '★ ' : '') + TPL_LABEL[k]} active={isDefault(t.id, k)} color={C.ok} onPress={() => setDefault(t.id, k)} />)}</Row>

        <Section title="الترويسة والشعارات" {...sec('header')}>
          {logos.length === 0 ? <Muted>أضف الشعارات من الإعدادات ← الختم.</Muted> : (
            <Row style={{ marginBottom: 8 }}>
              {logos.map(l => (
                <TouchableOpacity key={l.id} onPress={() => toggleLogo(l.id)} style={{ borderWidth: 2, borderColor: logoOn(l.id) ? C.primary : C.border, borderRadius: 8, padding: 4, backgroundColor: '#fff' }}>
                  <Image source={{ uri: l.uri }} style={{ width: 54, height: 54, resizeMode: 'contain', opacity: logoOn(l.id) ? 1 : 0.25 }} />
                  <Text style={{ position: 'absolute', top: 0, start: 2 }}>{logoOn(l.id) ? '✅' : '⬜'}</Text>
                </TouchableOpacity>
              ))}
            </Row>
          )}
          <Opt label="مكان الشعارات" value={t.logoPos} set={v => P({ logoPos: v })} options={[['above', 'فوق العنوان'], ['beside', 'بجانب العنوان']]} />
          <Opt label="توزيع الشعارات" value={t.logoLayout} set={v => P({ logoLayout: v })} options={[['spread', 'على كامل العرض'], ['start', 'يمين'], ['center', 'وسط'], ['end', 'يسار']]} />
          <Stepper label="ارتفاع الشعارات" value={t.logoHeight} set={v => P({ logoHeight: v })} step={5} min={30} max={120} unit="px" />
          <Opt label="شكل الترويسة" value={t.headerStyle} set={v => P({ headerStyle: v })} options={[['line', 'خط تحتها'], ['band', 'شريط ملون'], ['boxed', 'إطار'], ['plain', 'بدون']]} />
          <Opt label="محاذاة العنوان" value={t.titleAlign} set={v => P({ titleAlign: v })} options={[['start', 'يمين'], ['center', 'وسط'], ['end', 'يسار']]} />
          <Stepper label="حجم العنوان" value={t.titleSize} set={v => P({ titleSize: v })} step={1} min={14} max={32} />
          <Field label="عنوان ثابت (فاضي = حسب التقرير)" value={t.title} onChangeText={v => P({ title: v })} />
          <Field label="سطر تحت العنوان" value={t.subtitle} onChangeText={v => P({ subtitle: v })} />
          <Sw label="سطر المشروع والتاريخ" value={t.showInfo} set={v => P({ showInfo: v })} />
        </Section>

        <Section title="الألوان والخط" {...sec('colors')}>
          <Text style={{ marginBottom: 4 }}>اللون الرئيسي</Text>
          <Row style={{ marginBottom: 8 }}>{COLORS.map(c => <TouchableOpacity key={c} onPress={() => P({ color: c })} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c, borderWidth: t.color === c ? 3 : 0, borderColor: '#ffd43b' }} />)}</Row>
          <Field label="أو اكتب اللون (مثل #1c3d5a)" defaultValue={t.color} onChangeText={v => /^#[0-9a-fA-F]{6}$/.test(v.trim()) && P({ color: v.trim() })} autoCapitalize="none" />
          <Opt label="الخط" value={t.font} set={v => P({ font: v })} options={[['sans', 'عادي'], ['naskh', 'نسخ'], ['kufi', 'كوفي'], ['serif', 'كلاسيكي']]} />
          <Stepper label="حجم الخط" value={t.fontScale} set={v => P({ fontScale: v })} step={0.05} min={0.8} max={1.4} />
          <Opt label="لون النص" value={t.textColor} set={v => P({ textColor: v })} options={[['#222222', 'أسود'], ['#3b3b3b', 'رمادي غامق'], ['#1c3d5a', 'كحلي']]} />
        </Section>

        <Section title="المحتوى والصور" {...sec('content')}>
          <Opt label="عرض الملاحظات والمهام" value={t.layout} set={v => P({ layout: v })} options={[['cards', 'بطاقات (كل ملاحظة مع صورها)'], ['table', 'جدول']]} />
          <Opt label="الحواف" value={t.border} set={v => P({ border: v })} options={[['rounded', 'دائرية'], ['square', 'مربعة'], ['none', 'بدون إطار']]} />
          <Sw label="تلوين صفوف الجدول بالتناوب" value={t.zebra} set={v => P({ zebra: v })} />
          <Opt label="عدد الصور بالسطر" value={t.photoCols} set={v => P({ photoCols: v })} options={[[2, '2'], [3, '3'], [4, '4']]} />
          <Opt label="ارتفاع الصور" value={t.photoHeight} set={v => P({ photoHeight: v })} options={[[0, 'حسب الصورة'], [110, 'صغير موحد'], [160, 'متوسط موحد'], [230, 'كبير موحد']]} />
          <Sw label="تاريخ ووقت تحت كل صورة" value={t.capDate} set={v => P({ capDate: v })} />
          <Sw label="موقع كل صورة تحتها" value={t.capPlace} set={v => P({ capPlace: v })} />
        </Section>

        <Section title="الصفحة" {...sec('page')}>
          <Opt label="المقاس" value={t.page} set={v => P({ page: v })} options={[['A4', 'A4'], ['A3', 'A3'], ['Letter', 'Letter']]} />
          <Opt label="الاتجاه" value={t.landscape} set={v => P({ landscape: v })} options={[[false, 'طولي'], [true, 'عرضي']]} />
          <Stepper label="الهوامش" value={t.marginMm} set={v => P({ marginMm: v })} step={2} min={4} max={30} unit="mm" />
        </Section>

        <Section title="جدول فريق العمل والتذييل" {...sec('team')}>
          <Opt label="جدول الأسماء" value={t.teamTable} set={v => P({ teamTable: v })} options={[['none', 'بدون'], ['top', 'أعلى التقرير'], ['bottom', 'آخر التقرير']]} />
          {t.teamTable !== 'none' && (
            <>
              {team.length === 0 ? <Btn small kind="light" title="أضف الأسماء أولاً" onPress={() => { setEditId(null); setTab('team'); }} /> : (
                <Row style={{ marginBottom: 6 }}>{team.map(m => <Chip key={m.id} label={`${m.name || '—'} (${m.title})`} active={memberOn(m.id)} onPress={() => toggleMember(m.id)} />)}</Row>
              )}
              <Sw label="عمود التوقيع" value={t.signatures} set={v => P({ signatures: v })} />
            </>
          )}
          <Field label="تذييل آخر التقرير" value={t.footer} onChangeText={v => P({ footer: v })} placeholder="مثال: سري - للاستخدام الداخلي" />
        </Section>

        <Row style={{ marginTop: 6 }}>
          <Btn title="تم" icon="✓" onPress={() => setEditId(null)} style={{ flex: 1 }} />
          <Btn kind="light" title="معاينة PDF" loading={busy} onPress={async () => { setBusy(true); try { await shareFile(await printPdf(html, `معاينة ${t.name}`, t), 'application/pdf', 'معاينة'); } catch (e: any) { Alert.alert('خطأ', e.message); } setBusy(false); }} />
        </Row>
        <Row style={{ marginTop: 8 }}>
          <Btn small kind="light" title="نسخ القالب" onPress={() => add(t)} />
          <Btn small kind="ghost" title="حذف القالب" textColor={C.danger} onPress={() => del(t.id)} />
        </Row>
      </KScroll>
    </View>
  );
}
