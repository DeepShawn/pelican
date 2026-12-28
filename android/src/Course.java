package io.github.deepshawn.pelican;

import static java.lang.Math.*;

import java.nio.ByteBuffer;
import java.util.Random;

// Packed samples come from the same Track/Terrain used for the Web release.
final class Course {
  static final int X = 0,
      Y = 1,
      Z = 2,
      TX = 3,
      TZ = 4,
      GRADE = 5,
      BANK = 6,
      K = 7,
      LIMIT = 8,
      BRIDGE = 9,
      TUNNEL = 10,
      LINE = 11,
      STRIDE = 12;
  final int count, size;
  final boolean closed;
  final float step, length, start, finish, width, grip, rolling, grid;
  final float[] data, fish, ramps;
  final short[] heights;
  final float[] trees;
  final String biome;
  final int seed;
  final boolean rain;
  final float fog;
  final boolean tube;
  final float tide;

  static float bound(float x, float lo, float hi) {
    return max(lo, min(hi, x));
  }

  static float mix(float a, float b, float t) {
    return a + (b - a) * t;
  }

  static float smooth(float t) {
    t = bound(t, 0, 1);
    return t * t * (3 - 2 * t);
  }

  static float[] array(ByteBuffer b, int n) {
    float[] v = new float[n];
    b.asFloatBuffer().get(v);
    b.position(b.position() + n * 4);
    return v;
  }

  Course(ByteBuffer b, String biome, int seed, boolean rain, boolean tube) {
    this.biome = biome;
    this.seed = seed;
    this.rain = rain;
    this.tube = tube;
    fog = rain ? .80f : 1;
    tide = (biome.equals("meadow") || biome.equals("desert")) ? -100 : 0;
    count = b.getInt();
    closed = b.getInt() != 0;
    step = b.getFloat();
    length = b.getFloat();
    start = b.getFloat();
    finish = b.getFloat();
    width = b.getFloat();
    grip = b.getFloat();
    rolling = b.getFloat();
    data = array(b, count * STRIDE);
    size = b.getInt();
    grid = b.getFloat();
    heights = new short[size * size];
    b.asShortBuffer().get(heights);
    b.position(b.position() + heights.length * 2);
    fish = array(b, 3 * b.getInt());
    ramps = array(b, 5 * b.getInt());
    if (b.hasRemaining()) throw new IllegalArgumentException("Unexpected track data");
    // Same tree centres for rendering and collision. Keep a clear path around junctions.
    Random rand = new Random(seed + 3021);
    int n = 0;
    float[] tmp = new float[count * 8];
    for (int i = 0; i < count; i += 2) {
      if (v(i, TUNNEL) > 0 || v(i, BRIDGE) > 0) continue;
      float d = i * step;
      for (int side = -1; side <= 1; side += 2) {
        if (rand.nextFloat() < .2f) continue;
        float lat = side * (width + 3 + rand.nextFloat() * rand.nextFloat() * 45);
        float x = v(i, X) - v(i, TZ) * lat, z = v(i, Z) + v(i, TX) * lat;
        if (ground(x, z) < tide + .3f) continue;
        boolean safe = true;
        for (int j = 0; j < count; j += 2) {
          float dx = v(j, X) - x, dz = v(j, Z) - z;
          if (dx * dx + dz * dz < (width + 2.7f) * (width + 2.7f)) {
            safe = false;
            break;
          }
        }
        if (safe) {
          tmp[n++] = x;
          tmp[n++] = z;
          tmp[n++] = 3.8f + rand.nextFloat() * 6.5f;
          tmp[n++] = d;
        }
      }
    }
    trees = java.util.Arrays.copyOf(tmp, n);
  }

  float wrap(float s) {
    return closed ? ((s % length) + length) % length : bound(s, 0, length);
  }

  int ix(int i) {
    return closed ? (i % count + count) % count : max(0, min(count - 1, i));
  }

  float v(int i, int key) {
    return data[ix(i) * STRIDE + key];
  }

  float at(float s, int key) {
    float f = wrap(s) / step;
    int i = (int) f;
    return mix(v(i, key), v(i + 1, key), f - i);
  }

  float ground(float x, float z) {
    float u = bound(x / grid + (size - 1) * .5f, 0, size - 1.001f),
        w = bound(z / grid + (size - 1) * .5f, 0, size - 1.001f);
    int j = (int) u, k = (int) w, i = j + k * size;
    return mix(
            mix(heights[i], heights[i + 1], u - j),
            mix(heights[i + size], heights[i + size + 1], u - j),
            w - k)
        / 48;
  }

  float floor(float s, float lat, float x, float z) {
    float h = at(s, Y) - lat * at(s, BANK);
    float t = smooth((abs(lat) - width - .05f) / 3.8f);
    return t == 0 ? h : mix(h, max(tide, ground(x, z)), t);
  }

  static final class Point {
    float x, y, z, tx, tz, bank, grade;

    void get(Course c, float s, float lat) {
      tx = c.at(s, TX);
      tz = c.at(s, TZ);
      x = c.at(s, X) - tz * lat;
      z = c.at(s, Z) + tx * lat;
      bank = c.at(s, BANK);
      grade = c.at(s, GRADE);
      y = c.floor(s, lat, x, z);
    }
  }
}
