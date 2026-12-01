import React, { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { useStore } from './store';
import { Sheet, Btn, Chip, Row, Muted, H, Field } from './ui';
import { fmtDate } from './util';
import { useNavigation } from '@react-navigation/native';
import { Note } from './types';
import { exportNotes, shareFile, MIME, Fmt, Lang, whatsappText, notesSummaryText } from './exporter';

/** نافذة تصدير الملاحظات وإرسالها واتساب */
export function ExportSheet({ visible, onClose, notes, title }: { visible: boolean; onClose: () => void; notes: Note[]; title?: string }) {
  const { data, update } = useStore();
  const [fmt, setFmt] = useState<Fmt>('pdf');
  const [langs, setLangs] = useState<Lang[]>(['ar', 'en']);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const nav = useNavigation<any>();
  useEffect(() => { if (visible) setName(`${title || 'قائمة الملاحظات'} ${fmtDate(Date.now())}`); }, [visible, title]);
  const companyIds = Array.from(new Set(notes.map(n => n.companyId).filter(Boolean))) as string[];
  const companies = data.companies.filter(c => companyIds.includes(c.id));
  const toggle = (l: Lang) => setLangs(ls => (ls.includes(l) ? ls.filter(x => x !== l) : [...ls, l]));

  const go = async () => {
    setBusy(true);
    try {
      const uri = await exportNotes(data, notes, fmt, langs.length ? langs : ['ar'], title, name.trim() || undefined);
      await shareFile(uri, MIME[fmt], 'إرسال الملاحظات (اختر واتساب ثم القروب)');
    } catch (e: any) { Alert.alert('خطأ', e.message || String(e)); }
    setBusy(false);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={`تصدير وإرسال (${notes.length} ملاحظة)`}>
      <H>الصيغة</H>
      <Row style={{ marginBottom: 12 }}>
        <Chip label="PDF مع الصور" active={fmt === 'pdf'} onPress={() => setFmt('pdf')} />
        <Chip label="Word مع الصور" active={fmt === 'docx'} onPress={() => setFmt('docx')} />
        <Chip label="Excel" active={fmt === 'xlsx'} onPress={() => setFmt('xlsx')} />
      </Row>
      <H>اللغات</H>
      <Row style={{ marginBottom: 12 }}>
        <Chip label="عربي" active={langs.includes('ar')} onPress={() => toggle('ar')} />
        <Chip label="English" active={langs.includes('en')} onPress={() => toggle('en')} />
        <Chip label="اردو" active={langs.includes('ur')} onPress={() => toggle('ur')} />
      </Row>
 <Field label="اسم الملف" value={name} onChangeText={setName} />
      {fmt === 'pdf' && <Btn small kind="ghost" style={{ marginBottom: 8 }} title="🎨 تعديل تنسيق التقرير (الشعارات، الأسماء)" onPress={() => { onClose(); nav.navigate('Templates', { key: 'notes' }); }} />}
      <Btn title="تصدير ومشاركة (واتساب، إيميل…)" icon="📤" onPress={go} loading={busy} />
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
