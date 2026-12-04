import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';
import { useStore } from './store';
import { Sheet, Btn, Chip, Row, Muted, H, Field, C } from './ui';
import { fmtDate } from './util';
import { TemplatePicker } from './TemplatePicker';
import { Note } from './types';
import { exportNotes, shareFile, MIME, Fmt, Lang, whatsappText, notesSummaryText } from './exporter';
import { exportNotesOffice, defaultNoteLayout, aiNoteLayout, noteFields, OfficeLayout, GROUPS, SORTS } from './officeExport';

/** نافذة تصدير الملاحظات وإرسالها واتساب */
export function ExportSheet({ visible, onClose, notes, title }: { visible: boolean; onClose: () => void; notes: Note[]; title?: string }) {
  const { data, update } = useStore();
  const [fmt, setFmt] = useState<Fmt>('pdf');
  const [langs, setLangs] = useState<Lang[]>(['ar', 'en']);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  const [name, setName] = useState('');
  const [tplId, setTplId] = useState<string | null>(null);
  const [L, setL] = useState<OfficeLayout | null>(null);
  const [aiCmd, setAiCmd] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [showCols, setShowCols] = useState(false);
  useEffect(() => { if (visible) { setName(`${title || 'قائمة الملاحظات'} ${fmtDate(Date.now())}`); setL(defaultNoteLayout(data, notes, langs, tplId)); } }, [visible, title]);
  const companyIds = Array.from(new Set(notes.map(n => n.companyId).filter(Boolean))) as string[];
  const companies = data.companies.filter(c => companyIds.includes(c.id));
  const toggle = (l: Lang) => {
    const on = !langs.includes(l);
    setLangs(ls => (on ? [...ls, l] : ls.filter(x => x !== l)));
    // عمود اللغة يمشي مع اختيارها
    setL(x => (x ? { ...x, cols: on ? (x.cols.includes(l) ? x.cols : [...x.cols.slice(0, Math.max(1, x.cols.indexOf('status'))), l, ...x.cols.slice(Math.max(1, x.cols.indexOf('status')))]) : x.cols.filter(c => c !== l) } : x));
  };
  const office = fmt === 'docx' || fmt === 'xlsx';
  const fields = useMemo(() => (visible ? noteFields(data, notes, langs[0] || 'ar').filter(f => notes.some(n => f.get(n))) : []), [visible, notes, langs]);
  const photoCount = notes.reduce((a, n) => a + n.photoIds.length, 0);
  const setLay = (p: Partial<OfficeLayout>) => setL(x => (x ? { ...x, ...p } : x));

  const go = async () => {
    setBusy(true);
    try {
      const ls = langs.length ? langs : (['ar'] as Lang[]);
      const uri = office && L
        ? await exportNotesOffice(data, notes, fmt as 'docx' | 'xlsx', ls, L, title || 'قائمة الملاحظات', name.trim() || `${title || 'SnagList'} ${fmtDate(Date.now())}`, tplId, setStep)
        : await exportNotes(data, notes, fmt, ls, title, name.trim() || undefined, tplId);
      setStep('');
      await shareFile(uri, MIME[fmt], 'إرسال الملاحظات (اختر واتساب ثم القروب)');
    } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setStep('');
    setBusy(false);
  };

  const smart = async () => {
    if (!L) return;
    setAiBusy(true);
    try {
      const nl = await aiNoteLayout(data, notes, langs.length ? langs : ['ar'], L, aiCmd.trim());
      setL(nl);
      setShowCols(true);
    } catch (e: any) { Alert.alert('الترتيب الذكي', e.message || String(e)); }
    setAiBusy(false);
  };

  const title_ = (k: string) => L?.titles[k] || fields.find(f => f.key === k)?.title || k;

  return (
    <Sheet visible={visible} onClose={onClose} title={`تصدير وإرسال (${notes.length} ملاحظة)`}>
      <H>الصيغة</H>
      <Row style={{ marginBottom: 12 }}>
        <Chip label="PDF مع الصور" active={fmt === 'pdf'} onPress={() => setFmt('pdf')} />
        <Chip label="Word مع الصور" active={fmt === 'docx'} onPress={() => setFmt('docx')} />
        <Chip label="Excel مع الصور" active={fmt === 'xlsx'} onPress={() => setFmt('xlsx')} />
      </Row>
      <H>اللغات</H>
      <Row style={{ marginBottom: 12 }}>
        <Chip label="عربي" active={langs.includes('ar')} onPress={() => toggle('ar')} />
        <Chip label="English" active={langs.includes('en')} onPress={() => toggle('en')} />
        <Chip label="اردو" active={langs.includes('ur')} onPress={() => toggle('ur')} />
      </Row>
      <Field label="اسم الملف" value={name} onChangeText={setName} />
      <TemplatePicker kind="notes" value={tplId} onChange={setTplId} onNavigate={onClose} />
      {office && <Muted style={{ marginTop: -6, marginBottom: 10 }}>نفس قالب الـ PDF: الشعارات والألوان والعنوان وجدول الفريق والتذييل.</Muted>}

      {office && L && (
        <View style={{ borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 10, marginBottom: 12, backgroundColor: '#fff' }}>
          <Text style={{ fontSize: 15, fontWeight: '700', marginBottom: 6 }}>ترتيب الملف</Text>
          <Field label="🤖 قل للذكاء الاصطناعي كيف يرتبها (اختياري)" value={aiCmd} onChangeText={setAiCmd} multiline
            placeholder="مثال: جمّعها حسب الزون، الحالة بعد الملاحظة، والصور كبيرة صورتين بالسطر" />
          <Btn small icon="🤖" title={aiCmd.trim() ? 'رتّبها حسب كلامي' : 'رتّبها لي تلقائياً'} onPress={smart} loading={aiBusy} />

          <Row style={{ justifyContent: 'space-between', marginTop: 12 }}>
            <Text style={{ fontWeight: '600' }}>الأعمدة ({L.cols.length})</Text>
            <Btn small kind="ghost" title={showCols ? 'إخفاء' : 'تعديل'} onPress={() => setShowCols(v => !v)} />
          </Row>
          <Muted style={{ marginBottom: 6 }}>{L.cols.map((k, i) => `${i + 1}. ${title_(k)}`).join('   ')}</Muted>
          {showCols && (
            <>
              <Muted style={{ marginBottom: 4 }}>اضغط لإضافة أو إزالة عمود (العمود الجديد ينضاف آخر شي):</Muted>
              <Row style={{ marginBottom: 8 }}>
                {fields.map(f => <Chip key={f.key} label={(L.cols.includes(f.key) ? `${L.cols.indexOf(f.key) + 1}. ` : '') + title_(f.key)} active={L.cols.includes(f.key)}
                  onPress={() => setLay({ cols: L.cols.includes(f.key) ? L.cols.filter(c => c !== f.key) : [...L.cols, f.key] })} />)}
              </Row>
            </>
          )}

          <Text style={{ fontWeight: '600', marginTop: 4 }}>تجميع حسب</Text>
          <Row style={{ marginVertical: 6 }}>{GROUPS.map(([k, l]) => <Chip key={k || 'none'} label={l} active={L.groupBy === k} onPress={() => setLay({ groupBy: k })} />)}</Row>
          <Text style={{ fontWeight: '600' }}>الترتيب</Text>
          <Row style={{ marginVertical: 6 }}>
            {SORTS.map(([k, l]) => <Chip key={k} label={l} active={L.sortBy === k} onPress={() => setLay({ sortBy: k })} />)}
            <Chip label={L.sortDesc ? '⬇ تنازلي' : '⬆ تصاعدي'} onPress={() => setLay({ sortDesc: !L.sortDesc })} />
          </Row>

          <Row style={{ flexWrap: 'nowrap', marginTop: 4 }}>
            <Text style={{ flex: 1, fontWeight: '600' }}>الصور داخل الملف ({photoCount})</Text>
            <Switch value={L.withPhotos} onValueChange={v => setLay({ withPhotos: v })} />
          </Row>
          {L.withPhotos && (
            <>
              <Row style={{ marginVertical: 6 }}>
                <Muted>بكل سطر:</Muted>
                {[1, 2, 3, 4].map(n => <Chip key={n} label={String(n)} active={L.photoCols === n} onPress={() => setLay({ photoCols: n })} />)}
              </Row>
              <Row style={{ marginBottom: 6 }}>
                <Muted>الحجم:</Muted>
                {([['s', 'صغير'], ['m', 'وسط'], ['l', 'كبير']] as const).map(([k, l]) => <Chip key={k} label={l} active={L.photoSize === k} onPress={() => setLay({ photoSize: k })} />)}
              </Row>
            </>
          )}
          {fmt === 'docx' && (
            <Row style={{ marginTop: 4 }}>
              <Muted>شكل الوورد:</Muted>
              <Chip label="بطاقات (صور أكبر)" active={L.layout === 'cards'} onPress={() => setLay({ layout: 'cards' })} />
              <Chip label="جدول" active={L.layout === 'table'} onPress={() => setLay({ layout: 'table' })} />
            </Row>
          )}
          {fmt === 'xlsx' && <Muted style={{ marginTop: 4 }}>Excel: كل ملاحظة صف، والصور بأعمدة جنبها (لو كثيرة تنزل على أكثر من سطر).</Muted>}
        </View>
      )}

      <Btn title="تصدير ومشاركة (واتساب، إيميل…)" icon="📤" onPress={go} loading={busy} />
      {!!step && <Muted style={{ marginTop: 6, textAlign: 'center' }}>{step}</Muted>}
      <Muted style={{ marginTop: 6 }}>بعد الضغط اختر واتساب ثم القروب أو الشخص المسؤول.</Muted>
      {companies.length > 0 && <H>{'\n'}رسالة نصية مباشرة للمسؤول</H>}
      {companies.map(c => (
        <Btn key={c.id} kind="light" style={{ marginBottom: 8 }} title={`واتساب: ${c.name}${c.contactName ? ' - ' + c.contactName : ''}`}
          disabled={!c.phone}
          onPress={() => whatsappText(c.phone, notesSummaryText(data, notes.filter(n => n.companyId === c.id), langs))} />
      ))}
      <Btn kind="ghost" style={{ marginTop: 8 }} title="تعليم الملاحظات المفتوحة كمرسلة للشركة (تعليق)" onPress={() => {
        const ids = new Set(notes.map(n => n.id));
        update(d => ({ ...d, notes: d.notes.map(n => (ids.has(n.id) && n.status === 'open' ? { ...n, status: 'commented', updatedAt: Date.now() } : n)) }));
        onClose();
      }} />
    </Sheet>
  );
}
