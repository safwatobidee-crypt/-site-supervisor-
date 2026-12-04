import React, { createContext, forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator, Modal, ScrollView, ScrollViewProps, TextInputProps, ViewStyle, useWindowDimensions, Keyboard, KeyboardAvoidingView, Dimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const C = {
  primary: '#7a4b1f', // بني ترابي يناسب الطابع التراثي
  primaryLight: '#f3e7da',
  bg: '#f7f5f2',
  card: '#ffffff',
  text: '#1f1f1f',
  muted: '#6b6b6b',
  border: '#e2dcd4',
  danger: '#c92a2a',
  ok: '#2b8a3e',
};

export function Btn({ title, onPress, kind = 'primary', small, disabled, loading, style, icon, textColor }: {
  title: string; onPress?: () => void; kind?: 'primary' | 'ghost' | 'danger' | 'ok' | 'light'; small?: boolean; disabled?: boolean; loading?: boolean; style?: ViewStyle; icon?: string; textColor?: string;
}) {
  const bg = { primary: C.primary, ghost: 'transparent', danger: C.danger, ok: C.ok, light: C.primaryLight }[kind];
  const fg = textColor || (kind === 'ghost' || kind === 'light' ? C.primary : '#fff');
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled || loading}
      style={[s.btn, { backgroundColor: bg, opacity: disabled ? 0.5 : 1, paddingVertical: small ? 7 : 12, borderWidth: kind === 'ghost' ? 1 : 0 }, style]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg, fontSize: small ? 13 : 15 }]}>{icon ? icon + '  ' : ''}{title}</Text>}
    </TouchableOpacity>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: ViewStyle; onPress?: () => void }) {
  if (onPress) return <TouchableOpacity onPress={onPress} style={[s.card, style]}>{children}</TouchableOpacity>;
  return <View style={[s.card, style]}>{children}</View>;
}

/* ───────── الكيبورد: ما يغطي على أي خانة كتابة ───────── */

/** حالة الكيبورد الحالية (أعلى نقطة للكيبورد على الشاشة) */
const kb = { open: false, top: 0 };
const kbSubs = new Set<(open: boolean) => void>();
let kbInit = false;
function initKb() {
  if (kbInit) return;
  kbInit = true;
  Keyboard.addListener('keyboardDidShow', e => { kb.open = true; kb.top = e.endCoordinates.screenY || Dimensions.get('screen').height - e.endCoordinates.height; kbSubs.forEach(f => f(true)); });
  Keyboard.addListener('keyboardDidHide', () => { kb.open = false; kbSubs.forEach(f => f(false)); });
}
export function useKeyboardOpen() {
  const [open, setOpen] = useState(kb.open);
  useEffect(() => { initKb(); kbSubs.add(setOpen); return () => { kbSubs.delete(setOpen); }; }, []);
  return open;
}

const KCtx = createContext<{ ensure: (delay?: number) => void } | null>(null);
/** يرجع دالة تخلي الخانة الحالية ظاهرة فوق الكيبورد (لو الشاشة فيها KScroll) */
export const useEnsureVisible = () => useContext(KCtx)?.ensure;

/**
 * ScrollView يتحرك لحاله عشان الخانة اللي تكتب فيها تبقى فوق الكيبورد،
 * ولو الخانة كبرت وهي تكتب ينزل معها.
 */
export const KScroll = forwardRef<any, ScrollViewProps>(function KScroll({ children, onScroll, onContentSizeChange, onTouchEnd, ...props }, fref) {
  const ref = useRef<any>(null);
  useImperativeHandle(fref, () => ref.current);
  const off = useRef(0);
  const contentH = useRef(0);
  const timer = useRef<any>(null);
  const ensure = useCallback((delay = 90) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const input: any = (TextInput as any).State?.currentlyFocusedInput?.();
      const sv: any = ref.current;
      if (!input || !sv || !kb.open) return;
      const host: any = sv.getNativeScrollRef?.() || sv;
      if (!host?.measureInWindow || !input.measureInWindow) return;
      host.measureInWindow((_sx: number, sy: number, _sw: number, sh: number) => {
        input.measureInWindow((_ix: number, iy: number, _iw: number, ih: number) => {
          // الخانة لازم تكون داخل هذي الشاشة
          if (iy < sy - off.current - 4 || iy > sy - off.current + contentH.current + 4) return;
          const visTop = sy + 8;
          const visBot = Math.min(sy + sh, kb.top || sy + sh) - 14;
          if (visBot - visTop < 40) return;
          let dy = 0;
          if (ih > visBot - visTop || iy < visTop) dy = iy - visTop;
          else if (iy + ih > visBot) dy = iy + ih - visBot;
          if (Math.abs(dy) > 2) sv.scrollTo({ y: Math.max(0, off.current + dy), animated: true });
        });
      });
    }, delay);
  }, []);
  useEffect(() => {
    initKb();
    const f = (open: boolean) => { if (open) ensure(60); };
    kbSubs.add(f);
    return () => { kbSubs.delete(f); clearTimeout(timer.current); };
  }, [ensure]);
  return (
    <KCtx.Provider value={{ ensure }}>
      <ScrollView ref={ref} keyboardShouldPersistTaps="handled" scrollEventThrottle={32} {...props}
        onScroll={e => { off.current = e.nativeEvent.contentOffset.y; onScroll?.(e); }}
        onContentSizeChange={(w, h) => { contentH.current = h; onContentSizeChange?.(w, h); }}
        onTouchEnd={e => { if (kb.open) ensure(350); onTouchEnd?.(e); }}>
        {children}
        {/* مسافة إضافية تحت حتى آخر خانة تقدر تطلع فوق */}
        <View style={{ height: 120 }} />
      </ScrollView>
    </KCtx.Provider>
  );
});

/** زر صغير فوق الكيبورد يخفيه (حتى تشوف الشاشة كاملة وتتحكم) */
export function KeyboardHideButton() {
  const open = useKeyboardOpen();
  const { height } = useWindowDimensions();
  if (!open) return null;
  const sh = Dimensions.get('screen').height;
  const bottom = Math.max(0, (kb.top ? sh - kb.top : 0)) + 6;
  return (
    <TouchableOpacity onPress={() => Keyboard.dismiss()} activeOpacity={0.8}
      style={{ position: 'absolute', left: 10, bottom: Math.min(bottom, height - 60), backgroundColor: 'rgba(31,31,31,0.82)', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, elevation: 6 }}>
      <Text style={{ color: '#fff', fontSize: 13 }}>⌄ إخفاء الكيبورد</Text>
    </TouchableOpacity>
  );
}

export function Field({ label, onFocus, onContentSizeChange, ...p }: TextInputProps & { label?: string }) {
  const ensure = useEnsureVisible();
  const { height } = useWindowDimensions();
  return (
    <View style={{ marginBottom: 10 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput placeholderTextColor="#999" {...p}
        onFocus={e => { ensure?.(350); onFocus?.(e); }}
        onContentSizeChange={e => { if (p.multiline) ensure?.(30); onContentSizeChange?.(e); }}
        scrollEnabled={p.multiline ? true : p.scrollEnabled}
        style={[s.input, p.multiline && { minHeight: 80, maxHeight: Math.max(160, height * 0.32), textAlignVertical: 'top' }, p.style]} />
    </View>
  );
}

export function Chip({ label, active, onPress, color }: { label: string; active?: boolean; onPress?: () => void; color?: string }) {
  return (
    <TouchableOpacity onPress={onPress} style={[s.chip, active && { backgroundColor: color || C.primary, borderColor: color || C.primary }]}>
      <Text style={{ color: active ? '#fff' : C.text, fontSize: 13 }}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Row({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }, style]}>{children}</View>;
}

export function H({ children }: { children: React.ReactNode }) {
  return <Text style={s.h}>{children}</Text>;
}
export function Muted({ children, style }: { children: React.ReactNode; style?: any }) {
  return <Text style={[{ color: C.muted, fontSize: 13 }, style]}>{children}</Text>;
}

export function Badge({ label, color }: { label: string; color: string }) {
  return <View style={{ backgroundColor: color, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ color: '#fff', fontSize: 12 }}>{label}</Text></View>;
}

export function Sheet({ visible, onClose, title, children, tall }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode; tall?: boolean }) {
  const ins = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const avail = height - ins.top - 24;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={s.sheetBg}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
        <View style={[s.sheet, { paddingBottom: 14 + ins.bottom }, tall ? { height: avail * 0.85 } : { maxHeight: avail * 0.9 }]}>
          <View style={s.grip} />
          <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <Text style={s.h}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12}><Text style={{ fontSize: 22, color: C.muted }}>✕</Text></TouchableOpacity>
          </Row>
          <KScroll style={tall ? { flex: 1 } : undefined}>{children}</KScroll>
        </View>
      </KeyboardAvoidingView>
      <KeyboardHideButton />
    </Modal>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  pad: { padding: 12, paddingBottom: 40 },
  btn: { borderRadius: 10, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderColor: C.primary },
  btnText: { fontWeight: '600' },
  card: { backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: C.border },
  label: { fontSize: 13, color: C.muted, marginBottom: 4 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15, color: C.text },
  chip: { borderWidth: 1, borderColor: C.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#fff' },
  h: { fontSize: 17, fontWeight: '700', color: C.text, marginBottom: 6 },
  sheetBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  grip: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.border, marginBottom: 8 },
  sheet: { backgroundColor: C.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 14, maxHeight: '88%' },
});
