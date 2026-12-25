package io.github.jao101.komposition

import android.app.Application
import android.content.Context
import android.provider.Settings
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Die Frage von Android nach Mitteilungen, in der echten MainActivity (ohne Netz) */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = KompositionApp::class)
class FrageTest {
  private val app = ApplicationProvider.getApplicationContext<Application>() as KompositionApp
  private fun idle() = shadowOf(android.os.Looper.getMainLooper()).idle()
  @Test fun ablehnenDannEinstellungen() {
    shadowOf(app.getSystemService(android.app.NotificationManager::class.java)).setNotificationsEnabled(false)
    val a = Robolectric.buildActivity(MainActivity::class.java).setup().get(); val sh = shadowOf(a); idle(); val pm = shadowOf(app.packageManager); val n = "android.permission.POST_NOTIFICATIONS"
    fun frage(k: String): Boolean { val vor = sh.lastRequestedPermission; app.kern.erlaubnis.tryEmit(k); idle(); val p = sh.lastRequestedPermission; assertTrue("Android gefragt", p != null && p !== vor); assertEquals(n, p.requestedPermissions[0]); return true }
    fun nein() { val p = sh.lastRequestedPermission; a.onRequestPermissionsResult(p.requestCode, p.requestedPermissions, intArrayOf(-1)); idle() }
    fun offen(): String? { var r: String? = null; while (true) { val i = sh.nextStartedActivity ?: return r; if (i.action != "android.content.pm.action.REQUEST_PERMISSIONS") r = i.action } }
    frage("erste"); assertTrue(app.getSharedPreferences("app", Context.MODE_PRIVATE).getBoolean("notify", false)); pm.setShouldShowRequestPermissionRationale(n, true); nein(); assertNull("erstes Nein: nichts weiter", offen())
    frage("nochmals"); pm.setShouldShowRequestPermissionRationale(n, false); nein(); assertNull("zweites Nein: auch nichts", offen())
    frage("nochmals"); nein(); assertEquals("von Android gesperrt", Settings.ACTION_APP_NOTIFICATION_SETTINGS, offen())
  }
}
