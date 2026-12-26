// 环境道具：聚落、地标、船、电线杆、风车、护栏外的赛事布置、观众、鸟群。位置全部由种子决定，各端一致。
import * as THREE from 'three';
import { patch, G } from '../gfx/shared.js';
import { RNG, clamp, lerp, TAU } from '../core/math.js';
import { merge, propMaterial } from './road.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const S = (h) => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
const LAY = { wall: 0, roof: 1, wood: 2, stone: 3, plain: -1, glass: -2, lamp: -3 };

// ---------- 建筑几何：四边形 + 图层号（贴图数组），UV 以米为单位 ----------
class HB {
  constructor() {
    this.P = [];
    this.N = [];
    this.U = [];
    this.C = [];
    this.L = [];
    this.I = [];
    this.m = null;
  }
  quad(a, b, c, d, l, col, sc = 2.4, tint = 0) {
    const n = V().subVectors(b, a).cross(V().subVectors(d, a)).normalize(),
      k = this.P.length / 3,
      w = a.distanceTo(b) / sc,
      h = a.distanceTo(d) / sc,
      w2 = d.distanceTo(c) / sc,
      o = (w - w2) / 2;
    const uv = [
      [0, 0],
      [w, 0],
      [w - o, h],
      [o, h],
    ];
    [a, b, c, d].forEach((p, i) => {
      const q = p.clone(),
        m = n.clone();
      if (this.m) {
        q.applyMatrix4(this.m);
        m.transformDirection(this.m);
      }
      this.P.push(q.x, q.y, q.z);
      this.N.push(m.x, m.y, m.z);
      this.U.push(uv[i][0] + a.x * 0.13, uv[i][1]);
      this.C.push(...col);
      this.L.push(l, tint);
    });
    this.I.push(k, k + 1, k + 2, k, k + 2, k + 3);
    return this;
  }
  tri(a, b, c, l, col, sc = 2.4, tint = 0) {
    return this.quad(a, b, c, c.clone(), l, col, sc, tint);
  }
  box(x0, y0, z0, x1, y1, z1, l, col, sc, tint = 0, bottom = false) {
    const p = (x, y, z) => V(x, y, z);
    this.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), l, col, sc, tint);
    this.quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), l, col, sc, tint);
    this.quad(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), l, col, sc, tint);
    this.quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), l, col, sc, tint);
    this.quad(p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0), l, col, sc, tint);
    if (bottom) this.quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1), l, col, sc, tint);
    return this;
  }
  /** 圆柱 / 棱台 */
  cyl(x, y0, y1, z, r0, r1, n, l, col, sc = 2.4, cap = true, rot = 0) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rot,
        b = ((i + 1) / n) * TAU + rot;
      this.quad(
        V(x + Math.cos(b) * r0, y0, z + Math.sin(b) * r0),
        V(x + Math.cos(a) * r0, y0, z + Math.sin(a) * r0),
        V(x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1),
        V(x + Math.cos(b) * r1, y1, z + Math.sin(b) * r1),
        l,
        col,
        sc,
      );
      if (cap && r1 > 0.01)
        this.tri(
          V(x + Math.cos(b) * r1, y1, z + Math.sin(b) * r1),
          V(x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1),
          V(x, y1, z),
          l,
          col,
          sc,
        );
    }
    return this;
  }
  /** 在朝向 f（0 前 -Z，1 右 +X，2 后 +Z，3 左 -X）的墙面坐标系里绘制 */
  face(f, W, D, fn) {
    const old = this.m;
    const m = new THREE.Matrix4(),
      t = [
        [0, Math.PI, -D / 2],
        [W / 2, Math.PI / 2, 0],
        [0, 0, D / 2],
        [-W / 2, -Math.PI / 2, 0],
      ][f];
    m.makeRotationY(t[1]);
    m.setPosition(t[0], 0, t[2]);
    this.m = old ? old.clone().multiply(m) : m;
    fn(this);
    this.m = old;
    return this;
  }
  win(x, y, w, h, frame, o = {}) {
    const t = 0.07;
    this.quad(
      V(x - w / 2, y, 0.02),
      V(x + w / 2, y, 0.02),
      V(x + w / 2, y + h, 0.02),
      V(x - w / 2, y + h, 0.02),
      LAY.glass,
      [0.03, 0.04, 0.05],
      1,
    );
    this.box(x - w / 2 - t, y - t, 0, x - w / 2, y + h + t, 0.07, LAY.plain, frame);
    this.box(x + w / 2, y - t, 0, x + w / 2 + t, y + h + t, 0.07, LAY.plain, frame);
    this.box(x - w / 2, y + h, 0, x + w / 2, y + h + t, 0.07, LAY.plain, frame);
    this.box(x - w / 2 - 0.12, y - 0.09, 0, x + w / 2 + 0.12, y - 0.02, 0.16, o.sill ? LAY.stone : LAY.plain, o.sill || frame);
    const nx = o.nx || 1,
      ny = o.ny || 2;
    for (let i = 1; i <= nx; i++)
      this.box(
        x - w / 2 + (w * i) / (nx + 1) - 0.02,
        y,
        0.02,
        x - w / 2 + (w * i) / (nx + 1) + 0.02,
        y + h,
        0.05,
        LAY.plain,
        frame,
      );
    for (let i = 1; i < ny; i++)
      this.box(x - w / 2, y + (h * i) / ny - 0.018, 0.02, x + w / 2, y + (h * i) / ny + 0.018, 0.05, LAY.plain, frame);
    if (o.shut)
      for (const s of [-1, 1]) {
        const a = x + s * (w / 2 + t),
          b = a + s * w * 0.5;
        this.box(Math.min(a, b), y - 0.05, 0.01, Math.max(a, b), y + h + 0.05, 0.06, LAY.wood, o.shut, 0.8);
      }
    if (o.flower) {
      this.box(x - w / 2, y - 0.28, 0.05, x + w / 2, y - 0.08, 0.25, LAY.wood, [0.2, 0.1, 0.05], 1);
      for (let i = 0; i < 7; i++) {
        const q = x - w / 2 + ((i + 0.5) / 7) * w;
        this.box(
          q - 0.07,
          y - 0.1,
          0.06,
          q + 0.07,
          y + 0.05 + 0.05 * ((i * 7) % 3),
          0.26,
          LAY.plain,
          i % 3 ? [0.62, 0.05, 0.07] : [0.12, 0.25, 0.05],
        );
      }
    }
    return this;
  }
  door(x, w, h, col, frame) {
    this.box(x - w / 2 - 0.1, 0, 0, x + w / 2 + 0.1, h + 0.12, 0.05, LAY.plain, frame);
    this.box(x - w / 2, 0, 0.03, x + w / 2, h, 0.08, LAY.wood, col, 0.9);
    this.box(x + w / 2 - 0.16, h * 0.46, 0.08, x + w / 2 - 0.1, h * 0.5, 0.14, LAY.plain, [0.5, 0.4, 0.2]);
    this.box(x - w / 2 - 0.3, -0.3, 0, x + w / 2 + 0.3, -0.02, 0.9, LAY.stone, [0.8, 0.78, 0.74], 1.2);
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry(),
      F = (k, a, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    F('position', this.P, 3);
    F('normal', this.N, 3);
    F('uv', this.U, 2);
    F('color', this.C, 3);
    F('aL', this.L, 2);
    g.setIndex(this.I);
    return g;
  }
}
/** 人字屋顶：屋脊沿 X */
function gable(b, W, D, h, rise, ov, col, wallL, wallC, o = {}) {
  const x = W / 2 + (o.ovx ?? ov * 0.7),
    z = D / 2 + ov,
    dy = (rise * ov) / (D / 2),
    t = 0.16,
    y0 = h - dy;
  for (const s of [1, -1]) {
    const e = (p, q, yy) => V(p, yy, q * s);
    const a = e(-x * s, z, y0),
      c = e(x * s, z, y0),
      d = V(x * s, h + rise, 0),
      f = V(-x * s, h + rise, 0);
    b.quad(
      a.clone().setY(y0 + t),
      c.clone().setY(y0 + t),
      d.clone().setY(h + rise + t),
      f.clone().setY(h + rise + t),
      LAY.roof,
      col,
      1.7,
    );
    b.quad(c, a, f, d, LAY.wood, [0.35, 0.26, 0.18], 1.5);
    b.quad(a, c, c.clone().setY(y0 + t), a.clone().setY(y0 + t), LAY.plain, o.trim || [0.3, 0.24, 0.2]);
    b.quad(c, d, d.clone().setY(h + rise + t), c.clone().setY(y0 + t), LAY.plain, o.trim || [0.3, 0.24, 0.2]);
    b.quad(f, a, a.clone().setY(y0 + t), f.clone().setY(h + rise + t), LAY.plain, o.trim || [0.3, 0.24, 0.2]);
    b.tri(V((s * W) / 2, h, (s * D) / 2), V((s * W) / 2, h, (-s * D) / 2), V((s * W) / 2, h + rise, 0), wallL, wallC, 2.4, 1);
  }
  b.box(
    -x,
    h + rise + t - 0.05,
    -0.12,
    x,
    h + rise + t + 0.1,
    0.12,
    LAY.roof,
    col.map((c) => c * 0.8),
    1,
  );
}

const HOUSES = {
  coast(r, v) {
    const b = new HB(),
      W = [8.4, 7.2, 10.5][v],
      D = [6.6, 6.0, 7.2][v],
      fl = v === 1 ? 2 : 1,
      H = 2.9 * fl + 0.3,
      fr = S('#e9e6dd'),
      sh = [S('#2f5f7d'), S('#3e6b58'), S('#7a3b2e')][v];
    b.box(-W / 2 - 0.12, -2.2, -D / 2 - 0.12, W / 2 + 0.12, 0.25, D / 2 + 0.12, LAY.stone, [0.85, 0.8, 0.72], 1.6);
    b.box(-W / 2, 0.2, -D / 2, W / 2, H, D / 2, LAY.wall, [1, 1, 1], 3, 1);
    gable(b, W, D, H, D * 0.27, 0.42, S('#b4603c'), LAY.wall, [1, 1, 1], { trim: S('#cfc4b0') });
    b.face(0, W, D, (q) => {
      q.door(v === 2 ? -1.4 : 0, 1.05, 2.15, sh, fr);
      for (let f = 0; f < fl; f++)
        for (const x of [-W * 0.32, W * 0.32])
          q.win(x, 1.0 + f * 2.9, 1.0, 1.25, fr, { shut: sh, sill: [0.85, 0.82, 0.76], flower: f === 0 });
      if (fl > 1) q.win(0, 3.9, 0.9, 1.25, fr, { shut: sh });
    });
    b.face(2, W, D, (q) => {
      for (let f = 0; f < fl; f++)
        for (const x of [-W * 0.3, 0.2, W * 0.32]) q.win(x, 1.0 + f * 2.9, 0.95, 1.2, fr, { shut: sh });
    });
    for (const f of [1, 3])
      b.face(f, W, D, (q) => {
        for (let k = 0; k < fl; k++) q.win(0.2, 1.05 + k * 2.9, 0.95, 1.2, fr, { shut: sh });
        q.win(0, H + 0.35, 0.55, 0.6, fr);
      });
    b.box(W * 0.22, H, -0.4, W * 0.22 + 0.7, H + D * 0.27 + 0.9, 0.4, LAY.wall, [0.92, 0.9, 0.86], 3, 1);
    b.box(W * 0.22 - 0.08, H + D * 0.27 + 0.9, -0.48, W * 0.22 + 0.78, H + D * 0.27 + 1.0, 0.48, LAY.roof, S('#a4583a'), 1);
    if (v === 2) {
      b.box(W / 2 - 3.2, 2.45, -D / 2 - 2.4, W / 2, 2.58, -D / 2, LAY.wood, [0.55, 0.42, 0.3], 1.2, 0, true);
      for (const x of [W / 2 - 3.1, W / 2 - 0.12])
        b.box(x, -0.4, -D / 2 - 2.35, x + 0.14, 2.45, -D / 2 - 2.2, LAY.wood, [0.6, 0.5, 0.4]);
    }
    return { g: b.build(), W, D };
  },
  chalet(r, v) {
    const b = new HB(),
      W = [9.0, 7.6, 11][v],
      D = [8.0, 7.0, 8.6][v],
      H = [4.9, 3.0, 5.2][v],
      fr = S('#efe9dc'),
      wd = [S('#7a4a2a'), S('#5a3a26'), S('#8a5a34')][v];
    b.box(
      -W / 2,
      -2.4,
      -D / 2,
      W / 2,
      2.5,
      D / 2,
      v === 1 ? LAY.wood : LAY.wall,
      v === 1 ? wd : [0.95, 0.93, 0.88],
      v === 1 ? 1.2 : 3,
      0,
    );
    b.box(-W / 2 - 0.1, -2.4, -D / 2 - 0.1, W / 2 + 0.1, 0.5, D / 2 + 0.1, LAY.stone, [0.8, 0.8, 0.8], 1.6);
    b.box(-W / 2 - 0.15, 2.45, -D / 2 - 0.15, W / 2 + 0.15, H, D / 2 + 0.15, LAY.wood, wd, 1.2);
    const m = b.m;
    b.m = new THREE.Matrix4().makeRotationY(Math.PI / 2);
    gable(b, D + 0.3, W + 0.3, H, W * 0.24, 1.0, v === 1 ? S('#6b4a38') : S('#5a4a44'), LAY.wood, wd, {
      ovx: 1.3,
      trim: S('#4a3020'),
    });
    b.m = m;
    b.face(0, W + 0.3, D + 0.3, (q) => {
      q.door(-W * 0.26, 1.05, 2.1, S('#4a2a18'), fr);
      q.win(W * 0.18, 0.95, 1.5, 1.15, fr, { nx: 2, shut: S('#7a2a20'), flower: true });
      if (H > 4) {
        q.box(-W * 0.42, 2.55, 0, W * 0.42, 2.68, 1.15, LAY.wood, wd, 1.2, 0, true);
        for (let i = 0; i <= 18; i++) {
          const x = lerp(-W * 0.42, W * 0.42, i / 18);
          q.box(
            x - 0.045,
            2.68,
            1.05,
            x + 0.045,
            3.5,
            1.1,
            LAY.wood,
            wd.map((c) => c * 1.2),
            0.6,
          );
        }
        q.box(-W * 0.42, 3.48, 1.02, W * 0.42, 3.58, 1.14, LAY.wood, wd, 0.8);
        for (const x of [-W * 0.26, W * 0.02, W * 0.28]) q.win(x, 3.0, 1.0, 1.35, fr, { shut: S('#7a2a20') });
        q.win(0, H + 0.45, 0.9, 0.8, fr);
      }
    });
    for (const f of [1, 2, 3])
      b.face(f, W + 0.3, D + 0.3, (q) => {
        for (const x of [-D * 0.24, D * 0.24]) {
          q.win(x, 0.95, 0.95, 1.1, fr, { shut: S('#7a2a20') });
          if (H > 4) q.win(x, 3.05, 0.95, 1.1, fr, {});
        }
      });
    b.box(W * 0.2, H, 0.6, W * 0.2 + 0.8, H + W * 0.24 + 0.7, 1.4, LAY.stone, [0.75, 0.73, 0.7], 1.3);
    return { g: b.build(), W, D };
  },
  desert(r, v) {
    const b = new HB(),
      W = [9.5, 7.5, 12][v],
      D = [7.0, 6.4, 7.5][v],
      H = [3.4, 3.2, 3.5][v],
      c = [S('#c98a5c'), S('#d9a878'), S('#b8764e')][v],
      tq = S('#2f8a86'),
      fr = S('#6a4630');
    b.box(-W / 2, -2.2, -D / 2, W / 2, H, D / 2, LAY.wall, c, 3, 1);
    b.box(
      -W / 2 - 0.08,
      H,
      -D / 2 - 0.08,
      W / 2 + 0.08,
      H + 0.45,
      D / 2 + 0.08,
      LAY.wall,
      c.map((x) => x * 1.05),
      3,
      1,
    );
    if (v !== 1)
      b.box(
        -W / 2 + 0.6,
        H,
        -D * 0.1,
        W * 0.12,
        H + 2.8,
        D / 2 - 0.4,
        LAY.wall,
        c.map((x) => x * 0.96),
        3,
        1,
      );
    if (v === 2) b.box(W / 2 - 3.4, H, -D / 2 + 0.5, W / 2 - 0.3, H + 1.6, 0.6, LAY.wall, c, 3, 1);
    b.face(0, W, D, (q) => {
      q.door(-W * 0.18, 1.1, 2.1, tq, fr);
      for (const x of [W * 0.12, W * 0.34]) q.win(x, 1.05, 0.85, 1.05, fr, { sill: c });
      q.win(-W * 0.39, 1.15, 0.7, 0.9, fr, {});
      for (let i = 0; i < 9; i++) {
        const x = lerp(-W * 0.44, W * 0.44, i / 8);
        q.box(x - 0.09, H - 0.42, 0, x + 0.09, H - 0.22, 0.55, LAY.wood, [0.38, 0.25, 0.15], 0.8, 0, true);
      }
      if (v === 2) {
        q.box(-W * 0.5, 2.45, 0, W * 0.05, 2.6, 2.3, LAY.wood, [0.45, 0.32, 0.2], 1.2, 0, true);
        for (const x of [-W * 0.48, -W * 0.22, W * 0.03])
          q.box(x - 0.1, -0.4, 2.05, x + 0.1, 2.45, 2.25, LAY.wood, [0.42, 0.3, 0.2], 1);
      }
    });
    for (const f of [1, 2, 3])
      b.face(f, W, D, (q) => {
        for (const x of [-1.6, 1.4]) q.win(x, 1.15, 0.75, 0.95, fr, {});
      });
    return { g: b.build(), W, D };
  },
  jiangnan(r, v) {
    const b = new HB(),
      W = [9.0, 11.5, 7.6][v],
      D = [6.8, 7.2, 6.2][v],
      fl = v === 2 ? 2 : 1,
      H = 3.0 * fl + 0.3,
      dk = [0.035, 0.036, 0.04],
      wd = S('#4a2a1c'),
      wh = [1.0, 1.0, 0.98];
    b.box(-W / 2 - 0.1, -2.2, -D / 2 - 0.1, W / 2 + 0.1, 0.35, D / 2 + 0.1, LAY.stone, [0.62, 0.64, 0.64], 1.4);
    b.box(-W / 2, 0.3, -D / 2, W / 2, H, D / 2, LAY.wall, wh, 3, 1);
    gable(b, W, D, H, D * 0.3, 0.65, S('#4b4f54'), LAY.wall, wh, { ovx: 0.05, trim: [0.1, 0.1, 0.11] });
    const top = H + D * 0.3;
    for (const s of [-1, 1]) {
      const x0 = (s * W) / 2 - (s > 0 ? 0 : 0.34),
        x1 = x0 + 0.34;
      [
        [-D / 2 - 0.35, -D * 0.27, H + 0.75],
        [-D * 0.27, D * 0.27, top + 0.62],
        [D * 0.27, D / 2 + 0.35, H + 0.75],
      ].forEach(([a, c, y]) => {
        b.box(x0, H - 0.6, a, x1, y, c, LAY.wall, wh, 3, 1);
        b.box(x0 - 0.13, y, a - 0.14, x1 + 0.13, y + 0.1, c + 0.14, LAY.roof, dk, 1);
        b.box(x0 - 0.02, y + 0.1, a - 0.06, x1 + 0.02, y + 0.26, c + 0.06, LAY.roof, dk, 1);
        for (const e of [a - 0.12, c + 0.12]) b.box(x0, y + 0.2, e - 0.09, x1, y + 0.44, e + 0.09, LAY.plain, dk);
      });
    }
    b.face(0, W, D, (q) => {
      q.door(0, 1.5, 2.25, wd, wd);
      for (let i = -1; i <= 1; i += 2)
        for (let k = 0; k < 2; k++) if (W > 8 || k === 0) q.win(i * (1.9 + k * 1.75), 0.95, 1.3, 1.5, wd, { nx: 3, ny: 5 });
      if (fl > 1) {
        for (const x of [-2.2, 0, 2.2]) q.win(x, 3.85, 1.4, 1.4, wd, { nx: 3, ny: 5 });
        q.box(-W * 0.46, 3.05, 0, W * 0.46, 3.2, 0.7, LAY.roof, dk, 1);
      }
      for (const i of [-1, 1]) {
        q.cyl(i * 1.15, 2.35, 2.75, 0.55, 0.05, 0.17, 10, LAY.lamp, [0.85, 0.1, 0.05], 1, false);
        q.cyl(i * 1.15, 2.75, 3.0, 0.55, 0.17, 0.05, 10, LAY.lamp, [0.85, 0.1, 0.05], 1, false);
      }
    });
    b.face(2, W, D, (q) => {
      for (const x of [-2.4, 0, 2.4]) q.win(x, 1.1, 1.1, 1.2, wd, { nx: 3, ny: 4 });
    });
    for (const f of [1, 3])
      b.face(f, W, D, (q) => {
        q.win(0, 1.7, 0.9, 0.9, wd, { nx: 3, ny: 3 });
      });
    return { g: b.build(), W, D };
  },
};
/** 六角飞檐：r 檐半径，ry 屋身半径 */
function eave(b, x, y, z, r, r2, h, n, col, up = 0.5) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU,
      c = ((i + 1) / n) * TAU,
      m = (a + c) / 2;
    const p = (t, k) => {
      const ang = lerp(a, c, t),
        cr = Math.abs(t - 0.5) * 2,
        R = (lerp(r2, r, k) / Math.cos(Math.abs(ang - m))) * Math.cos((c - a) / 2) * (1 + 0.1 * cr * cr * k);
      return V(x + Math.cos(ang) * R, y + h * Math.pow(1 - k, 1.6) + up * Math.pow(cr, 4) * k * k, z + Math.sin(ang) * R);
    };
    for (let k = 0; k < 3; k++)
      for (let j = 0; j < 6; j++) {
        const t0 = j / 6,
          t1 = (j + 1) / 6,
          k0 = k / 3,
          k1 = (k + 1) / 3;
        b.quad(p(t1, k1), p(t0, k1), p(t0, k0), p(t1, k0), LAY.roof, col, 1.4);
        b.quad(
          p(t0, k1).setY(p(t0, k1).y - 0.12),
          p(t1, k1).setY(p(t1, k1).y - 0.12),
          p(t1, k0).setY(p(t1, k0).y - 0.12),
          p(t0, k0).setY(p(t0, k0).y - 0.12),
          LAY.wood,
          [0.32, 0.1, 0.06],
          1,
        );
        if (k === 2)
          b.quad(
            p(t1, 1).setY(p(t1, 1).y - 0.12),
            p(t0, 1).setY(p(t0, 1).y - 0.12),
            p(t0, 1),
            p(t1, 1),
            LAY.plain,
            [0.08, 0.08, 0.085],
          );
      }
  }
}
const LAND = {
  lighthouse() {
    const b = new HB();
    b.cyl(0, -3, 0.6, 0, 4.6, 4.4, 20, LAY.stone, [0.8, 0.78, 0.74], 1.8);
    const N = 7,
      H = 17;
    for (let i = 0; i < N; i++) {
      const y0 = 0.6 + (i / N) * H,
        y1 = 0.6 + ((i + 1) / N) * H,
        r = (y) => lerp(2.7, 1.62, (y - 0.6) / H);
      b.cyl(0, y0, y1, 0, r(y0), r(y1), 24, LAY.wall, i % 2 ? [0.62, 0.06, 0.045] : [0.95, 0.94, 0.9], 3, false);
    }
    b.cyl(0, 17.6, 17.9, 0, 2.4, 2.4, 24, LAY.stone, [0.5, 0.5, 0.5], 1);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      b.box(
        Math.cos(a) * 2.25 - 0.03,
        17.9,
        Math.sin(a) * 2.25 - 0.03,
        Math.cos(a) * 2.25 + 0.03,
        18.9,
        Math.sin(a) * 2.25 + 0.03,
        LAY.plain,
        [0.9, 0.9, 0.88],
      );
    }
    b.cyl(0, 18.85, 18.95, 0, 2.3, 2.3, 24, LAY.plain, [0.9, 0.9, 0.88], 1, false);
    b.cyl(0, 17.9, 20.2, 0, 1.25, 1.25, 12, LAY.glass, [0.05, 0.06, 0.06], 1);
    b.cyl(0, 18.4, 19.7, 0, 0.45, 0.45, 10, LAY.lamp, [1, 0.85, 0.5], 1);
    b.cyl(0, 20.2, 21.7, 0, 1.55, 0.1, 16, LAY.plain, [0.55, 0.05, 0.04], 1);
    b.face(0, 5.4, 5.4, (q) => q.door(0, 1.1, 2.3, S('#2f5f7d'), S('#e9e6dd')));
    for (let i = 0; i < 3; i++)
      b.face(i % 2 ? 1 : 0, 4.9 - i * 0.55, 4.9 - i * 0.55, (q) => q.win(0, 5 + i * 4, 0.6, 1.0, S('#e9e6dd')));
    return b.build();
  },
  pagoda() {
    const b = new HB();
    b.cyl(0, -3, 1.0, 0, 8, 8, 6, LAY.stone, [0.72, 0.72, 0.7], 1.8);
    let y = 1.0;
    for (let i = 0; i < 6; i++) {
      const r = 4.6 - i * 0.55,
        h = 3.6 - i * 0.18;
      b.cyl(0, y, y + h, 0, r, r, 6, LAY.wall, [0.94, 0.86, 0.72], 3, false);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        b.cyl(Math.cos(a) * r, y, y + h, Math.sin(a) * r, 0.2, 0.2, 8, LAY.wood, [0.42, 0.06, 0.035], 1, false);
        const m = ((k + 0.5) / 6) * TAU,
          d = r * Math.cos(Math.PI / 6);
        const o = b.m;
        b.m = new THREE.Matrix4().makeRotationY(-m + Math.PI / 2).setPosition(Math.cos(m) * d, y, Math.sin(m) * d);
        b.win(0, 0.8, r * 0.42, h * 0.5, [0.36, 0.06, 0.04], { nx: 3, ny: 4 });
        b.m = o;
      }
      y += h;
      eave(b, 0, y - 0.35, 0, r + 1.7, r - 0.2, 1.15, 6, S('#4b4f54'), 0.65);
      y += 0.55;
    }
    b.cyl(0, y, y + 2.2, 0, 1.3, 0.12, 6, LAY.roof, S('#4b4f54'), 1);
    b.cyl(0, y + 2.0, y + 5.2, 0, 0.16, 0.03, 8, LAY.plain, [0.62, 0.42, 0.12], 1);
    for (const k of [2.5, 3.1, 3.6])
      b.cyl(0, y + k, y + k + 0.18, 0, 0.42 - k * 0.06, 0.42 - k * 0.06, 12, LAY.plain, [0.62, 0.42, 0.12], 1);
    return b.build();
  },
  pavilion() {
    const b = new HB();
    b.cyl(0, -2.5, 0.35, 0, 3.6, 3.5, 6, LAY.stone, [0.72, 0.73, 0.7], 1.5);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU,
        x = Math.cos(a) * 2.55,
        z = Math.sin(a) * 2.55;
      b.cyl(x, 0.35, 3.2, z, 0.14, 0.14, 10, LAY.wood, [0.48, 0.065, 0.035], 1, false);
      b.cyl(x, 0.35, 0.55, z, 0.22, 0.2, 10, LAY.stone, [0.7, 0.7, 0.68], 1, false);
      const c = ((k + 1) / 6) * TAU,
        x2 = Math.cos(c) * 2.55,
        z2 = Math.sin(c) * 2.55;
      if (k !== 1)
        for (const [y0, y1, w] of [
          [0.85, 0.95, 0.2],
          [2.85, 3.05, 0.06],
        ]) {
          const o = b.m,
            d = Math.hypot(x2 - x, z2 - z);
          b.m = new THREE.Matrix4().makeRotationY(-Math.atan2(z2 - z, x2 - x)).setPosition((x + x2) / 2, 0, (z + z2) / 2);
          b.box(-d / 2, y0, -w, d / 2, y1, w, LAY.wood, [0.42, 0.06, 0.035], 1, 0, true);
          b.m = o;
        }
    }
    eave(b, 0, 3.05, 0, 3.9, 0.2, 2.0, 6, S('#4b4f54'), 0.75);
    b.cyl(0, 4.95, 5.6, 0, 0.24, 0.05, 10, LAY.plain, [0.6, 0.4, 0.12], 1);
    return b.build();
  },
  windpump() {
    const b = new HB();
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU + 0.785,
        c = Math.cos(a),
        s = Math.sin(a);
      for (let i = 0; i < 4; i++) {
        const y0 = i * 2.6 - 0.6,
          r0 = lerp(1.6, 0.2, i / 4),
          r1 = lerp(1.6, 0.2, (i + 1) / 4);
        b.cyl(0, 0, 0.001, 0, 0.001, 0.001, 3, LAY.plain, [0, 0, 0], 1, false);
        const o = b.m,
          p0 = V(c * r0, y0, s * r0),
          p1 = V(c * r1, y0 + 2.6, s * r1),
          d = p1.clone().sub(p0),
          L = d.length();
        b.m = new THREE.Matrix4().compose(p0, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()), V(1, 1, 1));
        b.box(-0.05, 0, -0.05, 0.05, L, 0.05, LAY.plain, [0.32, 0.3, 0.28]);
        b.m = o;
      }
    }
    b.box(-0.3, 9.7, -0.6, 0.3, 10.2, 0.5, LAY.plain, [0.4, 0.38, 0.36]);
    b.box(-0.03, 9.5, 0.5, 0.03, 10.6, 2.6, LAY.plain, [0.62, 0.12, 0.08]);
    return b.build();
  },
};

function houseMat(tg) {
  const t = tg.array(['wall', 'roof', 'wood', 'stone'], 512);
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }), {
    key: 'house',
    uniforms: { uHA: { value: t.map }, uHN: { value: t.nrm } },
    vHead: 'attribute vec2 aL; varying vec2 vL, vHu; varying float vId; varying vec3 vTn;',
    vBegin:
      'vL = aL; vHu = uv; vId = 0.0; vTn = vec3( 1.0 );\n#ifdef USE_INSTANCING\nvId = fract( instanceMatrix[ 3 ].x * 0.137 + instanceMatrix[ 3 ].z * 0.271 ); vTn = mix( vec3( 1.0 ), mix( vec3( 1.0, 0.93, 0.80 ), vec3( 0.86, 0.92, 0.98 ), step( 0.5, fract( vId * 7.0 ) ) ), 0.8 * fract( vId * 13.0 ) );\n#endif',
    fHead:
      'precision highp sampler2DArray; uniform sampler2DArray uHA, uHN; varying vec2 vL, vHu; varying float vId; varying vec3 vTn; vec4 gHn; float gGl;',
    fColor:
      'gHn = vec4( 0.5, 0.5, 0.8, 1.0 ); gGl = 0.0; if ( vL.x > -0.5 ) { float l = floor( vL.x + 0.5 ); vec4 a = texture( uHA, vec3( vHu, l ) ); gHn = texture( uHN, vec3( vHu, l ) ); vec3 al = a.rgb * a.rgb; if ( l < 0.5 ) al = al / 0.62; else if ( l < 1.5 ) al = vec3( dot( al, vec3( 0.333 ) ) ) * 3.4; else if ( l < 2.5 ) al = vec3( dot( al, vec3( 0.333 ) ) ) * 4.2; diffuseColor.rgb *= al * mix( vec3( 1.0 ), vTn, vL.y ); diffuseColor.rgb *= mix( 0.72, 1.0, gHn.w ); } else if ( vL.x < -1.5 && vL.x > -2.5 ) gGl = 1.0; else if ( vL.x < -2.5 ) gGl = 2.0;',
    fRough:
      'roughnessFactor = gGl > 0.5 && gGl < 1.5 ? 0.07 : vL.x < -0.5 ? 0.6 : gHn.z; roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.6, uWet );',
    fNormal:
      '{ vec3 dp1 = dFdx( -vViewPosition ), dp2 = dFdy( -vViewPosition ); vec2 d1 = dFdx( vHu ), d2 = dFdy( vHu ); vec3 p2 = cross( dp2, normal ), p1 = cross( normal, dp1 ); vec3 T = p2 * d1.x + p1 * d2.x, B = p2 * d1.y + p1 * d2.y; float im = inversesqrt( max( max( dot( T, T ), dot( B, B ) ), 1e-20 ) ); vec2 h = gHn.xy * 2.0 - 1.0; normal = normalize( T * im * h.x + B * im * h.y + normal ); }',
    fEmissive:
      'if ( gGl > 1.5 ) totalEmissiveRadiance += diffuseColor.rgb * uNight * 0.9; else if ( gGl > 0.5 ) { float on = step( 0.38, fract( vId * 31.0 + floor( vWorldY ) * 0.37 ) ); totalEmissiveRadiance += vec3( 1.0, 0.60, 0.25 ) * uNight * on * 0.16; }'.replace(
        'floor( vWorldY )',
        'floor( ( cameraPosition + vFogRay ).y * 0.35 + ( cameraPosition + vFogRay ).x * 0.2 )',
      ),
  });
}

export class Props {
  constructor(app, world) {
    this.app = app;
    this.w = world;
    this.group = new THREE.Group();
    this.group.name = 'props';
    this.avoid = [];
    this.disp = [];
    this.col = new Map();
    this.r = new RNG(world.def.seed * 77 + 13);
    this.anim = [];
    this._plan();
  }
  _solid(x, z, R, y, top = y + 6) {
    const k = (Math.floor(x / 16) + 512) * 1024 + Math.floor(z / 16) + 512;
    if (!this.col.has(k)) this.col.set(k, []);
    this.col.get(k).push({ x, z, R, y, top });
  }
  // 桥墩沿路宽方向呈椭圆形。直接使用实际建造的墩位和梁底，立交留空区不设碰撞。
  addPier(t, i, base, top) {
    const extent = Math.min(t.hw * 0.62, 2.6) * 0.84 - 0.82;
    for (const d of [-extent, 0, extent]) {
      this._solid(t.x[i] - t.tz[i] * d, t.z[i] + t.tx[i] * d, 0.82, base, top);
    }
  }
  hit(x, z, r, y) {
    const cx = Math.floor(x / 16) + 512,
      cz = Math.floor(z / 16) + 512;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const l = this.col.get((cx + a) * 1024 + cz + b);
        if (l) for (const o of l) if (Math.hypot(o.x - x, o.z - z) < o.R + r && y > o.y - 1.5 && y < o.top) return o;
      }
    return null;
  }

  /** 选址：必须在植树与地形上传之前完成 */
  _plan() {
    const { w, r } = this,
      t = w.track,
      T = w.terrain,
      b = w.biome,
      hw = t.hw;
    this.houses = [];
    const o = {};
    const ok = (x, z, R, slope = 0.16, minY = 1.4) => {
      const h = T.heightAt(x, z);
      if (h < minY || Math.max(Math.abs(x), Math.abs(z)) > 960) return false;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        if (Math.abs(T.heightAt(x + Math.cos(a) * R, z + Math.sin(a) * R) - h) > R * slope) return false;
        if (T.roadDist(x + Math.cos(a) * R, z + Math.sin(a) * R) < hw + 2.2) return false;
      }
      return true;
    };
    const place = (x, z, yaw, v) => {
      const dim = [
          [8.4, 6.6],
          [7.2, 6.0],
          [10.5, 7.2],
        ][v],
        R = Math.hypot(...dim) / 2 + 0.6;
      if (!ok(x, z, R)) return false;
      for (const q of this.houses) if (Math.hypot(q.x - x, q.z - z) < q.R + R + 1.5) return false;
      const y = T.heightAt(x, z) + 0.1;
      T.flatten(x, z, R * 0.82, y - 0.12, hw + 1.6);
      this.houses.push({ x, y, z, yaw, v, R });
      this.avoid.push({ x, z, r: R + 1.2 });
      const c = Math.cos(yaw),
        s = Math.sin(yaw),
        L = dim[0] / 2 - dim[1] / 2 + 0.4;
      for (const k of [-L, 0, L]) this._solid(x + c * k, z - s * k, dim[1] / 2 + 0.2, y);
      return true;
    };
    // 聚落：沿路两侧成簇
    const nV = Math.max(2, Math.round(t.len / 620));
    for (let k = 0; k < nV; k++) {
      const s0 = ((k + r.range(0.15, 0.85)) / nV) * t.len,
        cnt = r.int(5, 9);
      for (let i = 0, g = 0; i < cnt && g < 60; g++) {
        const s = t.wrapS(s0 + r.range(-75, 75)),
          sd = r.sign(),
          row = r.chance(0.3) ? 1 : 0,
          lat = sd * (hw + 8 + r.range(0, 4) + row * 15);
        t.pos(s, lat, o);
        if (o.bridge || o.junction) continue;
        const yaw = Math.atan2(-(o.x - o.px), -(o.z - o.pz)) + r.gauss() * 0.1;
        if (place(o.px, o.pz, yaw, r.int(0, 2))) i++;
      }
    }
    // 地标
    this.marks = [];
    const mark = (kind, R, f, tries = 500) => {
      let best = null,
        bs = -1e9;
      for (let i = 0; i < tries; i++) {
        const s = r.range(0, t.len),
          lat = r.sign() * r.range(f.min, f.max);
        t.pos(s, lat, o);
        const x = o.px,
          z = o.pz;
        if (Math.max(Math.abs(x), Math.abs(z)) > 940) continue;
        const h = T.heightAt(x, z);
        if (h < 1.0 || T.roadDist(x, z) < R + hw + 3) continue;
        const sc = f.score(x, z, h);
        if (sc > bs) {
          bs = sc;
          best = { x, z, h };
        }
      }
      if (best && bs > -50) {
        T.flatten(best.x, best.z, R, best.h, hw + 1.6);
        this.marks.push({ kind, x: best.x, y: best.h, z: best.z, yaw: r.range(0, TAU) });
        this.avoid.push({ x: best.x, z: best.z, r: R + 2 });
        this._solid(best.x, best.z, R * 0.55, best.h);
        return best;
      }
      return null;
    };
    const wet = (x, z, d) => {
      let c = 0;
      for (let k = 0; k < 8; k++) if (T.heightAt(x + Math.cos(k * 0.785) * d, z + Math.sin(k * 0.785) * d) < -0.3) c++;
      return c;
    };
    if (b === undefined) return;
    const vil = b.village;
    if (vil === 'coast') {
      this.lh = mark('lighthouse', 6, {
        min: 24,
        max: 150,
        score: (x, z, h) => wet(x, z, 34) * 3 + Math.min(h, 14) - Math.max(0, h - 22) * 0.4,
      });
    }
    if (vil === 'jiangnan') {
      this.pg = mark('pagoda', 10, { min: 60, max: 320, score: (x, z, h) => Math.min(h, 40) - T.slopeAt(x, z) * 30 });
      for (let k = 0; k < 3; k++)
        mark(
          'pavilion',
          4.4,
          {
            min: hw + 9,
            max: 40,
            score: (x, z, h) =>
              wet(x, z, 14) * 4 -
              Math.abs(h - 2) * 2 -
              T.slopeAt(x, z) * 20 +
              (this.marks.some((q) => Math.hypot(q.x - x, q.z - z) < 160) ? -80 : 0),
          },
          300,
        );
    }
    if (vil === 'desert')
      for (let k = 0; k < 2; k++)
        mark(
          'windpump',
          2.4,
          {
            min: hw + 12,
            max: 60,
            score: (x, z) => 10 - T.slopeAt(x, z) * 60 + (this.marks.some((q) => Math.hypot(q.x - x, q.z - z) < 260) ? -80 : 0),
          },
          200,
        );
    // 电线杆
    this.poles = [];
    if (vil === 'coast' || vil === 'desert' || w.def.biome === 'autumn') {
      const sd = r.sign(),
        off = hw + 5.2;
      let run = [];
      const commitRun = () => {
        if (run.length < 2) return;
        this.poles.push(run);
        for (const p of run) {
          this.avoid.push({ x: p.x, z: p.z, r: 1.6 });
          this._solid(p.x, p.z, 0.16, p.y);
        }
      };
      for (let s = r.range(0, 20); s < t.len - 12; s += 34) {
        t.pos(s, sd * off, o);
        const h = T.heightAt(o.px, o.pz);
        const bad =
          o.bridge ||
          o.junction ||
          h < 0.6 ||
          T.roadDist(o.px, o.pz) < hw + 3.2 ||
          this.houses.some((q) => Math.hypot(q.x - o.px, q.z - o.pz) < q.R + 0.8) ||
          Math.abs(o.k) > 0.05;
        if (bad) {
          commitRun();
          run = [];
          continue;
        }
        run.push({ x: o.px, y: h, z: o.pz, yaw: Math.atan2(-o.tx, -o.tz) });
      }
      commitRun();
    }
    // 路灯：聚落附近与起终点附近常设，夜间全线加密
    this.lamps = [];
    const night = w.def.tod === 'night';
    for (let s = 10; s < t.len; s += 32) {
      t.pos(s, 0, o);
      const near = this.houses.some((q) => Math.hypot(q.x - o.x, q.z - o.z) < 46) || s < 60 || s > t.len - 60;
      if (!near && !(s % 96 < 32)) continue;
      const sd = Math.round(s / 32) % 2 ? 1 : -1;
      t.pos(s, sd * (hw + (o.bridge ? 0.62 : 1.5)), o);
      const y = o.bridge ? o.py : T.heightAt(o.px, o.pz);
      if (o.over || o.tunnel || o.junction) continue;
      let bad = false;
      if (T.roadDist(o.px, o.pz) < hw + 0.8 && !o.bridge) bad = true;
      if (bad) continue;
      this.lamps.push({ x: o.px, y, z: o.pz, yaw: Math.atan2(-(o.x - o.px), -(o.z - o.pz)) });
      T.splatLight(o.px * 0.72 + o.x * 0.28, o.pz * 0.72 + o.z * 0.28, 15, 0.95);
      if (!o.bridge) this._solid(o.px, o.pz, 0.09, y);
      this.avoid.push({ x: o.px, z: o.pz, r: 1 });
    }
    for (const h of this.houses) T.splatLight(h.x, h.z, h.R + 5, 0.42);
    if (night) t.pos(0, 0, o);
    this._crowdPlan(o);
  }
  _crowdPlan(o) {
    const { w, r } = this,
      t = w.track,
      T = w.terrain,
      hw = t.hw,
      q = this.app.q.crowd;
    this.crowd = [];
    this.barriers = [];
    const put = (s, lat) => {
      t.pos(t.wrapS(s), lat, o);
      if (o.bridge || o.junction || o.over) return;
      const y = Math.max(T.heightAt(o.px, o.pz), -5);
      if (y < 0.4 || T.roadDist(o.px, o.pz) < hw + 1.1) return;
      this.crowd.push({
        x: o.px,
        y,
        z: o.pz,
        yaw: Math.atan2(-(o.x - o.px), -(o.z - o.pz)) + r.gauss() * 0.3,
        k: r.next(),
        c: r.next(),
      });
    };
    const zone = (s0, s1, n) => {
      for (let i = 0; i < n * q; i++) put(r.range(s0, s1), r.sign() * (hw + 2.35 + Math.abs(r.gauss()) * 0.9));
    };
    const F = t.closed ? 0 : t.finishS,
      St = t.startS;
    zone(F - 62, F + 34, 150);
    if (!t.closed) zone(St - 20, St + 30, 60);
    for (let k = 0; k < Math.round(t.len / 260); k++) {
      const s = r.range(60, t.len - 60);
      zone(s, s + 9, 12);
    }
    for (const s of [-1, 1])
      for (let d = -64; d < 36; d += 2.3) {
        const q2 = t.wrapS(F + d);
        t.pos(q2, s * (hw + 1.45), o);
        if (o.bridge || o.junction) continue;
        const y = T.heightAt(o.px, o.pz);
        if (T.roadDist(o.px, o.pz) < hw + 0.8 || y < 0) continue;
        this.barriers.push({ x: o.px, y: Math.max(y, o.py - 0.25), z: o.pz, yaw: Math.atan2(-o.tx, -o.tz) });
      }
    this.avoid.push(
      ...[-60, -45, -30, -15, 0, 15, 30].flatMap((d) =>
        [-1, 1].map((s) => {
          t.pos(t.wrapS(F + d), s * (hw + 4), o);
          return { x: o.px, z: o.pz, r: 7 };
        }),
      ),
    );
  }

  build() {
    const { app } = this;
    this.hm = houseMat(app.tg);
    this.disp.push(this.hm);
    this.pm = propMaterial();
    this.disp.push(this.pm);
    this._houses();
    this._lampsPoles();
    this._boats();
    this._turbines();
    this._event();
    this._crowd();
    this._birds();
    this._fence();
  }
  _inst(g, mat, list, o = {}) {
    if (!list.length) {
      g.dispose();
      return null;
    }
    const m = new THREE.InstancedMesh(g, mat, list.length),
      M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      P = V(),
      Sc = V(1, 1, 1),
      U = V(0, 1, 0);
    list.forEach((e, i) => {
      Q.setFromAxisAngle(U, e.yaw || 0);
      if (e.q) Q.premultiply(e.q);
      m.setMatrixAt(i, M.compose(P.set(e.x, e.y, e.z), Q, Sc.setScalar(e.s || 1)));
    });
    m.castShadow = o.cast ?? true;
    m.receiveShadow = true;
    m.computeBoundingSphere();
    this.group.add(m);
    this.disp.push(g);
    return m;
  }
  _add(g, mat, cast = true) {
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    this.group.add(m);
    this.disp.push(g);
    return m;
  }
  _houses() {
    const f = HOUSES[this.w.biome.village] || HOUSES.coast,
      r = this.r;
    for (let v = 0; v < 3; v++) {
      const L = this.houses.filter((h) => h.v === v);
      if (L.length) this._inst(f(r, v).g, this.hm, L);
    }
    for (const m of this.marks) {
      const g = LAND[m.kind]();
      const e = this._add(g, this.hm);
      e.position.set(m.x, m.y, m.z);
      e.rotation.y = m.yaw;
      if (m.kind === 'windpump') this._pumpBlades(e);
      if (m.kind === 'lighthouse') this._beam(m);
    }
  }
  _pumpBlades(e) {
    const L = [];
    for (let i = 0; i < 16; i++) {
      const g = new THREE.BoxGeometry(0.28, 1.35, 0.02);
      g.rotateY(0.45);
      g.translate(0, 0.95, 0);
      g.rotateZ((i / 16) * TAU);
      L.push({ g, c: 0xb9b4aa, m: [0.7, 0.45, 0] });
    }
    const m = new THREE.Mesh(merge(L), this.pm);
    m.position.set(0, 9.95, -0.72);
    m.castShadow = true;
    e.add(m);
    this.disp.push(m.geometry);
    this.anim.push((t, dt) => {
      m.rotation.z += dt * 1.6;
    });
  }
  _beam(m) {
    const g = new THREE.ConeGeometry(9, 150, 24, 1, true);
    g.translate(0, -75, 0);
    g.rotateX(Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...G },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader:
        'varying float vZ; varying vec3 vN, vW; void main() { vZ = -position.z / 150.0; vN = mat3( modelMatrix ) * normal; vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader:
        '#include <common>\nvarying float vZ; varying vec3 vN, vW; void main() { float f = abs( dot( normalize( vN ), normalize( cameraPosition - vW ) ) ); gl_FragColor = vec4( vec3( 1.0, 0.92, 0.7 ) * f * f * pow( 1.0 - abs( vZ ), 1.6 ) * 0.10 * uNight, 1.0 ); }',
    });
    const a = new THREE.Group();
    a.position.set(m.x, m.y + 19, m.z);
    for (const s of [0, Math.PI]) {
      const k = new THREE.Mesh(g, mat);
      k.rotation.y = s;
      k.frustumCulled = false;
      k.renderOrder = 940;
      a.add(k);
    }
    this.group.add(a);
    this.disp.push(g, mat);
    this.anim.push((t, dt) => {
      a.visible = G.uNight.value > 0.01;
      a.rotation.y += dt * 0.55;
    });
  }

  _lampsPoles() {
    const cy = (r0, r1, h, x, y, z, c, m, s = 8) => {
      const g = new THREE.CylinderGeometry(r1, r0, h, s);
      g.translate(x, y + h / 2, z);
      return { g, c, m };
    };
    const jn = this.w.biome.village === 'jiangnan';
    const lampG = merge(
      jn
        ? [
            cy(0.07, 0.055, 3.4, 0, -0.3, 0, 0x2a2624, [0.3, 0.6, 0]),
            { g: new THREE.BoxGeometry(0.06, 0.06, 0.9).translate(0, 3.05, -0.4), c: 0x2a2624, m: [0.3, 0.6, 0] },
            cy(0.1, 0.2, 0.22, 0, 2.36, -0.75, [0.95, 0.18, 0.06], [0, 0.6, 1.5], 12),
            cy(0.2, 0.1, 0.22, 0, 2.58, -0.75, [0.95, 0.18, 0.06], [0, 0.6, 1.5], 12),
            cy(0.09, 0.09, 0.06, 0, 2.8, -0.75, 0x6a4a18, [0.6, 0.4, 0]),
          ]
        : [
            cy(0.075, 0.045, 5.2, 0, -0.3, 0, 0x5c6266, [0.6, 0.45, 0]),
            cy(0.12, 0.1, 0.5, 0, -0.3, 0, 0x4c5256, [0.6, 0.5, 0]),
            {
              g: new THREE.CylinderGeometry(0.028, 0.034, 1.7, 7).rotateX(Math.PI / 2 - 0.12).translate(0, 4.95, -0.82),
              c: 0x5c6266,
              m: [0.6, 0.45, 0],
            },
            { g: new THREE.BoxGeometry(0.2, 0.07, 0.52).translate(0, 5.04, -1.75), c: 0x4c5256, m: [0.5, 0.5, 0] },
            { g: new THREE.BoxGeometry(0.15, 0.02, 0.42).translate(0, 4.995, -1.75), c: [1, 0.72, 0.36], m: [0, 0.5, 3.0] },
          ],
    );
    this._inst(lampG, this.pm, this.lamps);
    if (!this.poles.length) return;
    const wd = 0x5b4a3a,
      all = this.poles.flat();
    const insul = [];
    for (const x of [-0.95, -0.5, 0.5, 0.95]) insul.push(cy(0.035, 0.025, 0.16, x, 7.55, 0, 0x9fb0a8, [0.1, 0.2, 0], 7));
    this._inst(
      merge([
        cy(0.15, 0.1, 8.6, 0, -0.6, 0, wd, [0, 0.9, 0], 9),
        { g: new THREE.BoxGeometry(2.2, 0.12, 0.1).translate(0, 7.45, 0), c: 0x54453a, m: [0, 0.9, 0] },
        ...insul,
        { g: new THREE.CylinderGeometry(0.17, 0.17, 0.6, 10).translate(0.28, 6.5, 0), c: 0x7d8688, m: [0.4, 0.5, 0] },
      ]),
      this.pm,
      all,
    );
    const P = [];
    for (const run of this.poles)
      for (let i = 0; i < run.length - 1; i++) {
        const a = run[i],
          b = run[i + 1];
        for (const x of [-0.95, -0.5, 0.5, 0.95]) {
          const f = (p) => V(p.x + Math.cos(p.yaw) * x, p.y + 7.72, p.z - Math.sin(p.yaw) * x),
            A = f(a),
            B = f(b);
          let pr = A;
          for (let k = 1; k <= 8; k++) {
            const t = k / 8,
              q = A.clone().lerp(B, t);
            q.y -= 0.85 * 4 * t * (1 - t);
            P.push(pr.x, pr.y, pr.z, q.x, q.y, q.z);
            pr = q;
          }
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    const lm = new THREE.LineBasicMaterial({ color: 0x15161a, transparent: true, opacity: 0.75 });
    const l = new THREE.LineSegments(g, lm);
    this.group.add(l);
    this.disp.push(g, lm);
  }
  _boats() {
    const { w, r } = this;
    if (!w.hasWater) return;
    const T = w.terrain,
      t = w.track,
      o = {},
      L = [];
    for (let i = 0; i < 900 && L.length < 13; i++) {
      t.pos(r.range(0, t.len), r.sign() * r.range(22, 230), o);
      const x = o.px,
        z = o.pz;
      if (
        Math.max(Math.abs(x), Math.abs(z)) > 1000 ||
        T.heightAt(x, z) > -1.3 ||
        T.heightAt(x + 6, z) > -0.9 ||
        T.heightAt(x - 6, z) > -0.9 ||
        T.heightAt(x, z + 6) > -0.9
      )
        continue;
      if (T.roadDist(x, z) < 18 || t.locate(x, z, -1, {}).lat ** 2 < 260 || L.some((q) => Math.hypot(q.x - x, q.z - z) < 24))
        continue;
      L.push({ x, z, yaw: r.range(0, TAU), k: r.next(), c: r.next() });
    }
    const hull = (Ln, B, H, c, m = [0, 0.4, 0]) => {
      const g = new THREE.BufferGeometry(),
        P = [],
        I = [],
        C = [];
      const n = 14,
        col = S(c);
      for (let i = 0; i <= n; i++) {
        const u = i / n,
          z = lerp(-Ln / 2, Ln / 2, u),
          w2 = (B / 2) * Math.pow(Math.sin(Math.PI * clamp(0.04 + u * 0.72 + 0.0, 0, 1)), 0.75),
          sh = H * (1 + 0.35 * Math.pow(1 - u, 3));
        for (const [x, y] of [
          [-w2, sh],
          [-w2 * 0.86, 0.05],
          [0, -H * 0.55],
          [w2 * 0.86, 0.05],
          [w2, sh],
          [w2 * 0.9, sh],
          [0, sh - 0.14],
          [-w2 * 0.9, sh],
        ]) {
          P.push(x, y, z);
          C.push(...(y < 0.12 && y > -9 ? (y > 0 ? col : [0.25, 0.05, 0.04]) : col));
        }
      }
      for (let i = 0; i < n; i++)
        for (let k = 0; k < 8; k++) {
          const a = i * 8 + k,
            b = i * 8 + ((k + 1) % 8);
          I.push(a, b, a + 8, b, b + 8, a + 8);
        }
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.setIndex(I);
      g.computeVertexNormals();
      return { g, m };
    };
    const bx = (a, b, c, x, y, z, col, m = [0, 0.7, 0], ry = 0) => {
      const g = new THREE.BoxGeometry(a, b, c);
      if (ry) g.rotateY(ry);
      g.translate(x, y, z);
      return { g, c: col, m };
    };
    const sail = (pts, col) => {
      const g = new THREE.BufferGeometry();
      const P = [],
        I = [],
        N = 8;
      const [A, B, C] = pts;
      for (let i = 0; i <= N; i++)
        for (let j = 0; j <= N - i; j++) {
          const a = i / N,
            b = j / N,
            c = 1 - a - b;
          const bl = 27 * a * b * c * 0.35;
          P.push(A[0] * a + B[0] * b + C[0] * c + bl, A[1] * a + B[1] * b + C[1] * c, A[2] * a + B[2] * b + C[2] * c);
        }
      let k = 0;
      for (let i = 0; i < N; i++) {
        const row = N - i + 1;
        for (let j = 0; j < row - 1; j++) {
          I.push(k + j, k + j + 1, k + row + j);
          if (j < row - 2) I.push(k + j + 1, k + row + j + 1, k + row + j);
        }
        k += row;
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setIndex(I);
      g.computeVertexNormals();
      return { g, c: col, m: [0, 0.9, 0] };
    };
    const vil = w.biome.village;
    const kinds =
      vil === 'coast'
        ? [
            merge([
              hull(7.6, 2.4, 0.75, '#e9e7e1'),
              bx(1.5, 0.5, 2.4, 0, 0.95, 0.3, 0xd9d4c8),
              { g: new THREE.CylinderGeometry(0.05, 0.07, 9.4, 8).translate(0, 5.2, -0.5), c: 0xc9c4b8, m: [0.5, 0.4, 0] },
              bx(0.07, 0.07, 3.5, 0, 1.55, 1.3, 0xb9a27c),
              sail(
                [
                  [0, 9.6, -0.45],
                  [0, 1.7, 2.95],
                  [0, 1.7, -0.42],
                ],
                0xf3efe6,
              ),
              sail(
                [
                  [0, 8.6, -0.6],
                  [0, 1.2, -0.7],
                  [0, 1.1, -3.5],
                ],
                0xf6f3ec,
              ),
            ]),
            merge([
              hull(6.4, 2.3, 0.85, '#2c6a86'),
              bx(1.5, 1.35, 1.6, 0, 1.4, 0.9, 0xeae6da),
              bx(1.7, 0.1, 1.9, 0, 2.1, 0.9, 0xb23a2a),
              bx(1.35, 0.5, 0.05, 0, 1.65, 0.08, 0x1a2428, [0.2, 0.1, 0]),
              { g: new THREE.CylinderGeometry(0.03, 0.04, 2.6, 7).translate(0, 3.1, 1.3), c: 0x6a5a48, m: [0, 0.8, 0] },
              bx(0.6, 0.4, 0.8, 0.4, 0.75, -1.2, 0xc98a3a),
            ]),
          ]
        : vil === 'jiangnan'
          ? [
              merge([
                hull(5.8, 1.35, 0.42, '#2a2420'),
                ...[0, 1, 2].map((i) => {
                  const g = new THREE.CylinderGeometry(0.72, 0.72, 1.15, 12, 1, true, -Math.PI / 2, Math.PI);
                  g.rotateX(Math.PI / 2);
                  g.translate(0, 0.42, -0.95 + i * 1.0);
                  return { g, c: i % 2 ? 0x2b2723 : 0x37312b, m: [0, 0.8, 0] };
                }),
                bx(0.04, 0.04, 2.8, 0.55, 0.62, 2.4, 0x6a5238, [0, 0.8, 0], 0.3),
              ]),
            ]
          : [
              merge([
                hull(4.2, 1.35, 0.42, '#8a4a28'),
                bx(1.1, 0.05, 0.28, 0, 0.36, 0.2, 0xb98a58),
                bx(1.0, 0.05, 0.28, 0, 0.36, 1.2, 0xb98a58),
                bx(0.05, 0.05, 2.4, 0.75, 0.55, 0.3, 0xc9a474, [0, 0.8, 0], 0.5),
                bx(0.05, 0.05, 2.4, -0.75, 0.55, 0.3, 0xc9a474, [0, 0.8, 0], -0.5),
              ]),
            ];
    const pm2 = propMaterial({ side: THREE.DoubleSide, submerged: !!t.tunnel });
    this.disp.push(pm2);
    kinds.forEach((g) => this.disp.push(g));
    L.forEach((b) => {
      const m = new THREE.Mesh(kinds[Math.floor(b.k * 0.999 * kinds.length)], pm2);
      m.position.set(b.x, 0, b.z);
      m.rotation.y = b.yaw;
      m.castShadow = true;
      this.group.add(m);
      const A = w.biome.water.wave;
      this.anim.push((t2) => {
        const p = t2 * 0.9 + b.c * 20;
        m.position.y = 0.09 * A * Math.sin(p) + 0.02;
        m.rotation.x = 0.035 * (0.3 + A) * Math.sin(p * 0.83 + 1);
        m.rotation.z = 0.05 * (0.3 + A) * Math.sin(p * 0.67);
      });
    });
  }
  _turbines() {
    // 远山上的风力发电机
    const { w, r } = this,
      vil = w.biome.village;
    if (vil !== 'coast' && vil !== 'desert') return;
    const T = w.terrain;
    const L = [];
    for (let i = 0; i < 700 && L.length < 7; i++) {
      const a = r.range(0, TAU),
        d = r.range(420, 1500),
        x = Math.cos(a) * d,
        z = Math.sin(a) * d,
        h = T.heightAt(x, z);
      if (h < 22 || T.roadDist(x, z) < 60 || L.some((q) => Math.hypot(q.x - x, q.z - z) < 130)) continue;
      L.push({ x, y: h, z, sp: r.range(0.9, 1.3), ph: r.range(0, 6) });
    }
    if (!L.length) return;
    const tw = new THREE.CylinderGeometry(0.9, 1.7, 46, 14);
    tw.translate(0, 22, 0);
    const na = new THREE.BoxGeometry(2.0, 2.1, 5.6);
    na.translate(0, 46, 0.6);
    const yaw = 0.6;
    this._inst(
      merge([
        { g: tw, c: 0xe6e8ea, m: [0.05, 0.45, 0] },
        { g: na, c: 0xe6e8ea, m: [0.05, 0.45, 0] },
      ]),
      this.pm,
      L.map((q) => ({ ...q, yaw })),
    );
    const bl = [];
    for (let k = 0; k < 3; k++) {
      const g = new THREE.CylinderGeometry(0.12, 0.95, 24, 8);
      g.scale(1, 1, 0.22);
      g.translate(0, 13, 0);
      g.rotateZ((k / 3) * TAU);
      bl.push({ g, c: 0xeceef0, m: [0.05, 0.4, 0] });
    }
    bl.push({ g: new THREE.SphereGeometry(1.15, 12, 8), c: 0xe0e2e4, m: [0.05, 0.4, 0] });
    const g = merge(bl);
    this.disp.push(g);
    for (const q of L) {
      const m = new THREE.Mesh(g, this.pm);
      m.position.set(q.x - Math.sin(yaw) * 2.6, q.y + 46, q.z - Math.cos(yaw) * 2.6);
      m.rotation.order = 'YXZ';
      m.rotation.y = yaw;
      m.castShadow = true;
      this.group.add(m);
      this.anim.push((t) => {
        m.rotation.z = t * q.sp + q.ph;
      });
    }
  }
  _event() {
    // 围栏广告、刀旗
    if (!this.barriers.length) return;
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const x = c.getContext('2d');
    const f = (s) => `${s}px "Pelican Display","PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif`;
    const ad = [
      ['#12344d', '#f7c843', '环鹕赛'],
      ['#d8452e', '#fff6e4', '沙丁鱼能量胶'],
      ['#f4efe4', '#1c5d73', '蹼蹼牌脚踏'],
      ['#1f7a6a', '#f4efe4', '白帆轮组'],
      ['#f7c843', '#12344d', '大嘴渔获铺'],
      ['#2b2d33', '#f4efe4', '海盐水壶'],
      ['#1c5d73', '#ffffff', 'TOUR DE PELICAN'],
      ['#e9e2d2', '#d8452e', '顺风气象台'],
    ];
    ad.forEach(([b, t, s], i) => {
      const X = (i % 2) * 512,
        Y = Math.floor(i / 2) * 128;
      x.fillStyle = b;
      x.fillRect(X, Y, 512, 128);
      x.fillStyle = t;
      x.font = f(s.length > 9 ? 52 : 72);
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(s, X + 256, Y + 68);
      x.fillRect(X, Y, 512, 7);
      x.fillRect(X, Y + 121, 512, 7);
    });
    const tx = new THREE.CanvasTexture(c);
    tx.colorSpace = THREE.SRGBColorSpace;
    tx.anisotropy = 8;
    this.disp.push(tx);
    const tube = (a, b, r2 = 0.018) => {
      const d = b.clone().sub(a),
        g = new THREE.CylinderGeometry(r2, r2, d.length(), 6);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize()));
      g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      return { g, c: 0xa8adb0, m: [0.85, 0.35, 0] };
    };
    const fr = [
      tube(V(0, 0.98, -1.1), V(0, 0.98, 1.1)),
      tube(V(0, 0.18, -1.1), V(0, 0.18, 1.1)),
      tube(V(0, 0, -1.1), V(0, 0.98, -1.1)),
      tube(V(0, 0, 1.1), V(0, 0.98, 1.1)),
      tube(V(-0.3, 0.01, -0.8), V(0.3, 0.01, -0.8)),
      tube(V(-0.3, 0.01, 0.8), V(0.3, 0.01, 0.8)),
    ];
    for (let i = 1; i < 12; i++) fr.push(tube(V(0, 0.18, -1.1 + i * 0.183), V(0, 0.98, -1.1 + i * 0.183), 0.007));
    this._inst(merge(fr), this.pm, this.barriers);
    const pg = new THREE.PlaneGeometry(2.1, 0.66);
    pg.rotateY(Math.PI / 2);
    pg.translate(0, 0.57, 0);
    const mk = () =>
      patch(new THREE.MeshStandardMaterial({ map: tx, roughness: 0.7, side: THREE.DoubleSide }), {
        key: 'ad',
        vHead: 'varying vec2 vAd;',
        vBegin:
          'float ai = floor( mod( float( gl_InstanceID ) * 0.5 + 0.01, 8.0 ) ); vAd = ( vec2( mod( ai, 2.0 ), 3.0 - floor( ai * 0.5 ) ) + uv ) * vec2( 0.5, 0.25 );',
        fHead: 'varying vec2 vAd;',
        fColor:
          'diffuseColor.rgb = texture2D( map, gl_FrontFacing ? vAd : vec2( ( floor( vAd.x * 2.0 ) + 1.0 - fract( vAd.x * 2.0 ) ) * 0.5, vAd.y ) ).rgb;',
      });
    const am = mk();
    this.disp.push(am);
    this._inst(
      pg,
      am,
      this.barriers.map((b) => ({ ...b })),
      { cast: false },
    );
    // 刀旗
    const fg = new THREE.PlaneGeometry(0.78, 3.0, 8, 12);
    fg.translate(0.42, 2.45, 0);
    const cl = ['#f7c843', '#d8452e', '#1c5d73', '#1f7a6a'].map(S);
    const fm = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.75 }), {
      key: 'flag',
      vHead: 'varying vec2 vFu; varying float vFi;',
      vBegin:
        'vFu = uv; vFi = mod( float( gl_InstanceID ), 4.0 ); { float a = uv.x; float w = uTime * 7.0 + float( gl_InstanceID ) * 2.1; transformed.z += a * ( 0.10 * sin( w - position.x * 5.0 - position.y * 1.7 ) + 0.05 * sin( w * 1.7 + position.y * 4.0 ) ) * uWind.z; float top = smoothstep( 2.9, 3.95, position.y ); transformed.x *= 1.0 - top * 0.55 * a; }',
      fHead: 'varying vec2 vFu; varying float vFi;',
      fColor: `vec3 fc = vFi < 0.5 ? vec3( ${cl[0].map((v) => v.toFixed(3))} ) : vFi < 1.5 ? vec3( ${cl[1].map((v) => v.toFixed(3))} ) : vFi < 2.5 ? vec3( ${cl[2].map((v) => v.toFixed(3))} ) : vec3( ${cl[3].map((v) => v.toFixed(3))} ); float st = step( 0.5, fract( vFu.y * 3.0 + vFu.x * 0.6 ) ); diffuseColor.rgb = mix( fc, vec3( 0.86, 0.84, 0.78 ), st * step( 0.62, vFu.y ) * 0.0 + step( abs( fract( vFu.y * 1.0 + vFu.x * 0.35 ) - 0.32 ), 0.07 ) );`,
      fLight:
        'reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * diffuseColor.rgb * max( 0.0, -dot( normal, directLight.direction ) ) * 0.6;',
    });
    this.disp.push(fm);
    const fl = this.barriers
      .filter((_, i) => i % 9 === 4)
      .map((b) => {
        const t = this.w.track,
          o = t.locate(b.x, b.z, -1, {});
        const sd = Math.sign(o.lat);
        return { x: b.x - o.tz * sd * 0.55, y: b.y, z: b.z + o.tx * sd * 0.55, yaw: b.yaw + (sd > 0 ? 0 : Math.PI) };
      });
    this._inst(fg, fm, fl);
    const pl = new THREE.CylinderGeometry(0.02, 0.03, 4.2, 7);
    pl.translate(0, 2.0, 0);
    this._inst(merge([{ g: pl, c: 0x222428, m: [0.3, 0.4, 0] }]), this.pm, fl);
  }
  _crowd() {
    // 观众：鸭、企鹅、火烈鸟，会随选手经过而蹦跳
    if (!this.crowd.length) return;
    const L = (pts, n, c, m = [0, 0.85, 0]) => {
      const g = new THREE.LatheGeometry(
        pts.map(([r, y]) => new THREE.Vector2(r, y)),
        n,
      );
      return { g, c, m };
    };
    const sp = (r, x, y, z, c, sx = 1, sy = 1, sz = 1, seg = 10) => {
      const g = new THREE.SphereGeometry(r, seg, 8);
      g.scale(sx, sy, sz);
      g.translate(x, y, z);
      return { g, c, m: [0, 0.8, 0] };
    };
    const co = (r, h, x, y, z, c, rx = -Math.PI / 2, sx = 1, sy = 1) => {
      const g = new THREE.ConeGeometry(r, h, 8);
      g.scale(sx, 1, sy);
      g.rotateX(rx);
      g.translate(x, y, z);
      return { g, c, m: [0, 0.5, 0] };
    };
    const ey = (x, y, z, r = 0.013) => [sp(r, x, y, z, 0x060606, 1, 1, 1, 6), sp(r, -x, y, z, 0x060606, 1, 1, 1, 6)];
    const fl = (x, y, z) => {
      const p = new THREE.CylinderGeometry(0.007, 0.007, 0.55, 4);
      p.translate(x, y + 0.2, z);
      const f = new THREE.PlaneGeometry(0.3, 0.18, 2, 1);
      f.translate(x + 0.155, y + 0.38, z);
      return [
        { g: p, c: 0x8a6a40, m: [0, 0.8, 0] },
        { g: f, c: [0.92, 0.45, 0.04], m: [0, 0.8, 0] },
      ];
    };
    const duck = merge([
      sp(0.17, 0, 0.3, 0.03, [1, 1, 1], 0.92, 0.85, 1.35, 14),
      co(0.1, 0.18, 0, 0.36, 0.3, [0.9, 0.9, 0.9], Math.PI / 2 - 0.5),
      sp(0.075, 0, 0.46, -0.13, [1, 1, 1], 1, 1.5, 1),
      sp(0.092, 0, 0.585, -0.16, [0.05, 0.2, 0.1], 1, 0.95, 1.08, 12),
      co(0.045, 0.13, 0, 0.57, -0.29, 0xe89a22, -Math.PI / 2, 1.15, 0.5),
      ...ey(0.075, 0.605, -0.205),
      sp(0.13, 0.15, 0.31, 0.05, [0.72, 0.66, 0.58], 0.35, 0.7, 1.4),
      sp(0.13, -0.15, 0.31, 0.05, [0.72, 0.66, 0.58], 0.35, 0.7, 1.4),
      sp(0.05, 0.07, 0.03, -0.02, 0xe88a22, 1, 0.35, 1.5),
      sp(0.05, -0.07, 0.03, -0.02, 0xe88a22, 1, 0.35, 1.5),
      ...fl(0.2, 0.34, -0.1),
    ]);
    const peng = merge([
      L(
        [
          [0.001, 0.04],
          [0.14, 0.06],
          [0.185, 0.22],
          [0.175, 0.42],
          [0.12, 0.58],
          [0.001, 0.62],
        ],
        14,
        0x15171d,
      ),
      sp(0.155, 0, 0.3, -0.055, 0xf0eee6, 0.95, 1.45, 0.95, 14),
      sp(0.112, 0, 0.68, -0.005, 0x15171d, 1, 1, 1.02, 14),
      sp(0.05, 0.062, 0.665, -0.068, 0xf0c25a, 0.6, 1.1, 0.7),
      sp(0.05, -0.062, 0.665, -0.068, 0xf0c25a, 0.6, 1.1, 0.7),
      co(0.026, 0.12, 0, 0.675, -0.15, 0xd87a22),
      ...ey(0.062, 0.715, -0.088),
      sp(0.05, 0.2, 0.38, 0, 0x15171d, 0.4, 2.8, 1),
      sp(0.05, -0.2, 0.38, 0, 0x15171d, 0.4, 2.8, 1),
      sp(0.06, 0.08, 0.03, -0.06, 0xe08a2a, 1, 0.35, 1.4),
      sp(0.06, -0.08, 0.03, -0.06, 0xe08a2a, 1, 0.35, 1.4),
      ...fl(-0.24, 0.42, -0.06),
    ]);
    const neck = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([V(0, 0.8, -0.16), V(0, 0.92, -0.27), V(0, 1.08, -0.22), V(0, 1.22, -0.14), V(0, 1.33, -0.18)]),
      14,
      0.028,
      8,
    );
    const pk = [1.0, 0.42, 0.4];
    const flam = merge([
      sp(0.15, 0, 0.78, 0.05, pk, 0.85, 0.85, 1.35, 14),
      co(0.09, 0.22, 0, 0.78, 0.3, pk, Math.PI / 2 - 0.2),
      { g: neck, c: pk, m: [0, 0.85, 0] },
      sp(0.045, 0, 1.345, -0.205, pk, 0.9, 1, 1.3),
      co(0.022, 0.09, 0, 1.325, -0.285, 0xe8dcd0, -Math.PI / 2 - 0.5),
      co(0.019, 0.05, 0, 1.285, -0.315, 0x1a1a1a, -Math.PI + 0.2),
      ...ey(0.036, 1.355, -0.225, 0.008),
      { g: new THREE.CylinderGeometry(0.01, 0.01, 0.66, 6).translate(0.05, 0.33, 0.03), c: 0xd98a8a, m: [0, 0.6, 0] },
      { g: new THREE.CylinderGeometry(0.01, 0.01, 0.66, 6).translate(-0.05, 0.33, 0.03), c: 0xd98a8a, m: [0, 0.6, 0] },
      sp(0.035, 0.05, 0.02, 0, 0xd98a8a, 1, 0.3, 1.6),
      sp(0.035, -0.05, 0.02, 0, 0xd98a8a, 1, 0.3, 1.6),
      sp(0.11, 0.115, 0.8, 0.08, [0.9, 0.25, 0.25], 0.32, 0.75, 1.5),
      sp(0.11, -0.115, 0.8, 0.08, [0.9, 0.25, 0.25], 0.32, 0.75, 1.5),
    ]);
    this.uFocus = { value: V(0, -99, 0) };
    const mat = patch(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide }),
      {
        key: 'crowd',
        uniforms: { uFo: this.uFocus },
        vHead: 'attribute vec3 aMat; uniform vec3 uFo; varying vec3 vMatP;',
        vBegin:
          'vMatP = aMat; { float id = float( gl_InstanceID ); float h = h11( id * 7.13 ); vec3 ip = instanceMatrix[ 3 ].xyz; float ex = 0.25 + 1.0 * ( 1.0 - smoothstep( 6.0, 34.0, distance( ip.xz, uFo.xz ) ) ); float p = uTime * ( 5.0 + 3.0 * h ) + h * 40.0; float j = pow( abs( sin( p ) ), 1.3 ) * 0.20 * ex; float sq = 1.0 + 0.10 * ex * cos( p * 2.0 ); transformed.y *= sq; transformed.xz *= 2.0 - sq; transformed.y += j; float sw = sin( p * 0.5 + h * 9.0 ) * 0.14 * ex; transformed.x += transformed.y * sw * 0.5; float yw = sin( uTime * 0.7 + h * 30.0 ) * 0.35 * step( 0.4, transformed.y ); transformed.xz = mat2( cos( yw ), -sin( yw ), sin( yw ), cos( yw ) ) * transformed.xz; }',
        fHead: 'varying vec3 vMatP;',
        fRough: 'roughnessFactor = vMatP.y;',
      },
    );
    this.disp.push(mat);
    const kinds = [duck, peng, flam],
      by = [[], [], []];
    const vil = this.w.biome.village;
    const pf = vil === 'desert' ? [0.55, 0.62] : vil === 'chalet' ? [0.45, 0.95] : [0.45, 0.78];
    for (const c of this.crowd) by[c.k < pf[0] ? 0 : c.k < pf[1] ? 1 : 2].push({ ...c, s: 0.95 + c.c * 0.45 });
    const col = new THREE.Color();
    /* 按 40 m 网格拆开，看不见的观众整格剔除 */ const cells = [];
    by.forEach((l, i) => {
      const g = new Map();
      for (const c of l) {
        const k = Math.floor(c.x / 40) * 4096 + Math.floor(c.z / 40);
        if (!g.has(k)) g.set(k, []);
        g.get(k).push(c);
      }
      if (!l.length) kinds[i].dispose();
      for (const q of g.values()) cells.push([q, i]);
    });
    cells.forEach(([l, i]) => {
      const m = this._inst(kinds[i], mat, l);
      if (m) {
        l.forEach((c, k) => {
          const v = c.c;
          if (i === 0)
            col.setRGB(
              ...(v < 0.3 ? [0.95, 0.92, 0.85] : v < 0.6 ? [0.62, 0.5, 0.38] : v < 0.8 ? [0.95, 0.78, 0.35] : [0.55, 0.58, 0.6]),
            );
          else col.setRGB(1, 0.9 + v * 0.1, 0.9 + v * 0.1);
          m.setColorAt(k, col);
        });
        m.instanceColor.needsUpdate = true;
      }
    });
  }
  _birds() {
    // 天上的鸟群：翅膀在顶点着色器里拍动
    const kind = this.w.biome.birds,
      r = this.r;
    const n = { gull: 26, hawk: 4, crow: 20, heron: 11 }[kind] || 12,
      s = { gull: 0.62, hawk: 0.85, crow: 0.46, heron: 0.95 }[kind],
      c = { gull: [0.86, 0.87, 0.88], hawk: [0.16, 0.1, 0.06], crow: [0.012, 0.012, 0.015], heron: [0.9, 0.9, 0.88] }[kind],
      tip = { gull: [0.05, 0.05, 0.06], hawk: [0.05, 0.035, 0.025], crow: [0.012, 0.012, 0.015], heron: [0.35, 0.36, 0.38] }[
        kind
      ];
    const P = [],
      C = [],
      I = [],
      Nn = [];
    const add = (x, y, z, k) => {
      P.push(x, y, z);
      C.push(...k);
      Nn.push(0, 1, 0);
      return P.length / 3 - 1;
    };
    const nl = kind === 'heron' ? 0.75 : 0.42;
    const rows = [
      [-nl, 0.012],
      [-nl * 0.72, 0.045],
      [-0.2, 0.07],
      [0, 0.085],
      [0.2, 0.07],
      [0.42, 0.03],
      [0.62, 0.075],
      [0.63, 0.002],
    ];
    for (const [z, w] of rows)
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        add(Math.cos(a) * w, Math.sin(a) * (z > 0.5 ? 0.006 : w * 0.85), z, z < -nl * 0.9 ? [0.8, 0.42, 0.06] : c);
      }
    for (let i = 0; i < rows.length - 1; i++)
      for (let k = 0; k < 6; k++) {
        const a = i * 6 + k,
          b = i * 6 + ((k + 1) % 6);
        I.push(a, b, a + 6, b, b + 6, a + 6);
      }
    for (const sd of [-1, 1]) {
      const b0 = P.length / 3,
        st = [
          [0.05, -0.16, 0.17],
          [0.38, -0.24, 0.12],
          [0.75, -0.13, 0.13],
          [1.12, 0.03, 0.1],
          [1.32, 0.16, 0.02],
        ];
      for (const [x, z0, w] of st) {
        add(sd * x, 0.03, z0, x > 1 ? tip : c);
        add(sd * x, 0.02, z0 + w * 2, x > 0.9 ? tip : c.map((v) => v * 0.8));
      }
      for (let i = 0; i < st.length - 1; i++) {
        const a = b0 + i * 2;
        I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setIndex(I);
    const A = [],
      B = [];
    for (let i = 0; i < n; i++) {
      A.push(r.range(10, 90), r.range(9, kind === 'hawk' ? 60 : 34), r.range(0, TAU), r.sign() * r.range(5, 9));
      B.push(r.range(-80, 80), r.range(-80, 80), r.next(), s * r.range(0.85, 1.15));
    }
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
    g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
    g.instanceCount = n;
    const gl = kind === 'hawk' ? 0.92 : kind === 'gull' ? 0.55 : 0.15,
      fq = { gull: 9, hawk: 7, crow: 12, heron: 5.5 }[kind];
    this.uBird = { value: V() };
    const m = patch(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 }), {
      key: 'birds' + kind,
      uniforms: { uBC: this.uBird },
      vHead: 'attribute vec4 iA, iB; uniform vec3 uBC;',
      vBegin: `{ float w = iA.w / iA.x; float a = iA.z + uTime * w; float cyc = sin( uTime * 0.35 + iB.z * 50.0 ); float on = smoothstep( ${(gl * 2 - 1).toFixed(2)} - 0.15, ${(gl * 2 - 1).toFixed(2)} + 0.15, cyc ); float fl = sin( uTime * ${fq.toFixed(1)} + iB.z * 40.0 - abs( position.x ) * 0.9 ) * on * 0.62 + 0.13; float ax = abs( position.x ); transformed.y += ax * fl * ( ax > 0.1 ? 1.0 : 0.0 ) - ax * ax * 0.10; transformed *= iB.w; float bk = 0.42 * sign( iA.w ) * clamp( 22.0 / iA.x, 0.2, 1.4 ); transformed.xy = mat2( cos( bk ), sin( bk ), -sin( bk ), cos( bk ) ) * transformed.xy; float h = -a + ( iA.w > 0.0 ? 3.14159 : 0.0 ); transformed.xz = mat2( cos( h ), -sin( h ), sin( h ), cos( h ) ) * transformed.xz; vec3 c = uBC + vec3( iB.x + cos( a ) * iA.x, iA.y + 2.5 * sin( uTime * 0.23 + iB.z * 20.0 ) + on * 0.25 * -fl, iB.y + sin( a ) * iA.x ); transformed += c; }`,
    });
    this.disp.push(m);
    const e = new THREE.Mesh(g, m);
    e.frustumCulled = false;
    this.group.add(e);
    this.disp.push(g);
    this.birdMesh = e;
    const bc = this.uBird.value;
    let init = false;
    this.anim.push((t, dt, cp) => {
      const T = this.w.terrain,
        h = Math.max(T.heightAt(cp.x, cp.z), 0);
      if (!init) {
        bc.set(cp.x, h, cp.z);
        init = true;
      }
      const k = 1 - Math.exp(-0.1 * dt);
      bc.x += (cp.x - bc.x) * k * 2.2;
      bc.z += (cp.z - bc.z) * k * 2.2;
      bc.y += (h - bc.y) * k * 3;
      e.visible = G.uNight.value < 0.5;
    });
  }
  _fence() {
    // 田边木栅栏
    const { w, r } = this,
      vil = w.biome.village,
      t = w.track,
      T = w.terrain,
      hw = t.hw;
    if (vil === 'jiangnan') return;
    const L = [],
      o = {},
      o2 = {};
    for (let k = 0; k < Math.round(t.len / 170); k++) {
      const s0 = r.range(0, t.len),
        sd = r.sign(),
        len = r.range(30, 85),
        off = hw + 3.6;
      for (let d = 0; d < len; d += 2.5) {
        t.pos(t.wrapS(s0 + d), sd * off, o);
        t.pos(t.wrapS(s0 + d + 2.5), sd * off, o2);
        const ya = T.heightAt(o.px, o.pz),
          yb = T.heightAt(o2.px, o2.pz);
        if (
          o.bridge ||
          o.junction ||
          o2.bridge ||
          o2.junction ||
          ya < 0.8 ||
          Math.abs(ya - yb) > 1.4 ||
          T.roadDist(o.px, o.pz) < hw + 2.4 ||
          this.houses.some((h) => Math.hypot(h.x - o.px, h.z - o.pz) < h.R)
        )
          break;
        if (this.crowd.some((c) => Math.hypot(c.x - o.px, c.z - o.pz) < 3)) break;
        const dx = o2.px - o.px,
          dz = o2.pz - o.pz,
          D = Math.hypot(dx, dz);
        L.push({ x: o.px, y: ya, z: o.pz, dx, dy: yb - ya, dz, D });
      }
    }
    if (!L.length) return;
    const wc = vil === 'desert' ? [0.42, 0.33, 0.25] : [0.4, 0.31, 0.22];
    const post = new THREE.CylinderGeometry(0.055, 0.065, 1.35, 7);
    post.translate(0, 0.42, 0);
    const rail = (y) => {
      const g = new THREE.BoxGeometry(0.045, 0.1, 2.6);
      g.translate(0, y, -1.25);
      return { g, c: wc, m: [0, 0.92, 0] };
    };
    const g = merge([{ g: post, c: wc.map((v) => v * 0.85), m: [0, 0.92, 0] }, rail(0.42), rail(0.82)]);
    const m = new THREE.InstancedMesh(g, this.pm, L.length),
      M = new THREE.Matrix4();
    L.forEach((e, i) => {
      const yw = Math.atan2(-e.dx, -e.dz),
        c = Math.cos(yw),
        s = Math.sin(yw),
        sl = e.dy / e.D,
        k = e.D / 2.5;
      M.set(c, 0, s * k, e.x, 0, 1, -sl * k, e.y, -s, 0, c * k, e.z, 0, 0, 0, 1);
      m.setMatrixAt(i, M);
    });
    m.castShadow = m.receiveShadow = true;
    m.computeBoundingSphere();
    this.group.add(m);
    this.disp.push(g);
  }
  update(dt, cp, focus) {
    const t = this.w.time;
    for (const f of this.anim) f(t, dt, cp);
    if (this.uFocus && focus) this.uFocus.value.copy(focus);
  }
  dispose() {
    this.disp.forEach((d) => d.dispose?.());
    this.group.traverse((o) => o.isInstancedMesh && o.dispose());
  }
}
