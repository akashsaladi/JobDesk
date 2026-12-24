package io.github.akashsaladi.jobdesk

import android.app.Activity
import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.view.View
import android.webkit.MimeTypeMap
import androidx.annotation.RequiresApi
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

@InvokeArg
class FileArgs {
  lateinit var path: String
  lateinit var name: String
}

@InvokeArg
class PageArgs {
  lateinit var url: String
}

@InvokeArg
class BarsArgs {
  var dark: Boolean = false
}

/** What the phone itself does for Job Desk: share a file, save one to Downloads, colour the bars. */
@TauriPlugin
class DevicePlugin(private val activity: Activity) : Plugin(activity) {
  private fun mime(name: String) =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase()) ?: "application/octet-stream"

  /** Reads a small public page, such as the newest version of Job Desk. */
  @Command
  fun page(invoke: Invoke) = thread {
    try {
      val from = URL(invoke.parseArgs(PageArgs::class.java).url).openConnection() as HttpURLConnection
      from.connectTimeout = 20_000
      from.readTimeout = 20_000
      try {
        if (from.responseCode != 200) throw Exception("GitHub answered ${from.responseCode}.")
        invoke.resolve(JSObject().put("text", from.inputStream.bufferedReader().use { it.readText() }))
      } finally {
        from.disconnect()
      }
    } catch (e: Exception) {
      invoke.reject(e.message ?: "GitHub could not be reached.")
    }
  }

  /** Opens Android's share sheet: mail, chats, Drive, print. */
  @Command
  fun share(invoke: Invoke) = thread {
    // Copying a big file would freeze the screen, so it has a thread of its own.
    try {
      val a = invoke.parseArgs(FileArgs::class.java)
      // Shared under its real name, from a folder that only holds the last file shared.
      val dir = File(activity.cacheDir, "shared").apply { deleteRecursively(); mkdirs() }
      val copy = File(a.path).copyTo(File(dir, File(a.name).name), true)
      val uri = FileProvider.getUriForFile(activity, activity.packageName + ".fileprovider", copy)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = mime(a.name)
        putExtra(Intent.EXTRA_STREAM, uri)
        clipData = ClipData.newRawUri(a.name, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivity(Intent.createChooser(send, a.name))
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject(e.message)
    }
  }

  /** Puts a copy in Downloads, where a job site's "choose file" button can find it. */
  @Command
  fun save(invoke: Invoke) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) share(invoke) else thread { toDownloads(invoke) }
  }

  @RequiresApi(Build.VERSION_CODES.Q)
  private fun toDownloads(invoke: Invoke) {
    try {
      val a = invoke.parseArgs(FileArgs::class.java)
      val files = activity.contentResolver
      val row = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, File(a.name).name)
        put(MediaStore.Downloads.MIME_TYPE, mime(a.name))
        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Job Desk")
        put(MediaStore.Downloads.IS_PENDING, 1)
      }
      val uri = files.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, row) ?: throw Exception("Downloads is not available.")
      try {
        files.openOutputStream(uri)!!.use { out -> File(a.path).inputStream().use { it.copyTo(out) } }
        files.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
      } catch (e: Exception) {
        files.delete(uri, null, null)
        throw e
      }
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject(e.message)
    }
  }

  /** Back on the first screen: leave the app open behind, still connected. */
  @Command
  fun leave(invoke: Invoke) {
    activity.runOnUiThread { activity.moveTaskToBack(true); invoke.resolve() }
  }

  /** The strips behind the status and gesture bars follow Job Desk's own light or dark look. */
  @Command
  fun bars(invoke: Invoke) {
    val dark = invoke.parseArgs(BarsArgs::class.java).dark
    activity.runOnUiThread {
      activity.findViewById<View>(android.R.id.content).setBackgroundColor(Color.parseColor(if (dark) "#1A1917" else "#F7F6F3"))
      WindowCompat.getInsetsController(activity.window, activity.window.decorView).apply {
        isAppearanceLightStatusBars = !dark
        isAppearanceLightNavigationBars = !dark
      }
      invoke.resolve()
    }
  }
}
