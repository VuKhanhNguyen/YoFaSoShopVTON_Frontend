package com.yofaso.shop.updater

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class AppUpdateModule(
  private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

  private val executor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "YoFaSo-AppUpdater").apply { isDaemon = true }
  }
  private val downloading = AtomicBoolean(false)
  private val cancelled = AtomicBoolean(false)

  @Volatile
  private var activeConnection: HttpURLConnection? = null

  override fun getName(): String = NAME

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for RN NativeEventEmitter compatibility
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for RN NativeEventEmitter compatibility
  }

  @ReactMethod
  fun getAppVersion(promise: Promise) {
    try {
      val pm = reactContext.packageManager
      val pkgName = reactContext.packageName
      val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getPackageInfo(pkgName, PackageManager.PackageInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(pkgName, 0)
      }
      val versionCode = PackageInfoCompat.getLongVersionCode(pkgInfo)
      val isDebuggable = (reactContext.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
      val out = Arguments.createMap().apply {
        putString("versionName", pkgInfo.versionName ?: "1.0.0")
        putDouble("versionCode", versionCode.toDouble())
        putString("packageName", pkgName)
        putBoolean("isDebuggable", isDebuggable)
      }
      promise.resolve(out)
    } catch (e: Throwable) {
      promise.reject("APP_VERSION_ERROR", e.message ?: "Không thể đọc phiên bản ứng dụng.", e)
    }
  }

  @ReactMethod
  fun canRequestPackageInstalls(promise: Promise) {
    try {
      val allowed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        reactContext.packageManager.canRequestPackageInstalls()
      } else {
        true
      }
      promise.resolve(allowed)
    } catch (e: Throwable) {
      promise.reject("INSTALL_PERMISSION_CHECK_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun openUnknownSourcesSettings(promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val intent = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${reactContext.packageName}"),
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(intent)
      }
      promise.resolve(true)
    } catch (e: Throwable) {
      promise.reject("OPEN_SETTINGS_ERROR", e.message ?: "Không thể mở cài đặt quyền cài ứng dụng.", e)
    }
  }

  @ReactMethod
  fun cancelDownload(promise: Promise) {
    cancelled.set(true)
    try {
      activeConnection?.disconnect()
    } catch (_: Throwable) {
    }
    promise.resolve(true)
  }

  @ReactMethod
  fun cleanupCachedApks(promise: Promise) {
    if (downloading.get()) {
      promise.resolve(0)
      return
    }
    executor.execute {
      try {
        val dir = updatesDir()
        var deleted = 0
        if (dir.exists()) {
          dir.listFiles()?.forEach { file ->
            if (file.isFile && file.delete()) {
              deleted++
            }
          }
        }
        promise.resolve(deleted)
      } catch (e: Throwable) {
        promise.reject("CLEANUP_ERROR", e.message, e)
      }
    }
  }

  @ReactMethod
  fun downloadApk(
    url: String,
    fileName: String,
    expectedSha256: String?,
    expectedSize: Double,
    promise: Promise,
  ) {
    if (!isTrustedGitHubHttpsUrl(url)) {
      promise.reject("UNTRUSTED_URL", "Liên kết tải APK không hợp lệ hoặc không thuộc GitHub.")
      return
    }
    if (!downloading.compareAndSet(false, true)) {
      promise.reject("DOWNLOAD_IN_PROGRESS", "Đang tải bản cập nhật, vui lòng đợi.")
      return
    }

    cancelled.set(false)
    val safeName = sanitizeApkFileName(fileName)

    executor.execute {
      var partFile: File? = null
      try {
        val dir = updatesDir()
        if (!dir.exists() && !dir.mkdirs()) {
          throw IOException("Không thể tạo thư mục lưu bản cập nhật.")
        }
        dir.listFiles()?.forEach { existing ->
          if (existing.isFile) {
            existing.delete()
          }
        }

        val finalFile = File(dir, safeName)
        partFile = File(dir, "$safeName.part")

        val conn = openTrustedConnection(url)
        activeConnection = conn

        val contentLength = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
          conn.contentLengthLong
        } else {
          conn.contentLength.toLong()
        }
        val totalBytes = when {
          contentLength > 0L -> contentLength
          expectedSize > 0.0 -> expectedSize.toLong()
          else -> -1L
        }

        val digest = MessageDigest.getInstance("SHA-256")
        var bytesDownloaded = 0L
        var lastEmitAt = 0L
        val buffer = ByteArray(32 * 1024)

        conn.inputStream.use { input ->
          FileOutputStream(partFile).use { output ->
            while (true) {
              if (cancelled.get()) {
                throw CancelledException()
              }
              val read = input.read(buffer)
              if (read == -1) break
              output.write(buffer, 0, read)
              digest.update(buffer, 0, read)
              bytesDownloaded += read

              val now = SystemClock.uptimeMillis()
              if (now - lastEmitAt >= 120L) {
                lastEmitAt = now
                emitProgress(bytesDownloaded, totalBytes)
              }
            }
            output.flush()
          }
        }

        if (cancelled.get()) {
          throw CancelledException()
        }
        if (bytesDownloaded <= 0L) {
          throw IOException("Tệp APK tải về bị rỗng.")
        }

        emitProgress(bytesDownloaded, if (totalBytes > 0L) totalBytes else bytesDownloaded, forceComplete = true)

        val actualSha256 = digest.digest().joinToString("") { "%02x".format(it) }
        val normalizedExpected = expectedSha256?.trim()?.lowercase(Locale.ROOT)
        if (!normalizedExpected.isNullOrEmpty() && actualSha256 != normalizedExpected) {
          partFile.delete()
          promise.reject(
            "CHECKSUM_MISMATCH",
            "Tệp cập nhật không khớp mã kiểm tra SHA-256. Vui lòng thử tải lại.",
          )
          return@execute
        }

        if (finalFile.exists()) {
          finalFile.delete()
        }
        if (!partFile.renameTo(finalFile)) {
          partFile.copyTo(finalFile, overwrite = true)
          partFile.delete()
        }

        val out = Arguments.createMap().apply {
          putString("filePath", finalFile.absolutePath)
          putString("sha256", actualSha256)
          putDouble("size", bytesDownloaded.toDouble())
        }
        promise.resolve(out)
      } catch (_: CancelledException) {
        partFile?.delete()
        promise.reject("DOWNLOAD_CANCELLED", "Đã hủy tải bản cập nhật.")
      } catch (e: Throwable) {
        partFile?.delete()
        if (cancelled.get()) {
          promise.reject("DOWNLOAD_CANCELLED", "Đã hủy tải bản cập nhật.")
        } else {
          promise.reject("DOWNLOAD_FAILED", e.message ?: "Không thể tải tệp APK cập nhật.", e)
        }
      } finally {
        try {
          activeConnection?.disconnect()
        } catch (_: Throwable) {
        }
        activeConnection = null
        downloading.set(false)
      }
    }
  }

  @ReactMethod
  fun installApk(filePath: String, promise: Promise) {
    try {
      val updatesCanonical = updatesDir().canonicalFile
      val apkFile = File(filePath).canonicalFile
      val allowedPrefix = updatesCanonical.path + File.separator
      if (!apkFile.path.startsWith(allowedPrefix) || !apkFile.isFile || apkFile.length() <= 0L) {
        promise.reject("INVALID_APK_PATH", "Không tìm thấy tệp APK cập nhật hợp lệ.")
        return
      }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        !reactContext.packageManager.canRequestPackageInstalls()
      ) {
        promise.reject(
          "INSTALL_PERMISSION_REQUIRED",
          "Cần bật quyền cài đặt ứng dụng không xác định cho YoFaSo Shop.",
        )
        return
      }

      val uri = FileProvider.getUriForFile(
        reactContext,
        "${reactContext.packageName}.appupdate.fileprovider",
        apkFile,
      )
      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      try {
        reactContext.startActivity(intent)
      } catch (e: ActivityNotFoundException) {
        promise.reject("INSTALLER_UNAVAILABLE", "Thiết bị không hỗ trợ mở trình cài đặt APK.", e)
        return
      }
      promise.resolve(true)
    } catch (e: Throwable) {
      promise.reject("INSTALL_FAILED", e.message ?: "Không thể mở trình cài đặt bản cập nhật.", e)
    }
  }

  override fun invalidate() {
    super.invalidate()
    cancelled.set(true)
    try {
      activeConnection?.disconnect()
    } catch (_: Throwable) {
    }
    executor.shutdownNow()
  }

  private fun updatesDir(): File = File(reactContext.cacheDir, "updates")

  private fun sanitizeApkFileName(raw: String): String {
    val cleaned = raw.trim().replace(Regex("[^a-zA-Z0-9._-]"), "_")
    val base = if (cleaned.isEmpty() || cleaned == "." || cleaned == "..") "YoFaSoShop-update.apk" else cleaned
    return if (base.lowercase(Locale.ROOT).endsWith(".apk")) base else "$base.apk"
  }

  private fun isTrustedGitHubHttpsUrl(rawUrl: String): Boolean {
    return try {
      val parsed = URL(rawUrl)
      if (!parsed.protocol.equals("https", ignoreCase = true)) return false
      val host = parsed.host.lowercase(Locale.ROOT)
      host == "github.com" || host.endsWith(".github.com") || host.endsWith(".githubusercontent.com")
    } catch (_: Throwable) {
      false
    }
  }

  private fun openTrustedConnection(initialUrl: String): HttpURLConnection {
    var currentUrl = initialUrl
    var redirects = 0
    while (redirects <= MAX_REDIRECTS) {
      if (!isTrustedGitHubHttpsUrl(currentUrl)) {
        throw SecurityException("Chuyển hướng tải APK trỏ tới máy chủ không đáng tin cậy.")
      }
      val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = 15_000
        readTimeout = 30_000
        requestMethod = "GET"
        setRequestProperty("User-Agent", "YoFaSoShop-Android-Updater")
      }
      activeConnection = conn
      val status = conn.responseCode
      if (status in listOf(301, 302, 303, 307, 308)) {
        val location = conn.getHeaderField("Location")
        conn.disconnect()
        if (location.isNullOrBlank()) {
          throw IOException("Liên kết chuyển hướng tải APK bị thiếu.")
        }
        currentUrl = URL(URL(currentUrl), location).toString()
        redirects++
        continue
      }
      if (status !in 200..299) {
        conn.disconnect()
        throw IOException("Máy chủ trả về mã lỗi HTTP $status khi tải APK.")
      }
      return conn
    }
    throw IOException("Quá nhiều lần chuyển hướng khi tải tệp APK.")
  }

  private fun emitProgress(bytesDownloaded: Long, totalBytes: Long, forceComplete: Boolean = false) {
    if (!reactContext.hasActiveReactInstance()) return
    val percent = when {
      forceComplete -> 100
      totalBytes > 0L -> ((bytesDownloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
      else -> -1
    }
    val payload = Arguments.createMap().apply {
      putDouble("bytesDownloaded", bytesDownloaded.toDouble())
      putDouble("totalBytes", totalBytes.toDouble())
      putInt("percent", percent)
    }
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(PROGRESS_EVENT, payload)
  }

  private class CancelledException : Exception()

  companion object {
    const val NAME = "AppUpdateModule"
    private const val PROGRESS_EVENT = "AppUpdateDownloadProgress"
    private const val MAX_REDIRECTS = 5
  }
}
