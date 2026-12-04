import React from 'react';
import { ScrollView, Text } from 'react-native';
import { useStore } from '../store';
import { Card, s, Muted } from '../ui';
import { feat } from '../features';

export default function MoreScreen({ navigation }: any) {
  const { data } = useStore();
  const items = [
    ['Places', '🗺', 'المواقع والزونات والمرافق', `${data.places.length} عنصر`],
    ['Companies', '🏢', 'الشركات المشغلة والمسؤولة', `${data.companies.length} شركة`],
    ['Translate', '🌐', 'ترجمة سريعة', 'الصق أي نص إنجليزي أو أردو وترجمه للعربي (أو العكس)'],
    ['Docs', '🤖', 'الملفات والتحليل بالذكاء الاصطناعي', `${data.docs.length} ملف`],
    ...(feat(data.settings, 'dailyReport') ? [['Daily', '📅', 'التقرير اليومي', 'صور وملاحظات وأعمال اليوم في تقرير PDF']] : []),
    ...(feat(data.settings, 'templates') ? [['Templates', '🎨', 'تنسيق التقارير وفريق العمل', 'الشعارات، جدول الأسماء، الألوان، مع معاينة']] : []),
    ['Features', '🧪', 'المزايا: تشغيل وإطفاء', 'لو ميزة جديدة فيها خطأ أطفها ويرجع السلوك القديم'],
    ['Share', '📦', 'مشاركة الإعدادات والنسخة الاحتياطية', 'تجهيز تطبيق زميلك، ونسخة كاملة مع الصور'],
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
