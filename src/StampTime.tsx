/**
 * وقت الختم للصور المستوردة: الوقت الأصلي للصورة، أو الحين، أو وقت تحدده أنت،
 * مع فرق دقائق بين كل صورة والثانية حتى ما تطلع كل الصور بنفس الدقيقة.
 */
import React from 'react';
import { View, Text, TextInput, TouchableOpacity, Switch } from 'react-native';
import { C, Chip, Row, s } from './ui';
import { fmtDate, fmtTime, pad } from './util';

export interface StampTimeOpt {
  mode: 'original' | 'now' | 'custom';
  start: number; // للوقت المخصص
  stepMin: number; // الفرق بين كل صورة والثانية بالدقائق
  jitter: boolean; // ثواني عشوائية بسيطة
}

export const defaultStampTime = (): StampTimeOpt => {
  const d = new Date();
  d.setSeconds(0, 0);
  return { mode: 'original', start: d.getTime(), stepMin: 2, jitter: true };
};

/** يطبّق الوقت المختار على قائمة الصور بالترتيب */
export function applyStampTime<T extends { info: { takenAt: number } }>(items: T[], o: StampTimeOpt): T[] {
  if (o.mode === 'original') return items;
  const base = o.mode === 'now' ? Date.now() : o.start;
  return items.map((p, i) => {
    const jit = o.jitter && i > 0 ? Math.floor(Math.random() * 50) * 1000 : 0;
    return { ...p, info: { ...p.info, takenAt: base + i * o.stepMin * 60000 + jit } };
  });
}

const DAY = 86400000;

export function StampTimeBox({ value: o, onChange, count }: { value: StampTimeOpt; onChange: (o: StampTimeOpt) => void; count?: number }) {
  const set = (p: Partial<StampTimeOpt>) => onChange({ ...o, ...p });
  const d = new Date(o.start);
  const setHM = (h: number, m: number) => { const x = new Date(o.start); x.setHours(h, m, 0, 0); set({ start: x.getTime() }); };
  const num = (t: string, max: number) => Math.max(0, Math.min(max, parseInt(t.replace(/\D/g, '') || '0', 10)));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const dayStart = new Date(o.start); dayStart.setHours(0, 0, 0, 0);
  const diff = Math.round((dayStart.getTime() - today.getTime()) / DAY);
  const dayName = diff === 0 ? 'اليوم' : diff === -1 ? 'أمس' : diff === 1 ? 'بكرة' : '';
  const base = o.mode === 'now' ? Date.now() : o.start;
  const last = count && count > 1 ? base + (count - 1) * o.stepMin * 60000 : 0;
  return (
    <View style={{ borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 10, gap: 8 }}>
      <Text style={{ fontSize: 15, fontWeight: '600' }}>🕒 وقت الختم</Text>
      <Row>
        <Chip label="وقت الصورة الأصلي" active={o.mode === 'original'} onPress={() => set({ mode: 'original' })} />
        <Chip label="الحين" active={o.mode === 'now'} onPress={() => set({ mode: 'now' })} />
        <Chip label="وقت أحدده" active={o.mode === 'custom'} onPress={() => set({ mode: 'custom' })} />
      </Row>
      {o.mode === 'original' && <Text style={{ fontSize: 12, color: C.muted }}>ياخذ تاريخ ووقت التصوير من الصورة نفسها. لو الصورة ما فيها وقت (مثل صور الواتساب) ينحط وقت الاستيراد.</Text>}
      {o.mode === 'custom' && (
        <>
          <Row style={{ flexWrap: 'nowrap', justifyContent: 'space-between' }}>
            <TouchableOpacity onPress={() => set({ start: o.start - DAY })} style={btn}><Text style={bt}>‹ يوم قبل</Text></TouchableOpacity>
            <Text style={{ fontSize: 15, fontWeight: '700' }}>{fmtDate(o.start)}{dayName ? ` (${dayName})` : ''}</Text>
            <TouchableOpacity onPress={() => set({ start: o.start + DAY })} style={btn}><Text style={bt}>يوم بعد ›</Text></TouchableOpacity>
          </Row>
          <Row style={{ flexWrap: 'nowrap', justifyContent: 'center', direction: 'ltr' }}>
            <TouchableOpacity onPress={() => setHM((d.getHours() + 23) % 24, d.getMinutes())} style={btn}><Text style={bt}>−</Text></TouchableOpacity>
            <TextInput keyboardType="number-pad" maxLength={2} value={pad(d.getHours())} onChangeText={t => setHM(num(t, 23), d.getMinutes())} style={[s.input, tin]} selectTextOnFocus />
            <Text style={{ fontSize: 20, fontWeight: '700' }}>:</Text>
            <TextInput keyboardType="number-pad" maxLength={2} value={pad(d.getMinutes())} onChangeText={t => setHM(d.getHours(), num(t, 59))} style={[s.input, tin]} selectTextOnFocus />
            <TouchableOpacity onPress={() => setHM(d.getHours(), (d.getMinutes() + 5) % 60)} style={btn}><Text style={bt}>+5د</Text></TouchableOpacity>
          </Row>
          <Text style={{ fontSize: 11, color: C.muted, textAlign: 'center' }}>الساعة بنظام 24 (مثال 14:30 = 2:30 العصر)</Text>
        </>
      )}
      {o.mode !== 'original' && (
        <>
          <Text style={{ fontSize: 13, color: C.muted }}>الفرق بين كل صورة والثانية</Text>
          <Row>
            {[0, 1, 2, 3, 5, 10, 15].map(m => <Chip key={m} label={m ? `${m} د` : 'بدون'} active={o.stepMin === m} onPress={() => set({ stepMin: m })} />)}
          </Row>
          <Row style={{ flexWrap: 'nowrap' }}>
            <Text style={{ flex: 1, fontSize: 13 }}>ثواني عشوائية بسيطة (يبان طبيعي)</Text>
            <Switch value={o.jitter} onValueChange={v => set({ jitter: v })} />
          </Row>
          <Text style={{ fontSize: 12, color: C.primary }}>
            أول صورة: {fmtDate(base)} {fmtTime(base)}{last ? `  ←  آخر صورة تقريباً: ${fmtTime(last)}` : ''}
          </Text>
        </>
      )}
    </View>
  );
}

const btn = { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, backgroundColor: C.primaryLight } as const;
const bt = { color: C.primary, fontWeight: '600' as const };
const tin = { width: 54, textAlign: 'center' as const, fontSize: 20, fontWeight: '700' as const };
