import React from 'react';
import { View, Text, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator, Modal, ScrollView, TextInputProps, ViewStyle } from 'react-native';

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

export function Btn({ title, onPress, kind = 'primary', small, disabled, loading, style, icon }: {
  title: string; onPress?: () => void; kind?: 'primary' | 'ghost' | 'danger' | 'ok' | 'light'; small?: boolean; disabled?: boolean; loading?: boolean; style?: ViewStyle; icon?: string;
}) {
  const bg = { primary: C.primary, ghost: 'transparent', danger: C.danger, ok: C.ok, light: C.primaryLight }[kind];
  const fg = kind === 'ghost' || kind === 'light' ? C.primary : '#fff';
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

export function Field({ label, ...p }: TextInputProps & { label?: string }) {
  return (
    <View style={{ marginBottom: 10 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput placeholderTextColor="#999" {...p} style={[s.input, p.multiline && { minHeight: 80, textAlignVertical: 'top' }, p.style]} />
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

export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent>
      <View style={s.sheetBg}>
        <View style={s.sheet}>
          <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <Text style={s.h}>{title}</Text>
            <TouchableOpacity onPress={onClose}><Text style={{ fontSize: 22, color: C.muted }}>✕</Text></TouchableOpacity>
          </Row>
          <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </View>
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
  sheet: { backgroundColor: C.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 14, maxHeight: '88%' },
});
