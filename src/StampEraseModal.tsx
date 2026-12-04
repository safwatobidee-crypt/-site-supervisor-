/**
 * شاشة إزالة الختم قبل الاستيراد: تكشف الأختام تلقائياً وتعرضها كمربعات حمراء،
 * وتقدر تسحب بإصبعك لرسم مربع جديد، أو تحرك/تكبّر/تحذف أي مربع، وتعاين النتيجة قبل الحفظ.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Image, Modal, PanResponder, TouchableOpacity, useWindowDimensions, ActivityIndicator, Alert } from 'react-native';
import { useSafeAreaInsets, SafeAreaProvider } from 'react-native-safe-area-context';
import { detectStamps, eraseStamps, EraseRect } from './stampEraser';
import { Btn, Row, C } from './ui';

export interface EraseItem { uri: string; w: number; h: number }

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

type Props = {
  items: EraseItem[];
  /** لكل صورة: مسار الصورة بعد الإزالة، أو null لو ما تغيّرت */
  onDone: (out: (string | null)[]) => void;
  onCancel: () => void;
};

/** المودال يرسم خلف أشرطة النظام، فنحسب الحواف من داخله حتى ما تنزل الأزرار تحت أزرار الجوال */
export function StampEraseModal(p: Props) {
  return (
    <Modal visible animationType="slide" onRequestClose={p.onCancel} statusBarTranslucent navigationBarTranslucent>
      <SafeAreaProvider>
        <EraseBody {...p} />
      </SafeAreaProvider>
    </Modal>
  );
}

function EraseBody({ items, onDone, onCancel }: Props) {
  const ins = useSafeAreaInsets();
  const { width: SW, height: SH } = useWindowDimensions();
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const [idx, setIdx] = useState(0);
  const [rects, setRects] = useState<Record<number, EraseRect[]>>({});
  const [sel, setSel] = useState<number | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [preview, setPreview] = useState<Record<number, string>>({});
  const [showPrev, setShowPrev] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState<EraseRect | null>(null);

  const it = items[idx];
  const cur = rects[idx];
  // مقاس عرض الصورة على الشاشة
  const maxW = (area?.w || SW) - 16, maxH = area?.h || SH * 0.4;
  const sc = Math.min(maxW / it.w, maxH / it.h);
  const dw = it.w * sc, dh = it.h * sc;

  // نكشف تلقائياً أول ما نفتح الصورة
  useEffect(() => {
    if (rects[idx] !== undefined) return;
    let off = false;
    setDetecting(true);
    detectStamps(items[idx].uri)
      .then(r => { if (!off) setRects(p => ({ ...p, [idx]: r })); })
      .catch(() => { if (!off) setRects(p => ({ ...p, [idx]: [] })); })
      .finally(() => { if (!off) setDetecting(false); });
    return () => { off = true; };
  }, [idx]);

  const setCur = (f: (l: EraseRect[]) => EraseRect[]) => {
    setRects(p => ({ ...p, [idx]: f(p[idx] || []) }));
    setPreview(p => { const n = { ...p }; delete n[idx]; return n; });
    setShowPrev(false);
  };

  // السحب: داخل مربع = تحريك، زاويته = تكبير، مكان فاضي = رسم مربع جديد
  const box = useRef<any>(null);
  const origin = useRef({ x: 0, y: 0 });
  const st = useRef<{ kind: 'new' | 'move' | 'size'; i: number; sx: number; sy: number; r0?: EraseRect }>({ kind: 'new', i: -1, sx: 0, sy: 0 });
  const live = useRef({ cur, dw, dh, sel });
  live.current = { cur, dw, dh, sel };
  const idxRef = useRef(idx);
  idxRef.current = idx;
  const draftRef = useRef<EraseRect | null>(null);
  const putDraft = (d: EraseRect | null) => { draftRef.current = d; setDraft(d); };

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: e => {
      const { cur: list = [], dw: W, dh: H } = live.current;
      const x = (e.nativeEvent.pageX - origin.current.x) / W, y = (e.nativeEvent.pageY - origin.current.y) / H;
      const hx = 28 / W, hy = 28 / H; // حجم مقبض التكبير
      for (let i = list.length - 1; i >= 0; i--) {
        const r = list[i];
        if (Math.abs(x - (r.x + r.w)) < hx && Math.abs(y - (r.y + r.h)) < hy) { st.current = { kind: 'size', i, sx: x, sy: y, r0: r }; setSel(i); return; }
      }
      for (let i = list.length - 1; i >= 0; i--) {
        const r = list[i];
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { st.current = { kind: 'move', i, sx: x, sy: y, r0: r }; setSel(i); return; }
      }
      st.current = { kind: 'new', i: -1, sx: clamp(x, 0, 1), sy: clamp(y, 0, 1) };
      setSel(null);
    },
    onPanResponderMove: e => {
      const { dw: W, dh: H } = live.current;
      const x = clamp((e.nativeEvent.pageX - origin.current.x) / W, 0, 1), y = clamp((e.nativeEvent.pageY - origin.current.y) / H, 0, 1);
      const s = st.current;
      if (s.kind === 'new') {
        putDraft({ x: Math.min(s.sx, x), y: Math.min(s.sy, y), w: Math.abs(x - s.sx), h: Math.abs(y - s.sy), mode: 'smart' });
      } else if (s.r0) {
        const r0 = s.r0;
        const nr = s.kind === 'move'
          ? { ...r0, x: clamp(r0.x + x - s.sx, 0, 1 - r0.w), y: clamp(r0.y + y - s.sy, 0, 1 - r0.h) }
          : { ...r0, w: clamp(r0.w + x - s.sx, 0.02, 1 - r0.x), h: clamp(r0.h + y - s.sy, 0.02, 1 - r0.y) };
        setRects(p => ({ ...p, [idxRef.current]: (p[idxRef.current] || []).map((q, k) => (k === s.i ? nr : q)) }));
      }
    },
    onPanResponderRelease: () => {
      const s = st.current, d = draftRef.current;
      putDraft(null);
      if (s.kind === 'new' && d && d.w * live.current.dw > 14 && d.h * live.current.dh > 10) {
        setRects(p => ({ ...p, [idxRef.current]: [...(p[idxRef.current] || []), d] }));
        setSel((live.current.cur || []).length);
      }
      setPreview(p => { const n = { ...p }; delete n[idxRef.current]; return n; });
      setShowPrev(false);
    },
  }), []);

  const go = (d: number) => { setSel(null); setShowPrev(false); setIdx(i => clamp(i + d, 0, items.length - 1)); };

  const doPreview = async () => {
    if (showPrev) { setShowPrev(false); return; }
    if (!cur?.length) { Alert.alert('ما فيه مربعات', 'ارسم مربع على الختم أول، أو اضغط "كشف تلقائي".'); return; }
    if (!preview[idx]) {
      setBusy('جاري المعاينة…');
      try { const u = await eraseStamps(it.uri, cur); setPreview(p => ({ ...p, [idx]: u })); }
      catch (e: any) { Alert.alert('خطأ', String(e?.message || e)); setBusy(null); return; }
      setBusy(null);
    }
    setShowPrev(true);
  };

  const redetect = async () => {
    setDetecting(true); setSel(null);
    try { const r = await detectStamps(it.uri); setCur(() => r); if (!r.length) Alert.alert('ما لقيت ختم', 'ارسم مربع بإصبعك فوق الختم.'); }
    catch (e: any) { Alert.alert('خطأ', String(e?.message || e)); }
    setDetecting(false);
  };

  const copyAll = () => {
    const l = cur || [];
    const n: Record<number, EraseRect[]> = {};
    items.forEach((_, i) => { n[i] = l.map(r => ({ ...r })); });
    setRects(n); setPreview({}); setShowPrev(false);
    Alert.alert('تم', `نفس المربعات انحطت على كل الصور (${items.length}).`);
  };

  const finish = async () => {
    const out: (string | null)[] = [];
    for (let i = 0; i < items.length; i++) {
      setBusy(`إزالة الختم ${i + 1} / ${items.length}`);
      try {
        let r = rects[i];
        if (r === undefined) r = await detectStamps(items[i].uri);
        if (!r.length) { out.push(null); continue; }
        out.push(preview[i] && rects[i] ? preview[i] : await eraseStamps(items[i].uri, r));
      } catch (e) { console.warn('erase', e); out.push(null); }
    }
    setBusy(null);
    onDone(out);
  };

  const selR = sel != null && cur ? cur[sel] : null;
  const shown = showPrev && preview[idx] ? preview[idx] : it.uri;

  return (
      <View style={{ flex: 1, backgroundColor: '#111', paddingTop: ins.top + 6, paddingBottom: Math.max(ins.bottom, 12) + 6 }}>
        <Row style={{ justifyContent: 'space-between', paddingHorizontal: 12, flexWrap: 'nowrap' }}>
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>إزالة الختم الموجود</Text>
          <Text style={{ color: '#bbb' }}>{idx + 1} / {items.length}</Text>
        </Row>
        <Text style={{ color: '#aaa', fontSize: 12, paddingHorizontal: 12, marginTop: 4 }}>
          المربعات الحمراء بتنمسح. اسحب بإصبعك لرسم مربع، اسحب المربع لتحريكه، والزاوية لتكبيره.
        </Text>

        <View style={{ flex: 1, minHeight: 160, alignItems: 'center', justifyContent: 'center', marginTop: 8 }}
          onLayout={e => { const { width, height } = e.nativeEvent.layout; setArea(a => (a && Math.abs(a.w - width) < 1 && Math.abs(a.h - height) < 1 ? a : { w: width, h: height })); }}>
          <View ref={box} collapsable={false} style={{ width: dw, height: dh, direction: 'ltr' }}
            onLayout={() => setTimeout(() => box.current?.measureInWindow((x: number, y: number) => { origin.current = { x, y }; }), 30)}
            {...(showPrev ? {} : pan.panHandlers)}>
            <Image source={{ uri: shown }} style={{ width: dw, height: dh }} fadeDuration={0} />
            {!showPrev && (cur || []).map((r, i) => (
              <View key={i} pointerEvents="none" style={{
                position: 'absolute', left: r.x * dw, top: r.y * dh, width: r.w * dw, height: r.h * dh,
                borderWidth: 2, borderColor: i === sel ? '#ffd43b' : '#ff6b6b', backgroundColor: 'rgba(255,80,80,0.18)',
                borderStyle: r.mode === 'full' ? 'solid' : 'dashed',
              }}>
                <View style={{ position: 'absolute', right: -7, bottom: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: i === sel ? '#ffd43b' : '#ff6b6b' }} />
              </View>
            ))}
            {draft && <View pointerEvents="none" style={{ position: 'absolute', left: draft.x * dw, top: draft.y * dh, width: draft.w * dw, height: draft.h * dh, borderWidth: 2, borderColor: '#ffd43b' }} />}
            {(detecting || busy) && (
              <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' }}>
                <ActivityIndicator color="#fff" size="large" />
                <Text style={{ color: '#fff', marginTop: 6 }}>{busy || 'جاري البحث عن الختم…'}</Text>
              </View>
            )}
          </View>
        </View>

        <View style={{ paddingHorizontal: 10, gap: 8, marginTop: 8 }}>
          {selR ? (
            <Row style={{ justifyContent: 'center' }}>
              <TouchableOpacity onPress={() => setCur(l => l.map((q, k) => (k === sel ? { ...q, mode: 'smart' } : q)))} style={[pill, selR.mode !== 'full' && pillOn]}><Text style={pillT}>ذكي: الحروف بس</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => setCur(l => l.map((q, k) => (k === sel ? { ...q, mode: 'full' } : q)))} style={[pill, selR.mode === 'full' && pillOn]}><Text style={pillT}>المربع كامل</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => { setCur(l => l.filter((_, k) => k !== sel)); setSel(null); }} style={[pill, { backgroundColor: C.danger }]}><Text style={pillT}>🗑 حذف</Text></TouchableOpacity>
            </Row>
          ) : (
            <Text style={{ color: '#888', textAlign: 'center', fontSize: 12 }}>
              {cur?.length ? `${cur.length} مربع — اضغط على مربع لتعديله` : detecting ? '' : 'ما فيه مربعات على هذي الصورة'}
            </Text>
          )}
          <Row style={{ justifyContent: 'center' }}>
            <Btn small kind="light" icon="🔍" title="كشف تلقائي" onPress={redetect} disabled={!!busy || detecting} />
            <Btn small kind="light" icon={showPrev ? '✏️' : '👁'} title={showPrev ? 'رجوع للتعديل' : 'معاينة'} onPress={doPreview} disabled={!!busy || detecting} />
            {items.length > 1 && <Btn small kind="light" icon="📋" title="نفس المربعات للكل" onPress={copyAll} disabled={!!busy || detecting} />}
            {cur?.length ? <Btn small kind="light" title="مسح المربعات" onPress={() => { setCur(() => []); setSel(null); }} disabled={!!busy} /> : null}
          </Row>
          {items.length > 1 && (
            <Row style={{ justifyContent: 'center' }}>
              <Btn small kind="ghost" textColor="#fff" title="الصورة السابقة" onPress={() => go(-1)} disabled={idx === 0 || !!busy} />
              <Btn small kind="ghost" textColor="#fff" title="الصورة التالية" onPress={() => go(1)} disabled={idx === items.length - 1 || !!busy} />
            </Row>
          )}
          <Btn kind="ok" title={`تم — استيراد ${items.length} ${items.length === 1 ? 'صورة' : 'صور'} بدون الختم القديم`} onPress={finish} loading={!!busy} />
          <Row style={{ flexWrap: 'nowrap' }}>
            <Btn small kind="ghost" textColor="#fff" title="استيراد بدون إزالة" onPress={() => onDone(items.map(() => null))} disabled={!!busy} style={{ flex: 1 }} />
            <Btn small kind="ghost" textColor="#ff8787" title="إلغاء" onPress={onCancel} disabled={!!busy} style={{ flex: 1 }} />
          </Row>
        </View>
      </View>
  );
}

const pill = { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: '#333' } as const;
const pillOn = { backgroundColor: C.primary } as const;
const pillT = { color: '#fff', fontSize: 13 } as const;
