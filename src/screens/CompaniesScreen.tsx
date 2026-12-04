import React, { useState } from 'react';
import { View, Text, ScrollView, Alert, Linking } from 'react-native';
import { useStore } from '../store';
import { Btn, Row, Chip, Field, s, Muted, Card, Sheet, H, KScroll } from '../ui';
import { PlacePicker } from '../PlacePicker';
import { Company } from '../types';
import { uid, placeShort } from '../util';

const ROLES = ['تشغيل', 'نظافة', 'صيانة', 'أمن', 'مقاول رئيسي', 'مقاول باطن', 'استشاري', 'مستأجر'];

export default function CompaniesScreen() {
  const { data, update } = useStore();
  const [edit, setEdit] = useState<Company | null>(null);
  const [pick, setPick] = useState(false);
  const blank = (): Company => ({ id: uid(), name: '', role: '', responsibilities: '', contactName: '', phone: '', groupLink: '', placeIds: [] });
  const save = (c: Company) => {
    update(d => ({ ...d, companies: d.companies.some(x => x.id === c.id) ? d.companies.map(x => (x.id === c.id ? c : x)) : [...d.companies, c] }));
    setEdit(null);
  };
  return (
    <View style={s.screen}>
      <KScroll contentContainerStyle={s.pad}>
        <Btn title="إضافة شركة" icon="＋" onPress={() => setEdit(blank())} style={{ marginBottom: 10 }} />
        {data.companies.length === 0 && <Muted>أضف الشركات المشغلة والمسؤولة، وحدد دورها والمواقع المسؤولة عنها. التطبيق يختار الشركة تلقائياً حسب موقع الملاحظة.</Muted>}
        {data.companies.map(c => (
          <Card key={c.id} onPress={() => setEdit(c)}>
            <Text style={{ fontSize: 16, fontWeight: '700' }}>{c.name} {c.role ? <Text style={{ fontWeight: '400', color: '#666' }}>({c.role})</Text> : null}</Text>
            {c.responsibilities ? <Text numberOfLines={2}>{c.responsibilities}</Text> : null}
            <Muted>{c.contactName} {c.phone}</Muted>
            <Muted>{c.placeIds.map(id => placeShort(data.places, id)).join('، ')}</Muted>
            <Muted>{data.notes.filter(n => n.companyId === c.id && n.status !== 'closed').length} ملاحظة غير مغلقة</Muted>
          </Card>
        ))}
      </KScroll>
      <Sheet visible={!!edit} onClose={() => setEdit(null)} title="بيانات الشركة">
        {edit && (
          <>
            <Field label="اسم الشركة" value={edit.name} onChangeText={t => setEdit({ ...edit, name: t })} />
            <Text style={s.label}>الدور</Text>
            <Row style={{ marginBottom: 6 }}>{ROLES.map(r => <Chip key={r} label={r} active={edit.role === r} onPress={() => setEdit({ ...edit, role: r })} />)}</Row>
            <Field value={edit.role} onChangeText={t => setEdit({ ...edit, role: t })} placeholder="أو اكتب دور آخر" />
            <Field label="المسؤوليات" value={edit.responsibilities} onChangeText={t => setEdit({ ...edit, responsibilities: t })} multiline />
            <Field label="اسم الشخص المسؤول" value={edit.contactName} onChangeText={t => setEdit({ ...edit, contactName: t })} />
            <Field label="جوال / واتساب المسؤول" value={edit.phone} onChangeText={t => setEdit({ ...edit, phone: t })} keyboardType="phone-pad" placeholder="05xxxxxxxx" />
            <Field label="رابط قروب الواتساب (اختياري)" value={edit.groupLink} onChangeText={t => setEdit({ ...edit, groupLink: t })} placeholder="https://chat.whatsapp.com/…" autoCapitalize="none" />
            <H>المواقع المسؤولة عنها</H>
            <Row style={{ marginBottom: 10 }}>
              {edit.placeIds.map(id => <Chip key={id} label={placeShort(data.places, id) + ' ✕'} active onPress={() => setEdit({ ...edit, placeIds: edit.placeIds.filter(x => x !== id) })} />)}
              <Chip label="＋ موقع" onPress={() => setPick(true)} />
            </Row>
            <Btn title="حفظ" disabled={!edit.name.trim()} onPress={() => save(edit)} />
            <Row style={{ marginTop: 8 }}>
              {!!edit.groupLink && <Btn small kind="light" title="فتح القروب" onPress={() => Linking.openURL(edit.groupLink)} />}
              {data.companies.some(x => x.id === edit.id) && <Btn small kind="danger" title="حذف" onPress={() => Alert.alert('حذف الشركة؟', '', [{ text: 'إلغاء' }, { text: 'حذف', style: 'destructive', onPress: () => { update(d => ({ ...d, companies: d.companies.filter(x => x.id !== edit.id) })); setEdit(null); } }])} />}
            </Row>
          </>
        )}
      </Sheet>
      <PlacePicker visible={pick} onClose={() => setPick(false)} onPick={id => id && edit && setEdit({ ...edit, placeIds: Array.from(new Set([...edit.placeIds, id])) })} />
    </View>
  );
}
