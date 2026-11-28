import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Alert } from 'react-native';
import { checkUpdate, downloadAndInstall, UpdateInfo } from './updater';
import { C } from './ui';

/** شريط يظهر أعلى التطبيق إذا فيه نسخة جديدة: ضغطة وحدة تنزّلها وتثبّتها */
export function UpdateBanner() {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [prog, setProg] = useState<number | null>(null);
  useEffect(() => { checkUpdate().then(setInfo).catch(() => {}); }, []);
  if (!info) return null;
  const go = async () => {
    setProg(0);
    try { await downloadAndInstall(setProg); }
    catch (e: any) { Alert.alert('التحديث', e.message || String(e)); }
    setProg(null);
  };
  return (
    <TouchableOpacity onPress={go} disabled={prog !== null}
      style={{ position: 'absolute', top: 36, left: 12, right: 12, zIndex: 100, backgroundColor: C.ok, borderRadius: 12, padding: 12, elevation: 6 }}>
      <Text style={{ color: '#fff', fontWeight: '700', textAlign: 'center' }}>
        {prog === null ? '⬇️ يوجد تحديث جديد. اضغط للتثبيت' : `جاري التحميل… ${Math.round(prog * 100)}%`}
      </Text>
    </TouchableOpacity>
  );
}
