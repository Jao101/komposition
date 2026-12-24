package io.github.jao101.komposition;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.app.AlarmManager;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Intent;
import android.os.Looper;
import java.time.Duration;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ServiceController;
import org.robolectric.annotation.Config;

/** Der Dienst auf alten und neuen Android-Versionen: Mitteilung da, richtig gefüllt, wegwischbar, endet von selbst. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = {28, 34, 36})
public class LiveServiceTest {
  private final Application app = RuntimeEnvironment.getApplication();
  private final NotificationManager nm = app.getSystemService(NotificationManager.class);
  private static String trip(int id, long dep, long arr) { return "[{\"id\":" + id + ",\"l\":\"S7\",\"a\":\"Meilen\",\"b\":\"Stadelhofen\",\"dep\":" + dep + ",\"arr\":" + arr + ",\"d\":0,\"k\":\"\",\"s\":[]}]"; }
  private Notification live() { return shadowOf(nm).getNotification(1); }

  @Test public void laeuft() throws Exception {
    long now = System.currentTimeMillis();
    if (android.os.Build.VERSION.SDK_INT >= 33) shadowOf(app).grantPermissions("android.permission.POST_NOTIFICATIONS");
    LiveService.save(app, trip(7, now - 5 * Ride.MIN, now + 10 * Ride.MIN));
    assertNotNull("Dienst gestartet", shadowOf(app).getNextStartedService());
    ServiceController<LiveService> c = Robolectric.buildService(LiveService.class, new Intent(app, LiveService.class)).create().startCommand(0, 1);
    Notification n = live(); assertNotNull(n);
    String title = n.extras.getString(Notification.EXTRA_TITLE); assertTrue(title, title.matches("Noch (9|10) Min\\. bis Stadelhofen"));
    assertFalse("Zeit nur einmal (im Titel)", n.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER)); assertFalse(n.extras.getBoolean(Notification.EXTRA_SHOW_WHEN)); assertEquals(2, n.actions.length); assertNotNull(n.getLargeIcon());
    if (android.os.Build.VERSION.SDK_INT >= 36) { assertEquals("android.app.Notification$ProgressStyle", n.extras.getString(Notification.EXTRA_TEMPLATE)); 
      // Bedingungen für eine Live-Mitteilung laut Android-Anleitung; ob das Handy sie so zeigt, entscheidet das System
      assertTrue(n.extras.getBoolean("android.requestPromotedOngoing")); assertTrue((n.flags & Notification.FLAG_ONGOING_EVENT) != 0); assertFalse(n.extras.getBoolean(Notification.EXTRA_COLORIZED)); assertNull(n.contentView); }
    else assertTrue(n.extras.getInt(Notification.EXTRA_PROGRESS) > 300);
    // Weggewischt: kommt für diese Fahrt nicht wieder
    Intent hide = shadowOf(n.deleteIntent).getSavedIntent(); nm.cancel(1); c.withIntent(hide).startCommand(0, 2); shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(25)); assertNull(live());
    LiveService.kick(app); assertNull("auch nicht beim Öffnen der App", live()); assertNull(shadowOf(app).getNextStartedService());
    c.destroy();
  }

  @Test public void vorbeiUndSpaeter() {
    long now = System.currentTimeMillis();
    LiveService.save(app, trip(8, now - 60 * Ride.MIN, now - 10 * Ride.MIN)); assertNull(shadowOf(app).getNextStartedService());
    LiveService.save(app, trip(9, now + 120 * Ride.MIN, now + 150 * Ride.MIN)); assertNull(shadowOf(app).getNextStartedService());
    assertEquals(now + 90 * Ride.MIN, shadowOf(app.getSystemService(AlarmManager.class)).getNextScheduledAlarm().triggerAtTime, 5);
    ServiceController<LiveService> c = Robolectric.buildService(LiveService.class, new Intent(app, LiveService.class)).create().startCommand(0, 1);
    assertTrue(shadowOf(c.get()).isStoppedBySelf()); c.destroy();
  }

  @Test public void schnellzugriff() {
    Intent live = new Intent().putExtra("hash", "#/live"); long now = System.currentTimeMillis();
    LiveService.prefs(app).edit().putString("list", "[]").apply(); assertEquals("#/", MainActivity.hash(app, live));
    LiveService.prefs(app).edit().putString("list", trip(7, now, now + 10 * Ride.MIN)).apply(); assertEquals("#/live/7", MainActivity.hash(app, live));
    assertEquals("#/checkin", MainActivity.hash(app, new Intent().putExtra("hash", "#/checkin"))); assertEquals("", MainActivity.hash(app, new Intent())); assertEquals("", MainActivity.hash(app, new Intent().putExtra("hash", "javascript:1")));
  }

  @Test public void startbild() {
    MainActivity a = Robolectric.buildActivity(MainActivity.class).setup().get(); assertNotNull(a.cover);
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(7)); assertNull("geht auch ohne Antwort der Seite weg", a.cover);
  }

  @Test public void updateNurEchteDatei() throws Exception {
    java.io.File f = new java.io.File(app.getCacheDir(), "x.apk"); try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write("keine App".getBytes()); }
    assertFalse(Updater.valid(app, f)); assertFalse(Updater.valid(app, new java.io.File("fehlt")));
  }

  @Test public void fenster() { assertNotNull(Robolectric.buildActivity(MainActivity.class).setup().get()); }
}
