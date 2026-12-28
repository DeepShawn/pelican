package io.github.deepshawn.pelican;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.util.*;
import android.view.*;
import android.webkit.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

/** Installable offline host for the shared 3D engine. Only packaged content may use the bridge. */
public final class RideActivity extends Activity {
  static final String TAG = "Pelican", BASE = "https://appassets.androidplatform.net/game/";
  private static final int EXPORT = 20, CLASSIC = 21;
  private static final String POLICY =
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"
          + " blob:; font-src data:; media-src blob: data:; worker-src blob:; connect-src"
          + " https://0.peerjs.com wss://0.peerjs.com; object-src 'none'; base-uri 'none';"
          + " frame-src 'none'; form-action 'none'";
  private WebView game;
  private AndroidHost host;
  private boolean full = true, paused;
  private final ExecutorService io = Executors.newSingleThreadExecutor();
  private byte[] pending;

  private void immersive() {
    getWindow()
        .getDecorView()
        .setSystemUiVisibility(
            full
                ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                : View.SYSTEM_UI_FLAG_VISIBLE);
  }

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    immersive();
    try {
      startGame();
    } catch (RuntimeException ex) {
      Log.e(TAG, "Game host unavailable", ex);
      graphicsError();
    }
  }

  private void startGame() {
    WebView view = new WebView(this);
    game = view;
    view.setBackgroundColor(0xff10242c);
    view.setOverScrollMode(View.OVER_SCROLL_NEVER);
    view.setVerticalScrollBarEnabled(false);
    view.setHorizontalScrollBarEnabled(false);
    view.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
    view.setOnApplyWindowInsetsListener(
        (v, insets) -> {
          if (Build.VERSION.SDK_INT >= 28) {
            DisplayCutout c = insets.getDisplayCutout();
            if (c == null) v.setPadding(0, 0, 0, 0);
            else
              v.setPadding(
                  c.getSafeInsetLeft(),
                  c.getSafeInsetTop(),
                  c.getSafeInsetRight(),
                  c.getSafeInsetBottom());
          }
          return insets;
        });
    WebSettings settings = view.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(false);
    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    settings.setGeolocationEnabled(false);
    settings.setSupportZoom(false);
    settings.setTextZoom(100);
    settings.setMediaPlaybackRequiresUserGesture(false);
    settings.setUseWideViewPort(true);
    settings.setSupportMultipleWindows(false);
    settings.setJavaScriptCanOpenWindowsAutomatically(false);
    settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
    view.setWebChromeClient(
        new WebChromeClient() {
          @Override
          public boolean onConsoleMessage(ConsoleMessage msg) {
            if (msg.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
              String s = msg.message();
              if (s.contains("Uncaught SyntaxError")
                  || s.contains("Uncaught TypeError")
                      && s.contains("is not a function")
                      && host != null
                      && !host.started) graphicsError();
              Log.e(
                  TAG,
                  "Engine error at "
                      + msg.lineNumber()
                      + " "
                      + s.substring(0, Math.min(196, s.length())));
            }
            return true;
          }
        });
    view.setWebViewClient(
        new WebViewClient() {
          @Override
          public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            return !BASE.equals(req.getUrl().toString());
          }

          @Override
          public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri uri = req.getUrl();
            if (req.isForMainFrame()
                && BASE.equals(uri.toString())
                && "GET".equals(req.getMethod())) {
              try {
                Map<String, String> headers = new HashMap<>();
                headers.put("Content-Security-Policy", POLICY);
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Referrer-Policy", "no-referrer");
                return new WebResourceResponse(
                    "text/html", "UTF-8", 200, "OK", headers, getAssets().open("index.html"));
              } catch (IOException ex) {
                Log.e(TAG, "Missing bundled game", ex);
              }
            }
            // Only PeerJS signaling is fetched. Frames, scripts and pages never come from the
            // network.
            if (!req.isForMainFrame()
                && "https".equals(uri.getScheme())
                && "0.peerjs.com".equals(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443)) return null;
            return new WebResourceResponse(
                "text/plain",
                "UTF-8",
                403,
                "Blocked",
                Collections.emptyMap(),
                new ByteArrayInputStream(new byte[0]));
          }

          @Override
          public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
            if (game == v) {
              dispose();
              if (warned || isFinishing() || isDestroyed()) return true;
              warned = true;
              new AlertDialog.Builder(RideActivity.this)
                  .setTitle("游戏画面已中断")
                  .setMessage(
                      (detail.didCrash()
                              ? "系统 WebView 渲染异常，建议更新 Android System WebView。"
                              : "系统已回收渲染进程。")
                          + "已保存的路线和记录会保留。重试会沿用当前画质。")
                  .setPositiveButton("重试", (d, w) -> recreate())
                  .setNeutralButton(
                      "自动画质",
                      (d, w) -> {
                        AndroidHost.resetQuality(RideActivity.this);
                        recreate();
                      })
                  .setNegativeButton("经典骑行", (d, w) -> classic())
                  .setOnCancelListener(d -> finish())
                  .show();
            }
            return true;
          }
        });
    host = new AndroidHost(this);
    view.addJavascriptInterface(host, "PelicanAndroid");
    setContentView(view);
    view.requestFocus();
    view.loadUrl(BASE);
    Log.i(
        TAG,
        "Local game loaded with system WebView " + WebView.getCurrentWebViewPackage().versionName);
  }

  void run(String js) {
    runOnUiThread(
        () -> {
          if (game != null && !isFinishing()) game.evaluateJavascript(js, null);
        });
  }

  void toggleBars() {
    full = !full;
    if (!full) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
    immersive();
  }

  void classic() {
    dispose();
    startActivityForResult(new Intent(this, ClassicActivity.class), CLASSIC);
  }

  private boolean warned;

  void graphicsError() {
    runOnUiThread(
        () -> {
          if (warned || isFinishing()) return;
          warned = true;
          new AlertDialog.Builder(this)
              .setTitle("无法启动 3D 画面")
              .setMessage("请更新 Android System WebView 并确认设备支持 WebGL 2 和硬件加速。也可先进入原生单机版。")
              .setNeutralButton("经典骑行", (d, w) -> classic())
              .setPositiveButton("重试", (d, w) -> recreate())
              .setNegativeButton("退出", (d, w) -> finish())
              .setCancelable(false)
              .show();
        });
  }

  @Override
  public void onBackPressed() {
    if (game == null) {
      finish();
      return;
    }
    game.evaluateJavascript(
        "!!(window.pelicanBack && window.pelicanBack())",
        handled -> {
          if (!"true".equals(handled)) moveTaskToBack(true);
        });
  }

  @Override
  public void onWindowFocusChanged(boolean focus) {
    super.onWindowFocusChanged(focus);
    if (focus) immersive();
  }

  @Override
  protected void onPause() {
    paused = true;
    if (game != null) {
      run("window.pelicanPause && window.pelicanPause()");
      game.onPause();
    }
    super.onPause();
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (game != null && paused) game.onResume();
    paused = false;
  }

  private void dispose() {
    if (host != null) {
      host.close();
      host = null;
    }
    if (game != null) {
      WebView old = game;
      game = null;
      if (old.getParent() instanceof ViewGroup) ((ViewGroup) old.getParent()).removeView(old);
      old.removeJavascriptInterface("PelicanAndroid");
      old.destroy();
    }
  }

  @Override
  protected void onDestroy() {
    dispose();
    io.shutdown();
    super.onDestroy();
  }

  // The system picker owns the output URI. No access to the user's photo library is required.
  void export(String name, byte[] jpeg) {
    if (pending != null || jpeg == null) {
      photoDone(false);
      return;
    }
    pending = jpeg;
    Intent i =
        new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .setType("image/jpeg")
            .addCategory(Intent.CATEGORY_OPENABLE)
            .putExtra(Intent.EXTRA_TITLE, name.replaceAll("[\\\\/\\p{Cntrl}]", "_"));
    try {
      startActivityForResult(i, EXPORT);
    } catch (ActivityNotFoundException e) {
      pending = null;
      photoDone(false);
    }
  }

  private void photoDone(boolean ok) {
    run("window.pelicanPhoto && window.pelicanPhoto(" + ok + ")");
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    super.onActivityResult(request, result, data);
    if (request == CLASSIC) {
      recreate();
      return;
    }
    if (request != EXPORT) return;
    final byte[] bytes = pending;
    pending = null;
    final Uri target = data == null ? null : data.getData();
    if (result != RESULT_OK
        || bytes == null
        || target == null
        || !"content".equals(target.getScheme())) {
      photoDone(false);
      return;
    }
    io.execute(
        () -> {
          try (OutputStream out = getContentResolver().openOutputStream(target, "wt")) {
            if (out == null) throw new IOException();
            out.write(bytes);
          } catch (Exception ex) {
            photoDone(false);
            return;
          }
          photoDone(true);
        });
  }
}
