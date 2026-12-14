package com.smartpath.qr

import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.MediaStore
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class AstraQrModule : Module() {
  private val busy = AtomicBoolean(false)
  private val decoder = Executors.newSingleThreadExecutor()
  private val watchdog = Executors.newSingleThreadScheduledExecutor()
  private var picker: Promise? = null
  private val context get() = requireNotNull(appContext.reactContext)
  override fun definition() = ModuleDefinition {
    Name("AstraQr")
    AsyncFunction("pick") { gallery: Boolean, promise: Promise ->
      val a = appContext.currentActivity
      if (a == null || picker != null) { promise.reject("QR_BUSY","Picker unavailable",null); return@AsyncFunction }
      val photo = gallery && Build.VERSION.SDK_INT >= 33
      val intent = Intent(if (photo) MediaStore.ACTION_PICK_IMAGES else Intent.ACTION_OPEN_DOCUMENT).apply {
        type = "image/*"
        if (!photo) {
          addCategory(Intent.CATEGORY_OPENABLE)
          putExtra(Intent.EXTRA_MIME_TYPES,arrayOf("image/png","image/jpeg","image/webp"))
        }
      }
      picker = promise
      try { a.startActivityForResult(intent, 46179) } catch (e: Exception) { picker=null; promise.reject("QR_PICK","Picker unavailable",e) }
    }
    OnActivityResult { _, (request, result, data) ->
      if (request == 46179) {
        val p=picker; picker=null
        p?.resolve(if(result==Activity.RESULT_OK) data?.data?.toString() else null)
      }
    }
    OnDestroy { picker?.resolve(null); picker=null; decoder.shutdownNow(); watchdog.shutdown() }
    AsyncFunction("decode") { source: String, region: String, promise: Promise ->
      if (!busy.compareAndSet(false,true)) { promise.reject("QR_BUSY","An image is already being read",null);return@AsyncFunction }
      val cancelled=CancellationSignal()
      val file=AtomicReference<ParcelFileDescriptor?>()
      val finished=AtomicBoolean(false)
      val timeout=watchdog.schedule({
        if(finished.compareAndSet(false,true)) {
          promise.reject("QR_TIMEOUT","Image read timed out",null)
          try { file.get()?.close() } catch (_:Exception) {}
          cancelled.cancel()
        }
      },8,TimeUnit.SECONDS)
      decoder.execute {
        try {
          val values=decode(Uri.parse(source),region,cancelled,file)
          if(finished.compareAndSet(false,true)) promise.resolve(values)
        } catch(e:Exception) {
          if(finished.compareAndSet(false,true)) promise.reject("QR_IMAGE","Cannot read that image",null)
        } finally {timeout.cancel(false);busy.set(false)}
      }
    }
    AsyncFunction("saveCard") { source: String ->
      require(Build.VERSION.SDK_INT>=29)
      val uri=Uri.parse(source)
      require(uri.scheme=="file")
      val f=File(requireNotNull(uri.path)).canonicalFile
      require(f.path.startsWith(context.cacheDir.canonicalPath+File.separator) && f.length() in 1..4_000_000)
      val resolver=context.contentResolver
      val meta=ContentValues().apply {
        put(MediaStore.Images.Media.DISPLAY_NAME,"SmartPath-QR-"+System.currentTimeMillis()+".png")
        put(MediaStore.Images.Media.MIME_TYPE,"image/png")
        put(MediaStore.Images.Media.RELATIVE_PATH,"Pictures/SmartPath")
        put(MediaStore.Images.Media.IS_PENDING,1)
      }
      val dest=requireNotNull(resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,meta))
      try {
        requireNotNull(resolver.openOutputStream(dest)).use { output -> f.inputStream().use { it.copyTo(output) } }
        meta.clear(); meta.put(MediaStore.Images.Media.IS_PENDING,0); resolver.update(dest,meta,null,null)
      } catch(e:Exception) { resolver.delete(dest,null,null); throw e }
      true
    }
  }

  private fun decode(uri: Uri, region: String, cancel: CancellationSignal, file: AtomicReference<ParcelFileDescriptor?>): List<String> {
    require(uri.scheme=="content" && uri.authority!=null && uri.userInfo==null)
    val authority=requireNotNull(uri.authority)
    require(!authority.contains('@') && context.packageManager.resolveContentProvider(authority,0)?.packageName!=context.packageName)
    val start=SystemClock.elapsedRealtime()
    val fd=requireNotNull(context.contentResolver.openFileDescriptor(uri,"r",cancel))
    file.set(fd)
    val bytes=ParcelFileDescriptor.AutoCloseInputStream(fd).use { input ->
      cancel.throwIfCanceled()
      require(fd.statSize <= 8*1024*1024)
      val out=ByteArrayOutputStream();val chunk=ByteArray(32768)
      while (true) {
        val n=input.read(chunk); if(n<0) break
        require(n>0 && out.size()+n<=8*1024*1024 && SystemClock.elapsedRealtime()-start<4000)
        out.write(chunk,0,n)
      }
      out.toByteArray()
    }
    val opts=BitmapFactory.Options().apply { inJustDecodeBounds=true }
    BitmapFactory.decodeByteArray(bytes,0,bytes.size,opts)
    require(opts.outMimeType in setOf("image/png","image/jpeg","image/webp"))
    require(opts.outWidth in 1..16384 && opts.outHeight in 1..16384 && opts.outWidth.toLong()*opts.outHeight<=48_000_000L)
    val w=opts.outWidth;val h=opts.outHeight
    val rect=when(region) {
      "tl" -> Rect(0,0,(w*2/3).coerceAtLeast(1),(h*2/3).coerceAtLeast(1))
      "tr" -> Rect(w/3,0,w,(h*2/3).coerceAtLeast(1))
      "bl" -> Rect(0,h/3,(w*2/3).coerceAtLeast(1),h)
      "br" -> Rect(w/3,h/3,w,h)
      "center" -> Rect(w/6,h/6,w-w/6,h-h/6)
      "all" -> Rect(0,0,w,h)
      else -> throw IllegalArgumentException("QR_REGION")
    }
    var factor=1
    while(maxOf(rect.width(),rect.height())/factor>2048) factor*=2
    val scaled=BitmapFactory.Options().apply { inSampleSize=factor; inPreferredConfig=Bitmap.Config.ARGB_8888 }
    val bitmap=if(region=="all") requireNotNull(BitmapFactory.decodeByteArray(bytes,0,bytes.size,scaled)) else {
      val reader=requireNotNull(BitmapRegionDecoder.newInstance(bytes,0,bytes.size,false))
      try {requireNotNull(reader.decodeRegion(rect,scaled))} finally {reader.recycle()}
    }
    val scanner=BarcodeScanning.getClient(BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build())
    try {
      val codes=linkedSetOf<String>()
      // ML Kit reports multiple QR symbols per pass, including codes rotated within the photograph.
      fun scan(b:Bitmap) {
        val remaining=6500-(SystemClock.elapsedRealtime()-start)
        require(remaining>0)
        val found=Tasks.await(scanner.process(InputImage.fromBitmap(b,0)),remaining,TimeUnit.MILLISECONDS)
        found.mapNotNull { it.rawValue }.filter { it.length in 1..8192 }.take(16).forEach(codes::add)
      }
      scan(bitmap)
      // Try an inverted copy for light modules on a dark field, including mixed-polarity images.
      if (SystemClock.elapsedRealtime()-start<4500) {
        val inverse=Bitmap.createBitmap(bitmap.width,bitmap.height,Bitmap.Config.ARGB_8888)
        try {
          val values=floatArrayOf(-1f,0f,0f,0f,255f,0f,-1f,0f,0f,255f,0f,0f,-1f,0f,255f,0f,0f,0f,1f,0f)
          val paint=android.graphics.Paint().apply { colorFilter=android.graphics.ColorMatrixColorFilter(values) }
          android.graphics.Canvas(inverse).drawBitmap(bitmap,0f,0f,paint);scan(inverse)
        } finally {inverse.recycle()}
      }
      return codes.take(16)
    } finally {scanner.close();bitmap.recycle()}
  }
}
