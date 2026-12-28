package io.github.deepshawn.pelican;

import static io.github.deepshawn.pelican.Course.*;
import static java.lang.Math.*;

import java.util.Random;

final class Scenery {
  final Course c;
  final Mesh world, road, sea, shadow, fish, jet;
  final int cells;
  final float span;
  final int[] offsets;
  private static final int TILE = 32;

  Scenery(Course track) {
    c = track;
    cells = (c.size - 1) / TILE;
    span = c.grid * TILE;
    offsets = new int[cells * cells + 1];
    Mesh.Build b = new Mesh.Build();
    b.patch(1550, 1550, 2, 0x206d80);
    sea = b.finish();
    b.patch(.54f, 1.08f, 4, 0);
    shadow = b.finish();
    b.cone(0, -.185f, 0, .006f, .145f, .19f, 8, 0x4abad0);
    b.cone(0, .005f, 0, .145f, .008f, .17f, 8, 0xffd350);
    fish = b.finish();
    b.cone(0, 0, 0, .048f, 0, .54f, 7, 0x5ceaff);
    jet = b.finish();
    buildRoad(b);
    road = b.finish();
    terrain(b);
    world = b.finish();
  }

  void dispose() {
    for (Mesh m : new Mesh[] {world, road, sea, shadow, fish, jet}) m.free();
  }

  void draw(float x, float z, float dx, float dz) {
    for (int j = 0; j < cells; j++)
      for (int i = 0; i < cells; i++) {
        float sx = (i - cells * .5f + .5f) * span - x, sz = (j - cells * .5f + .5f) * span - z;
        if (sx * dx + sz * dz < -span || sx * sx + sz * sz > 510 * 510) continue;
        int k = j * cells + i;
        world.draw(offsets[k], offsets[k + 1] - offsets[k]);
      }
    road.draw();
  }

  static int rgb(int a, int b, float t) {
    t = bound(t, 0, 1);
    int r = (int) mix(a >> 16, b >> 16, t),
        g = (int) mix(a >> 8 & 255, b >> 8 & 255, t),
        bl = (int) mix(a & 255, b & 255, t);
    return r << 16 | g << 8 | bl;
  }

  private void terrain(Mesh.Build b) {
    int grass = 0x92ac5b, dark = 0x467344, rock = 0x927d61, leaf = 0x3a804c, shore = 0xe3c78a;
    boolean desert = c.biome.equals("desert"),
        snow = c.biome.equals("fjord"),
        autumn = c.biome.equals("autumn"),
        spring = c.biome.equals("spring"),
        pine = snow || c.biome.equals("alpine");
    if (autumn) {
      grass = 0xc79a42;
      dark = 0x91572b;
      leaf = 0xce4a18;
    }
    if (desert) {
      grass = 0xe7b681;
      dark = 0xce733e;
      rock = 0x9b4f31;
      leaf = 0x738352;
    }
    if (spring) {
      grass = 0x95b574;
      dark = 0x4f8954;
      leaf = 0xef9fbc;
    }
    if (pine) {
      grass = 0x789d70;
      dark = 0x426552;
      rock = 0x878781;
      leaf = 0x25584d;
    }
    if (c.biome.equals("meadow")) {
      grass = 0xe2b85c;
      dark = 0xa68933;
      leaf = 0x4c7741;
    }
    for (int row = 0; row < cells; row++)
      for (int col = 0; col < cells; col++) {
        int k = row * cells + col;
        offsets[k] = b.m;
        float left = (col - cells * .5f) * span, back = (row - cells * .5f) * span, l = c.grid;
        int base = b.n / 12;
        for (int j = 0; j <= TILE; j++)
          for (int i = 0; i <= TILE; i++) {
            float x = left + i * l, z = back + j * l, y = c.ground(x, z);
            float nx = (c.ground(x - l, z) - c.ground(x + l, z)) / (2 * l),
                nz = (c.ground(x, z - l) - c.ground(x, z + l)) / (2 * l);
            int color =
                rgb(
                    grass,
                    dark,
                    .34f
                        + .22f * (float) sin(.06 * x + .046 * z)
                        + .14f * (float) cos(.039 * z - .05 * x));
            color = rgb(color, rock, (nx * nx + nz * nz - .16f) * 1.9f);
            color = rgb(shore, color, (y - c.tide - .45f) * .7f);
            if (pine) color = rgb(color, 0xe7eff1, (y - (snow ? 58 : 106)) * .042f);
            b.vertex(x, y, z, nx, 1, nz, color, 0, 0, 0);
            if (i > 0 && j > 0) {
              int h = base + j * (TILE + 1) + i;
              b.quad(h - TILE - 2, h - 1, h, h - TILE - 1);
            }
          }
        Random rand = new Random(c.seed * 8923 + k);
        for (int i = 0; i < c.trees.length; i += 4) {
          float x = c.trees[i], z = c.trees[i + 1];
          if (x < left || z < back || x >= left + span || z >= back + span) continue;
          float h = c.trees[i + 2], y = c.ground(x, z);
          // A soft footprint darkens the ground vertices, even on sloping banks.
          for (int z1 = max(0, (int) ((z - back) / l) - 2);
              z1 <= min(TILE, (int) ((z - back) / l) + 2);
              z1++)
            for (int x1 = max(0, (int) ((x - left) / l) - 2);
                x1 <= min(TILE, (int) ((x - left) / l) + 2);
                x1++) {
              int a = (base + z1 * (TILE + 1) + x1) * 12;
              float dx = b.p[a] - x + h * .15f, dz = b.p[a + 2] - z + h * .20f;
              float shade = 1 - .36f * bound(1 - (dx * dx + dz * dz) / (.42f * h * h), 0, 1);
              b.p[a + 6] *= shade;
              b.p[a + 7] *= shade;
              b.p[a + 8] *= shade;
            }
          int top =
              rgb(
                  leaf,
                  autumn ? 0xffb226 : spring ? 0xffe4e6 : 0xa6bd4c,
                  rand.nextFloat() * (spring || autumn ? .97f : .58f));
          if (desert) {
            b.cone(x, y - .36f, z, h * .22f, h * .16f, h * .26f, 6, rock);
            b.cone(x, y - .36f + h * .26f, z, h * .16f, 0, h * .12f, 6, dark);
            continue;
          }
          b.cone(x, y - 1, z, .22f, .11f, 1 + h * .73f, 6, 0x674530);
          if (pine) {
            for (int j = 0; j < 3; j++) {
              b.cone(
                  x,
                  y + h * (.19f + .175f * j),
                  z,
                  h * (.26f - .038f * j),
                  0,
                  h * .52f,
                  8,
                  j == 2 && snow ? 0xd9ebea : rgb(0x173938, top, .56f + j * .20f));
            }
          } else {
            for (int j = 0; j < 3; j++) {
              float u = x + (j - 1) * h * .11f, v = z + rand.nextFloat() * 1.25f - .62f;
              float t = y + h * (j == 1 ? .54f : .41f), r = h * (j == 1 ? .248f : .19f);
              int lush = rgb(top, 0xffffff, rand.nextFloat() * .14f);
              crown(b, u, t, v, r, lush, rand);
            }
          }
        }
      }
    offsets[cells * cells] = b.m;
  }

  private void crown(Mesh.Build b, float x, float y, float z, float r, int col, Random random) {
    int j = b.n / 12;
    for (int k = 0; k <= 4; k++) {
      float t = k * .25f, rad = (float) sin(PI * t);
      int c = rgb(0x1a3e2c, col, .43f + .57f * t);
      for (int i = 0; i < 7; i++) {
        float a = i * .8976f + .34f * (k % 2), u = (float) cos(a), v = (float) sin(a);
        float rr = r * rad * (.91f + .32f * random.nextFloat());
        b.vertex(
            x + rr * u,
            y + r * 2 * (t + rad * (random.nextFloat() - .5f) * .14f),
            z + rr * v,
            rad * u,
            2 * t - 1,
            rad * v,
            c,
            0,
            0,
            0);
        if (k > 0) {
          int q = j + k * 7 + i, s = j + k * 7 + (i + 1) % 7;
          b.quad(q - 7, s - 7, s, q);
        }
      }
    }
  }

  private void corner(
      Mesh.Build b, int i, float x, float y, int color, int kind, float u, float v) {
    b.vertex(
        c.v(i, X) - x * c.v(i, TZ),
        c.v(i, Y) - x * c.v(i, BANK) + y,
        c.v(i, Z) + x * c.v(i, TX),
        0,
        1,
        0,
        color,
        kind,
        u,
        v);
  }

  private void band(
      Mesh.Build b,
      int a,
      float x,
      float y,
      float x2,
      float y2,
      int color,
      int kind,
      float u,
      float v) {
    float s = a * c.step, t = s + c.step;
    corner(b, a, x, y, color, kind, u, s);
    corner(b, a, x2, y2, color, kind, v, s);
    corner(b, a + 1, x2, y2, color, kind, v, t);
    corner(b, a + 1, x, y, color, kind, u, t);
    b.face();
  }

  private void rail(Mesh.Build b, int i, float side, boolean tube) {
    float d = c.width * side;
    band(b, i, d, -.12f, d, .36f, 0x687883, 0, 0, 0);
    band(b, i, d, .36f, d + side * .25f, .36f, 0xd0d8d4, 0, 0, 0);
    band(b, i, d, .24f, d, .295f, 0xffc274, 3, tube ? 1 : .32f, tube ? 1 : .32f);
    if (!tube) band(b, i, d, .72f, d, .84f, 0xc7cece, 0, 0, 0);
    if (i % 3 == 0) {
      float x = c.v(i, X) - c.v(i, TZ) * d, z = c.v(i, Z) + c.v(i, TX) * d;
      b.cone(x, c.v(i, Y) - c.v(i, BANK) * d, z, .073f, .073f, .9f, 5, 0x495665);
    }
  }

  private void buildRoad(Mesh.Build b) {
    float w = c.width;
    for (int i = 0; i < (c.closed ? c.count : c.count - 1); i++) {
      boolean tunnel = c.v(i, TUNNEL) > .5f, bridge = c.v(i, BRIDGE) > .5f;
      int color = c.biome.equals("desert") ? 0x99826c : tunnel ? 0x476272 : 0x535a62;
      band(b, i, -w, 0, w, 0, color, 1, -1, 1);
      for (int side = -1; side <= 1; side += 2) {
        float d = side * w;
        if (bridge || tunnel) {
          rail(b, i, side, tunnel);
          band(b, i, d, -.6f, d, 0, 0x536472, 0, 0, 0);
        } else {
          float e = (w + 3.8f) * side;
          corner(b, i, d, -.01f, 0xac9972, 0, 0, 0);
          corner(b, i + 1, d, -.01f, 0xac9972, 0, 0, 0);
          for (int k = i + 1; k >= i; k--) {
            float x = c.v(k, X) - e * c.v(k, TZ), z = c.v(k, Z) + e * c.v(k, TX);
            b.vertex(x, c.ground(x, z) - .16f, z, 0, 1, 0, 0x85945a, 0, 0, 0);
          }
          b.face();
          if (i % 14 == 7) {
            float x = c.v(i, X) - (d + side * .42f) * c.v(i, TZ),
                z = c.v(i, Z) + (d + side * .42f) * c.v(i, TX);
            float y = c.v(i, Y) - d * c.v(i, BANK);
            b.cone(x, y - .75f, z, .095f, .08f, 1.41f, 5, 0xfdf2da);
            b.cone(x, y + .43f, z, .098f, .094f, .15f, 5, 0xea632b);
          }
        }
      }
      if (bridge && !tunnel) {
        band(b, i, -w, -.6f, w, -.6f, 0x38444e, 0, 0, 0);
        if (i % 8 == 0) {
          float x = c.v(i, X), z = c.v(i, Z), y = c.ground(x, z) - 1;
          if (c.v(i, Y) > y) b.cone(x, y, z, .64f, .85f, c.v(i, Y) - y, 8, 0x78838c);
        }
      }
      if (tunnel) {
        for (int k = 0; k < 16; k++) {
          double a = PI * k / 16, beta = PI * (k + 1) / 16;
          float dx = (float) cos(a),
              dy = (float) sin(a),
              ex = (float) cos(beta),
              ey = (float) sin(beta);
          band(b, i, dx * (w + .38f), dy * 6.25f, ex * (w + .38f), ey * 6.25f, 0x216980, 5, dy, ey);
          if (i % 5 == 0) {
            for (int z = 0; z < 4; z++) {
              float h = (z == 1 || z == 2) ? ey : dy, lat = (z == 1 || z == 2) ? ex : dx;
              float depth = z >= 2 ? .18f : 0;
              b.vertex(
                  c.v(i, X) - lat * (w + .24f) * c.v(i, TZ) + depth * c.v(i, TX),
                  c.v(i, Y) + 6.1f * h,
                  c.v(i, Z) + lat * (w + .24f) * c.v(i, TX) + depth * c.v(i, TZ),
                  0,
                  1,
                  0,
                  k == 2 || k == 13 ? 0xfff2be : 0x506071,
                  3,
                  k == 2 || k == 13 ? 1 : 0,
                  0);
            }
            b.face();
          }
        }
      }
    }
    for (int i = 0; i < c.ramps.length; i += 5) {
      int j = round(c.ramps[i] / c.step);
      float x = c.ramps[i + 1], r = c.ramps[i + 3] / 2;
      for (int k = -1; k <= 0; k++) {
        float lo = k < 0 ? .03f : .4f, hi = k < 0 ? .4f : .82f;
        corner(b, j + k, x - r, lo, 0xf9ae35, 0, 0, 0);
        corner(b, j + k, x + r, lo, 0xf9ae35, 0, 0, 0);
        corner(b, j + k + 1, x + r, hi, 0xff742d, 0, 0, 0);
        corner(b, j + k + 1, x - r, hi, 0xff742d, 0, 0, 0);
        b.face();
      }
    }
    int finish = round(c.finish / c.step);
    for (int j : c.closed ? new int[] {0} : new int[] {round(c.start / c.step), finish - 1}) {
      corner(b, j, -w, .025f, 0, 6, 0, 0);
      corner(b, j, w, .025f, 0, 6, 18, 0);
      corner(b, j + 1, w, .025f, 0, 6, 18, 4);
      corner(b, j + 1, -w, .025f, 0, 6, 0, 4);
      b.face();
      for (int i = -1; i <= 1; i += 2) {
        float x = c.v(j, X) - w * i * c.v(j, TZ), z = c.v(j, Z) + w * i * c.v(j, TX);
        b.cone(x, c.v(j, Y) - .7f, z, .115f, .09f, 6.4f, 7, 0x273644);
      }
      corner(b, j, -w, 4.65f, 0xd94524, 0, 0, 0);
      corner(b, j, w, 4.65f, 0xd94524, 0, 0, 0);
      corner(b, j, w, 5.7f, 0xffaf13, 0, 0, 0);
      corner(b, j, -w, 5.7f, 0xffaf13, 0, 0, 0);
      b.face();
    }
  }
}
