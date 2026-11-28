import React from 'react';
import { View, Text, Image } from 'react-native';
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

/** شريط الختم: يُرسم فوق الصورة. width = عرض الصورة بوحدات الشاشة */
export function StampOverlay({ st, info, width }: { st: StampSettings; info: StampInfo; width: number }) {
  if (!st.enabled) return null;
  const fs = Math.max(8, (width / 34) * st.fontScale);
  const logoSize = fs * 4.2 * st.logoScale;
  const lines: string[] = [];
  if (st.showProject) lines.push([info.project, info.area].filter(Boolean).join(' - '));
  if (st.showPlace && info.placeText) lines.push(info.placeText);
  const dt = [st.showDate ? fmtDate(info.takenAt) : '', st.showTime ? fmtTime(info.takenAt) : ''].filter(Boolean).join('  ');
  if (dt) lines.push(dt);
  if (st.showCoords) lines.push(fmtCoord(info.lat, info.lng) + (info.accuracy ? `  ±${Math.round(info.accuracy)}m` : ''));
  if (st.customText) lines.push(st.customText);
  if (info.supervisor) lines.push(info.supervisor);
  return (
    <View style={{
      position: 'absolute', left: 0, right: 0, [st.position === 'top' ? 'top' : 'bottom']: 0,
      backgroundColor: hexA(st.bgColor, st.bgOpacity), flexDirection: 'row', alignItems: 'center',
      paddingHorizontal: fs * 0.8, paddingVertical: fs * 0.5, gap: fs * 0.8,
    }}>
      {st.showLogo && st.logoUri ? (
        <Image source={{ uri: st.logoUri }} style={{ width: logoSize, height: logoSize, resizeMode: 'contain' }} />
      ) : null}
      <View style={{ flex: 1 }}>
        {lines.map((l, i) => (
          <Text key={i} style={{ color: st.textColor, fontFamily: st.fontFamily || undefined, fontSize: i === 0 ? fs * 1.1 : fs, fontWeight: i === 0 || st.bold ? '700' : '400', writingDirection: 'rtl', ...(st.shadow ? { textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: fs * 0.25, textShadowOffset: { width: 0, height: fs * 0.06 } } : {}) }} numberOfLines={2}>{l}</Text>
        ))}
      </View>
    </View>
  );
}
