import React from 'react';
import { View, Text, Image, I18nManager } from 'react-native';
import { StampSettings } from './types';
import { fmtDate, fmtTime, fmtCoord } from './util';

export interface StampInfo {
  takenAt: number;
  lat?: number;
  lng?: number;
  accuracy?: number;
  placeText: string;
  project: string;
  area: string;
  supervisor: string;
}

function hexA(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** الشعارات الفعلية للختم (يدعم الإعداد القديم بشعار واحد) */
export function stampLogos(st: StampSettings) {
  if (st.logos && st.logos.length) return st.logos;
  return st.logoUri ? [{ id: 'legacy', uri: st.logoUri, scale: 1 }] : [];
}

/** شريط الختم: يُرسم فوق الصورة. width = عرض الصورة بوحدات الشاشة */
export function StampOverlay({ st, info, width }: { st: StampSettings; info: StampInfo; width: number }) {
  if (!st.enabled) return null;
  const fs = Math.max(8, (width / 34) * st.fontScale);
  const logoSize = fs * 4.2 * st.logoScale;
  const k = width / 360; // لتناسب المسافات مع حجم الصورة
  const lines: string[] = [];
  if (st.showProject) { const t = [info.project, info.area].filter(Boolean).join(' - '); if (t) lines.push(t); }
  if (st.showPlace && info.placeText) lines.push(info.placeText);
  const dt = [st.showDate ? fmtDate(info.takenAt) : '', st.showTime ? fmtTime(info.takenAt) : ''].filter(Boolean).join('  ');
  if (dt) lines.push(dt);
  if (st.showCoords) lines.push(fmtCoord(info.lat, info.lng) + (st.showAccuracy !== false && info.accuracy ? `  ±${Math.round(info.accuracy)}m` : ''));
  if (st.customText) lines.push(...st.customText.split('\n').filter(Boolean));
  if (st.showSupervisor !== false && info.supervisor) lines.push(info.supervisor);
  const logos = st.showLogo ? stampLogos(st) : [];
  const align = st.textAlign || 'right';
  // في الواجهة العربية flex-start = يمين
  const rtl = I18nManager.isRTL;
  const self = align === 'center' ? 'center' : (align === 'right') === rtl ? 'flex-start' : 'flex-end';
  const floating = !!st.floating;
  const m = floating ? (st.margin ?? 12) * k : 0;
  const logoView = logos.length ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: fs * 0.4 }}>
      {logos.map(l => (
        <Image key={l.id} source={{ uri: l.uri }} style={{ width: logoSize * (l.scale || 1), height: logoSize * (l.scale || 1), resizeMode: 'contain', opacity: st.logoOpacity ?? 1 }} />
      ))}
    </View>
  ) : null;
  const titleScale = st.titleScale ?? 1.1;
  return (
    <View style={{
      position: 'absolute', left: m, right: m, [st.position === 'top' ? 'top' : 'bottom']: m,
      backgroundColor: hexA(st.bgColor, st.bgOpacity), flexDirection: 'row', alignItems: 'center',
      paddingHorizontal: fs * 0.8, paddingVertical: fs * 0.5, gap: fs * 0.8,
      borderRadius: floating ? (st.cornerRadius ?? 12) * k : 0,
    }}>
      {(st.logoSide || 'start') === 'start' && logoView}
      <View style={{ flex: 1 }}>
        {lines.map((l, i) => (
          <Text key={i} style={{ alignSelf: self, textAlign: align === 'center' ? 'center' : undefined, color: st.textColor, fontFamily: st.fontFamily || undefined, fontSize: i === 0 ? fs * titleScale : fs, fontWeight: i === 0 || st.bold ? '700' : '400', writingDirection: 'rtl', ...(st.shadow ? { textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: fs * 0.25, textShadowOffset: { width: 0, height: fs * 0.06 } } : {}) }} numberOfLines={2}>{l}</Text>
        ))}
      </View>
      {st.logoSide === 'end' && logoView}
    </View>
  );
}
