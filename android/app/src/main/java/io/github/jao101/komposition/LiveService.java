package io.github.jao101.komposition;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.drawable.IconCompat;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Laufende Fahrt als feste Mitteilung: Countdown und Balken rechnet das Handy selbst (alle 10 s), Verspätung und Gleis kommen jede Minute vom Server.
 * Startet 30 Min. vor der Abfahrt und endet 2 Min. nach der Ankunft. Weggewischt bleibt sie für diese Fahrt weg, wichtige Meldungen kommen weiter.
 */
public class LiveService extends Service {
  private static final String API = "https://yxqvgmqafgfdzpvdlvhe.supabase.co/functions/v1/live-push", LIVE = "fahrt", ALERT = "meldung", HIDE = "hide";
  private static final int ID = 1, NIGHT = 0xFF2B3C60;
  private static LiveService now; // läuft gerade (nur Hauptthread)

  private final Handler main = new Handler(Looper.getMainLooper());
  private final ExecutorService net = Executors.newSingleThreadExecutor();
  private List<Ride> rides;
  private String loaded = "";
  private long polled, started;
  private boolean busy;
  private PowerManager.WakeLock wake;

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("live", MODE_PRIVATE); }

  /** Neue Liste von der Web-App. */
  static void save(Context c, String list) { prefs(c).edit().putString("list", list).apply(); kick(c); }

  /** Starten, wenn eine Fahrt läuft oder bald beginnt; sonst Wecker stellen. */
  static void kick(Context c) {
    long now = System.currentTimeMillis();
    Ride r = Ride.current(Ride.list(prefs(c).getString("list", "[]")), now);
    boolean soon = r != null && r.departure() - now <= Ride.EARLY;
    if (r != null && !soon) alarm(c, r.departure() - Ride.EARLY);
    if (LiveService.now != null) { LiveService.now.load(); LiveService.now.again(); return; } // läuft schon: nicht neu starten, sonst käme eine weggewischte Mitteilung wieder
    if (!soon) return;
    try { ContextCompat.startForegroundService(c, new Intent(c, LiveService.class)); } catch (RuntimeException e) { Log.w("Komposition", "Start nicht erlaubt", e); } // aus dem Hintergrund manchmal verboten: beim nächsten Öffnen
  }

  private static void alarm(Context c, long at) {
    AlarmManager m = c.getSystemService(AlarmManager.class);
    PendingIntent p = PendingIntent.getBroadcast(c, 0, new Intent(c, WakeReceiver.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    if (Build.VERSION.SDK_INT < 31 || m.canScheduleExactAlarms()) m.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p); else m.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
  }

  @Override public void onCreate() {
    LiveService.now = this; started = System.currentTimeMillis();
    NotificationManager m = getSystemService(NotificationManager.class);
    NotificationChannel live = new NotificationChannel(LIVE, "Laufende Fahrt", NotificationManager.IMPORTANCE_DEFAULT);
    live.setDescription("Countdown und nächster Halt während der Fahrt, ohne Ton"); live.setSound(null, null); live.enableVibration(false); live.setShowBadge(false); live.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
    NotificationChannel alert = new NotificationChannel(ALERT, "Wichtige Meldungen zur Fahrt", NotificationManager.IMPORTANCE_HIGH);
    alert.setDescription("Verspätung, Gleisänderung, Ausfall, Anschluss, gleich aussteigen"); alert.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
    m.createNotificationChannel(live); m.createNotificationChannel(alert);
    wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "komposition:fahrt"); wake.setReferenceCounted(false);
    ContextCompat.registerReceiver(this, wach, new IntentFilter(Intent.ACTION_SCREEN_ON), ContextCompat.RECEIVER_NOT_EXPORTED);
  }

  @Override public int onStartCommand(Intent i, int flags, int startId) {
    load();
    if (i != null && HIDE.equals(i.getAction())) { prefs(this).edit().putLong("hidden", i.getLongExtra("id", 0)).apply(); return START_STICKY; }
    Ride r = Ride.current(rides, System.currentTimeMillis());
    Notification n = r != null ? build(r, System.currentTimeMillis()) : new NotificationCompat.Builder(this, LIVE).setSmallIcon(R.drawable.ic_stat).setContentTitle("Komposition").build();
    drawn = ""; ServiceCompat.startForeground(this, ID, n, Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0);
    again();
    return START_STICKY;
  }

  private void again() { main.removeCallbacks(tick); tick.run(); }

  /** Liste neu lesen, bekannte Echtzeit gleicher Fahrten behalten. */
  private void load() {
    String s = prefs(this).getString("list", "[]");
    if (rides != null && s.equals(loaded)) return;
    List<Ride> old = rides; rides = Ride.list(s); loaded = s; polled = 0;
    if (old != null) for (Ride r : rides) for (Ride o : old) if (o.id == r.id && o.live != null) { r.live = o.live; r.apply(o.live); }
  }

  private final Runnable tick = new Runnable() {
    @Override public void run() {
      long now = System.currentTimeMillis();
      Ride r = Ride.current(rides, now);
      if (r == null || r.departure() - now > Ride.EARLY) { if (r != null) alarm(LiveService.this, r.departure() - Ride.EARLY); ServiceCompat.stopForeground(LiveService.this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf(); return; }
      wake.acquire(5 * Ride.MIN);
      if (prefs(LiveService.this).getLong("hidden", 0) != r.id) draw(r, now);
      if (r.nearEnd(now) && prefs(LiveService.this).getLong("near", 0) != r.id) {
        prefs(LiveService.this).edit().putLong("near", r.id).apply(); Ride.Look k = r.look(now);
        alert("near", "Gleich aussteigen: " + r.stops.get(r.stops.size() - 1).name, k.text.replace("Nächster Halt, ", ""), "#/live/" + r.id + "/conn");
      }
      boolean on = screen();
      if (!busy && now - polled >= r.ask(now, on)) poll(r);
      main.postDelayed(this, Ride.tick(on));
    }
  };

  private boolean screen() { return getSystemService(PowerManager.class).isInteractive(); }
  /** Bildschirm geht an: gleich den neusten Stand zeigen */
  private final BroadcastReceiver wach = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { again(); } };

  /** Mitteilung nur ersetzen, wenn sich etwas Sichtbares geändert hat (Balken in Schritten von 0,5 %) */
  private String drawn = "";
  private void draw(Ride r, long now) {
    Ride.Look k = r.look(now); String s = r.id + "|" + r.line + "|" + k.title + "|" + k.text + "|" + k.chip + "|" + k.tileSmall + "|" + k.tileBig + "|" + k.progress / 5 + "|" + k.points + "|" + k.cancelled + k.arrived;
    if (s.equals(drawn) || !may()) return;
    show(ID, null, build(r, now)); drawn = s;
  }

  private boolean may() { return NotificationManagerCompat.from(this).areNotificationsEnabled(); }
  private void show(int id, String tag, Notification n) { if (may()) getSystemService(NotificationManager.class).notify(tag, id, n); }

  /** Stand vom Server. Ohne Erlaubnis für Mitteilungen nicht fragen: Dann bleibt Web Push zuständig. */
  private void poll(Ride r) {
    polled = System.currentTimeMillis();
    if (r.key == null || r.key.isEmpty() || !may()) return;
    busy = true; final long id = r.id; final String key = r.key;
    net.execute(() -> {
      JSONObject o = null;
      try {
        HttpURLConnection c = (HttpURLConnection) new URL(API + "?app=" + id + "." + key).openConnection();
        c.setConnectTimeout(8000); c.setReadTimeout(8000);
        try { if (c.getResponseCode() == 200) o = new JSONObject(read(c.getInputStream())); } finally { c.disconnect(); }
      } catch (Exception e) { /* Funkloch: läuft mit dem letzten Stand weiter */ }
      final JSONObject res = o;
      main.post(() -> { busy = false; if (res != null && LiveService.now == this) got(id, res); });
    });
  }

  private static String read(InputStream in) throws java.io.IOException {
    ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] x = new byte[8192]; int n;
    while ((n = in.read(x)) > 0 && b.size() < 500_000) b.write(x, 0, n);
    return b.toString("UTF-8");
  }

  /** Letzter Stand für das Widget */
  private void stand(long id, JSONObject v) {
    try { String s = new JSONObject().put("id", id).put("v", v).toString(); if (s.equals(prefs(this).getString("stand", ""))) return; prefs(this).edit().putString("stand", s).apply(); ReiseWidget.Companion.kick(this); } catch (org.json.JSONException e) { /* bleibt beim alten Stand */ }
  }

  private void got(long id, JSONObject o) {
    for (Ride r : rides) if (r.id == id) { JSONObject v = o.optJSONObject("v"); if (v != null) { r.live = v; r.apply(v); stand(id, v); } }
    JSONArray ms = o.optJSONArray("ms"); if (ms == null) return;
    long seen = Math.max(prefs(this).getLong("seen", 0), started - 2 * Ride.MIN), top = seen;
    for (int i = 0; i < ms.length(); i++) {
      JSONObject m = ms.optJSONObject(i); if (m == null || m.optLong("at") <= seen) continue;
      top = Math.max(top, m.optLong("at"));
      if (!"near".equals(m.optString("k"))) alert(m.optString("k"), m.optString("t"), m.optString("b"), m.optString("u").isEmpty() ? "#/live/" + id : m.optString("u")); // «gleich aussteigen» rechnet das Handy selbst
    }
    if (top > seen) prefs(this).edit().putLong("seen", top).apply();
  }

  private PendingIntent open(String url, int code) {
    int at = url.indexOf('#');
    Intent i = new Intent(this, MainActivity.class).setAction("open:" + url).putExtra("hash", at >= 0 ? url.substring(at) : "#/").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    return PendingIntent.getActivity(this, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }

  private void alert(String kind, String title, String text, String url) {
    show(2, kind, new NotificationCompat.Builder(this, ALERT).setSmallIcon(R.drawable.ic_stat).setColor(NIGHT).setContentTitle(title).setContentText(text).setStyle(new NotificationCompat.BigTextStyle().bigText(text))
      .setAutoCancel(true).setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setCategory(NotificationCompat.CATEGORY_STATUS).setTimeoutAfter(30 * Ride.MIN).setContentIntent(open(url, 0)).build());
  }

  private Notification build(Ride r, long now) {
    Ride.Look k = r.look(now); String live = "#/live/" + r.id;
    NotificationCompat.Builder b = new NotificationCompat.Builder(this, LIVE).setSmallIcon(R.drawable.ic_stat).setColor(NIGHT)
      .setContentTitle(k.title).setContentText(k.text).setSubText(r.line).setLargeIcon(tile(k)).setContentIntent(open(live, 0))
      .setOngoing(!k.arrived && !k.cancelled).setOnlyAlertOnce(true).setShowWhen(false).setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setCategory(NotificationCompat.CATEGORY_NAVIGATION)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE).setRequestPromotedOngoing(true).setShortCriticalText(k.chip)
      .setDeleteIntent(PendingIntent.getService(this, 0, new Intent(this, LiveService.class).setAction(HIDE).putExtra("id", r.id), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
      .addAction(0, "Anschlüsse", open(live + "/conn", 0)).addAction(0, "Halte", open(live + "/stops", 0));
    if (k.cancelled) return b.build();
    if (Build.VERSION.SDK_INT >= 36) {
      NotificationCompat.ProgressStyle p = new NotificationCompat.ProgressStyle().setStyledByProgress(true).setProgress(k.progress).setProgressTrackerIcon(IconCompat.createWithResource(this, R.drawable.ic_tracker))
        .addProgressSegment(new NotificationCompat.ProgressStyle.Segment(1000).setColor(0xFF6F8AC4));
      if (k.points.size() <= 4) for (int x : k.points) if (x > 0 && x < 1000) p.addProgressPoint(new NotificationCompat.ProgressStyle.Point(x).setColor(0xFF6F8AC4)); // Android zeigt höchstens vier
      b.setStyle(p);
    } else b.setProgress(1000, k.progress, false);
    return b.build();
  }

  private String tileKey = ""; private Bitmap tileBmp;
  private Bitmap tile(Ride.Look k) {
    String key = k.tileSmall + "|" + k.tileBig; if (key.equals(tileKey)) return tileBmp;
    Bitmap b = Bitmap.createBitmap(192, 192, Bitmap.Config.ARGB_8888); Canvas c = new Canvas(b); Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    p.setColor(k.cancelled ? 0xFFA92638 : NIGHT); c.drawRoundRect(0, 0, 192, 192, 40, 40, p);
    p.setColor(0xFFFFFFFF); p.setTextAlign(Paint.Align.CENTER);
    p.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL)); fit(p, k.tileSmall, 34); c.drawText(k.tileSmall, 96, 62, p);
    p.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)); fit(p, k.tileBig, 92); c.drawText(k.tileBig, 96, 122 - (p.ascent() + p.descent()) / 2, p);
    tileKey = key; return tileBmp = b;
  }
  private static void fit(Paint p, String s, float size) { p.setTextSize(size); float w = p.measureText(s); if (w > 164) p.setTextSize(size * 164 / w); }

  @Override public void onDestroy() { if (LiveService.now == this) LiveService.now = null; unregisterReceiver(wach); main.removeCallbacksAndMessages(null); net.shutdownNow(); if (wake.isHeld()) wake.release(); }
  @Override public IBinder onBind(Intent i) { return null; }
}
