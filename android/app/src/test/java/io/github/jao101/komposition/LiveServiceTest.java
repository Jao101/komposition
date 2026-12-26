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
// Ohne die eigene Application: Die räumt beim Start im Hintergrund alte Update-Dateien weg und löschte manchmal die Attrappe der Tests.
@Config(sdk = {28, 34, 36}, application = android.app.Application.class)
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

  /** Akku: gleicher Inhalt wird nicht nochmals gezeigt, beim Einschalten des Bildschirms gleich der neuste Stand */
  @Test public void nurWennNeu() {
    long now = System.currentTimeMillis(); if (android.os.Build.VERSION.SDK_INT >= 33) shadowOf(app).grantPermissions("android.permission.POST_NOTIFICATIONS");
    android.os.PowerManager pm = app.getSystemService(android.os.PowerManager.class); shadowOf(pm).turnScreenOn(false);
    LiveService.save(app, trip(12, now + 20 * Ride.MIN, now + 50 * Ride.MIN));
    ServiceController<LiveService> c = Robolectric.buildService(LiveService.class, new Intent(app, LiveService.class)).create().startCommand(0, 1); Notification a = live(); assertNotNull(a);
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(65)); assertSame("unverändert neu gezeichnet", a, live());
    LiveService.save(app, trip(12, now + 25 * Ride.MIN, now + 55 * Ride.MIN)); app.sendBroadcast(new Intent(Intent.ACTION_SCREEN_ON)); shadowOf(Looper.getMainLooper()).idle();
    String t = live().extras.getString(Notification.EXTRA_TITLE); assertTrue(t, t.matches("Abfahrt in 2[45] Min\\.")); c.destroy();
  }

  @Test public void vorbeiUndSpaeter() {
    long now = System.currentTimeMillis();
    LiveService.save(app, trip(8, now - 60 * Ride.MIN, now - 10 * Ride.MIN)); assertNull(shadowOf(app).getNextStartedService());
    LiveService.save(app, trip(9, now + 120 * Ride.MIN, now + 150 * Ride.MIN)); assertNull(shadowOf(app).getNextStartedService());
    assertEquals(now + 90 * Ride.MIN, shadowOf(app.getSystemService(AlarmManager.class)).getNextScheduledAlarm().triggerAtTime, 5);
    ServiceController<LiveService> c = Robolectric.buildService(LiveService.class, new Intent(app, LiveService.class)).create().startCommand(0, 1);
    assertTrue(shadowOf(c.get()).isStoppedBySelf()); c.destroy();
  }

  /** Android bricht wegen der Sicherheitsprüfung ab: Sobald die App wieder vorne ist, geht es von selbst weiter, aber nur einmal */
  @Test public void updateNachSicherheitspruefung() throws Exception {
    android.app.Activity a = Robolectric.buildActivity(android.app.Activity.class).get(); java.io.File f = new java.io.File(app.getCacheDir(), "neu.apk"); android.content.pm.PackageInstaller pi = app.getPackageManager().getPackageInstaller();
    try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write(new byte[100]); }
    Updater.reset(); Updater.pause(); int n = pi.getMySessions().size();
    new Updater.Result().onReceive(app, new Intent().putExtra("android.content.pm.extra.STATUS", 3).putExtra("android.content.pm.extra.STATUS_MESSAGE", "INSTALL_FAILED_VERIFICATION_FAILURE")); Thread.sleep(300);
    assertEquals("wartet, bis die Prüfung weg ist", n, pi.getMySessions().size());
    Updater.resume(a); for (int i = 0; i < 50 && pi.getMySessions().size() == n; i++) Thread.sleep(50); assertEquals(n + 1, pi.getMySessions().size());
    // Das Fenster «Aktualisieren» kommt erst, wenn die App vorne ist
    Updater.pause(); new Updater.Result().onReceive(app, new Intent().putExtra("android.content.pm.extra.STATUS", -1).putExtra(Intent.EXTRA_INTENT, new Intent("frage"))); assertNull(shadowOf(app).getNextStartedActivity());
    Updater.resume(a); assertEquals("frage", shadowOf(app).getNextStartedActivity().getAction()); Updater.resume(a); assertNull(shadowOf(app).getNextStartedActivity());
    new Updater.Result().onReceive(app, new Intent().putExtra("android.content.pm.extra.STATUS", 3).putExtra("android.content.pm.extra.STATUS_MESSAGE", "INSTALL_FAILED_VERIFICATION_FAILURE")); Thread.sleep(200); assertEquals("nicht endlos", n + 1, pi.getMySessions().size()); assertFalse(f.exists());
  }
  /** Android meldet «abgelehnt», hat aber nie gefragt: weitermachen und den Ablauf merken */
  @Test public void updateNieGefragt() throws Exception {
    java.io.File f = new java.io.File(app.getCacheDir(), "neu.apk"); try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write(1); }
    android.content.pm.PackageInstaller pi = app.getPackageManager().getPackageInstaller(); Updater.reset(); Updater.resume(Robolectric.buildActivity(android.app.Activity.class).get()); int n = pi.getMySessions().size();
    new Updater.Result().onReceive(app, new Intent().putExtra("android.content.pm.extra.STATUS", 3).putExtra("android.content.pm.extra.STATUS_MESSAGE", "INSTALL_FAILED_ABORTED: User rejected permissions"));
    for (int i = 0; i < 300 && !Updater.log(app).contains("Rückfrage"); i++) Thread.sleep(50); assertEquals(Updater.log(app), n + 1, pi.getMySessions().size());
    String l = Updater.log(app); assertTrue(l, l.contains("Antwort 3 INSTALL_FAILED_ABORTED: User rejected permissions") && l.contains("Zweiter Versuch"));
  }
  /** Selbst abgelehnt: nicht nochmals fragen */
  @Test public void updateAbgelehnt() throws Exception {
    java.io.File f = new java.io.File(app.getCacheDir(), "neu.apk"); try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write(1); }
    Updater.reset(); Updater.resume(Robolectric.buildActivity(android.app.Activity.class).get()); new Updater.Result().onReceive(app, new Intent().putExtra("android.content.pm.extra.STATUS", -1).putExtra(Intent.EXTRA_INTENT, new Intent("frage"))); int n = app.getPackageManager().getPackageInstaller().getMySessions().size();
    new Updater.Result().onReceive(app, new Intent().putExtra("android.content.pm.extra.STATUS", 3).putExtra("android.content.pm.extra.STATUS_MESSAGE", "INSTALL_FAILED_ABORTED: User rejected permissions")); Thread.sleep(200);
    assertEquals(n, app.getPackageManager().getPackageInstaller().getMySessions().size()); assertFalse(f.exists());
  }

  /** Der Ablauf erscheint nur, wenn etwas nicht geklappt hat */
  @Test public void updateAblaufNurBeiFehler() {
    java.util.function.Function<String, String> f = l -> { app.getSharedPreferences("app", 0).edit().putString("update", l).commit(); return Updater.trouble(app); };
    String ab = "1 Start mit 3\n2 Antwort 3 INSTALL_FAILED_VERIFICATION_FAILURE", gut = "\n3 Antwort 0 INSTALL_SUCCEEDED";
    assertEquals("", f.apply("")); assertEquals("", f.apply(ab + gut)); assertEquals(ab, f.apply(ab)); assertEquals("zwei Anläufe", ab + "\n" + ab + gut, f.apply(ab + "\n" + ab + gut));
  }

  @Test public void updateNurEchteDatei() throws Exception {
    java.io.File f = new java.io.File(app.getCacheDir(), "x.apk"); try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write("keine App".getBytes()); }
    assertFalse(Updater.valid(app, f)); assertFalse(Updater.valid(app, new java.io.File("fehlt")));
  }
}
