package io.github.deepshawn.pelican;

import static android.opengl.GLES30.*;
import static java.lang.Math.*;

import java.nio.*;
import java.util.Arrays;

final class Mesh {
  private final int[] vao = new int[1], buffers = new int[2];
  final int count;

  static ByteBuffer direct(int n) {
    return ByteBuffer.allocateDirect(n).order(ByteOrder.nativeOrder());
  }

  static Mesh read(ByteBuffer b, boolean skin) {
    int f = b.getInt(), i = b.getInt();
    ByteBuffer v = direct(f * 4), idx = direct(i * 4);
    v.put(b.array(), b.position(), f * 4).rewind();
    b.position(b.position() + 4 * f);
    idx.put(b.array(), b.position(), i * 4).rewind();
    b.position(b.position() + 4 * i);
    return new Mesh(v, idx, skin);
  }

  private Mesh(ByteBuffer v, ByteBuffer i, boolean skin) {
    count = i.capacity() / 4;
    glGenVertexArrays(1, vao, 0);
    glBindVertexArray(vao[0]);
    glGenBuffers(2, buffers, 0);
    glBindBuffer(GL_ARRAY_BUFFER, buffers[0]);
    glBufferData(GL_ARRAY_BUFFER, v.capacity(), v, GL_STATIC_DRAW);
    glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, buffers[1]);
    glBufferData(GL_ELEMENT_ARRAY_BUFFER, i.capacity(), i, GL_STATIC_DRAW);
    for (int a = 0; a < (skin ? 6 : 4); a++) {
      glEnableVertexAttribArray(a);
      glVertexAttribPointer(
          a, a < 4 ? 3 : 4, GL_FLOAT, false, skin ? 80 : 48, (a < 5 ? a * 12 : 64));
    }
    glBindVertexArray(0);
  }

  void draw() {
    draw(0, count);
  }

  void draw(int first, int n) {
    glBindVertexArray(vao[0]);
    glDrawElements(GL_TRIANGLES, n, GL_UNSIGNED_INT, first * 4);
  }

  void free() {
    glDeleteBuffers(2, buffers, 0);
    glDeleteVertexArrays(1, vao, 0);
  }

  static final class Build {
    float[] p = new float[4096 * 12];
    int[] idx = new int[12000];
    int n = 0, m = 0;

    void vertex(
        float x,
        float y,
        float z,
        float nx,
        float ny,
        float nz,
        int rgb,
        float kind,
        float u,
        float v) {
      if (n + 12 > p.length) p = Arrays.copyOf(p, p.length * 2);
      p[n++] = x;
      p[n++] = y;
      p[n++] = z;
      p[n++] = nx;
      p[n++] = ny;
      p[n++] = nz;
      p[n++] = (rgb >> 16 & 255) / 255f;
      p[n++] = (rgb >> 8 & 255) / 255f;
      p[n++] = (rgb & 255) / 255f;
      p[n++] = kind;
      p[n++] = u;
      p[n++] = v;
    }

    void quad(int a, int b, int c, int d) {
      if (m + 6 > idx.length) idx = Arrays.copyOf(idx, idx.length * 2);
      idx[m++] = a;
      idx[m++] = b;
      idx[m++] = c;
      idx[m++] = a;
      idx[m++] = c;
      idx[m++] = d;
    }

    void face() {
      int i = n / 12;
      quad(i - 4, i - 3, i - 2, i - 1);
    }

    void cone(float x, float y, float z, float r, float end, float h, int sides, int col) {
      int j = n / 12;
      for (int i = 0; i < sides; i++) {
        float a = (float) (i * 2 * PI / sides), u = (float) cos(a), v = (float) sin(a);
        float ny = (r - end) / max(.01f, h);
        vertex(x + u * r, y, z + v * r, u, ny, v, col, 0, 0, 0);
        vertex(x + u * end, y + h, z + v * end, u, ny, v, col, 0, 0, 0);
        int k = j + i * 2, l = j + (i + 1) % sides * 2;
        quad(k, k + 1, l + 1, l);
      }
    }

    void patch(float w, float d, int kind, int color) {
      for (int i = 0; i < 4; i++) {
        int u = i == 0 || i == 3 ? -1 : 1, v = i < 2 ? -1 : 1;
        vertex(w * u, 0, d * v, 0, 1, 0, color, kind, u, v);
      }
      face();
    }

    Mesh finish() {
      ByteBuffer v = direct(4 * n), i = direct(4 * m);
      v.asFloatBuffer().put(p, 0, n);
      i.asIntBuffer().put(idx, 0, m);
      Mesh mesh = new Mesh(v, i, false);
      n = m = 0;
      return mesh;
    }
  }
}
