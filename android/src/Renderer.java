package io.github.deepshawn.pelican;

import static android.opengl.GLES30.*;
import static io.github.deepshawn.pelican.Course.*;
import static java.lang.Math.*;

import android.graphics.Bitmap;
import android.opengl.GLSurfaceView;
import android.opengl.Matrix;
import android.util.Log;
import java.io.*;
import java.nio.*;
import java.util.*;
import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

final class Renderer implements GLSurfaceView.Renderer {
  final Game g;
  final Ride.Rider demo = new Ride.Rider();
  final Point ahead = new Point();
  final float[] model = new float[16],
      vp = new float[16],
      projection = new float[16],
      view = new float[16];
  final Map<String, Integer> uniforms = new HashMap<>();
  final float[][] palette = new float[6][48];
  float[] clips, pose;
  int width = 1, height = 1, sky, world, program, bones, current = -1;
  float x, y, z, fx, fy, fz, tan, aspect, shift, ocean;
  float[] horizon, zenith, sun, light;
  float wet, night;
  long last;
  Mesh bird, frame, wheels;
  Scenery scenery;
  boolean fail;
  static final float[][] HORIZON = {
    {.97f, .78f, .68f}, {.84f, .908f, .92f}, {1f, .718f, .50f}, {.18f, .26f, .42f}
  };
  static final float[][] ZENITH = {
    {.32f, .57f, .82f}, {.105f, .508f, .835f}, {.325f, .448f, .66f}, {.014f, .04f, .109f}
  };
  static final float[][] SUN = {
    {.42f, .22f, -.88f}, {.38f, .76f, .52f}, {-.45f, .18f, .87f}, {.22f, .52f, -.82f}
  };
  static final float[][] LIGHT = {
    {1, .85f, .73f}, {1, .97f, .88f}, {1, .78f, .55f}, {.25f, .32f, .5f}
  };

  Renderer(Game game) {
    g = game;
  }

  int shader(int type, String name) {
    int id = glCreateShader(type);
    glShaderSource(id, g.text(name));
    glCompileShader(id);
    int[] status = new int[1];
    glGetShaderiv(id, GL_COMPILE_STATUS, status, 0);
    if (status[0] == 0) throw new IllegalStateException(name + glGetShaderInfoLog(id));
    return id;
  }

  int link(String base) {
    int id = glCreateProgram(),
        v = shader(GL_VERTEX_SHADER, base + ".vert"),
        f = shader(GL_FRAGMENT_SHADER, base + ".frag");
    glAttachShader(id, v);
    glAttachShader(id, f);
    glLinkProgram(id);
    glDeleteShader(v);
    glDeleteShader(f);
    int[] result = new int[1];
    glGetProgramiv(id, GL_LINK_STATUS, result, 0);
    if (result[0] == 0) throw new IllegalStateException(base + glGetProgramInfoLog(id));
    return id;
  }

  void use(int p) {
    program = p;
    glUseProgram(p);
  }

  int u(String name) {
    String key = program == world ? name : "sky" + name;
    Integer loc = uniforms.get(key);
    if (loc == null) {
      loc = glGetUniformLocation(program, name);
      uniforms.put(key, loc);
    }
    return loc;
  }

  void set(String name, float a, float b, float c) {
    glUniform3f(u(name), a, b, c);
  }

  void set(String name, float[] v) {
    glUniform3fv(u(name), 1, v, 0);
  }

  void matrix() {
    glUniformMatrix4fv(u("model"), 1, false, model, 0);
  }

  void reset() {
    Matrix.setIdentityM(model, 0);
  }

  void mov(float a, float b, float c) {
    Matrix.translateM(model, 0, a, b, c);
  }

  void rot(float a, float i, float j, float k) {
    Matrix.rotateM(model, 0, a * 57.29578f, i, j, k);
  }

  void failure(Throwable ex) {
    fail = true;
    g.error = ex.getMessage() == null ? ex.toString() : ex.getMessage();
    Log.e("Pelican", "Render failure", ex);
  }

  public void onSurfaceCreated(GL10 unused, EGLConfig config) {
    try {
      uniforms.clear();
      fail = false;
      current = -1;
      scenery = null;
      frame = wheels = null;
      g.ready = false;
      sky = link("sky");
      world = link("world");
      glClearColor(.07f, .17f, .22f, 1);
      glEnable(GL_DEPTH_TEST);
      glDepthFunc(GL_LEQUAL);
      glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
      int[] tex = new int[1];
      glGenTextures(1, tex, 0);
      glBindTexture(GL_TEXTURE_2D, tex[0]);
      ByteBuffer map = Mesh.direct(512 * 512 * 2);
      map.put(g.bytes("feathers.bin")).rewind();
      glTexImage2D(GL_TEXTURE_2D, 0, GL_RG8, 512, 512, 0, GL_RG, GL_UNSIGNED_BYTE, map);
      glGenerateMipmap(GL_TEXTURE_2D);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
      ByteBuffer b = g.asset("bird.bin");
      bones = b.getInt();
      bird = Mesh.read(b, true);
      for (float[] p : palette) for (int i = 0; i < p.length; i++) p[i] = b.getFloat();
      pose = new float[bones * 16];
      Log.i("Pelican", "OpenGL " + glGetString(GL_RENDERER) + " ready, bones " + bones);
    } catch (Throwable ex) {
      failure(ex);
    }
  }

  public void onSurfaceChanged(GL10 unused, int w, int h) {
    width = w;
    height = h;
    glViewport(0, 0, w, h);
    aspect = w / (float) max(1, h);
  }

  void loadModels(int id) {
    if (frame != null) {
      frame.free();
      wheels.free();
    }
    ByteBuffer b = g.asset(g.bikes[id].key + ".bin");
    frame = Mesh.read(b, false);
    wheels = Mesh.read(b, false);
    clips = array(b, pose.length * 25);
    current = id;
  }

  public void onDrawFrame(GL10 unused) {
    if (fail) return;
    try {
      long now = System.nanoTime();
      float dt = last == 0 ? 0 : min(.1f, (now - last) * 1e-9f);
      last = now;
      Course c = g.course;
      if (scenery == null || scenery.c != c) {
        if (scenery != null) scenery.dispose();
        scenery = new Scenery(c);
        if (c != g.course) return;
        dt = 0;
        last = System.nanoTime();
      }
      if (current != g.vehicle) loadModels(g.vehicle);
      Ride r;
      int page;
      synchronized (g) {
        if (c != g.course) return;
        g.update(dt);
        r = g.ride;
        page = g.page;
      }
      boolean playing =
          r != null && (page == Game.PLAY || page == Game.PAUSE || page == Game.RESULTS);
      Ride.Rider me = playing ? r.me : demo;
      if (!playing) {
        demo.s = c.start + 43;
        demo.place(c);
      }
      camera(c, me, playing);
      glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
      int tod = g.timeOfDay() - 1;
      horizon = HORIZON[tod];
      zenith = ZENITH[tod];
      sun = SUN[tod];
      light = LIGHT[tod];
      wet = c.rain ? 1 : 0;
      night = tod == 3 ? 1 : 0;
      float tube = c.at(me.s, TUNNEL);
      ocean = tube;
      use(sky);
      common();
      set("zenith", zenith);
      set(
          "ahead",
          fx + shift * view[0] * tan * aspect,
          fy + shift * view[4] * tan * aspect,
          fz + shift * view[8] * tan * aspect);
      set("rightDir", view[0] * tan * aspect, view[4] * tan * aspect, view[8] * tan * aspect);
      set("up", view[1] * tan, view[5] * tan, view[9] * tan);
      glBindVertexArray(0);
      glDrawArrays(GL_TRIANGLES, 0, 3);
      use(world);
      common();
      set("light", light);
      set("eye", x, y, z);
      set("rider", me.pos.x, me.pos.y, me.pos.z);
      set("front", me.pos.tx, me.pos.grade, me.pos.tz);
      glUniformMatrix4fv(u("vp"), 1, false, vp, 0);
      glUniform1i(u("pass"), 0);
      glUniform1f(u("brake"), g.brake ? 1 : 0);
      reset();
      matrix();
      scenery.draw(x, z, fx, fz);
      if (tube <= 0 && c.tide == 0) scenery.sea.draw();
      if (playing) {
        pickups(c, r);
        if (r.bots)
          for (int i = 0; i < 3; i++) {
            Ride.Rider bot = r.rivals[i];
            if (abs(bot.s - me.s) < 100 && bot.s < c.finish)
              rider(bot, (g.paint + 2 + i) % 8, (g.bird + i + 1) % 6, null);
          }
      }
      rider(me, g.paint, g.bird, playing ? r : null);
      if (!g.ready) {
        int err = glGetError();
        if (err != GL_NO_ERROR) throw new IllegalStateException("GL 0x" + Integer.toHexString(err));
        g.ready = true;
        Log.i("Pelican", "Scene ready " + c.biome + " " + width + "x" + height);
      }
      if (playing && page == Game.PLAY && r.postcards > g.photo) {
        g.photo = r.postcards;
        capture(r);
      }
    } catch (Throwable ex) {
      failure(ex);
    }
  }

  void common() {
    glUniform1f(u("wet"), wet);
    glUniform1f(u("night"), night);
    glUniform1f(u("ocean"), ocean);
    glUniform1f(u("clock"), g.age);
    set("sun", sun);
    set("horizon", horizon);
  }

  void camera(Course c, Ride.Rider me, boolean playing) {
    Point p = me.pos;
    float lookX, lookY, lookZ, fov;
    float jump = me.height;
    if (playing) {
      int cam = g.view;
      float d = cam == 0 ? 5.1f : cam == 1 ? 7.8f : 2.6f;
      float a = cam == 0 ? 2.34f : cam == 1 ? 3.68f : 1.72f;
      if (c.at(me.s, TUNNEL) > .01f) {
        d = min(d, 5.2f);
        a = min(a, 2.7f);
      }
      float side = me.side;
      ahead.get(c, me.s - d, side);
      x = ahead.x;
      z = ahead.z;
      y = max(p.y + a - d * p.grade + jump * .64f, ahead.y + a + jump * .45f);
      if (me.s < c.start + d && !c.closed) {
        x = p.x - p.tx * d;
        z = p.z - p.tz * d;
      }
      ahead.get(c, me.s + 5.5f, side);
      lookX = mix(p.x + p.tx * 5.5f, ahead.x, .6f);
      lookZ = mix(p.z + p.tz * 5.5f, ahead.z, .6f);
      lookY = mix(p.y + p.grade * 5.5f, ahead.y, .65f) + .74f + jump * .32f;
      fov = (cam == 1 ? 54 : cam == 2 ? 61 : 51) + min(8, me.speed * .23f) + (g.boost ? 2 : 0);
      shift = 0;
    } else {
      float yaw = -2.16f + g.spin + .18f * (float) sin(g.age * .4);
      float d = 4.12f;
      x = p.x + d * (-p.tx * (float) cos(yaw) - p.tz * (float) sin(yaw));
      z = p.z + d * (-p.tz * (float) cos(yaw) + p.tx * (float) sin(yaw));
      y = p.y + 1.39f;
      lookX = p.x;
      lookY = p.y + .825f;
      lookZ = p.z;
      fov = 37;
      shift = -.47f;
    }
    fx = lookX - x;
    fy = lookY - y;
    fz = lookZ - z;
    float dist = (float) sqrt(fx * fx + fy * fy + fz * fz);
    fx /= dist;
    fy /= dist;
    fz /= dist;
    Matrix.setLookAtM(view, 0, x, y, z, lookX, lookY, lookZ, 0, 1, 0);
    Matrix.perspectiveM(projection, 0, fov, aspect, .09f, 795);
    projection[8] = shift;
    tan = (float) tan(toRadians(fov * .5));
    Matrix.multiplyMM(vp, 0, projection, 0, view, 0);
  }

  void pickups(Course c, Ride r) {
    for (int i = 0; i < r.taken.length; i++) {
      int j = i * 3;
      if (r.taken[i] || abs(c.fish[j] - r.me.s) > 70) continue;
      ahead.get(c, c.fish[j], c.fish[j + 1]);
      reset();
      mov(ahead.x, ahead.y + c.fish[j + 2] + .08f * (float) sin(g.age * 3 + i), ahead.z);
      rot(.4f * (float) sin(g.age * 4 + i), 0, 0, 1);
      matrix();
      scenery.fish.draw();
    }
  }

  void rider(Ride.Rider p, int paint, int species, Ride r) {
    Point a = p.pos;
    reset();
    mov(a.x, a.y + .024f, a.z);
    rot((float) atan2(-a.tx, -a.tz), 0, 1, 0);
    rot((float) atan(a.grade), 1, 0, 0);
    rot(-a.bank, 0, 0, 1);
    glUniform1i(u("pass"), 0);
    matrix();
    glEnable(GL_BLEND);
    glDepthMask(false);
    scenery.shadow.draw();
    glDepthMask(true);
    glDisable(GL_BLEND);
    float lift = p.height;
    if (lift == 0) {
      for (int i = 0; i < scenery.c.ramps.length; i += 5) {
        float[] ramp = scenery.c.ramps;
        float d = (p.s - ramp[i]) / scenery.c.step;
        if (abs(d) <= 1 && abs(p.side - ramp[i + 1]) < ramp[i + 3] / 2) lift = (d + 1) * .41f;
      }
    }
    mov(0, lift, 0);
    rot(p.yaw, 0, 1, 0);
    rot(a.bank - p.lean - (r != null ? bound(r.stun * 6, 0, 1) * 1.12f : 0), 0, 0, 1);
    matrix();
    glUniform1i(u("pass"), 1);
    glUniform3fv(u("paints"), 2, g.color[paint], 0);
    glUniform1f(u("wheel"), 0);
    frame.draw();
    glUniform1f(u("wheel"), p.wheel);
    wheels.draw();
    float pedal = g.bikes[current].motor ? 0 : p.phase * 1.90986f;
    float wing = r == null ? 0 : r.wing, flap = r == null ? 0 : g.playTime * (r.flap > 0 ? 48 : 3);
    float tuck = r != null && r.push && r.bike.motor ? .86f : 0;
    int l = pose.length;
    int i = (int) pedal % 12, k = (int) flap % 12;
    float ft = pedal - (int) pedal, ot = flap - (int) flap;
    for (int j = 0; j < l; j++) {
      float ride = mix(clips[i * l + j], clips[(i + 1) % 12 * l + j], ft);
      float fly = mix(clips[(12 + k) * l + j], clips[(12 + (k + 1) % 12) * l + j], ot);
      pose[j] = mix(mix(ride, clips[24 * l + j], tuck), fly, wing);
    }
    glUniformMatrix4fv(u("rig"), bones, false, pose, 0);
    glUniform3fv(u("plumage"), 16, palette[species], 0);
    glUniform1i(u("pass"), 2);
    bird.draw();
    if (r != null && r.bike.nitro && r.push) {
      glUniform1i(u("pass"), 0);
      mov(.154f, .417f, .67f);
      rot(1.57f, 1, 0, 0);
      matrix();
      scenery.jet.draw();
      mov(-.308f, 0, 0);
      matrix();
      scenery.jet.draw();
    }
  }

  void capture(Ride r) {
    int w = width, h = height;
    if (w * h > 5200000) return;
    ByteBuffer b = Mesh.direct(w * h * 4);
    glReadPixels(0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, b);
    File dst = new File(g.album, (g.selected * 5 + (r.gate + 4) % 5) + ".jpg");
    if (g.hints) r.note("明信片已保存");
    new Thread(
            () -> {
              Bitmap raw = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
              raw.copyPixelsFromBuffer(b);
              android.graphics.Matrix flip = new android.graphics.Matrix();
              float scale = min(1, 960f / w);
              flip.setScale(scale, -scale);
              Bitmap small = Bitmap.createBitmap(raw, 0, 0, w, h, flip, true);
              try (FileOutputStream out = new FileOutputStream(dst)) {
                small.compress(Bitmap.CompressFormat.JPEG, 88, out);
              } catch (IOException e) {
                Log.w("Pelican", "Saving postcard", e);
              }
              raw.recycle();
              small.recycle();
            },
            "postcard")
        .start();
  }
}
