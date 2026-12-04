import * as FS from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as ImagePicker from 'expo-image-picker';
import { PHOTO_DIR } from './store';
import { Photo } from './types';

const ALBUM = 'على خطاه';
let albumCache: MediaLibrary.Album | null = null;

/** ينسخ الصورة المختومة لمجلد التطبيق ويحفظها في معرض الجوال بدون أي سؤال */
export async function persistPhoto(tmpUri: string, id: string, toGallery: boolean): Promise<string> {
  const dest = PHOTO_DIR + id + '.jpg';
  await FS.copyAsync({ from: tmpUri, to: dest });
  if (toGallery) {
    try {
      const asset = await MediaLibrary.createAssetAsync(dest);
      try {
        if (!albumCache) albumCache = await MediaLibrary.getAlbumAsync(ALBUM);
        if (!albumCache) albumCache = await MediaLibrary.createAlbumAsync(ALBUM, asset, false);
        else await MediaLibrary.addAssetsToAlbumAsync([asset], albumCache, false);
      } catch (e) { /* الألبوم اختياري */ }
    } catch (e) { console.warn('gallery save failed', e); }
  }
  return dest;
}

export async function deletePhotoFile(uri: string) {
  try { await FS.deleteAsync(uri, { idempotent: true }); } catch {}
}

/** تصوير أو اختيار صور من المعرض وحفظها داخل التطبيق */
export async function pickPhotos(camera: boolean, meta: { placeId?: string | null; lat?: number; lng?: number; by?: 'me' | 'supervisor' | 'import' }): Promise<Photo[]> {
  if (camera) {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return [];
  }
  const r = camera
    ? await ImagePicker.launchCameraAsync({ quality: 0.8 })
    : await ImagePicker.launchImageLibraryAsync({ quality: 0.8, allowsMultipleSelection: true, mediaTypes: ['images'] });
  if (r.canceled) return [];
  const out: Photo[] = [];
  for (const a of r.assets) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const uri = await persistPhoto(a.uri, id, false);
    out.push({ id, uri, takenAt: Date.now(), placeId: meta.placeId ?? null, lat: meta.lat, lng: meta.lng, width: a.width, height: a.height, by: meta.by || 'me' });
  }
  return out;
}

/** حفظ صور موجودة في معرض الجوال (ألبوم على خطاه) */
export async function saveToGallery(uris: string[]): Promise<number> {
  const perm = await MediaLibrary.requestPermissionsAsync();
  if (!perm.granted) throw new Error('اسمح للتطبيق بالوصول للصور');
  let n = 0;
  for (const u of uris) {
    try {
      const asset = await MediaLibrary.createAssetAsync(u);
      try {
        if (!albumCache) albumCache = await MediaLibrary.getAlbumAsync(ALBUM);
        if (!albumCache) albumCache = await MediaLibrary.createAlbumAsync(ALBUM, asset, false);
        else await MediaLibrary.addAssetsToAlbumAsync([asset], albumCache, false);
      } catch {}
      n++;
    } catch (e) { console.warn('gallery', e); }
  }
  return n;
}

/** حفظ فيديو الكاميرا في معرض الجوال (ألبوم على خطاه) */
export async function saveVideoToGallery(uri: string): Promise<void> {
  const perm = await MediaLibrary.requestPermissionsAsync();
  if (!perm.granted) throw new Error('اسمح للتطبيق بالوصول للصور والفيديو عشان ينحفظ الفيديو');
  const asset = await MediaLibrary.createAssetAsync(uri);
  try {
    if (!albumCache) albumCache = await MediaLibrary.getAlbumAsync(ALBUM);
    if (!albumCache) albumCache = await MediaLibrary.createAlbumAsync(ALBUM, asset, false);
    else await MediaLibrary.addAssetsToAlbumAsync([asset], albumCache, false);
  } catch {}
  FS.deleteAsync(uri, { idempotent: true }).catch(() => {});
}
