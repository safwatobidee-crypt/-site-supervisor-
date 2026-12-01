import React from 'react';
import { ScrollView, Text } from 'react-native';
import { useStore } from '../store';
import { Card, s, Muted } from '../ui';

export default function MoreScreen({ navigation }: any) {
  const { data } = useStore();
  const items = [
    ['Places', '🗺', 'المواقع والزونات والمرافق', `${data.places.length} عنصر`],
    ['Companies', '🏢', 'الشركات المشغلة والمسؤولة', `${data.companies.length} شركة`],
    ['Docs', '🤖', 'الملفات والتحليل بالذكاء الاصطناعي', `${data.docs.length} ملف`],
    ['Daily', '📅', 'التقرير اليومي', 'صور وملاحظات وأعمال اليوم في تقرير PDF'],
    ['Templates', '🎨', 'تنسيق التقارير وفريق العمل', 'الشعارات، جدول الأسماء، الألوان، مع معاينة'],
    ['Import', '📥', 'استيراد سناق لست Excel', ''],
    ['Settings', '⚙️', 'الإعدادات والختم والشعار', ''],
  ];
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      {items.map(([route, icon, title, sub]) => (
        <Card key={route} onPress={() => navigation.navigate(route)}>
          <Text style={{ fontSize: 17 }}>{icon}  {title}</Text>
          {sub ? <Muted>{sub}</Muted> : null}
        </Card>
      ))}
    </ScrollView>
  );
}
