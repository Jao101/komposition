package io.github.jao101.komposition;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.widget.Toast;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Neue Version laden und installieren, nur von unserer festen Adresse. Android nimmt sie nur mit demselben Signier-Schlüssel an. */
final class Updater {
  private static final String APK = "https://jao101.github.io/komposition/app/komposition.apk";
  private static final long MAX = 60_000_000;
  private static boolean busy;
  static boolean waiting; // Erlaubnis zum Installieren wird gerade geholt
  // Nur Hauptthread: Fenster von Android gehen nur auf, wenn die App vorne ist. Liegt noch die Sicherheitsprüfung darüber, wartet der nächste Schritt.
  private static boolean front, again, asked;
  private static Runnable next;
  private static File file(Context c) { return new File(c.getCacheDir(), "neu.apk"); }
  private static void whenFront(Runnable r) { if (front) r.run(); else next = r; }

  static int code(Context c) { try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode; } catch (PackageManager.NameNotFoundException e) { return 0; } }

  static String name(Context c) { try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (PackageManager.NameNotFoundException e) { return ""; } }

  /** Schon einmal aktualisiert, also nicht frisch installiert? */
  static boolean updated(Context c) { try { PackageInfo p = c.getPackageManager().getPackageInfo(c.getPackageName(), 0); return p.lastUpdateTime > p.firstInstallTime; } catch (PackageManager.NameNotFoundException e) { return false; } }

  static void start(Activity a) {
    if (busy) return;
    if (!a.getPackageManager().canRequestPackageInstalls()) {
      waiting = true; say(a, "Bitte erlauben, dass Komposition sich aktualisieren darf, dann zurück");
      a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName()))); return;
    }
    busy = true; reset(); if (done(log(a))) a.getSharedPreferences("app", Context.MODE_PRIVATE).edit().remove("update").commit(); note(a, "Start mit " + name(a)); say(a, "Neue Version wird geladen …"); Context c = a.getApplicationContext();
    new Thread(() -> {
      File f = file(c);
      try { load(f); if (!valid(c, f)) throw new IOException("keine neuere Version"); install(c, f, true); }
      catch (IOException | RuntimeException e) { f.delete(); note(c, "Fehler " + e.getMessage()); say(c, "Aktualisieren hat nicht geklappt. Später nochmals versuchen."); }
      finally { busy = false; }
    }).start();
  }
  /** Zurück aus den Einstellungen: weitermachen, wenn es jetzt erlaubt ist. */
  static void resume(Activity a) { front = true; Runnable r = next; next = null; if (r != null) r.run(); if (waiting) { waiting = false; if (a.getPackageManager().canRequestPackageInstalls()) start(a); } }

  /** Neuer Anlauf */
  static void reset() { again = false; asked = false; next = null; }
  /** Ablauf seit dem letzten geglückten Update. Bleibt auf dem Gerät. */
  static String log(Context c) { return c.getSharedPreferences("app", Context.MODE_PRIVATE).getString("update", ""); }
  private static boolean done(String l) { return l.substring(l.lastIndexOf('\n') + 1).contains(" Antwort 0 "); }
  /** Für die Einstellungen unter «Über»: leer, wenn das letzte Update in einem Anlauf ging */
  static String trouble(Context c) { String l = log(c); return l.isEmpty() || done(l) && l.indexOf(" Start mit ") == l.lastIndexOf(" Start mit ") ? "" : l; }
  private static synchronized void note(Context c, String t) {
    String s = log(c) + (log(c).isEmpty() ? "" : "\n") + new java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.GERMANY).format(new java.util.Date()) + " " + t;
    String[] z = s.split("\n"); if (z.length > 14) s = String.join("\n", java.util.Arrays.copyOfRange(z, z.length - 14, z.length));
    c.getSharedPreferences("app", Context.MODE_PRIVATE).edit().putString("update", s).commit(); // commit: Android ersetzt die App gleich danach
  }
  static void pause() { front = false; }
  /** App gestartet: Datei vom letzten Update wegräumen */
  static void clean(Context c) { File f = file(c); if (!busy && f.exists() && !valid(c, f)) f.delete(); }

  /** Die Sicherheitsprüfung (Play Protect) hat den ersten Versuch abgebrochen: mit der schon geladenen Datei einmal weitermachen, diesmal mit dem Fenster «Aktualisieren». */
  private static boolean retry(Context c, String why) {
    if (again || (asked && (why.contains("INSTALL_FAILED_ABORTED") || why.contains("rejected"))) || !file(c).exists()) return false; // schon versucht oder selbst abgelehnt; ablehnen kann nur, wer das Fenster von Android gesehen hat
    again = true;
    whenFront(() -> { busy = true; new Thread(() -> {
      note(c, "Zweiter Versuch"); try { install(c, file(c), false); } catch (IOException | RuntimeException e) { note(c, "Fehler " + e.getMessage()); say(c, "Aktualisieren hat nicht geklappt. Später nochmals versuchen."); } finally { busy = false; }
    }).start(); });
    return true;
  }

  private static void load(File f) throws IOException {
    HttpURLConnection h = (HttpURLConnection) new URL(APK + "?" + System.currentTimeMillis()).openConnection();
    h.setConnectTimeout(15_000); h.setReadTimeout(30_000); h.setInstanceFollowRedirects(false);
    try {
      if (h.getResponseCode() != 200) throw new IOException("HTTP " + h.getResponseCode());
      try (InputStream in = h.getInputStream(); OutputStream o = new FileOutputStream(f)) { if (copy(in, o) != h.getContentLengthLong() && h.getContentLengthLong() > 0) throw new IOException("unvollständig"); }
    } finally { h.disconnect(); }
  }
  private static long copy(InputStream in, OutputStream o) throws IOException {
    byte[] b = new byte[65536]; long s = 0; int n;
    while ((n = in.read(b)) > 0) { s += n; if (s > MAX) throw new IOException("zu gross"); o.write(b, 0, n); }
    return s;
  }
  /** Ist die Datei wirklich diese App und neuer? */
  static boolean valid(Context c, File f) {
    PackageInfo p = c.getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
    return p != null && c.getPackageName().equals(p.packageName) && p.versionCode > code(c);
  }

  private static void install(Context c, File f, boolean quiet) throws IOException {
    PackageInstaller pi = c.getPackageManager().getPackageInstaller();
    PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    sp.setAppPackageName(c.getPackageName());
    if (quiet && Build.VERSION.SDK_INT >= 31) sp.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED); // wo Android es erlaubt, ohne Rückfrage
    int id = pi.createSession(sp);
    try (PackageInstaller.Session s = pi.openSession(id)) {
      try (InputStream in = new FileInputStream(f); OutputStream o = s.openWrite("app", 0, f.length())) { copy(in, o); s.fsync(o); }
      PendingIntent p = PendingIntent.getBroadcast(c, id, new Intent(c, Result.class), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)); // Android ergänzt das Ergebnis
      note(c, quiet ? "Übergeben" : "Übergeben mit Rückfrage"); s.commit(p.getIntentSender());
    } catch (IOException | RuntimeException e) { pi.abandonSession(id); throw e; }
  }

  private static void say(Context c, String t) { new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(c, t, Toast.LENGTH_LONG).show()); }

  /** Antwort von Android: nachfragen lassen oder Fehler zeigen. Nach Erfolg ist die App schon ersetzt. */
  public static class Result extends BroadcastReceiver {
    @SuppressWarnings("deprecation") @Override public void onReceive(Context c, Intent i) {
      int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
      if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) { Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT); Context a = c.getApplicationContext(); note(a, "Android fragt nach" + (front ? "" : ", App nicht vorne")); if (ask != null) whenFront(() -> { asked = true; note(a, "Fenster geöffnet"); a.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }); return; }
      String why = String.valueOf(i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)); note(c, "Antwort " + s + " " + why);
      if (s == PackageInstaller.STATUS_SUCCESS) return;
      boolean stopped = s == PackageInstaller.STATUS_FAILURE_ABORTED || s == PackageInstaller.STATUS_FAILURE_BLOCKED;
      if (stopped && retry(c.getApplicationContext(), why)) return;
      file(c).delete(); if (s != PackageInstaller.STATUS_FAILURE_ABORTED || why.contains("VERIFICATION")) say(c, "Aktualisieren hat nicht geklappt (" + s + ")");
    }
  }
}
