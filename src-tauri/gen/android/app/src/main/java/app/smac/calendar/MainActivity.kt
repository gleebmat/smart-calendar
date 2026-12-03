package app.smac.calendar

import android.content.Intent
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * SMAC on Android. Besides the calendar itself, it takes text from other apps in two ways:
 *  - "SMAC" in the menu that appears when text is selected (ACTION_PROCESS_TEXT), and
 *  - "Share → SMAC" (ACTION_SEND with text/plain).
 * The text waits here until the web page asks for it (window.SmacAndroid.takeShared()), and a
 * running page is told with a "smac:shared" event, so the quick-add card opens pre-filled.
 */
class MainActivity : TauriActivity() {
  @Volatile private var pending: String? = null
  private var webView: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Android 15+ draws apps under the status and navigation bars. Keep the calendar between them, and
    // above the keyboard, so the top bar and the card's Save button are never covered.
    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { v, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
    remember(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (remember(intent)) {
      webView?.post { webView?.evaluateJavascript("window.dispatchEvent(new Event('smac:shared'))", null) }
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    this.webView = webView
    webView.addJavascriptInterface(Bridge(), "SmacAndroid")
  }

  /** Keeps the text an intent carries. True when there was some. */
  private fun remember(intent: Intent?): Boolean {
    val text = when (intent?.action) {
      Intent.ACTION_PROCESS_TEXT -> intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
      Intent.ACTION_SEND -> listOfNotNull(
        intent.getStringExtra(Intent.EXTRA_SUBJECT),
        intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
      ).joinToString("\n")
      else -> null
    }?.trim()?.take(4000)
    if (text.isNullOrEmpty()) return false
    pending = text
    return true
  }

  inner class Bridge {
    /** The shared text, once. */
    @JavascriptInterface
    fun takeShared(): String? {
      val text = pending
      pending = null
      return text
    }
  }
}
