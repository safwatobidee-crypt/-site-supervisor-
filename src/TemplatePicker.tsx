import React from 'react';
import { useNavigation } from '@react-navigation/native';
import { useStore } from './store';
import { Chip, Row, H, Btn } from './ui';
import { TplKey } from './types';
import { templatesFor, resolveTpl } from './reportTemplate';
import { feat } from './features';

/** اختيار قالب التقرير وقت التصدير */
export function TemplatePicker({ kind, value, onChange, onNavigate }: { kind: TplKey; value: string | null; onChange: (id: string) => void; onNavigate?: () => void }) {
  const { data } = useStore();
  const nav = useNavigation<any>();
  if (!feat(data.settings, 'templates')) return null;
  const list = templatesFor(data.settings, kind);
  const cur = resolveTpl(data.settings, kind, value);
  return (
    <>
      <H>القالب</H>
      <Row style={{ marginBottom: 6 }}>
        {list.map(t => <Chip key={t.id} label={t.name} active={cur.id === t.id} onPress={() => onChange(t.id)} />)}
      </Row>
      <Row style={{ marginBottom: 10 }}>
        <Btn small kind="ghost" title="🎨 تعديل / قالب جديد" onPress={() => { onNavigate?.(); nav.navigate('Templates', { kind, edit: cur.id }); }} />
      </Row>
    </>
  );
}
