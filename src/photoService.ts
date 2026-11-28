import * as FS from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import { PHOTO_DIR } from './store';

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
