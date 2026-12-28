package io.github.deepshawn.pelican;

import static io.github.deepshawn.pelican.Course.*;
import static java.lang.Math.*;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import java.io.*;
import java.nio.*;
import org.json.*;

final class Game {
  static final int HOME = 0,
      GARAGE = 1,
      TRACKS = 2,
      PLAY = 3,
      PAUSE = 4,
      RESULTS = 5,
      SETTINGS = 6,
      ALBUM = 7;
  static final String[] MODES = {"休闲骑行", "竞速", "计时赛", "速降"};
  static final String[] TIMES = {"随路线", "清晨", "正午", "黄昏", "月夜"};
  final SharedPreferences prefs;
  final AssetManager files;
  final JSONObject[] tracks;
  final Ride.Spec[] bikes = new Ride.Spec[7];
  final String[] species = new String[6], paints = new String[8];
  final float[][] color = new float[8][6];
  final File album;
  volatile int page = HOME;
  volatile int vehicle, paint, bird, selected, view, clock;
  int mode, level, chooser;
  boolean tube, hints, record, controls;
  volatile boolean audio;
  volatile boolean ready;
  volatile String error;
  volatile Course course;
  volatile Ride ride;
  boolean brake, boost, hold;
  float steer, age, playTime, touchAge;
  volatile float spin;
  int photo;
  String lastKey;
  int savedTime;

  Game(Context ctx) {
    files = ctx.getAssets();
    prefs = ctx.getSharedPreferences("tour", 0);
    album = new File(ctx.getFilesDir(), "cards");
    album.mkdirs();
    vehicle = prefs.getInt("bike", 0);
    paint = prefs.getInt("paint", 2);
    bird = prefs.getInt("bird", 0);
    selected = prefs.getInt("route", 0);
    mode = prefs.getInt("mode", 0);
    level = prefs.getInt("level", 1);
    tube = prefs.getBoolean("tube", false);
    audio = prefs.getBoolean("sound", true);
    hints = prefs.getBoolean("hints", true);
    clock = prefs.getInt("clock", 0);
    view = prefs.getInt("view", 0);
    controls = prefs.getBoolean("manual", false);
    try {
      JSONObject db = new JSONObject(text("catalog.json"));
      JSONArray list = db.getJSONArray("routes");
      tracks = new JSONObject[list.length()];
      for (int i = 0; i < tracks.length; i++) tracks[i] = list.getJSONObject(i);
      for (int i = 0; i < 7; i++)
        bikes[i] = new Ride.Spec(db.getJSONArray("vehicles").getJSONObject(i));
      for (int i = 0; i < 6; i++) species[i] = db.getJSONArray("species").getString(i);
      for (int i = 0; i < 8; i++) {
        JSONObject p = db.getJSONArray("paints").getJSONObject(i);
        paints[i] = p.getString("name");
        for (int k = 0; k < 6; k++)
          color[i][k] = (float) p.getJSONArray(k < 3 ? "a" : "b").getDouble(k % 3);
      }
    } catch (JSONException e) {
      throw new IllegalStateException(e);
    }
    chooser = selected;
    loadRoute();
  }

  byte[] bytes(String name) {
    try (InputStream in = files.open(name, AssetManager.ACCESS_STREAMING)) {
      byte[] bytes = new byte[in.available()];
      new DataInputStream(in).readFully(bytes);
      return bytes;
    } catch (IOException ex) {
      throw new IllegalStateException(ex);
    }
  }

  ByteBuffer asset(String name) {
    return ByteBuffer.wrap(bytes(name)).order(ByteOrder.LITTLE_ENDIAN);
  }

  String text(String name) {
    return new String(bytes(name), java.nio.charset.StandardCharsets.UTF_8);
  }

  JSONObject track() {
    return tracks[selected];
  }

  int timeOfDay() {
    if (clock != 0) return clock;
    switch (track().optString("tod")) {
      case "dawn":
        return 1;
      case "dusk":
        return 3;
      case "night":
        return 4;
      default:
        return 2;
    }
  }

  void loadRoute() {
    JSONObject t = track();
    boolean sea = tube && t.optBoolean("tunnel");
    String fn = t.optString("id") + (sea ? "-tube" : "") + ".trk";
    if (!fn.equals(lastKey)) {
      course =
          new Course(
              asset(fn),
              t.optString("biome"),
              selected,
              "rain".equals(t.optString("weather")),
              sea);
      lastKey = fn;
      ready = false;
    }
    save();
  }

  void save() {
    prefs
        .edit()
        .putInt("bike", vehicle)
        .putInt("bird", bird)
        .putInt("paint", paint)
        .putInt("route", selected)
        .putInt("mode", mode)
        .putInt("clock", clock)
        .putInt("view", view)
        .putInt("level", level)
        .putBoolean("tube", tube)
        .putBoolean("sound", audio)
        .putBoolean("hints", hints)
        .putBoolean("manual", controls)
        .apply();
  }

  void changeMode(int m) {
    mode = m;
    if (m == 3 && selected != 2 && selected != 3) {
      selected = 2;
      loadRoute();
    }
    save();
  }

  void select(int direction) {
    do {
      chooser = (chooser + direction + tracks.length) % tracks.length;
    } while (mode == 3 && chooser != 2 && chooser != 3);
  }

  void release() {
    boost = hold = brake = gas = false;
    steer = 0;
  }

  boolean gas;

  void go(int p) {
    release();
    spin = 0;
    page = p;
    if (p == TRACKS) {
      chooser = selected;
      pendingTube = tube;
    }
    if (p == HOME) {
      ride = null;
      save();
    }
    if (p == PLAY) touchAge = 0;
  }

  boolean pendingTube;

  void start() {
    loadRoute();
    ride = new Ride(course, bikes[vehicle], mode, level);
    savedTime = prefs.getInt(scoreKey(), 0);
    playTime = 0;
    record = false;
    photo = 0;
    go(PLAY);
  }

  String scoreKey() {
    return "time." + lastKey + "." + mode + "." + vehicle + (mode == 1 ? "." + level : "");
  }

  void back() {
    if (page == PLAY) go(PAUSE);
    else if (page == PAUSE) go(PLAY);
    else go(HOME);
  }

  boolean racing() {
    return page == PLAY || page == PAUSE || page == RESULTS;
  }

  void update(float elapsed) {
    age += elapsed;
    if (page != PLAY || !ready) return;
    Ride r = ride;
    touchAge += elapsed;
    int n = max(1, (int) ceil(elapsed * 120));
    for (int k = 0; k < n; k++)
      r.step(elapsed / n, steer, brake, boost, hold, gas || !controls || boost);
    playTime += elapsed;
    if (r.finished) {
      int ms = (int) (r.time * 1000);
      if (mode != 0 && (savedTime == 0 || ms < savedTime)) {
        savedTime = ms;
        record = true;
        prefs.edit().putInt(scoreKey(), ms).apply();
      }
      go(RESULTS);
    }
  }
}
