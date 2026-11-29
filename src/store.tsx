import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import * as FS from 'expo-file-system/legacy';
import { AppData } from './types';
import { buildSeed } from './seed';

const DATA_FILE = FS.documentDirectory + 'data.json';
const BACKUP_FILE = FS.documentDirectory + 'data.backup.json';
export const PHOTO_DIR = FS.documentDirectory + 'photos/';
export const DOC_DIR = FS.documentDirectory + 'docs/';
export const EXPORT_DIR = FS.cacheDirectory + 'exports/';

type Updater = (d: AppData) => AppData;
interface Ctx { data: AppData; update: (fn: Updater) => void; ready: boolean; replaceAll: (d: AppData) => void }
const StoreCtx = createContext<Ctx>(null as any);

async function ensureDirs() {
  for (const d of [PHOTO_DIR, DOC_DIR, EXPORT_DIR]) {
    const i = await FS.getInfoAsync(d);
    if (!i.exists) await FS.makeDirectoryAsync(d, { intermediates: true });
  }
}

function migrate(d: any): AppData {
  const seed = buildSeed();
  const oldStamp = (d.settings || {}).stamp || {};
  if (oldStamp.logoUri && !(oldStamp.logos || []).length) {
    oldStamp.logos = [{ id: 'logo1', uri: oldStamp.logoUri, scale: 1 }];
    oldStamp.logoUri = null;
  }
  return {
    ...seed,
    ...d,
    settings: { ...seed.settings, ...(d.settings || {}), stamp: { ...seed.settings.stamp, ...((d.settings || {}).stamp || {}) } },
    counters: { ...seed.counters, ...(d.counters || {}) },
  };
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<AppData>(() => buildSeed());
  const [ready, setReady] = useState(false);
  const saveTimer = useRef<any>(null);
  const latest = useRef(data);

  useEffect(() => {
    (async () => {
      await ensureDirs();
      for (const f of [DATA_FILE, BACKUP_FILE]) {
        try {
          const info = await FS.getInfoAsync(f);
          if (info.exists) {
            const txt = await FS.readAsStringAsync(f);
            const parsed = migrate(JSON.parse(txt));
            latest.current = parsed;
            setData(parsed);
            break;
          }
        } catch (e) { console.warn('load failed', f, e); }
      }
      setReady(true);
    })();
  }, []);

  const persist = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        const txt = JSON.stringify(latest.current);
        await FS.writeAsStringAsync(BACKUP_FILE, txt);
        await FS.writeAsStringAsync(DATA_FILE, txt);
      } catch (e) { console.warn('save failed', e); }
    }, 400);
  }, []);

  const update = useCallback((fn: Updater) => {
    setData(prev => {
      const next = fn(prev);
      latest.current = next;
      return next;
    });
    persist();
  }, [persist]);

  const replaceAll = useCallback((d: AppData) => { latest.current = migrate(d); setData(latest.current); persist(); }, [persist]);

  return <StoreCtx.Provider value={{ data, update, ready, replaceAll }}>{children}</StoreCtx.Provider>;
}

export const useStore = () => useContext(StoreCtx);
