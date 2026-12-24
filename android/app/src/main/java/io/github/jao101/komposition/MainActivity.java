package io.github.jao101.komposition;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.Toast;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Collections;
import org.json.JSONException;
import org.json.JSONObject;

/** Fenster der App: zeigt die Web-App und nimmt Nachrichten von js/native.js entgegen (nur von unserer Adresse). */
public class MainActivity extends Activity {
  private static final String ORIGIN = "https://jao101.github.io", BASE = ORIGIN + "/komposition/";
  private static final int NOTIFY = 1, PLACE = 2, FILE = 3;
  private WebView web;
  private View bar;
  private JavaScriptReplyProxy reply;
  private ValueCallback<Uri[]> picking;
  private GeolocationPermissions.Callback placing;
  private boolean asked;
  View cover; // Startbild, bis die Seite da ist
  private int barColor;

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    getWindow().setStatusBarColor(Color.TRANSPARENT); getWindow().setNavigationBarColor(Color.TRANSPARENT);
    LinearLayout root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setBackgroundColor(getColor(R.color.bg));
    bar = new View(this); web = new WebView(this); web.setBackgroundColor(getColor(R.color.bg));
    root.addView(bar, new LinearLayout.LayoutParams(-1, 0)); root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
    FrameLayout all = new FrameLayout(this); all.addView(root); setContentView(all);
    ImageView logo = new ImageView(this); logo.setImageResource(R.drawable.ic_logo); logo.setScaleType(ImageView.ScaleType.CENTER); logo.setBackgroundColor(getColor(R.color.night)); logo.setClickable(true);
    all.addView(cover = logo, new FrameLayout.LayoutParams(-1, -1)); logo.postDelayed(this::uncover, 6000); // spätestens dann, auch ohne Antwort der Seite
    ViewCompat.setOnApplyWindowInsetsListener(root, (v, in) -> {
      Insets s = in.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()), k = in.getInsets(WindowInsetsCompat.Type.ime());
      v.setPadding(s.left, 0, s.right, Math.max(s.bottom, k.bottom)); bar.getLayoutParams().height = s.top; bar.requestLayout();
      return WindowInsetsCompat.CONSUMED;
    });
    bar(getColor(R.color.bg));
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setGeolocationEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW); s.setTextZoom(Math.round(100 * getResources().getConfiguration().fontScale)); s.setUserAgentString(s.getUserAgentString() + " KompositionApp/2");
    if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
      WebViewCompat.addWebMessageListener(web, "KompApp", Collections.singleton(ORIGIN), (v, m, from, mainFrame, r) -> { if (mainFrame && m.getData() != null) { reply = r; try { message(new JSONObject(m.getData())); } catch (JSONException e) { /* unbekannt */ } } });
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) { if (ours(q.getUrl())) return false; if (q.isForMainFrame()) external(q.getUrl()); return true; }
      @Override public void onReceivedError(WebView v, WebResourceRequest q, WebResourceError e) {
        if (!q.isForMainFrame()) return;
        uncover();
        v.loadDataWithBaseURL(BASE, "<meta name=viewport content='width=device-width'><meta name=color-scheme content='light dark'><body style='font:17px system-ui;text-align:center;padding:30vh 24px'><b>Keine Verbindung</b><p>Komposition braucht beim ersten Start Internet.</p><a href='" + BASE + "' style='display:inline-block;padding:14px 26px;border-radius:26px;background:#2b3c60;color:#fff;text-decoration:none'>Nochmals versuchen</a>", "text/html", "utf-8", BASE);
      }
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
        if (!origin.startsWith(ORIGIN)) { cb.invoke(origin, false, false); return; }
        if (has(Manifest.permission.ACCESS_COARSE_LOCATION)) { cb.invoke(origin, true, true); return; }
        placing = cb; requestPermissions(new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, PLACE);
      }
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (picking != null) picking.onReceiveValue(null);
        picking = cb;
        Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"); String[] t = p.getAcceptTypes();
        if (t.length == 1 && t[0].contains("/") && !t[0].contains(",")) i.setType(t[0]); // «.csv» und Ähnliches: alle Dateien zeigen
        try { startActivityForResult(i, FILE); } catch (ActivityNotFoundException e) { picking = null; cb.onReceiveValue(null); }
        return true;
      }
    });
    if (saved == null || web.restoreState(saved) == null) web.loadUrl(target(getIntent()));
  }

  private static boolean ours(Uri u) { return "https".equals(u.getScheme()) && "jao101.github.io".equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/komposition"); }
  private boolean has(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }
  private void external(Uri u) {
    String s = u.getScheme(); if (!"https".equals(s) && !"http".equals(s) && !"mailto".equals(s) && !"tel".equals(s)) return;
    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { Toast.makeText(this, "Keine App dafür gefunden", Toast.LENGTH_SHORT).show(); }
  }

  /** Seite ist da: Startbild ausblenden. */
  void uncover() {
    if (cover == null) return;
    View c = cover; cover = null; bar(barColor);
    c.animate().alpha(0).setDuration(200).withEndAction(() -> { if (c.getParent() != null) ((ViewGroup) c.getParent()).removeView(c); });
  }

  /** Schnellzugriff «Live»: die laufende oder nächste Fahrt, sonst die Startseite. */
  static String hash(Context c, Intent i) {
    String h = i == null ? null : i.getStringExtra("hash"); if (h == null || !h.startsWith("#/")) return "";
    if (!h.equals("#/live")) return h;
    Ride r = Ride.current(Ride.list(LiveService.prefs(c).getString("list", "[]")), System.currentTimeMillis());
    if (r != null) return "#/live/" + r.id;
    Toast.makeText(c, "Gerade keine Fahrt", Toast.LENGTH_SHORT).show(); return "#/";
  }
  private String target(Intent i) {
    if (i != null && i.getData() != null && ours(i.getData())) return i.getData().toString(); // Link, z. B. Einladung
    return BASE + hash(this, i);
  }
  @Override protected void onNewIntent(Intent i) {
    super.onNewIntent(i); setIntent(i);
    if (i.getData() != null && ours(i.getData())) { web.loadUrl(target(i)); return; }
    String h = hash(this, i); if (h.isEmpty()) return;
    if (web.getUrl() != null && web.getUrl().startsWith(BASE)) web.evaluateJavascript("location.hash=" + JSONObject.quote(h), null); else web.loadUrl(BASE + h);
  }

  // ---- Nachrichten der Web-App ----
  private void message(JSONObject m) throws JSONException {
    switch (m.optString("t")) {
      case "hello": state(); web.postDelayed(this::uncover, 150); break;
      case "update": Updater.start(this); break;
      case "trips": {
        String l = m.getJSONArray("list").toString(); LiveService.save(this, l);
        if (l.length() > 2 && !asked) { asked = true; if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS)) requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTIFY); }
        break;
      }
      case "perm":
        if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS) && (!LiveService.prefs(this).getBoolean("denied", false) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTIFY);
        else startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
        break;
      case "awake": if (m.optBoolean("on")) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); break;
      case "bar": try { bar(Color.parseColor(m.optString("c"))); } catch (IllegalArgumentException e) { /* keine Farbe */ } break;
      case "share": share(m); break;
      case "save": store(m); break;
      default:
    }
  }
  private void state() { if (reply != null) reply.postMessage("{\"v\":" + Updater.code(this) + ",\"name\":\"" + Updater.name(this) + "\",\"up\":" + Updater.updated(this) + ",\"notify\":" + NotificationManagerCompat.from(this).areNotificationsEnabled() + "}"); }
  private void bar(int c) { barColor = c; bar.setBackgroundColor(c); if (cover != null) c = getColor(R.color.night); WindowCompat.getInsetsController(getWindow(), web).setAppearanceLightStatusBars(Color.luminance(c) > .5f); WindowCompat.getInsetsController(getWindow(), web).setAppearanceLightNavigationBars(cover == null && Color.luminance(getColor(R.color.bg)) > .5f); }

  private static String safe(String n) { n = n.replaceAll("[^A-Za-z0-9äöüÄÖÜ._-]", "_"); return n.isEmpty() || n.startsWith(".") ? "datei" : n; }
  private Uri cached(JSONObject m) throws java.io.IOException {
    File d = new File(getCacheDir(), "teilen"); d.mkdirs(); File f = new File(d, safe(m.optString("name")));
    try (OutputStream o = new FileOutputStream(f)) { o.write(Base64.decode(m.optString("data"), Base64.DEFAULT)); }
    return FileProvider.getUriForFile(this, "io.github.jao101.komposition.files", f);
  }
  private void share(JSONObject m) {
    String text = (m.optString("text") + " " + m.optString("url")).trim(); Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text).putExtra(Intent.EXTRA_SUBJECT, m.optString("title"));
    try { if (m.has("data")) { Uri u = cached(m); i.setType(m.optString("type", "image/png")).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); i.setClipData(android.content.ClipData.newRawUri("", u)); } startActivity(Intent.createChooser(i, null)); }
    catch (java.io.IOException | RuntimeException e) { Toast.makeText(this, "Teilen hat nicht geklappt", Toast.LENGTH_SHORT).show(); }
  }
  private void store(JSONObject m) {
    if (Build.VERSION.SDK_INT < 29) { share(m); return; }
    ContentValues v = new ContentValues(); v.put(MediaStore.Downloads.DISPLAY_NAME, safe(m.optString("name"))); v.put(MediaStore.Downloads.MIME_TYPE, m.optString("type"));
    try { Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v); try (OutputStream o = getContentResolver().openOutputStream(u)) { o.write(Base64.decode(m.optString("data"), Base64.DEFAULT)); } Toast.makeText(this, "In «Downloads» gespeichert", Toast.LENGTH_SHORT).show(); }
    catch (java.io.IOException | RuntimeException e) { Toast.makeText(this, "Speichern hat nicht geklappt", Toast.LENGTH_SHORT).show(); }
  }

  @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) {
    if (code == PLACE && placing != null) { boolean ok = has(Manifest.permission.ACCESS_COARSE_LOCATION); placing.invoke(ORIGIN, ok, ok); placing = null; }
    if (code == NOTIFY) { boolean ok = r.length > 0 && r[0] == PackageManager.PERMISSION_GRANTED; LiveService.prefs(this).edit().putBoolean("denied", !ok).apply(); state(); LiveService.kick(this); }
  }
  @Override protected void onActivityResult(int code, int res, Intent d) { if (code == FILE && picking != null) { picking.onReceiveValue(res == RESULT_OK && d != null && d.getData() != null ? new Uri[] { d.getData() } : null); picking = null; } }
  @SuppressWarnings("deprecation") @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
  @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); web.saveState(b); }
  @Override protected void onResume() { super.onResume(); web.onResume(); state(); Updater.resume(this); LiveService.kick(this); }
  @Override protected void onPause() { web.onPause(); super.onPause(); }
  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
