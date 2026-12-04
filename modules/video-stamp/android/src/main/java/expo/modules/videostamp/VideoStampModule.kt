package expo.modules.videostamp

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.OverlayEffect
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

@UnstableApi
class VideoStampModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun path(uri: String): String = if (uri.startsWith("file://")) Uri.parse(uri).path!! else uri

  private fun retriever(uri: String): MediaMetadataRetriever {
    val r = MediaMetadataRetriever()
    if (uri.startsWith("content://")) r.setDataSource(context, Uri.parse(uri)) else r.setDataSource(path(uri))
    return r
  }

  /** المقاس كما يظهر (بعد الدوران) */
  private fun displaySize(uri: String): IntArray {
    val r = retriever(uri)
    try {
      val w = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
      val h = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
      val rot = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
      val dur = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toIntOrNull() ?: 0
      return if (rot % 180 != 0) intArrayOf(h, w, rot, dur) else intArrayOf(w, h, rot, dur)
    } finally {
      r.release()
    }
  }

  override fun definition() = ModuleDefinition {
    Name("VideoStamp")

    AsyncFunction("info") { uri: String ->
      val s = displaySize(uri)
      mapOf("width" to s[0], "height" to s[1], "rotation" to s[2], "duration" to s[3])
    }

    AsyncFunction("stamp") { input: String, overlayPng: String, output: String, promise: Promise ->
      val size = displaySize(input)
      val raw = BitmapFactory.decodeFile(path(overlayPng))
      if (raw == null || size[0] <= 0 || size[1] <= 0) {
        promise.reject("ERR_VIDEO_STAMP", "تعذر قراءة الفيديو أو صورة الختم", null)
        return@AsyncFunction
      }
      // صورة الختم بنفس مقاس إطار الفيديو بالضبط، فتغطيه كامل من غير إزاحة
      val scaled = if (raw.width == size[0] && raw.height == size[1]) raw else Bitmap.createScaledBitmap(raw, size[0], size[1], true)
      // الشيدر يضرب اللون في الشفافية بنفسه، فنرفع البكسلات بدون ضرب مسبق (وإلا يطلع الختم باهت)
      val overlay = scaled.copy(Bitmap.Config.ARGB_8888, true).apply { setPremultiplied(false) }
      val outPath = path(output)
      File(outPath).delete()
      Handler(Looper.getMainLooper()).post {
        try {
          val effect = OverlayEffect(listOf(BitmapOverlay.createStaticBitmapOverlay(overlay)))
          val item = EditedMediaItem.Builder(MediaItem.fromUri(Uri.parse(if (input.startsWith("content://") || input.startsWith("file://")) input else "file://$input")))
            .setEffects(Effects(emptyList(), listOf(effect)))
            .build()
          val transformer = Transformer.Builder(context)
            .setVideoMimeType(MimeTypes.VIDEO_H264)
            .addListener(object : Transformer.Listener {
              override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                promise.resolve("file://$outPath")
              }

              override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
                promise.reject("ERR_VIDEO_STAMP", exportException.message ?: "فشل ختم الفيديو", exportException)
              }
            })
            .build()
          // فيديو الجوال غالباً HDR: نحوله لـ SDR عشان ألوان الختم تطلع زي ما هي (مو باهتة)
          val composition = Composition.Builder(EditedMediaItemSequence.Builder(item).build())
            .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
            .build()
          transformer.start(composition, outPath)
        } catch (e: Throwable) {
          promise.reject("ERR_VIDEO_STAMP", e.message ?: "فشل ختم الفيديو", e)
        }
      }
    }
  }
}
