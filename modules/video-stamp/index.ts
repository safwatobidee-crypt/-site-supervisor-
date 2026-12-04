import { requireOptionalNativeModule } from 'expo';

export interface VideoInfo { width: number; height: number; rotation: number; duration: number }

interface VideoStampNative {
  info(uri: string): Promise<VideoInfo>;
  stamp(input: string, overlayPng: string, output: string): Promise<string>;
}

/** ختم الفيديو (أندرويد): يرسم صورة الختم الشفافة فوق كل إطارات الفيديو */
const VideoStamp = requireOptionalNativeModule<VideoStampNative>('VideoStamp');
export default VideoStamp;
