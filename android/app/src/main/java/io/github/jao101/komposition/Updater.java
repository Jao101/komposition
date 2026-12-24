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
    busy = true; say(a, "Neue Version wird geladen …"); Context c = a.getApplicationContext();
    new Thread(() -> {
      File f = new File(c.getCacheDir(), "neu.apk");
      try { load(f); if (!valid(c, f)) throw new IOException("keine neuere Version"); install(c, f); }
      catch (IOException | RuntimeException e) { say(c, "Aktualisieren hat nicht geklappt. Später nochmals versuchen."); }
      finally { f.delete(); busy = false; }
    }).start();
  }
  /** Zurück aus den Einstellungen: weitermachen, wenn es jetzt erlaubt ist. */
  static void resume(Activity a) { if (waiting) { waiting = false; if (a.getPackageManager().canRequestPackageInstalls()) start(a); } }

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

  private static void install(Context c, File f) throws IOException {
    PackageInstaller pi = c.getPackageManager().getPackageInstaller();
    PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    sp.setAppPackageName(c.getPackageName());
    if (Build.VERSION.SDK_INT >= 31) sp.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED); // wo Android es erlaubt, ohne Rückfrage
    int id = pi.createSession(sp);
    try (PackageInstaller.Session s = pi.openSession(id)) {
      try (InputStream in = new FileInputStream(f); OutputStream o = s.openWrite("app", 0, f.length())) { copy(in, o); s.fsync(o); }
      PendingIntent p = PendingIntent.getBroadcast(c, id, new Intent(c, Result.class), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)); // Android ergänzt das Ergebnis
      s.commit(p.getIntentSender());
    } catch (IOException | RuntimeException e) { pi.abandonSession(id); throw e; }
  }

  private static void say(Context c, String t) { new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(c, t, Toast.LENGTH_LONG).show()); }

  /** Antwort von Android: nachfragen lassen oder Fehler zeigen. Nach Erfolg ist die App schon ersetzt. */
  public static class Result extends BroadcastReceiver {
    @SuppressWarnings("deprecation") @Override public void onReceive(Context c, Intent i) {
      int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
      if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) { Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT); if (ask != null) c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
      else if (s != PackageInstaller.STATUS_SUCCESS && s != PackageInstaller.STATUS_FAILURE_ABORTED) say(c, "Aktualisieren hat nicht geklappt (" + s + ")");
    }
  }
}
