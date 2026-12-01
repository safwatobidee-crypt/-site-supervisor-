import React from 'react';
import { View, Text, ScrollView, Switch } from 'react-native';
import { useStore } from '../store';
import { Btn, Row, s, Muted, Card, C } from '../ui';
import { FEATURES, feat, allOff } from '../features';

export default function FeaturesScreen() {
  const { data, update } = useStore();
  const S = data.settings;
  const set = (k: string, v: boolean) => update(d => ({ ...d, settings: { ...d.settings, features: { ...(d.settings.features || {}), [k]: v } } }));
  const offCount = FEATURES.filter(f => !feat(S, f.key)).length;
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Muted style={{ marginBottom: 10 }}>
        لو لاحظت خطأ بعد تحديث، أطفئ الميزة اللي فيها المشكلة ويرجع التطبيق للسلوك القديم. بياناتك ما تتأثر بالإطفاء، ولما تشغّلها ترجع زي ما كانت.
      </Muted>
      {FEATURES.map(f => {
        const on = feat(S, f.key);
        return (
          <Card key={f.key} style={!on ? { backgroundColor: '#f1f3f5' } : undefined}>
            <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', fontSize: 15, color: on ? C.text : C.muted }}>{f.title}</Text>
                <Muted>{f.desc}</Muted>
                <Muted style={{ fontSize: 11 }}>أُضيفت في تحديث {f.build}</Muted>
              </View>
              <Switch value={on} onValueChange={v => set(f.key, v)} />
            </Row>
          </Card>
        );
      })}
      <Row style={{ marginTop: 6 }}>
        <Btn kind="light" title="تشغيل الكل" onPress={() => update(d => ({ ...d, settings: { ...d.settings, features: {} } }))} style={{ flex: 1 }} />
        <Btn kind="ghost" title="إطفاء الكل" onPress={() => update(d => ({ ...d, settings: { ...d.settings, features: allOff() } }))} style={{ flex: 1 }} />
      </Row>
      {offCount > 0 && <Muted style={{ marginTop: 8, textAlign: 'center' }}>{offCount} ميزة مطفية</Muted>}
      <Muted style={{ marginTop: 14 }}>
        حماية إضافية: لو التطبيق طاح وقت التشغيل 3 مرات ورا بعض، يفتح تلقائياً بالوضع الآمن وكل المزايا هنا مطفية.
      </Muted>
    </ScrollView>
  );
}
