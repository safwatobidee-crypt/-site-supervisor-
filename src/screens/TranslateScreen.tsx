import React, { useState } from 'react';
import { Alert, Share, TextInput, View } from 'react-native';
import { useStore } from '../store';
import { Btn, Chip, Field, H, KScroll, Muted, Row, s } from '../ui';
import { translate } from '../ai';

type Lg = 'ar' | 'en' | 'ur';
const NAME: Record<Lg, string> = { ar: 'عربي', en: 'English', ur: 'اردو' };

/** ترجمة سريعة: الصق أي نص (رد شركة، رسالة، إيميل) واختر اللغة */
export default function TranslateScreen({ navigation }: any) {
  const { data } = useStore();
  const [src, setSrc] = useState('');
  const [to, setTo] = useState<Lg>('ar');
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);

  const go = async () => {
    if (!src.trim()) return;
    setBusy(true);
    try { setOut(await translate(data.settings.apiKey, src, to)); }
    catch (e: any) { Alert.alert('الترجمة', e.message || String(e)); }
    setBusy(false);
  };

  return (
    <View style={s.screen}>
      <KScroll contentContainerStyle={s.pad}>
        <Field label="النص الأصلي (الصقه هنا — أي لغة)" value={src} onChangeText={setSrc} multiline placeholder="Paste the text here…" />
        <H>ترجم إلى</H>
        <Row style={{ marginBottom: 10 }}>
          {(['ar', 'en', 'ur'] as Lg[]).map(l => <Chip key={l} label={NAME[l]} active={to === l} onPress={() => setTo(l)} />)}
        </Row>
        <Btn title="ترجم" icon="🌐" onPress={go} loading={busy} disabled={!src.trim()} />
        {!!out && (
          <>
            <H>{'\n'}الترجمة ({NAME[to]})</H>
            <Muted style={{ marginBottom: 4 }}>اضغط مطولاً على النص للنسخ، أو عدّله قبل الاستخدام.</Muted>
            <TextInput value={out} onChangeText={setOut} multiline
              style={[s.input, { minHeight: 100, maxHeight: 360, textAlignVertical: 'top', ...(to === 'en' ? { textAlign: 'left', writingDirection: 'ltr' } : {}) }]} />
            <Row style={{ marginTop: 10 }}>
              <Btn small kind="light" icon="📤" title="مشاركة / نسخ" onPress={() => Share.share({ message: out })} />
              <Btn small kind="light" icon="📝" title="ملاحظة جديدة" onPress={() => navigation.navigate('NoteEdit', to === 'en' ? { textEn: out, textAr: '' } : { textAr: to === 'ar' ? out : '', textEn: '' })} />
              <Btn small kind="ghost" title="مسح" onPress={() => { setSrc(''); setOut(''); }} />
            </Row>
          </>
        )}
        {!data.settings.apiKey && <Muted style={{ marginTop: 12 }}>الترجمة تحتاج مفتاح Claude API من الإعدادات.</Muted>}
      </KScroll>
    </View>
  );
}
