package app.scriptio.staging

import android.content.Intent
import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import com.google.android.play.core.review.ReviewManagerFactory
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicReference

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    currentActivity = WeakReference(this)
    captureOAuthCallback(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    captureOAuthCallback(intent)
  }

  override fun onDestroy() {
    if (currentActivity?.get() === this) {
      currentActivity = null
    }
    super.onDestroy()
  }

  companion object {
    @Volatile
    private var currentActivity: WeakReference<MainActivity>? = null

    private val pendingOAuthCallback = AtomicReference<String?>(null)

    private fun captureOAuthCallback(intent: Intent?) {
      val data = intent?.data ?: return
      if (data.scheme == "scenarly" && data.host == "oauth-complete") {
        pendingOAuthCallback.set(data.toString())
        intent.data = null
      }
    }

    /** Called from Rust via JNI (`src-tauri/src/android_oauth.rs`). Single-use read. */
    @JvmStatic
    fun takeOAuthCallback(): String? {
      return pendingOAuthCallback.getAndSet(null)
    }

    /** Called from Rust via JNI (`src-tauri/src/store_review.rs`). */
    @JvmStatic
    fun requestInAppReview() {
      val activity = currentActivity?.get() ?: return
      activity.runOnUiThread {
        if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
        val manager = ReviewManagerFactory.create(activity)
        manager.requestReviewFlow().addOnCompleteListener { task ->
          if (task.isSuccessful && !activity.isFinishing && !activity.isDestroyed) {
            manager.launchReviewFlow(activity, task.result)
          }
        }
      }
    }
  }
}
