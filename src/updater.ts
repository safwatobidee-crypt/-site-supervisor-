import * as FS from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { Platform } from 'react-native';
import { BUILD_NUMBER } from './buildInfo';

const REPO = 'safwatobidee-crypt/-site-supervisor-';
export const APK_URL = `https://github.com/${REPO}/releases/latest/download/site-supervisor-latest.apk`;

export interface UpdateInfo { build: number; name: string; notes: string }

/** يتحقق من وجود نسخة أحدث على GitHub */
export async function checkUpdate(): Promise<UpdateInfo | null> {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) return null;
  const j = await r.json();
  const m = String(j.tag_name || '').match(/build(\d+)/);
  const build = m ? parseInt(m[1], 10) : 0;
  if (build > BUILD_NUMBER) return { build, name: j.name || j.tag_name, notes: j.body || '' };
  return null;
}

/** ينزّل التحديث ويفتح شاشة التثبيت مباشرة */
export async function downloadAndInstall(onProgress?: (p: number) => void) {
  if (Platform.OS !== 'android') return;
  const dest = FS.cacheDirectory + 'update.apk';
  await FS.deleteAsync(dest, { idempotent: true });
  const dl = FS.createDownloadResumable(APK_URL, dest, {}, p => {
    if (p.totalBytesExpectedToWrite > 0) onProgress?.(p.totalBytesWritten / p.totalBytesExpectedToWrite);
  });
  const res = await dl.downloadAsync();
  if (!res) throw new Error('فشل التحميل');
  const contentUri = await FS.getContentUriAsync(res.uri);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
    type: 'application/vnd.android.package-archive',
  });
}

export const currentBuild = BUILD_NUMBER;
