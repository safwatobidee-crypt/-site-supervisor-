import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, Image, TouchableOpacity, Alert, Switch } from 'react-native';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { useStore } from '../store';
import { Btn, Row, Chip, Field, H, s, Muted, Card, C, KScroll } from '../ui';
import { fmtDate, fmtTime, fmtDateTime, placePath, placePathEn, statusLabel, statusLabelEn, statusColor, taskStatusColor } from '../util';
import { shellHtml, printPdf, resolveTpl, photoGrid, esc, ltr } from '../reportTemplate';
import { shareFile } from '../exporter';
import { T as TL } from '../i18n';
import { TemplatePicker } from '../TemplatePicker';
import { Note, WOTask, WorkOrder } from '../types';

type Lg = 'ar' | 'en';
const W = {
  ar: { title: 'التقرير اليومي', summary: 'ملخص اليوم', overview: 'ملخص حسب الموقع', loc: 'الموقع', notes: 'ملاحظات', tasks: 'مهام', photos: 'صور', other: 'صور أخرى من الجولة', note: 'ملاحظة', task: 'مهمة', sup: 'تعليق المشرف', my: 'ملاحظتي', noLoc: 'بدون موقع', status: 'الحالة', text: 'الملاحظة', total: 'الإجمالي' },
  en: { title: 'Daily Report', summary: 'Summary', overview: 'Overview by location', loc: 'Location', notes: 'Observations', tasks: 'Tasks', photos: 'Photos', other: 'Other site photos', note: 'Observation', task: 'Task', sup: 'Supervisor comment', my: 'Inspector note', noLoc: 'No location', status: 'Status', text: 'Observation', total: 'Total' },
};
const sameDay = (t: number | undefined, day: string) => !!t && fmtDate(t) === day;

export default function DailyReportScreen() {
  const { data } = useStore();
  const [offset, setOffset] = useState(0);
  const day = fmtDate(Date.now() - offset * 86400000);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [incNotes, setIncNotes] = useState(true);
  const [incWos, setIncWos] = useState(true);
  const [incOther, setIncOther] = useState(true);
  const [overview, setOverview] = useState(true);
  const [summary, setSummary] = useState('');
  const [lang, setLang] = useState<Lg>('ar');
  const [name, setName] = useState('');
  const [tplId, setTplId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const notes = useMemo(() => data.notes.filter(n => sameDay(n.createdAt, day) || sameDay(n.updatedAt, day)).sort((a, b) => a.number - b.number), [data.notes, day]);
  const tasks = useMemo(() => {
    const out: { wo: WorkOrder; t: WOTask }[] = [];
    for (const wo of data.workOrders) for (const t of wo.tasks || []) if (sameDay(t.supUpdatedAt, day) || sameDay(wo.createdAt, day) || sameDay(wo.lastReplyAt, day)) out.push({ wo, t });
    return out;
  }, [data.workOrders, day]);
  const dayPhotos = useMemo(() => data.photos.filter(p => sameDay(p.takenAt, day)).sort((a, b) => a.takenAt - b.takenAt), [data.photos, day]);
  const linked = useMemo(() => new Set([...(incNotes ? notes.flatMap(n => n.photoIds) : []), ...(incWos ? tasks.flatMap(x => [...x.t.photoIds, ...x.t.supPhotoIds, ...x.t.myPhotoIds]) : [])]), [notes, tasks, incNotes, incWos]);
  const allIds = useMemo(() => Array.from(new Set([...linked, ...(incOther ? dayPhotos.map(p => p.id) : [])])), [linked, dayPhotos, incOther]);
  const pickable = allIds.map(id => data.photos.find(p => p.id === id)).filter(Boolean) as typeof data.photos;
  const defName = `${W[lang].title} ${day}`;
  const loc = (id: string | null | undefined) => (lang === 'en' ? placePathEn(data.places, id) : placePath(data.places, id));

  const build = async () => {
    setBusy('تجهيز الصور…');
    try {
      const w = W[lang];
      const tpl = resolveTpl(data.settings, 'daily', tplId);
      const cache: Record<string, string> = {};
      let n = 0;
      const total = pickable.filter(p => !excluded.has(p.id)).length;
      const grid = async (ids: string[]) => {
        const items = [];
        for (const id of ids) {
          if (excluded.has(id)) continue;
          const p = data.photos.find(x => x.id === id);
          if (!p) continue;
          if (!cache[id]) {
            setBusy(`الصور ${++n}/${total}`);
            const r = await manipulateAsync(p.thumbUri || p.uri, [{ resize: { width: 800 } }], { compress: 0.6, format: SaveFormat.JPEG, base64: true }).catch(() => null);
            if (!r?.base64) continue;
            cache[id] = r.base64;
          }
          items.push({ b64: cache[id], date: fmtTime(p.takenAt), place: loc(p.placeId) });
        }
        return photoGrid(items, tpl);
      };

      // نجمع كل شي حسب الموقع
      type Sec = { notes: Note[]; tasks: { wo: WorkOrder; t: WOTask }[]; photos: string[] };
      const secs: Record<string, Sec> = {}; const order: string[] = [];
      const sec = (k: string) => { if (!secs[k]) { secs[k] = { notes: [], tasks: [], photos: [] }; order.push(k); } return secs[k]; };
      if (incNotes) notes.forEach(x => sec(loc(x.placeId) || w.noLoc).notes.push(x));
      if (incWos) tasks.forEach(x => sec(loc(x.t.placeId ?? x.wo.placeId) || w.noLoc).tasks.push(x));
      if (incOther) dayPhotos.filter(p => !linked.has(p.id) && !excluded.has(p.id)).forEach(p => sec(loc(p.placeId) || w.noLoc).photos.push(p.id));

      let body = summary.trim() ? `<div class="card"><div class="lb">${w.summary}</div><div>${esc(summary)}</div></div>` : '';
      if (overview && order.length > 1) {
        body += `<table class="data"><tr><th>${w.loc}</th><th>${w.notes}</th><th>${w.tasks}</th><th>${w.photos}</th></tr>` +
          order.map(k => `<tr><td>${esc(k)}</td><td>${secs[k].notes.length}</td><td>${secs[k].tasks.length}</td><td>${secs[k].photos.length + secs[k].notes.reduce((a, x) => a + x.photoIds.length, 0) + secs[k].tasks.reduce((a, x) => a + x.t.supPhotoIds.length + x.t.myPhotoIds.length, 0)}</td></tr>`).join('') + '</table>';
      }
      for (const k of order) {
        const S2 = secs[k];
        body += `<h3 class="sec">📍 ${esc(k)}</h3>`;
        if (S2.notes.length) {
          if (tpl.layout === 'table') {
            body += `<table class="data"><tr><th>#</th><th>${w.text}</th><th>${w.status}</th><th>${w.photos}</th></tr>`;
            for (const x of S2.notes) body += `<tr><td>${x.number}</td><td>${esc(lang === 'en' ? x.textEn || x.textAr : x.textAr || x.textEn)}${x.response ? `<div class="meta">${esc(x.response)}</div>` : ''}</td><td><span class="st" style="background:${statusColor[x.status]}">${lang === 'en' ? statusLabelEn[x.status] : statusLabel[x.status]}</span></td><td style="width:36%">${await grid(x.photoIds)}</td></tr>`;
            body += '</table>';
          } else for (const x of S2.notes) {
            body += `<div class="note"><div class="th"><b>${w.note} #${x.number}</b><span class="st" style="background:${statusColor[x.status]}">${lang === 'en' ? statusLabelEn[x.status] : statusLabel[x.status]}</span></div>
              <div>${esc(lang === 'en' ? x.textEn || x.textAr : x.textAr || x.textEn)}</div>${x.items?.length ? `<ol>${x.items.map(i => `<li>${esc(i.text)}</li>`).join('')}</ol>` : ''}
              ${x.response ? `<div class="meta">${esc(x.response)}</div>` : ''}${await grid(x.photoIds)}</div>`;
          }
        }
        for (const { wo, t } of S2.tasks) {
          const txt = lang === 'en' ? (t.tr || {})['text.en'] || t.text : t.text;
          const sup = lang === 'en' ? (t.tr || {})['sup.en'] || t.supComment : (t.tr || {})['sup.ar'] || t.supComment;
          body += `<div class="task"><div class="th"><b>${w.task}: ${esc(txt)}</b><span class="st" style="background:${taskStatusColor[t.status]}">${TL[lang][t.status]}</span></div>
            <div class="meta">${lang === 'en' ? TL.en.wo : 'أمر عمل'} #${wo.number}${t.supUpdatedAt ? ' • ' + ltr(fmtDateTime(t.supUpdatedAt)) : ''}</div>
            ${sup ? `<div class="lb">${w.sup}${wo.supervisorName ? ' (' + esc(wo.supervisorName) + ')' : ''}</div><div>${esc(sup)}</div>` : ''}
            ${t.myComment ? `<div class="lb">${w.my}</div><div>${esc(t.myComment)}</div>` : ''}
            ${await grid([...t.supPhotoIds, ...t.myPhotoIds])}</div>`;
        }
        if (S2.photos.length) body += `<div class="lb">${w.other}</div>${await grid(S2.photos)}`;
      }
      if (!order.length && !summary.trim()) throw new Error('ما فيه شي لهذا اليوم. غيّر اليوم أو اكتب ملخص.');
      setBusy('إنشاء PDF…');
      const html = await shellHtml(data, 'daily', { title: `${w.title} - ${day}`, lang, body, dateText: day }, tpl);
      const uri = await printPdf(html, name.trim() || defName, tpl);
      await shareFile(uri, 'application/pdf', W[lang].title);
    } catch (e: any) { Alert.alert('التقرير اليومي', e.message || String(e)); }
    setBusy(null);
  };

  return (
    <KScroll style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Row style={{ justifyContent: 'space-between', marginBottom: 8, flexWrap: 'nowrap' }}>
        <Btn small kind="light" title="◀ قبل" onPress={() => { setOffset(o => o + 1); setExcluded(new Set()); }} />
        <Text style={{ fontSize: 17, fontWeight: '700', color: C.primary }}>{day}</Text>
        <Btn small kind="light" title="بعد ▶" disabled={offset === 0} onPress={() => { setOffset(o => Math.max(0, o - 1)); setExcluded(new Set()); }} />
      </Row>
      <Card><Text>📝 {notes.length} ملاحظة  •  🧰 {tasks.length} مهمة  •  📷 {dayPhotos.length} صورة اليوم</Text>
        <Muted>التقرير يتقسم حسب الموقع: كل ملاحظة ومهمة تطلع مع صورها، وبعدها باقي صور نفس الموقع.</Muted></Card>

      <Field label="ملخص اليوم (اختياري)" value={summary} onChangeText={setSummary} multiline placeholder="مثال: جولة على زون 1 و QC، متابعة النظافة…" />
      <Row style={{ justifyContent: 'space-between' }}><Text>الملاحظات مع صورها ({notes.length})</Text><Switch value={incNotes} onValueChange={setIncNotes} /></Row>
      <Row style={{ justifyContent: 'space-between' }}><Text>مهام أوامر العمل مع صورها ({tasks.length})</Text><Switch value={incWos} onValueChange={setIncWos} /></Row>
      <Row style={{ justifyContent: 'space-between' }}><Text>باقي صور اليوم (غير مرتبطة)</Text><Switch value={incOther} onValueChange={setIncOther} /></Row>
      <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}><Text>جدول ملخص حسب الموقع</Text><Switch value={overview} onValueChange={setOverview} /></Row>

      {pickable.length > 0 && (
        <>
          <H>الصور ({pickable.filter(p => !excluded.has(p.id)).length}/{pickable.length})</H>
          <Muted>اضغط على صورة لاستبعادها من التقرير.</Muted>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 6 }}>
            {pickable.map(p => {
              const off = excluded.has(p.id);
              return (
                <TouchableOpacity key={p.id} onPress={() => setExcluded(x => { const n = new Set(x); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n; })} style={{ margin: 2 }}>
                  <Image source={{ uri: p.thumbUri || p.uri }} style={{ width: 72, height: 72, borderRadius: 6, opacity: off ? 0.25 : 1 }} />
                  <Text style={{ position: 'absolute', top: 2, start: 4 }}>{off ? '⬜' : linked.has(p.id) ? '🔗' : '✅'}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Muted style={{ marginBottom: 8 }}>🔗 صورة مرتبطة بملاحظة أو مهمة</Muted>
        </>
      )}

      <H>لغة التقرير</H>
      <Row style={{ marginBottom: 8 }}><Chip label="عربي" active={lang === 'ar'} onPress={() => setLang('ar')} /><Chip label="English" active={lang === 'en'} onPress={() => setLang('en')} /></Row>
      <TemplatePicker kind="daily" value={tplId} onChange={setTplId} />
      <Field label="اسم الملف" value={name} onChangeText={setName} placeholder={defName} />
      <Btn kind="ok" title="إنشاء التقرير اليومي PDF" icon="📑" loading={!!busy} onPress={build} />
      {busy ? <Muted style={{ textAlign: 'center', marginTop: 4 }}>{busy}</Muted> : null}
    </KScroll>
  );
}
