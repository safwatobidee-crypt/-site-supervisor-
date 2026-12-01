import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, Image, TouchableOpacity, Alert, Switch } from 'react-native';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { useStore } from '../store';
import { Btn, Row, Chip, Field, H, s, Muted, Card, C } from '../ui';
import { fmtDate, fmtTime, placePath, placePathEn, statusLabel, statusLabelEn, woTypeLabel } from '../util';
import { shellHtml, printPdf } from '../reportTemplate';
import { shareFile } from '../exporter';
import { T as TL } from '../i18n';

type Lg = 'ar' | 'en';
const W = {
  ar: { title: 'التقرير اليومي', summary: 'ملخص اليوم', photos: 'صور الجولة', notes: 'الملاحظات', wos: 'أوامر العمل', done: 'منجز', of: 'من', noLoc: 'بدون موقع', photosN: 'صورة', notesN: 'ملاحظة' },
  en: { title: 'Daily Report', summary: 'Summary', photos: 'Site photos', notes: 'Observations', wos: 'Work orders', done: 'Done', of: 'of', noLoc: 'No location', photosN: 'photos', notesN: 'observations' },
};
const sameDay = (t: number | undefined, day: string) => !!t && fmtDate(t) === day;
const esc = (t: string) => (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br/>');

export default function DailyReportScreen({ navigation }: any) {
  const { data } = useStore();
  const [offset, setOffset] = useState(0);
  const day = fmtDate(Date.now() - offset * 86400000);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [incPhotos, setIncPhotos] = useState(true);
  const [incNotes, setIncNotes] = useState(true);
  const [incWos, setIncWos] = useState(true);
  const [summary, setSummary] = useState('');
  const [lang, setLang] = useState<Lg>('ar');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const photos = useMemo(() => data.photos.filter(p => sameDay(p.takenAt, day)).sort((a, b) => a.takenAt - b.takenAt), [data.photos, day]);
  const notes = useMemo(() => data.notes.filter(n => sameDay(n.createdAt, day) || sameDay(n.updatedAt, day)).sort((a, b) => a.number - b.number), [data.notes, day]);
  const wos = useMemo(() => data.workOrders.filter(w => sameDay(w.createdAt, day) || sameDay(w.lastReplyAt, day) || (w.tasks || []).some(t => sameDay(t.supUpdatedAt, day))), [data.workOrders, day]);
  const chosenPhotos = photos.filter(p => !excluded.has(p.id));
  const defName = `${W[lang].title} ${day}`;
  const loc = (id: string | null | undefined) => (lang === 'en' ? placePathEn(data.places, id) : placePath(data.places, id));

  const build = async () => {
    setBusy('pdf');
    try {
      const w = W[lang];
      let body = '';
      if (summary.trim()) body += `<h3>${w.summary}</h3><p>${esc(summary)}</p>`;
      if (incPhotos && chosenPhotos.length) {
        body += `<h3>${w.photos} (${chosenPhotos.length})</h3>`;
        const groups: Record<string, string[]> = {}; const order: string[] = [];
        for (const [i, p] of chosenPhotos.entries()) {
          setBusy(`الصور ${i + 1}/${chosenPhotos.length}`);
          const r = await manipulateAsync(p.uri, [{ resize: { width: 800 } }], { compress: 0.6, format: SaveFormat.JPEG, base64: true }).catch(() => null);
          if (!r?.base64) continue;
          const g = loc(p.placeId) || w.noLoc;
          if (!groups[g]) { groups[g] = []; order.push(g); }
          groups[g].push(`<figure><img src="data:image/jpeg;base64,${r.base64}"/><figcaption>${fmtTime(p.takenAt)}</figcaption></figure>`);
        }
        body += order.map(g => `<div class="lb">📍 ${esc(g)}</div><div class="ph">${groups[g].join('')}</div>`).join('');
      }
      if (incNotes && notes.length) {
        body += `<h3>${w.notes} (${notes.length})</h3><table><tr><th>#</th><th>${lang === 'en' ? 'Location' : 'الموقع'}</th><th>${lang === 'en' ? 'Observation' : 'الملاحظة'}</th><th>${lang === 'en' ? 'Status' : 'الحالة'}</th></tr>` +
          notes.map(n => `<tr><td>${n.number}</td><td>${esc(loc(n.placeId))}</td><td>${esc(lang === 'en' ? n.textEn || n.textAr : n.textAr || n.textEn)}</td><td>${lang === 'en' ? statusLabelEn[n.status] : statusLabel[n.status]}</td></tr>`).join('') + '</table>';
      }
      if (incWos && wos.length) {
        body += `<h3>${w.wos} (${wos.length})</h3><table>` + wos.map(o => {
          const ts = o.tasks || []; const dn = ts.filter(t => t.status === 'done').length;
          return `<tr><td><b>${lang === 'en' ? TL.en[o.type] : woTypeLabel[o.type]} #${o.number}</b></td><td>${esc(ts.map(t => (lang === 'en' ? (t.tr || {})['text.en'] || t.text : t.text)).join(' • ') || o.description)}</td><td>${w.done} ${dn} ${w.of} ${ts.length}</td></tr>`;
        }).join('') + '</table>';
      }
      if (!body) throw new Error('ما فيه شي لهذا اليوم. غيّر اليوم أو اكتب ملخص.');
      setBusy('إنشاء PDF…');
      const html = await shellHtml(data, 'daily', { title: `${w.title} - ${day}`, lang, body, dateText: day, subtitle: `${chosenPhotos.length && incPhotos ? chosenPhotos.length + ' ' + w.photosN : ''}${incNotes && notes.length ? ' | ' + notes.length + ' ' + w.notesN : ''}` });
      const uri = await printPdf(html, name.trim() || defName);
      await shareFile(uri, 'application/pdf', W[lang].title);
    } catch (e: any) { Alert.alert('التقرير اليومي', e.message || String(e)); }
    setBusy(null);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Row style={{ justifyContent: 'space-between', marginBottom: 8, flexWrap: 'nowrap' }}>
        <Btn small kind="light" title="◀ اليوم اللي قبل" onPress={() => { setOffset(o => o + 1); setExcluded(new Set()); }} />
        <Text style={{ fontSize: 17, fontWeight: '700', color: C.primary }}>{day}</Text>
        <Btn small kind="light" title="اللي بعده ▶" disabled={offset === 0} onPress={() => { setOffset(o => Math.max(0, o - 1)); setExcluded(new Set()); }} />
      </Row>
      <Card>
        <Text>📷 {photos.length} صورة  •  📝 {notes.length} ملاحظة  •  🧰 {wos.length} أمر عمل</Text>
      </Card>

      <Field label="ملخص اليوم (اختياري)" value={summary} onChangeText={setSummary} multiline placeholder="مثال: جولة على زون 1 و QC، متابعة النظافة، رصد تسريب عند الصهريج…" />

      <Row style={{ justifyContent: 'space-between' }}><H>الصور ({chosenPhotos.length}/{photos.length})</H><Switch value={incPhotos} onValueChange={setIncPhotos} /></Row>
      {incPhotos && photos.length > 0 && (
        <>
          <Muted>اضغط على صورة لاستبعادها. الصور تتجمع في التقرير حسب موقعها.</Muted>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 6 }}>
            {photos.map(p => {
              const off = excluded.has(p.id);
              return (
                <TouchableOpacity key={p.id} onPress={() => setExcluded(x => { const n = new Set(x); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n; })} style={{ margin: 2 }}>
                  <Image source={{ uri: p.uri }} style={{ width: 76, height: 76, borderRadius: 6, opacity: off ? 0.25 : 1 }} />
                  <Text style={{ position: 'absolute', top: 2, start: 4 }}>{off ? '⬜' : '✅'}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      )}
      <Row style={{ justifyContent: 'space-between' }}><H>الملاحظات ({notes.length})</H><Switch value={incNotes} onValueChange={setIncNotes} /></Row>
      <Row style={{ justifyContent: 'space-between' }}><H>أوامر العمل ({wos.length})</H><Switch value={incWos} onValueChange={setIncWos} /></Row>

      <H>لغة التقرير</H>
      <Row style={{ marginBottom: 8 }}><Chip label="عربي" active={lang === 'ar'} onPress={() => setLang('ar')} /><Chip label="English" active={lang === 'en'} onPress={() => setLang('en')} /></Row>
      <Field label="اسم الملف" value={name} onChangeText={setName} placeholder={defName} />
      <Btn kind="ok" title="إنشاء التقرير اليومي PDF" icon="📑" loading={!!busy} onPress={build} />
      {busy && busy !== 'pdf' ? <Muted style={{ textAlign: 'center', marginTop: 4 }}>{busy}</Muted> : null}
      <Btn kind="ghost" style={{ marginTop: 8 }} title="🎨 تنسيق التقرير اليومي" onPress={() => navigation.navigate('Templates', { key: 'daily' })} />
    </ScrollView>
  );
}
