package io.github.deepshawn.pelican;

import android.content.*;
import android.util.*;
import android.webkit.JavascriptInterface;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;
import org.json.*;

// Methods are called on WebView's private bridge thread. Only names from the
// game save format are accepted; neither file paths nor JS come from peers.
final class AndroidHost {
  private final RideActivity app;
  private final Relay relay;
  private final String previous;
  volatile boolean started;
  private static final Pattern SAVE =
      Pattern.compile("me|last|options|settings|relay|routes|cards|ghosts|g:[a-zA-Z0-9-]{2,90}");

  AndroidHost(RideActivity app) {
    this.app = app;
    String data;
    try {
      data = Legacy.migrate(app.getSharedPreferences("tour", 0).getAll());
    } catch (Exception e) {
      data = "{}";
    }
    previous = data;
    relay =
        new Relay(
            (id, event, value) ->
                app.run(
                    "window.pelicanRelay && window.pelicanRelay("
                        + id
                        + ","
                        + JSONObject.quote(event)
                        + ","
                        + JSONObject.quote(value)
                        + ")"));
  }

  @JavascriptInterface
  public String previous() {
    return previous;
  }

  @JavascriptInterface
  public void classic() {
    app.runOnUiThread(app::classic);
  }

  @JavascriptInterface
  public void archive() {
    app.runOnUiThread(() -> Archive.show(app));
  }

  static AtomicFile storage(Context context, String key) {
    return new AtomicFile(new File(context.getFilesDir(), "ride-" + key));
  }

  static void resetQuality(Context app) {
    try {
      JSONObject value =
          new JSONObject(new String(storage(app, "settings").readFully(), StandardCharsets.UTF_8));
      write(storage(app, "settings"), value.put("quality", "auto").toString());
    } catch (Exception ignored) {
    }
  }

  private static boolean write(AtomicFile f, String data) {
    FileOutputStream s = null;
    try {
      s = f.startWrite();
      s.write(data.getBytes(StandardCharsets.UTF_8));
      f.finishWrite(s);
      return true;
    } catch (IOException ex) {
      if (s != null) f.failWrite(s);
      return false;
    }
  }

  @JavascriptInterface
  public String read(String key) {
    if (key == null || !SAVE.matcher(key).matches()) return null;
    try {
      return new String(storage(app, key).readFully(), StandardCharsets.UTF_8);
    } catch (IOException ex) {
      return null;
    }
  }

  @JavascriptInterface
  public boolean save(String key, String value) {
    return key != null
        && value != null
        && value.length() <= 32 * 1024 * 1024
        && SAVE.matcher(key).matches()
        && write(storage(app, key), value);
  }

  @JavascriptInterface
  public void remove(String key) {
    if (key != null && key.startsWith("g:") && SAVE.matcher(key).matches())
      storage(app, key).delete();
  }

  @JavascriptInterface
  public boolean openRelay(int id, String address, String room, boolean create) {
    return relay.open(id, address, room, create);
  }

  @JavascriptInterface
  public void transmit(int id, String value) {
    relay.send(id, value);
  }

  @JavascriptInterface
  public void stopRelay(int id) {
    relay.stop(id);
  }

  void close() {
    relay.shutdown();
  }

  @JavascriptInterface
  public void ready(String preset) {
    started = true;
    Log.i(RideActivity.TAG, "3D menu ready, quality " + preset);
  }

  @JavascriptInterface
  public void graphicsError() {
    app.graphicsError();
  }

  @JavascriptInterface
  public void fullscreen() {
    app.runOnUiThread(app::toggleBars);
  }

  @JavascriptInterface
  public void copy(String text) {
    if (text == null || text.length() > 100000) return;
    app.runOnUiThread(
        () ->
            app.getSystemService(ClipboardManager.class)
                .setPrimaryClip(ClipData.newPlainText("环鹕赛", text)));
  }

  @JavascriptInterface
  public void exportPhoto(String name, String data) {
    try {
      if (data.length() > 24 * 1024 * 1024 || name == null || name.length() > 200)
        throw new IllegalArgumentException();
      byte[] b = Base64.decode(data, Base64.DEFAULT);
      if (b.length < 4 || b[0] != (byte) 255 || b[1] != (byte) 216)
        throw new IllegalArgumentException();
      app.runOnUiThread(() -> app.export(name, b));
    } catch (RuntimeException e) {
      app.run("window.pelicanPhoto(false)");
    }
  }
}
