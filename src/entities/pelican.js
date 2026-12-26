// 鹈鹕：一张蒙皮网格（躯干 + 颈 + 头 + 喙 + 双翼 + 腿蹼，数百枚羽片），另加喉囊、眼睛与配饰。
// 绑定姿势 = 骑行姿态（翼与腿为伸直的 T 形），骨骼在绑定姿势下均无旋转，逐帧直接解算矩阵。
import * as THREE from 'three';
import { RNG, TAU, clamp, lerp, sat, smooth, damp, profile } from '../core/math.js';
import { patch } from '../gfx/shared.js';
import { CELL, featherTextures } from './featherTex.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// 六种真实存在的鹈鹕。槽位见 PAL_KEYS
const PAL_KEYS = [
  'body',
  'breast',
  'neck',
  'crown',
  'covert',
  'fly',
  'tail',
  'face',
  'bill',
  'edge',
  'nail',
  'pouch',
  'leg',
  'ring',
  'back',
  'thigh',
];
const S = (h) => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
export const SPECIES = [
  {
    name: '白鹈鹕',
    latin: 'Pelecanus onocrotalus',
    note: '经典款：粉白羽衣、明黄喉囊',
    body: '#e9e2dc',
    breast: '#ecd3b0',
    neck: '#ebe4de',
    crown: '#ece6e0',
    covert: '#ebe6e1',
    fly: '#17161b',
    tail: '#e6e0da',
    face: '#e8a08c',
    bill: '#8b98a4',
    edge: '#d98f86',
    nail: '#c4342a',
    pouch: '#f0b43a',
    leg: '#d98a4e',
    ring: '#eab09c',
    back: '#eae4df',
    thigh: '#e6ddd5',
    iris: '#4a1712',
    curl: 0,
  },
  {
    name: '卷羽鹈鹕',
    latin: 'Pelecanus crispus',
    note: '国家一级保护动物，颈后卷羽蓬松',
    body: '#d5d6d8',
    breast: '#dcd8cc',
    neck: '#dadbdd',
    crown: '#dcdcdc',
    covert: '#cfd1d4',
    fly: '#4a4b50',
    tail: '#cfd0d3',
    face: '#dcc9a8',
    bill: '#8f8f92',
    edge: '#c98a5a',
    nail: '#d0762e',
    pouch: '#e2542a',
    leg: '#6f7480',
    ring: '#d8cdb8',
    back: '#cbcdd1',
    thigh: '#d2d3d5',
    iris: '#d9cf9a',
    curl: 1,
  },
  {
    name: '褐鹈鹕',
    latin: 'Pelecanus occidentalis',
    note: '俯冲高手，栗色后颈',
    body: '#6d6259',
    breast: '#5a4f48',
    neck: '#4e2a1c',
    crown: '#e9dcae',
    covert: '#8a8078',
    fly: '#2c2826',
    tail: '#6a625c',
    face: '#5d5a5c',
    bill: '#a99e8e',
    edge: '#b9806a',
    nail: '#c86a3a',
    pouch: '#4a5144',
    leg: '#2b2a2c',
    ring: '#b9786a',
    back: '#8d837b',
    thigh: '#5d544e',
    iris: '#d8d2b4',
    curl: 0,
  },
  {
    name: '澳洲鹈鹕',
    latin: 'Pelecanus conspicillatus',
    note: '黑白分明，粉色巨喙',
    body: '#eeedec',
    breast: '#eee9d8',
    neck: '#efeeed',
    crown: '#d9d9da',
    covert: '#1f1d21',
    fly: '#141317',
    tail: '#19181c',
    face: '#e9e4dc',
    bill: '#e3b0ab',
    edge: '#e79f9d',
    nail: '#d8b040',
    pouch: '#eeb1a8',
    leg: '#5d6f86',
    ring: '#e7cf52',
    back: '#38353a',
    thigh: '#ebeae9',
    iris: '#3a1d12',
    curl: 0,
  },
  {
    name: '粉背鹈鹕',
    latin: 'Pelecanus rufescens',
    note: '体型小巧，背羽泛粉',
    body: '#d8d2cf',
    breast: '#dcd3cc',
    neck: '#d9d4d1',
    crown: '#c9c4c2',
    covert: '#c6bfbd',
    fly: '#5a5356',
    tail: '#a79f9f',
    face: '#c9bcc0',
    bill: '#cfb9a6',
    edge: '#e0b487',
    nail: '#e09a4e',
    pouch: '#d8b88a',
    leg: '#d8968a',
    ring: '#d9bdb2',
    back: '#dfb6b0',
    thigh: '#d6ccc8',
    iris: '#5a2d1c',
    curl: 0.4,
  },
  {
    name: '秘鲁鹈鹕',
    latin: 'Pelecanus thagus',
    note: '蓝色喉囊，喙色斑斓',
    body: '#554f4d',
    breast: '#46403f',
    neck: '#3a2a26',
    crown: '#efe6bf',
    covert: '#a29c98',
    fly: '#232022',
    tail: '#4f4a49',
    face: '#3c4456',
    bill: '#d9a24a',
    edge: '#c8402c',
    nail: '#e2b23a',
    pouch: '#2f5f8f',
    leg: '#3a3b40',
    ring: '#c98a72',
    back: '#8d8884',
    thigh: '#4a4543',
    iris: '#e3dcc0',
    curl: 0,
  },
];

// ------------------------------------------------------------------ 骨骼
const L1 = 0.29,
  L2 = 0.295,
  W1 = 0.23,
  W2 = 0.25,
  W3 = 0.17;
const SH = [0.12, 1.035, -0.065];
const RIG = [
  ['hips', '', 0, 0.84, 0.16],
  ['spine', 'hips', 0, 0.91, 0.04],
  ['chest', 'spine', 0, 0.995, -0.07],
  ['neck0', 'chest', 0, 1.09, -0.15],
  ['neck1', 'neck0', 0, 1.18, -0.172],
  ['neck2', 'neck1', 0, 1.27, -0.155],
  ['neck3', 'neck2', 0, 1.355, -0.125],
  ['neck4', 'neck3', 0, 1.435, -0.116],
  ['head', 'neck4', 0, 1.505, -0.142],
  ['jaw', 'head', 0, 1.518, -0.238],
  ['tail', 'hips', 0, 0.745, 0.32],
];
for (const [s, k] of [
  [1, 'R'],
  [-1, 'L'],
]) {
  const x = SH[0],
    y = SH[1],
    z = SH[2];
  RIG.push(
    ['hum' + k, 'chest', s * x, y, z],
    ['far' + k, 'hum' + k, s * (x + W1), y, z],
    ['han' + k, 'far' + k, s * (x + W1 + W2), y, z],
    ['P0' + k, 'han' + k, s * (x + W1 + W2 + 0.16), y, z],
    ['P1' + k, 'han' + k, s * (x + W1 + W2 + 0.095), y, z],
    ['P2' + k, 'han' + k, s * (x + W1 + W2 + 0.02), y, z],
    ['S0' + k, 'far' + k, s * (x + W1 + W2 - 0.015), y, z],
    ['S1' + k, 'far' + k, s * (x + W1 + W2 * 0.5), y, z],
    ['S2' + k, 'far' + k, s * (x + W1 + 0.01), y, z],
    ['T0' + k, 'hum' + k, s * (x + W1 * 0.55), y, z],
    ['fin' + k, 'han' + k, s * (x + W1 + W2), y, z],
    ['thi' + k, 'hips', s * 0.085, 0.775, -0.005],
    ['shi' + k, 'thi' + k, s * 0.092, 0.775 - L1, -0.005],
    ['foo' + k, 'shi' + k, s * 0.092, 0.775 - L1 - L2, -0.005],
    ['toe' + k, 'foo' + k, s * 0.092, 0.775 - L1 - L2 - 0.008, -0.05],
  );
}
const BI = {};
RIG.forEach((r, i) => {
  BI[r[0]] = i;
});

// ------------------------------------------------------------------ 几何
class SB {
  constructor() {
    this.P = [];
    this.N = [];
    this.U = [];
    this.C = [];
    this.T = [];
    this.D = [];
    this.SI = [];
    this.SW = [];
    this.I = [];
  }
  v(p, n, uv, c, t, d, w) {
    this.P.push(p.x, p.y, p.z);
    this.N.push(n.x, n.y, n.z);
    this.U.push(uv[0], uv[1]);
    this.C.push(...c);
    this.T.push(...t);
    this.D.push(d[0], d[1]);
    for (let k = 0; k < 4; k++) {
      this.SI.push(w[k] ? w[k][0] : 0);
      this.SW.push(w[k] ? w[k][1] : 0);
    }
    return this.P.length / 3 - 1;
  }
  tri(a, b, c) {
    const P = this.P,
      N = this.N;
    const ax = P[b * 3] - P[a * 3],
      ay = P[b * 3 + 1] - P[a * 3 + 1],
      az = P[b * 3 + 2] - P[a * 3 + 2],
      bx = P[c * 3] - P[a * 3],
      by = P[c * 3 + 1] - P[a * 3 + 1],
      bz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = ay * bz - az * by,
      ny = az * bx - ax * bz,
      nz = ax * by - ay * bx;
    const d =
      nx * (N[a * 3] + N[b * 3] + N[c * 3]) +
      ny * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) +
      nz * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]);
    if (d < 0) this.I.push(a, c, b);
    else this.I.push(a, b, c);
  }
  grid(rows, cols, f) {
    const b = this.P.length / 3;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) f(i, j);
    for (let i = 0; i < rows - 1; i++)
      for (let j = 0; j < cols - 1; j++) {
        const a = b + i * cols + j,
          c = a + cols;
        this.tri(a, c, a + 1);
        this.tri(a + 1, c, c + 1);
      }
  }
  build() {
    const g = new THREE.BufferGeometry();
    const S = (k, a, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    S('position', this.P, 3);
    S('normal', this.N, 3);
    S('uv', this.U, 2);
    S('aC', this.C, 4);
    S('aT', this.T, 3);
    S('aD', this.D, 2);
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.SI, 4));
    S('skinWeight', this.SW, 4);
    g.setIndex(this.I);
    return g;
  }
}
const SOLID = [CELL.solid[0] + 0.05, CELL.solid[1] + 0.05];
// 颜色权重 → 取最大的两项
const pick = (w, shade = 1) => {
  let a = 0,
    b = 0,
    x = -1,
    y = -1;
  for (const k in w) {
    const v = w[k];
    if (v > x) {
      y = x;
      b = a;
      x = v;
      a = +k;
    } else if (v > y) {
      y = v;
      b = +k;
    }
  }
  if (y <= 0) {
    y = 0;
    b = a;
  }
  return [a, b, y / (x + y || 1), shade];
};

// 躯干中轴：z, y, 半宽, 上半高, 下半高
const SP = [
  [0.375, 0.738, 0.012, 0.01, 0.01],
  [0.352, 0.742, 0.04, 0.026, 0.028],
  [0.312, 0.757, 0.078, 0.05, 0.056],
  [0.225, 0.803, 0.126, 0.094, 0.104],
  [0.125, 0.862, 0.157, 0.126, 0.138],
  [0.022, 0.928, 0.169, 0.142, 0.156],
  [-0.068, 0.998, 0.16, 0.136, 0.152],
  [-0.13, 1.072, 0.129, 0.108, 0.122],
  [-0.165, 1.142, 0.09, 0.082, 0.088],
  [-0.172, 1.212, 0.064, 0.061, 0.064],
  [-0.152, 1.284, 0.0515, 0.05, 0.052],
  [-0.127, 1.356, 0.0445, 0.043, 0.046],
  [-0.116, 1.424, 0.0405, 0.04, 0.043],
  [-0.126, 1.482, 0.0395, 0.041, 0.043],
  [-0.156, 1.52, 0.043, 0.043, 0.046],
  [-0.194, 1.537, 0.045, 0.041, 0.047],
  [-0.232, 1.538, 0.0405, 0.033, 0.043],
  [-0.266, 1.532, 0.0335, 0.023, 0.034],
  [-0.292, 1.526, 0.024, 0.014, 0.024],
];
function spineTable() {
  const N = 260,
    cv = new THREE.CatmullRomCurve3(
      SP.map((p) => V(0, p[1], p[0])),
      false,
      'centripetal',
    ),
    rv = new THREE.CatmullRomCurve3(
      SP.map((p) => V(p[2], p[3], p[4])),
      false,
      'centripetal',
    );
  const T = [];
  let s = 0;
  for (let i = 0; i <= N; i++) {
    const t = i / N,
      c = cv.getPoint(t),
      r = rv.getPoint(t);
    if (i) s += c.distanceTo(T[i - 1].c);
    T.push({ s, c, a: Math.max(r.x, 0.002), bt: Math.max(r.y, 0.002), bb: Math.max(r.z, 0.002) });
  }
  for (let i = 0; i <= N; i++) {
    const a = T[Math.max(0, i - 1)].c,
      b = T[Math.min(N, i + 1)].c;
    T[i].t = b.clone().sub(a).normalize();
    T[i].n = V(0, -T[i].t.z, T[i].t.y);
  }
  return T;
}

function buildBody(q) {
  const T = spineTable(),
    len = T[T.length - 1].s,
    r = new RNG(5),
    sb = new SB();
  const at = (s) => {
    s = clamp(s, 0, len);
    let lo = 0,
      hi = T.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (T[m].s > s) hi = m;
      else lo = m;
    }
    const A = T[lo],
      B = T[hi],
      f = (s - A.s) / (B.s - A.s || 1);
    return {
      c: A.c.clone().lerp(B.c, f),
      t: A.t.clone().lerp(B.t, f).normalize(),
      n: A.n.clone().lerp(B.n, f).normalize(),
      a: lerp(A.a, B.a, f),
      bt: lerp(A.bt, B.bt, f),
      bb: lerp(A.bb, B.bb, f),
    };
  };
  const surf = (s, th, h = 0) => {
    const o = at(s),
      cs = Math.cos(th),
      sn = Math.sin(th);
    const p = o.c.clone().addScaledVector(o.n, cs * ((cs > 0 ? o.bt : o.bb) + h));
    p.x += sn * (o.a + h);
    return p;
  };
  const nor = (s, th) => {
    const a = surf(s + 0.004, th).sub(surf(s - 0.004, th)),
      b = surf(s, th + 0.03).sub(surf(s, th - 0.03));
    const n = b.cross(a);
    if (n.lengthSq() < 1e-14)
      return at(s)
        .t.clone()
        .multiplyScalar(s < 0.1 ? -1 : 1);
    return n.normalize();
  };
  {
    const a = nor(len * 0.4, 0);
    if (a.y < 0) throw new Error('法线方向错误');
  }
  const sOf = (z, y) => {
    let b = 0,
      d = 9;
    for (const t of T) {
      const e = Math.hypot(t.c.z - z, t.c.y - y);
      if (e < d) {
        d = e;
        b = t.s;
      }
    }
    return b;
  };
  // 沿脊柱的骨骼权重
  const ch = ['tail', 'hips', 'spine', 'chest', 'neck0', 'neck1', 'neck2', 'neck3', 'neck4', 'head'].map((k) => {
    const b = RIG[BI[k]];
    return { i: BI[k], s: sOf(b[4], b[3]) };
  });
  const ce = ch.map((b, i) => ({
    i: b.i,
    s: i === 0 ? b.s - 0.04 : i === ch.length - 1 ? b.s + 0.035 : (b.s + ch[i + 1].s) / 2,
  }));
  ce[1].s = ch[1].s - 0.02;
  const wt = (s) => {
    if (s <= ce[0].s) return [[ce[0].i, 1]];
    for (let i = 0; i < ce.length - 1; i++)
      if (s < ce[i + 1].s) {
        const f = (s - ce[i].s) / (ce[i + 1].s - ce[i].s);
        return [
          [ce[i].i, 1 - f],
          [ce[i + 1].i, f],
        ];
      }
    return [[ce[ce.length - 1].i, 1]];
  };
  const sNeck = sOf(-0.16, 1.13),
    sTop = sOf(-0.12, 1.4),
    sHead = sOf(-0.15, 1.515);
  const eye = V(0.0415, 1.5455, -0.2035);
  const region = (p, th, s) => {
    // th=0 背侧，π 腹侧
    const up = Math.cos(th),
      w = {};
    const nk = smooth(sNeck - 0.07, sNeck + 0.05, s);
    w[2] = nk * 0.9;
    w[0] = (1 - nk) * 0.55;
    w[14] = (1 - nk) * smooth(0.25, 0.85, up) * 1.1;
    w[1] = smooth(0.15, 0.85, -up) * smooth(0.36, 0.56, s) * (1 - smooth(sNeck + 0.02, sNeck + 0.16, s)) * 1.25;
    w[15] = (1 - nk) * smooth(0.2, 0.8, -up) * (1 - smooth(0.3, 0.5, s)) * 0.9;
    w[3] = Math.max(smooth(sTop - 0.02, sHead, s), smooth(sNeck + 0.12, sTop, s) * smooth(-0.1, 0.8, up)) * 1.35;
    const dx = p.z - eye.z,
      dy = p.y - eye.y;
    const patch =
      Math.max(
        smooth(0.03, 0.017, Math.hypot(dx * 0.86, dy)),
        smooth(-0.192, -0.226, p.z + 0.55 * Math.max(0, dy - 0.004) - 0.18 * Math.max(0, -dy - 0.01)),
      ) * smooth(0.006, 0.02, Math.abs(p.x) + 0.6 * smooth(-0.245, -0.262, p.z) * 0.03);
    w[7] = patch * 3.4 * smooth(sTop + 0.01, sHead - 0.01, s);
    return w;
  };
  // 躯干曲面
  const rings = [];
  for (let s = 0; s < len; s += lerp(0.024, 0.0085, smooth(sTop - 0.05, sHead, s))) rings.push(s);
  rings.push(len);
  const J = 30;
  sb.grid(rings.length, J + 1, (i, j) => {
    const s = rings[i],
      th = Math.PI + (j / J) * TAU,
      p = surf(s, th),
      n = nor(s, th);
    const w = region(p, th, s);
    const sk = w[7] > 1.2;
    const cir = at(s).a * TAU;
    const ao = lerp(0.8, 1, smooth(-0.9, 0.2, Math.cos(th))) * lerp(0.86, 1, smooth(0.02, 0.12, s));
    sb.v(
      p,
      n,
      SOLID,
      pick(w, ao),
      [sk ? 2.2 : 1, sk ? 0.56 : 0.86, sk ? 0.35 : 1],
      sk ? [(j / J) * 3.4, -s * 15] : [(Math.round(cir / 0.26 + 0.6) * j) / J, -s / 0.26],
      wt(s),
    );
  });
  // 贴体羽片：根部朝头、尖端朝尾，逐排叠压
  const Ls = profile([
    [0, 0.06],
    [0.12, 0.088],
    [0.35, 0.098],
    [0.52, 0.085],
    [sNeck, 0.058],
    [sNeck + 0.12, 0.04],
    [sTop, 0.028],
    [len, 0.02],
  ]);
  const uvc = (cell, u, v) => [cell[0] + cell[2] * lerp(0.02, 0.98, u), cell[1] + cell[3] * lerp(0.01, 0.99, v)];
  const card = (s, th, L, W, cell, lift, seg, shade, jit) => {
    const rows = seg + 1,
      base = surf(s, th),
      dth = W / 2 / Math.max(at(s).a, 0.03);
    const rw = region(base, th, s);
    if (rw[7] > 0.7) return;
    const col = pick(rw, 1);
    sb.grid(rows, 2, (i, j) => {
      const t = i / seg,
        q2 = s - L * t,
        u = j * 2 - 1;
      const lf = 0.0015 + lift * L * Math.pow(t, 1.4) + (1 - Math.abs(u)) * 0.002;
      const thh = th + u * dth * ((at(Math.max(0, s)).a / Math.max(at(Math.max(q2, 0.0)).a, 0.02)) * 0.5 + 0.5) + jit * t;
      const p = q2 > 0.012 ? surf(q2, thh, lf) : surf(0.012, thh, lf).add(V(0, 0, 1).multiplyScalar(0.012 - q2));
      const n = nor(Math.max(q2, 0.012), thh)
        .addScaledVector(V(u, 0, 0).applyAxisAngle(V(0, 0, 1), 0), 0)
        .normalize();
      const o = at(Math.max(q2, 0.012));
      n.addScaledVector(o.t, 0.3 * t - 0.08).normalize();
      sb.v(
        p,
        n,
        uvc(cell, j, t),
        [col[0], col[1], col[2], shade * lerp(0.66, 1.0, smooth(0, 0.6, t))],
        [0, 0.8, 1],
        [0, 0],
        wt(q2 > 0 ? lerp(s, q2, 0.6) : s),
      );
    });
  };
  const dens = q.feathers ? 1 : 0.62;
  for (let s = 0.045, row = 0; s < sHead - 0.004; row++) {
    const L = Ls(s) * (q.feathers ? 1 : 1.35),
      W = L * (s > sNeck ? 0.62 : 0.6),
      cir = (TAU * (at(s).a + at(s).bt)) / 2,
      n = Math.max(7, Math.round(cir / (W * 0.62)));
    for (let i = 0; i < n; i++) {
      const th = ((i + (row % 2) * 0.5 + r.gauss() * 0.1) / n) * TAU;
      const under = Math.cos(th) < -0.8 && s < 0.36;
      if (under && r.chance(0.5)) continue;
      card(
        s + r.gauss() * L * 0.06,
        th,
        L * r.range(0.88, 1.14),
        W * r.range(0.94, 1.12),
        s > sNeck + 0.05 ? CELL.down : r.chance(0.5) ? CELL.contour : CELL.covert,
        s > sNeck ? 0.05 : 0.055,
        s > sNeck + 0.1 ? 1 : 2,
        r.range(0.93, 1.04),
        r.gauss() * 0.05,
      );
    }
    s += (L * 0.44) / Math.sqrt(dens);
  }
  // 冠羽
  const crest = [];
  for (let i = 0; i < 46; i++) {
    const th = r.gauss() * 0.5,
      s = r.range(sTop - 0.075, sHead + 0.004),
      b = surf(s, th),
      n = nor(s, th),
      o = at(s);
    crest.push([b, n, o.t.clone().negate(), s, th]);
  }
  for (const [b, n, d, s, th] of crest) {
    const L = r.range(0.034, 0.058),
      W = 0.03,
      side = V(1, 0, 0)
        .applyAxisAngle(V(0, 1, 0), 0)
        .addScaledVector(n, -n.x)
        .normalize();
    sb.grid(4, 2, (i, j) => {
      const t = i / 3,
        p = b
          .clone()
          .addScaledVector(d, L * t * 0.8)
          .addScaledVector(n, 0.001 + L * (0.3 * t - 0.02 * t * t))
          .addScaledVector(side, (j - 0.5) * W * (1 - 0.3 * t) + th * 0.012 * t);
      sb.v(
        p,
        n.clone().addScaledVector(d, 0.3).normalize(),
        uvc(CELL.down, j, t * 0.99),
        [3, 3, 0, lerp(0.8, 1.06, t)],
        [0, 0.85, 1.5],
        [t, 1],
        wt(s),
      );
    });
  }
  // ---------- 喙 ----------
  const HB = [[BI.head, 1]],
    JB = [[BI.jaw, 1]];
  const o0 = V(0, 1.532, -0.25),
    dir = V(0, -0.182, -0.983).normalize(),
    upv = V(0, 0.983, -0.182).normalize(),
    BL = 0.47;
  const hw = profile([
      [0, 0.0355],
      [0.08, 0.0305],
      [0.25, 0.023],
      [0.5, 0.02],
      [0.78, 0.0238],
      [0.9, 0.022],
      [0.97, 0.0135],
      [1, 0.003],
    ]),
    ht = profile([
      [0, 0.024],
      [0.06, 0.0195],
      [0.2, 0.013],
      [0.5, 0.0088],
      [0.8, 0.0072],
      [0.95, 0.0068],
      [1, 0.003],
    ]),
    dr = profile([
      [0, 0],
      [0.88, 0],
      [0.95, 0.0035],
      [1, 0.0185],
    ]);
  const bp = (t, a) => {
    const c = Math.cos(a),
      s = Math.sin(a),
      w = hw(t),
      h = ht(t);
    const y = c > 0 ? h * Math.pow(c, 0.85) * (1 + 0.35 * Math.pow(Math.max(0, c), 6)) : -0.004 * Math.pow(-c, 0.6);
    return o0
      .clone()
      .addScaledVector(dir, BL * t * (t > 0.95 ? 1 - (t - 0.95) * 0.1 : 1))
      .addScaledVector(upv, y - dr(t))
      .add(V(s * w, 0, 0));
  };
  sb.grid(40, 19, (i, j) => {
    const t = i < 30 ? (i / 30) * 0.88 : 0.88 + ((i - 30) / 9) * 0.12,
      a = Math.PI + (j / 18) * TAU,
      e = 0.01;
    const p = bp(t, a),
      d1 = bp(Math.min(1, t + e), a).sub(bp(Math.max(0, t - e), a)),
      d2 = bp(t, a + 0.04).sub(bp(t, a - 0.04));
    const n = d1.cross(d2).normalize();
    const sn = Math.abs(Math.sin(a)),
      tp = Math.cos(a);
    const w = {
      8: 1.0 - smooth(0.62, 0.96, sn) * 0.75,
      9: smooth(0.55, 0.92, sn) * 0.95 + (tp < 0 ? 0.35 : 0) + 0.45 * smooth(0.18, 0.0, t),
      10: smooth(0.915, 0.95, t) * 3 + 0.35 * smooth(0.86, 0.99, tp) * smooth(0.1, 0.5, t),
      7: 1.6 * smooth(0.07, 0.0, t),
    };
    sb.v(p, n, SOLID, pick(w, lerp(0.72, 1, smooth(-0.4, 0.3, tp))), [3, lerp(0.4, 0.3, t), 0.3], [sn * 0.6, t * 3], HB);
  });
  // 下颌支：两根细棱，在喙尖汇合
  for (const s of [-1, 1])
    sb.grid(26, 7, (i, j) => {
      const t = i / 25,
        a = (j / 6) * TAU,
        rr = lerp(0.0054, 0.003, t);
      const c = jawEdge(t, s);
      const c2 = jawEdge(Math.min(1, t + 0.02), s)
        .sub(jawEdge(Math.max(0, t - 0.02), s))
        .normalize();
      const sd = V().crossVectors(c2, upv).normalize();
      const n = sd.clone().multiplyScalar(Math.cos(a)).addScaledVector(upv, Math.sin(a));
      sb.v(
        c.addScaledVector(n, rr),
        n,
        SOLID,
        pick({ 9: 1, 7: smooth(0.12, 0, t), 10: smooth(0.95, 0.98, t) * 0.4 }, 0.92),
        [3, 0.4, 0.3],
        [a * 0.1, t * 3],
        JB,
      );
    });
  // ---------- 翼 ----------
  for (const [sd, K] of [
    [1, 'R'],
    [-1, 'L'],
  ]) {
    const M = (x, y, z) => V(sd * x, y, z);
    const b = (k) => BI[k + K];
    const X0 = SH[0],
      Y = SH[1],
      Z = SH[2],
      xE = X0 + W1,
      xW = xE + W2,
      xH = xW + W3;
    const aw = (x) => {
      const e = 0.035;
      if (x < X0 + 0.02)
        return [
          [BI.chest, 1 - smooth(X0 - 0.05, X0 + 0.02, x)],
          [b('hum'), smooth(X0 - 0.05, X0 + 0.02, x)],
        ];
      if (x < xE + e) {
        const f = smooth(xE - e, xE + e, x);
        return [
          [b('hum'), 1 - f],
          [b('far'), f],
        ];
      }
      const f = smooth(xW - e, xW + e, x);
      return [
        [b('far'), 1 - f],
        [b('han'), f],
      ];
    };
    const st = [
      [0.055, 0.052, 0.04, 0.012],
      [0.11, 0.056, 0.042, 0.008],
      [0.17, 0.05, 0.037, 0.006],
      [0.25, 0.041, 0.03, 0.006],
      [xE - 0.03, 0.035, 0.026, 0.006],
      [xE, 0.034, 0.026, 0.005],
      [xE + 0.05, 0.032, 0.023, 0.005],
      [xE + 0.13, 0.028, 0.02, 0.004],
      [xW - 0.03, 0.024, 0.018, 0.002],
      [xW, 0.022, 0.018, 0.0],
      [xW + 0.04, 0.019, 0.014, 0.0],
      [xW + 0.1, 0.014, 0.01, 0],
      [xH, 0.007, 0.005, 0],
      [xH + 0.012, 0.001, 0.001, 0],
    ];
    sb.grid(st.length, 15, (i, j) => {
      const [x, rz, ry, dz] = st[i],
        a = (j / 14) * TAU;
      sb.v(
        M(x, Y + Math.sin(a) * ry, Z + dz + Math.cos(a) * rz),
        V(0, Math.sin(a) / ry, Math.cos(a) / rz).normalize(),
        SOLID,
        [4, 0, x < 0.2 ? 0.6 : 0, 0.95],
        [1, 0.85, 1],
        [x * 4 * 1.0, a * 0.18],
        aw(x),
      );
    });
    const feather = (x, z, ang, L, W, cell, col, y, w, o = {}) => {
      // ang：相对翼展方向（+X）朝后转的角度
      const d = V(Math.cos(ang), 0, Math.sin(ang)),
        sdv = V(-Math.sin(ang), 0, Math.cos(ang)),
        seg = o.seg || 5;
      const cv = o.curve ?? 0.05,
        tw = o.twist ?? 0.1;
      sb.grid(seg + 1, 3, (i, j) => {
        const t = i / seg,
          u = j - 1;
        const p = V(x, Y + y, z)
          .addScaledVector(d, L * t)
          .addScaledVector(sdv, u * W * 0.5);
        p.y += -cv * L * t * t + (o.lift || 0) * L * t - Math.abs(u) * W * 0.09 + u * W * tw;
        const n = V(0, 1, 0)
          .addScaledVector(d, 2 * cv * t - (o.lift || 0))
          .addScaledVector(sdv, u * 0.18 - tw)
          .normalize();
        const c = typeof col === 'function' ? col(t) : col;
        sb.v(
          M(p.x, p.y, p.z),
          V(sd * n.x, n.y, n.z),
          uvc(cell, j / 2, t),
          [c[0], c[1], c[2], (o.shade || 1) * lerp(0.7, 1, smooth(0, 0.35, t))],
          [0, o.rough ?? 0.7, o.soft ?? 0.45],
          [0, 0],
          w,
        );
      });
    };
    const fan = (f, ks) => {
      const g = clamp(f, 0, 1) * (ks.length - 1),
        i = Math.min(ks.length - 2, Math.floor(g));
      return [
        [b(ks[i]), 1 - (g - i)],
        [b(ks[i + 1]), g - i],
      ];
    };
    // 初级飞羽 10、次级飞羽 15、三级飞羽 6
    const FL = [];
    for (let i = 0; i < 10; i++) {
      const f = i / 9;
      FL.push({
        x: lerp(xW + 0.165, xW + 0.015, f),
        a: lerp(0.1, 1.34, Math.pow(f, 0.9)),
        L: lerp(0.36, 0.33, f) * (1 + 0.16 * Math.sin(f * 2.4 + 0.5)),
        W: lerp(0.05, 0.06, f),
        w: fan(f, ['P0', 'P1', 'P2']),
        c: [5, 5, 0],
        cell: i % 2 ? CELL.fly1 : CELL.fly2,
      });
    }
    for (let i = 0; i < 15; i++) {
      const f = i / 14;
      FL.push({
        x: lerp(xW - 0.005, xE + 0.005, f),
        a: lerp(1.4, 1.66, f),
        L: lerp(0.315, 0.262, f),
        W: 0.056,
        w: fan(f, ['S0', 'S1', 'S2']),
        c: [5, 4, f * f * 0.3],
        cell: i % 2 ? CELL.fly2 : CELL.fly1,
      });
    }
    for (let i = 0; i < 6; i++) {
      const f = i / 5;
      FL.push({
        x: lerp(xE - 0.015, X0 + 0.055, f),
        a: lerp(1.66, 1.74, f),
        L: lerp(0.265, 0.235, f),
        W: 0.066,
        w: [
          [b('S2'), (1 - f) * 0.5],
          [b('T0'), 0.5 + 0.5 * f],
        ],
        c: [4, 5, i < 2 ? 0.45 : 0],
        cell: CELL.fly2,
      });
    }
    FL.forEach((e, i) => {
      const y = -0.004 + i * 0.00035;
      // 每根羽毛的深浅、长短略有差别
      const h1 = ((i * 37) % 11) / 10 - 0.5,
        h2 = ((i * 53) % 13) / 12 - 0.5;
      feather(e.x, Z + 0.012, e.a, e.L, e.W, e.cell, e.c, y, e.w, { curve: 0.07, shade: 1.08 + 0.3 * h1 });
      const arm = i < 10 ? b('han') : i < 25 ? b('far') : b('hum');
      const mixW = (k) => {
        const m = e.w.map(([q2, w]) => [q2, w * k]);
        m.push([arm, 1 - k]);
        return m;
      };
      feather(
        e.x,
        Z + 0.004,
        e.a,
        e.L * ((i < 10 ? 0.46 : 0.52) + 0.09 * h2),
        e.W * 1.36,
        CELL.covert,
        i < 10 ? [4, 5, 0.22 + 0.2 * h1] : [4, 4, 0],
        y + 0.0075,
        mixW(0.85),
        // 覆羽向上拱起，翼面才有厚度，不是一块平板
        { curve: 0.4, seg: 4, rough: 0.78, soft: 1, lift: 0.36, shade: 0.95 + 0.16 * h1 },
      );
      feather(e.x, Z + 0.004, e.a, e.L * 0.4, e.W * 1.0, CELL.tail, [4, 0, 0.4], y - 0.0105, mixW(0.85), {
        curve: 0.02,
        seg: 2,
        rough: 0.8,
        soft: 1,
        shade: 0.86,
      });
      feather(e.x + 0.004, Z - 0.01, e.a, 0.1 + 0.018 * h1, 0.058, CELL.covert, [4, 4, 0], y + 0.0145, mixW(0.6), {
        curve: 0.25,
        seg: 3,
        rough: 0.82,
        soft: 1,
        lift: 0.33,
        shade: 0.97 + 0.14 * h2,
      });
      feather(e.x - 0.003, Z - 0.028, e.a, 0.07, 0.042, CELL.contour, [4, 0, 0.5], y + 0.0185, mixW(0.35), {
        curve: 0.25,
        seg: 2,
        rough: 0.84,
        soft: 1,
        lift: 0.4,
      });
      if (i % 2 === 0)
        feather(e.x, Z - 0.04, e.a, 0.05, 0.044, CELL.contour, [4, 0, 0.5], y + 0.013, mixW(0.2), {
          curve: -0.02,
          seg: 1,
          rough: 0.84,
          soft: 1,
          lift: 0.18,
        });
    });
    // 臂上的鳞状小覆羽：一圈圈贴着臂管，尖端朝翼尖
    const tube = (x) => {
      let k = 0;
      while (k < st.length - 2 && st[k + 1][0] < x) k++;
      const f = clamp((x - st[k][0]) / (st[k + 1][0] - st[k][0]), 0, 1);
      return [1, 2, 3].map((c) => lerp(st[k][c], st[k + 1][c], f));
    };
    const rows = q.feathers ? 21 : 11,
      sL = q.feathers ? 0.05 : 0.07,
      sW = q.feathers ? 0.031 : 0.045;
    for (let row = 0; row < rows; row++) {
      const x0 = lerp(X0 + 0.012, xW - 0.012, row / (rows - 1)),
        [r0, r1] = tube(x0),
        rad = (r0 + r1) / 2,
        m = Math.max(4, Math.round((4.4 * rad) / (sW * 0.66)));
      for (let i = 0; i < m; i++) {
        const a0 = Math.PI + ((i + (row % 2) * 0.5 + 0.25) / m - 0.5) * 4.4 + r.gauss() * 0.05,
          sh = r.range(0.9, 1.03);
        sb.grid(3, 2, (e, j) => {
          const t = e / 2,
            x = x0 + sL * t,
            [rz, ry, dz] = tube(x),
            a = a0 + ((j * 2 - 1) * sW) / 2 / rad,
            up = 0.0015 + 0.0055 * t;
          sb.v(
            M(x, Y + Math.sin(a) * (ry + up), Z + dz + Math.cos(a) * (rz + up)),
            V(sd * 0.16, Math.sin(a), Math.cos(a)).normalize(),
            uvc(CELL.contour, j, t),
            [4, 0, x0 < 0.2 ? 0.6 : 0.12, sh * lerp(0.68, 1, smooth(0, 0.6, t))],
            [0, 0.82, 1],
            [0, 0],
            aw(lerp(x0, x, 0.6)),
          );
        });
      }
    }
    // 肩羽，盖住翼根与躯干的接缝
    for (let i = 0; i < 16; i++) {
      const x = lerp(X0 - 0.045, X0 + 0.1, (i % 4) / 3),
        z = lerp(Z - 0.045, Z + 0.055, Math.floor(i / 4) / 3);
      feather(
        x,
        z,
        1.52 + (i % 4) * 0.05,
        0.13,
        0.062,
        CELL.covert,
        [4, 14, 0.5],
        0.04 - 0.012 * (i % 4) - 0.004 * Math.floor(i / 4),
        x < X0
          ? [
              [BI.chest, 0.7],
              [b('hum'), 0.3],
            ]
          : [
              [b('hum'), 0.75],
              [BI.chest, 0.25],
            ],
        { curve: 0.12, seg: 2, rough: 0.82, soft: 1 },
      );
    }
    // 握把用的“指羽”：绕把横轴卷曲
    for (let i = 0; i < 5; i++) {
      const ax = (i - 2) * 0.0135,
        w = 0.019;
      sb.grid(8, 2, (k, j) => {
        const t = k / 7,
          a = lerp(2.5, -2.2, t),
          rr = 0.0205 + 0.003 * t;
        const c = Math.cos(a),
          s = Math.sin(a);
        const p = M(xW + ax + (j - 0.5) * w * (1 - 0.35 * t), Y - 0.022 + c * rr, Z - 0.0 - s * -rr * -1);
        sb.v(
          p,
          V(0, c, -s),
          uvc(CELL.contour, j, 0.1 + 0.88 * t),
          [4, 4, 0, lerp(0.9, 1, t)],
          [0, 0.8, 1],
          [0, 0],
          [[b('fin'), 1]],
        );
      });
    }
    // ---------- 腿 ----------
    const hx = 0.085,
      ty = 0.775,
      x2 = 0.092;
    const dk = [
      [0.055, 0.07, 0.082],
      [0.02, 0.066, 0.08],
      [-0.05, 0.056, 0.066],
      [-0.12, 0.043, 0.05],
      [-0.18, 0.031, 0.036],
      [-0.225, 0.0225, 0.026],
      [-0.255, 0.0165, 0.019],
      [-0.275, 0.013, 0.015],
    ];
    sb.grid(dk.length, 13, (i, j) => {
      const [y, rx, rz] = dk[i],
        a = (j / 12) * TAU,
        f = clamp(-y / L1, 0, 1);
      const n = V(Math.cos(a) / rx, 0.004 / rx, Math.sin(a) / rz).normalize();
      sb.v(
        M(lerp(hx, x2, f) + Math.cos(a) * rx, ty + y, -0.005 + Math.sin(a) * rz),
        V(sd * n.x, n.y, n.z),
        SOLID,
        [15, 0, 0.3, lerp(0.92, 0.8, f)],
        [1, 0.86, 1],
        [((Math.round((rx * TAU) / 0.13) * j) / 12) * 0.5, -y / 0.26],
        y > 0
          ? [
              [b('thi'), 0.62],
              [BI.hips, 0.38],
            ]
          : [[b('thi'), 1]],
      );
    });
    for (let row = 0; row < (q.feathers ? 9 : 5); row++) {
      const f = row / (q.feathers ? 9 : 5),
        y = lerp(0.03, -0.2, f),
        n = Math.round(lerp(11, 6, f)),
        rx = lerp(0.066, 0.03, f),
        L = lerp(0.075, 0.055, f);
      for (let i = 0; i < n; i++) {
        const a = ((i + (row % 2) * 0.5) / n) * TAU + r.gauss() * 0.08,
          cx = lerp(hx, x2, f),
          dx = Math.cos(a),
          dz = Math.sin(a) * 1.18;
        sb.grid(3, 2, (k, j) => {
          const t = k / 2,
            w = lerp(0.044, 0.03, f),
            rr = rx * (1 - 0.42 * t * (0.6 + f)) + 0.002 + 0.007 * t;
          const p = M(cx + dx * rr - Math.sin(a) * (j - 0.5) * w, ty + y - L * t, -0.005 + dz * rr + Math.cos(a) * (j - 0.5) * w);
          const n2 = V(sd * dx, 0.12, dz).normalize();
          sb.v(
            p,
            n2,
            uvc(CELL.contour, j, t),
            [15, 0, 0.3, lerp(0.66, 1, t)],
            [0, 0.84, 1],
            [0, 0],
            y - L * t > 0
              ? [
                  [b('thi'), 0.62],
                  [BI.hips, 0.38],
                ]
              : [[b('thi'), 1]],
          );
        });
      }
    }
    const yA = ty - L1,
      yF = yA - L2;
    const ts = [
      [0.03, 0.0125, 0.0145],
      [0.012, 0.014, 0.0165],
      [-0.004, 0.0145, 0.017],
      [-0.022, 0.0115, 0.0135],
      [-0.06, 0.0086, 0.0112],
      [-0.15, 0.008, 0.0106],
      [-0.24, 0.0084, 0.0112],
      [-0.272, 0.0102, 0.0128],
      [-0.292, 0.0112, 0.014],
      [-0.305, 0.008, 0.01],
    ];
    sb.grid(ts.length, 11, (i, j) => {
      const [y, rx, rz] = ts[i],
        a = (j / 10) * TAU;
      const f = smooth(-0.004 + 0.02, -0.004 - 0.02, y);
      sb.v(
        M(x2 + Math.cos(a) * rx, yA + y, -0.005 + Math.sin(a) * rz),
        V(sd * Math.cos(a), 0, Math.sin(a)),
        SOLID,
        [12, 12, 0, 0.95],
        [2, 0.5, 0.25],
        [(j / 10) * 0.75, y * 6],
        [
          [b('thi'), 1 - f],
          [b('shi'), f],
        ],
      );
    });
    // 蹼足：四趾全连蹼（鹈形目特征）
    const F = b('foo'),
      O = b('toe'),
      jt = M(x2, yF, -0.005),
      toes = [
        [-0.46, 0.098],
        [-0.02, 0.12],
        [0.42, 0.108],
      ];
    const tw = (z) => {
      const f = smooth(-0.03, -0.075, z + 0.005);
      return [
        [F, 1 - f],
        [O, f],
      ];
    };
    const toe = (a, t, L) => V(sd * Math.sin(a) * L * t, -0.0095 - 0.004 * t + 0.006 * Math.sin(t * 3.14), -Math.cos(a) * L * t);
    const allT = [...toes, [2.0, 0.05]];
    allT.forEach(([a, L]) =>
      sb.grid(7, 7, (i, j) => {
        const t = i / 6,
          e = (j / 6) * TAU,
          rr = lerp(0.0072, 0.0038, t) * (i === 6 ? 0.25 : 1) * (1 + 0.16 * Math.sin(t * 15));
        const c = toe(a, t, L),
          sv = V(Math.cos(a) * sd, 0, Math.sin(a));
        const n = sv
          .clone()
          .multiplyScalar(Math.cos(e))
          .add(V(0, Math.sin(e), 0));
        const p = jt.clone().add(c).addScaledVector(n, rr);
        sb.v(p, n, SOLID, [12, 12, 0, t > 0.93 ? 0.16 : 1], [2, 0.5, 0.25], [e * 0.1, t], tw(p.z));
      }),
    );
    const web = (a, b2) =>
      sb.grid(7, 6, (i, j) => {
        const t = (i / 6) * 0.97,
          f = j / 5;
        const pa = toe(a[0], t, a[1]),
          pb = toe(b2[0], t, b2[1]);
        const c = pa.lerp(pb, f);
        c.multiplyScalar(1 - 0.1 * Math.sin(f * Math.PI) * t);
        c.y -= 0.002 * Math.sin(f * Math.PI);
        const p = jt.clone().add(c);
        sb.v(p, V(0, 1, 0), SOLID, [12, 11, 0.18, 0.92], [2, 0.46, 1.4], [f * 0.5, t * 0.8], tw(p.z));
      });
    web(toes[0], toes[1]);
    web(toes[1], toes[2]);
    web(toes[2], allT[3]);
  }
  // 尾羽
  for (let i = 0; i < 15; i++) {
    const f = i / 14 - 0.5,
      a = f * 1.05,
      k = 7 - Math.abs(i - 7);
    for (const [L, W, cell, y0, seg, c] of [
      [0.155 - 0.05 * Math.abs(f), 0.05, CELL.tail, 0, 4, [6, 6, 0]],
      [0.08, 0.05, CELL.covert, 0.009, 2, [14, 0, 0.5]],
      [0.075, 0.05, CELL.contour, -0.012, 2, [15, 0, 0.5]],
    ])
      sb.grid(seg + 1, 3, (r2, j) => {
        const t = r2 / seg,
          u = j - 1,
          d = V(Math.sin(a), 0.12, Math.cos(a)).normalize(),
          s2 = V(Math.cos(a), 0, -Math.sin(a));
        const p = V(f * 0.085, 0.742 + y0 + k * 0.0009, 0.335 - Math.abs(f) * 0.02)
          .addScaledVector(d, L * t)
          .addScaledVector(s2, u * W * 0.5);
        p.y -= Math.abs(u) * 0.004 + 0.04 * t * t * L + u * 0.0015;
        sb.v(
          p,
          V(s2.x * u * 0.15, y0 < 0 ? -1 : 1, 0.1).normalize(),
          uvc(cell, j / 2, t),
          [...c, lerp(0.75, 1, smooth(0, 0.4, t))],
          [0, 0.7, 0.85],
          [0, 0],
          [[BI.tail, 1]],
        );
      });
  }
  // 颈部接喉囊处的过渡裸皮由喉囊网格覆盖
  const g = sb.build();
  g.boundingSphere = new THREE.Sphere(V(0, 0.95, 0), 1.9);
  g.boundingBox = new THREE.Box3(V(-1.4, 0, -1.4), V(1.4, 2.2, 1.4));
  return g;
}
const JD = V(0, -0.182, -0.983).normalize(),
  JU = V(0, 0.983, -0.182).normalize();
const jw = profile([
  [0, 0.0345],
  [0.08, 0.0315],
  [0.25, 0.0245],
  [0.5, 0.0215],
  [0.78, 0.0245],
  [0.92, 0.019],
  [1, 0.002],
]);
function jawEdge(t, s) {
  return V(0, 1.5255, -0.252)
    .addScaledVector(JD, 0.462 * t)
    .addScaledVector(JU, -0.0034 - 0.001 * Math.sin(t * 3.1))
    .add(V(s * jw(t), 0, 0));
}
/** 喉囊：左右下颌支之间的一张薄膜，t<0 的部分裹住喉部 */
function buildPouch() {
  const P = [],
    N = [],
    U = [],
    I = [],
    A = [];
  const R = 44,
    C = 23,
    dep = profile([
      [-0.3, 0.012],
      [-0.16, 0.055],
      [0, 0.082],
      [0.16, 0.09],
      [0.4, 0.07],
      [0.7, 0.038],
      [0.92, 0.014],
      [1, 0.003],
    ]);
  const pt = (t, a) => {
    const w = t < 0 ? lerp(0.035, 0.0345, sat(1 + t / 0.3)) * 1.02 : jw(t),
      sn = Math.sin(a),
      cs = Math.cos(a);
    const e = V(0, 1.5255, -0.252)
      .addScaledVector(JD, 0.462 * t)
      .addScaledVector(JU, -0.0052);
    const back = t < 0 ? -t / 0.3 : 0;
    e.y -= back * 0.03;
    e.z -= back * 0.028;
    const d = dep(t);
    return e.add(V(cs * w * (1 + 0.1 * sn), -Math.pow(sn, 0.72) * d, Math.pow(sn, 0.8) * d * 0.1));
  };
  for (let i = 0; i < R; i++) {
    const t = lerp(-0.3, 0.995, Math.pow(i / (R - 1), 0.95));
    for (let j = 0; j < C; j++) {
      const a = (j / (C - 1)) * Math.PI,
        p = pt(t, a),
        d1 = pt(t + 0.01, a).sub(pt(t - 0.01, a)),
        d2 = pt(t, Math.min(Math.PI, a + 0.05)).sub(pt(t, Math.max(0, a - 0.05)));
      const n = d2.cross(d1).normalize();
      if (n.y > 0.2 && Math.sin(a) > 0.3) n.negate();
      P.push(p.x, p.y, p.z);
      N.push(n.x, n.y, n.z);
      U.push(t, a / Math.PI);
      A.push(Math.sin(a) * smooth(-0.3, 0.02, t) * (1 - smooth(0.72, 1, t)));
    }
    if (i < R - 1)
      for (let j = 0; j < C - 1; j++) {
        const q = i * C + j;
        I.push(q, q + 1, q + C, q + 1, q + C + 1, q + C);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(A, 1));
  g.setIndex(I);
  {
    // 统一绕序
    const p = g.attributes.position,
      n = g.attributes.normal,
      a = V(),
      b = V(),
      c = V(),
      m = V();
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) {
      a.fromBufferAttribute(p, ix[i]);
      b.fromBufferAttribute(p, ix[i + 1]);
      c.fromBufferAttribute(p, ix[i + 2]);
      m.fromBufferAttribute(n, ix[i]);
      if (b.sub(a).cross(c.sub(a)).dot(m) < 0) {
        const t = ix[i + 1];
        ix[i + 1] = ix[i + 2];
        ix[i + 2] = t;
      }
    }
  }
  return g;
}
const EYE = V(0.0378, 1.5455, -0.2035),
  EAX = V(0.93, 0.05, -0.36).normalize();
function buildEyes() {
  const P = [],
    N = [],
    L = [],
    I = [];
  for (const s of [1, -1]) {
    const g = new THREE.SphereGeometry(0.0128, 28, 20),
      p = g.attributes.position,
      b = P.length / 3;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      P.push(x + s * EYE.x, y + EYE.y, z + EYE.z);
      const l = Math.hypot(x, y, z);
      N.push(x / l, y / l, z / l);
      L.push((x * s) / l, y / l, z / l);
    }
    for (let i = 0; i < g.index.count; i++) I.push(g.index.array[i] + b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('aL', new THREE.Float32BufferAttribute(L, 3));
  g.setIndex(I);
  return g;
}

// 配饰
export const HATS = ['不戴', '竞赛头盔', '小布帽', '飞行护目镜'];
function buildHat(k) {
  // 顶点色 r 通道 <0 → 主色槽
  const P = [],
    N = [],
    C = [],
    I = [];
  const add = (g, f, rough) => {
    const b = P.length / 3,
      p = g.attributes.position;
    g.computeVertexNormals();
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      P.push(p.getX(i), p.getY(i), p.getZ(i));
      N.push(n.getX(i), n.getY(i), n.getZ(i));
      const c = typeof f === 'function' ? f(p.getX(i), p.getY(i), p.getZ(i)) : f;
      C.push(...c, rough);
    }
    for (let i = 0; i < g.index.count; i++) I.push(g.index.array[i] + b);
  };
  const cx = V(0, k === 1 ? 1.5575 : 1.551, k === 1 ? -0.17 : -0.176);
  if (k === 1) {
    const nU = 48,
      nV = 20,
      pos = [],
      idx = [];
    const f = (u, v) => {
      const a = u * TAU,
        e = v * 1.62,
        sx = Math.sin(e) * Math.cos(a),
        sz = Math.sin(e) * Math.sin(a),
        y = Math.cos(e);
      let rx = 0.0555,
        ry = 0.05,
        rz = sz > 0 ? 0.088 : 0.07;
      const rib = Math.cos(sx * 21) * smooth(1.35, 0.9, e);
      const q = 1 + 0.028 * rib;
      return V(
        cx.x + sx * rx * q,
        cx.y + 0.003 + y * ry * q + (sz > 0 ? 0.006 * sz : -0.004 * sz * sz),
        cx.z + 0.006 + sz * rz * q,
      );
    };
    for (let j = 0; j <= nV; j++)
      for (let i = 0; i <= nU; i++) {
        const p = f(i / nU, j / nV);
        pos.push(p.x, p.y, p.z);
      }
    for (let j = 0; j < nV; j++)
      for (let i = 0; i < nU; i++) {
        const a = j * (nU + 1) + i,
          c = a + nU + 1;
        idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    add(
      g,
      (x, y, z) => {
        const s = (x - cx.x) / 0.0555,
          e = (y - cx.y) / 0.05;
        const vent = Math.cos(s * 21) < -0.3 && e > 0.3 && e < 0.97 && Math.abs(z - cx.z) < 0.062;
        return vent ? [0.012, 0.012, 0.014] : Math.abs(s) < 0.09 ? [0.85, 0.85, 0.85] : [-1, 0, 0];
      },
      0.28,
    );
    for (const s of [-1, 1])
      for (const z0 of [-0.225, -0.15]) {
        const cv = new THREE.CatmullRomCurve3([
          V(s * 0.05, 1.556, z0),
          V(s * 0.0475, 1.522, z0 * 0.5 - 0.092),
          V(s * 0.03, 1.492, -0.186),
          V(0, 1.486, -0.186),
        ]);
        add(new THREE.TubeGeometry(cv, 14, 0.002, 5), [0.02, 0.02, 0.022], 0.6);
      }
  }
  if (k === 2) {
    const g = new THREE.SphereGeometry(1, 36, 14, 0, TAU, 0, 1.45);
    g.scale(0.0515, 0.052, 0.066);
    g.translate(cx.x, cx.y - 0.001, cx.z + 0.006);
    add(g, (x) => (Math.abs(x) < 0.0095 ? [0.86, 0.85, 0.82] : Math.abs(x) < 0.0125 ? [0.03, 0.03, 0.03] : [-1, 0, 0]), 0.85);
    const b = new THREE.CylinderGeometry(0.052, 0.056, 0.004, 28, 1, false, Math.PI * 0.64, Math.PI * 0.72);
    b.scale(0.92, 1, 1.0);
    b.rotateX(-0.34);
    b.translate(0, 1.566, -0.202);
    add(b, (x) => (Math.abs(x) < 0.0095 ? [0.86, 0.85, 0.82] : [-1, 0, 0]), 0.8);
  }
  if (k === 3) {
    const t = new THREE.TorusGeometry(1, 0.075, 7, 40);
    t.rotateX(Math.PI / 2);
    t.scale(0.0475, 0.07, 0.056);
    t.rotateX(-0.18);
    t.translate(0, 1.552, -0.172);
    add(t, [0.09, 0.045, 0.02], 0.6);
    for (const s of [-1, 1]) {
      const m = new THREE.Matrix4().lookAt(V(), V(s * EAX.x, EAX.y, EAX.z).negate(), V(0, 1, 0));
      const r = new THREE.TorusGeometry(0.0205, 0.004, 9, 28);
      r.applyMatrix4(m);
      r.translate(s * 0.0505, EYE.y, EYE.z - 0.003);
      add(r, [0.62, 0.42, 0.12], 0.25);
    }
  }
  if (!P.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(C, 4));
  g.setIndex(I);
  return g;
}

/** 所有鹈鹕共享的资源 */
export function make(renderer, q) {
  const tex = featherTextures(q.tex >= 1024 ? 1024 : 512, q.aniso),
    body = buildBody(q),
    pouch = buildPouch(),
    eyes = buildEyes(),
    hats = HATS.map((_, i) => buildHat(i));
  return {
    tex,
    body,
    pouch,
    eyes,
    hats,
    q,
    tris: body.index.count / 3,
    dispose() {
      tex.dispose();
      body.dispose();
      pouch.dispose();
      eyes.dispose();
      hats.forEach((h) => h?.dispose());
    },
  };
}

// ------------------------------------------------------------------ 姿态解算
const _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _e = new THREE.Euler(0, 0, 0, 'YXZ'),
  _m = new THREE.Matrix4(),
  _a = V(),
  _b = V(),
  _c = V(),
  _d = V(),
  _x = V(),
  _y = V(),
  _z = V(),
  ONE = V(1, 1, 1);
/** 由主轴与次轴提示构造旋转：绑定姿势中主轴为 X（翼）或 -Y（腿） */
function wingQ(dir, zh, sd, out) {
  _x.copy(dir).multiplyScalar(sd).normalize();
  _z.copy(zh).addScaledVector(_x, -zh.dot(_x)).normalize();
  _y.crossVectors(_z, _x);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
function legQ(dir, zh, out) {
  _y.copy(dir).negate().normalize();
  _z.copy(zh).addScaledVector(_y, -zh.dot(_y)).normalize();
  _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
/** 双骨 IK：返回肘 / 踝位置 */
function ik(a, t, l1, l2, pole, out) {
  _d.subVectors(t, a);
  let d = _d.length();
  const mx = (l1 + l2) * 0.9985;
  if (d > mx) {
    _d.multiplyScalar(mx / d);
    t.copy(a).add(_d);
    d = mx;
  }
  d = Math.max(d, Math.abs(l1 - l2) + 0.01);
  const u = _c.copy(_d).normalize();
  const p = (l1 * l1 - l2 * l2 + d * d) / (2 * d),
    h = Math.sqrt(Math.max(0, l1 * l1 - p * p));
  _b.copy(pole).addScaledVector(u, -pole.dot(u)).normalize();
  return out.copy(a).addScaledVector(u, p).addScaledVector(_b, h);
}

export class Pelican {
  constructor(assets, species, q, o = {}) {
    this.as = assets;
    const g = (this.group = new THREE.Group());
    const sp = (this.sp = SPECIES[species] || SPECIES[0]);
    this.species = species;
    this.uPal = { value: PAL_KEYS.map((k) => new THREE.Vector3(...S(sp[k]))) };
    const T = assets.tex;
    this.uInk = { value: 0 };
    this.mat = patch(
      new THREE.MeshStandardMaterial({
        map: T.map,
        alphaTest: 0.5,
        alphaToCoverage: q.msaa > 0,
        side: THREE.DoubleSide,
        roughness: 1,
        metalness: 0,
      }),
      {
        key: 'pelican',
        uniforms: {
          uPal: this.uPal,
          tFn: { value: T.nrm },
          tPl: { value: T.plume },
          tSk: { value: T.skin },
          uInk: this.uInk,
          uCurl: (this.uCurl = { value: sp.curl }),
        },
        vHead:
          'attribute vec4 aC; attribute vec3 aT; attribute vec2 aD; uniform vec3 uPal[ 16 ]; uniform float uCurl; varying vec3 vPc, vTy; varying vec2 vDt; varying float vSh;',
        vBegin:
          'vPc = mix( uPal[ int( aC.x + 0.5 ) ], uPal[ int( aC.y + 0.5 ) ], aC.z ); vTy = aT; vDt = aD; vSh = aC.w; if ( aD.y > 0.5 && aT.x < 0.5 ) transformed += normal * uCurl * aD.x * aD.x * 0.030 * ( 0.6 + 0.8 * h11( position.z * 911.0 + position.x * 517.0 ) );',
        fHead:
          'uniform sampler2D tFn, tPl, tSk; uniform float uInk; varying vec3 vPc, vTy; varying vec2 vDt; varying float vSh; vec3 gNm;',
        fColor: /* glsl */ `
        vec3 tc = diffuseColor.rgb; float lum = 1.0; if ( vTy.x < 0.5 ) { gNm = texture2D( tFn, vMapUv ).xyz * 2.0 - 1.0; lum = mix( 0.42, 1.10, tc.g ); } else { diffuseColor.a = 1.0; vec4 dt = vTy.x < 1.5 ? texture2D( tPl, vDt ) : texture2D( tSk, vDt * ( vTy.x > 2.5 ? vec2( 1.0, 0.35 ) : vec2( 1.0 ) ) ); gNm = vec3( dt.xy * 2.0 - 1.0, 1.0 ) * vec3( vec2( vTy.x > 2.5 ? 0.22 : vTy.x > 2.1 ? 0.28 : 0.8 ), 1.0 ); lum = vTy.x < 1.5 ? mix( 0.62, 1.08, dt.z * dt.z ) : mix( vTy.x > 2.1 ? 0.90 : 0.70, 1.04, dt.z ); if ( vTy.x > 2.5 ) lum = mix( 0.92, 1.0, dt.z ) * ( 0.9 + 0.2 * texture2D( uNoiseTex, vDt * vec2( 0.9, 0.09 ) ).r ); }
        diffuseColor.rgb = vPc * lum * vSh; if ( uInk > 0.0 ) { float ik = smoothstep( 1.0 - uInk * 0.75, 1.0 - uInk * 0.75 + 0.05, texture2D( uNoiseTex, vDt * 0.6 + vPc.xy + vFogRay.xy * 0.3 ).r + 0.18 ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.01, 0.01, 0.016 ), ik * 0.9 ); }`,
        fRough: 'roughnessFactor = mix( vTy.y, vTy.y * 0.62, uWet * 0.7 );',
        fNormal: /* glsl */ `{ vec2 qv = vTy.x < 0.5 ? vMapUv : vDt; vec3 dp1 = dFdx( -vViewPosition ), dp2 = dFdy( -vViewPosition ); vec2 d1 = dFdx( qv ), d2 = dFdy( qv ); vec3 p2 = cross( dp2, normal ), p1 = cross( normal, dp1 ); vec3 T = p2 * d1.x + p1 * d2.x, B = p2 * d1.y + p1 * d2.y; float im = inversesqrt( max( max( dot( T, T ), dot( B, B ) ), 1e-22 ) ); normal = normalize( T * im * gNm.x * 0.75 + B * im * gNm.y * 0.75 + normal ); }`,
        fLight: /* glsl */ `{ float nl = dot( normal, directLight.direction ), wr = max( 0.0, ( nl + 0.42 ) / 1.42 ) - max( 0.0, nl ); float bk = pow( clamp( dot( -geometryViewDir, directLight.direction ), 0.0, 1.0 ), 4.0 ); float rim = pow( 1.0 - clamp( dot( normal, geometryViewDir ), 0.0, 1.0 ), 3.0 ); reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * diffuseColor.rgb * vTy.z * ( wr * 0.55 + bk * 0.55 + rim * 0.10 ) * mix( vec3( 1.0 ), vec3( 1.06, 0.98, 0.90 ), 0.6 ); reflectedLight.indirectDiffuse *= 1.0 + 0.22 * rim * vTy.z; }`,
      },
    );
    const bones = RIG.map(() => {
      const b = new THREE.Bone();
      b.matrixAutoUpdate = false;
      return b;
    });
    const sk = (this.skel = new THREE.Skeleton(
      bones,
      bones.map(() => new THREE.Matrix4()),
    ));
    sk.computeBoneTexture();
    const self = this;
    sk.update = function () {
      if (self.dirty) {
        self.dirty = false;
        if (this.boneTexture) this.boneTexture.needsUpdate = true;
      }
    };
    const m = (this.mesh = new THREE.SkinnedMesh(assets.body, this.mat));
    m.bindMode = 'detached';
    m.bind(sk, new THREE.Matrix4());
    m.boundingSphere = assets.body.boundingSphere;
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    // 喉囊
    this.uP = { uSag: { value: new THREE.Vector4(0, 0, 0, 0) }, uPc: { value: new THREE.Vector3(...S(sp.pouch)) } };
    this.pmat = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.42, metalness: 0 }), {
      key: 'pouch',
      uniforms: this.uP,
      vHead: 'attribute float aS; uniform vec4 uSag; varying vec2 vU; varying float vS;',
      vBegin:
        'vU = uv; vS = aS; { float w = aS * aS; transformed.y -= w * uSag.x * ( 0.55 + 0.45 * sin( clamp( uv.x + 0.25, 0.0, 1.0 ) * 3.1416 ) ); transformed.x += w * uSag.y + position.x * w * uSag.w; transformed.z += w * uSag.z; transformed += normal * w * uSag.w * 0.020; }',
      fHead: 'uniform vec3 uPc; varying vec2 vU; varying float vS;',
      fColor: /* glsl */ `float vn = abs( texture2D( uNoiseTex, vec2( vU.y * 0.32, vU.x * 0.16 ) + 0.02 * texture2D( uNoiseTex, vU * 0.9 ).rg ).g - 0.5 ); float ve = smoothstep( 0.035, 0.0, vn ) * vS; float fo = 0.5 + 0.5 * sin( vU.y * 70.0 + 5.0 * texture2D( uNoiseTex, vU * vec2( 0.11, 0.4 ) ).r ); vec3 pc = uPc * ( 0.82 + 0.20 * fo * ( 0.35 + 0.65 * vS ) ); pc = mix( pc, uPc * vec3( 0.78, 0.40, 0.34 ), ve * 0.55 ); diffuseColor.rgb = pc * mix( 0.86, 1.04, vS );`,
      fRough: 'roughnessFactor = 0.40 + 0.12 * fo;',
      fLight:
        'float bl = max( 0.0, -dot( normal, directLight.direction ) ) * 0.8 + 0.25 * pow( clamp( dot( -geometryViewDir, directLight.direction ), 0.0, 1.0 ), 2.0 ); reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * pow( diffuseColor.rgb, vec3( 1.25 ) ) * vec3( 1.35, 0.95, 0.70 ) * bl * 1.15 * mix( 0.4, 1.0, vS );',
    });
    const rig = (geo, mat) => {
      const e = new THREE.Mesh(geo, mat);
      e.matrixAutoUpdate = false;
      e.castShadow = e.receiveShadow = true;
      g.add(e);
      return e;
    };
    this.pouch = rig(assets.pouch, this.pmat);
    this.uE = {
      uIris: { value: new THREE.Vector3(...S(sp.iris)) },
      uLid: { value: new THREE.Vector3(...S(sp.ring)) },
      uBl: { value: 0 },
    };
    this.emat = patch(new THREE.MeshStandardMaterial({ roughness: 0.04, metalness: 0 }), {
      key: 'eye',
      uniforms: this.uE,
      vHead: 'attribute vec3 aL; varying vec3 vL;',
      vBegin: 'vL = aL;',
      fHead: 'uniform vec3 uIris, uLid; uniform float uBl; varying vec3 vL; float gLid;',
      fColor: `vec3 el = normalize( vL ); float an = acos( clamp( dot( el, vec3( ${EAX.x.toFixed(4)}, ${EAX.y.toFixed(4)}, ${EAX.z.toFixed(4)} ) ), -1.0, 1.0 ) ); vec3 ir = uIris * ( 0.65 + 0.8 * smoothstep( 0.36, 0.72, an ) ); vec3 ec = mix( vec3( 0.004 ), ir, smoothstep( 0.36, 0.41, an ) ); ec = mix( ec, vec3( 0.012, 0.008, 0.008 ), smoothstep( 0.86, 0.96, an ) ); gLid = max( step( 0.86 - uBl * 2.0 - 0.10 * el.z * el.z, el.y ), step( el.y, -0.88 + uBl * 0.4 ) ); diffuseColor.rgb = mix( ec, uLid * 0.8, gLid );`,
      fRough: 'roughnessFactor = mix( 0.04, 0.55, gLid );',
    });
    this.eyes = rig(assets.eyes, this.emat);
    this.uH = { value: new THREE.Vector3(0.7, 0.1, 0.05) };
    this.hmat = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.4, metalness: 0 }), {
      key: 'hat',
      uniforms: { uH: this.uH },
      vHead: 'attribute vec4 aH; varying vec4 vH; uniform vec3 uH;',
      vBegin: 'vH = vec4( aH.x < 0.0 ? uH : aH.xyz, aH.w );',
      fHead: 'varying vec4 vH;',
      fColor: 'diffuseColor.rgb = vH.rgb;',
      fRough: 'roughnessFactor = vH.w;',
    });
    this.setHat(o.hat || 0, o.color);
    if (o.scarf) this._scarf(o.scarf);
    this.W = RIG.map((r) => new THREE.Matrix4().makeTranslation(r[2], r[3], r[4]));
    this.bind = RIG.map((r) => V(r[2], r[3], r[4]));
    this.off = RIG.map((r, i) => {
      const p = r[1] ? BI[r[1]] : -1;
      return p < 0 ? this.bind[i].clone() : this.bind[i].clone().sub(this.bind[p]);
    });
    this.par = RIG.map((r) => (r[1] ? BI[r[1]] : -1));
    this.Q = RIG.map(() => new THREE.Quaternion()); // 世界（鸟局部空间）朝向
    this.pos = this.bind.map((b) => b.clone());
    this.sc = RIG.map(() => 1);
    Object.assign(this, {
      t: Math.random() * 100,
      open: 0,
      tuck: 0,
      stand: 0,
      look: 0,
      lookP: 0,
      sagV: 0,
      sag: 0,
      swX: 0,
      swXv: 0,
      swZ: 0,
      swZv: 0,
      blink: 0,
      nextBlink: 2,
      flap: 0,
      fill: 0,
      air: 0,
      lastV: 0,
      jaw: 0,
      win: 0,
      dirty: true,
      headRoll: 0,
      headPitch: 0,
      breath: 0,
      ink: 0,
      flapV: 0,
    });
  }
  setSpecies(i) {
    const sp = (this.sp = SPECIES[i]);
    this.species = i;
    PAL_KEYS.forEach((k, j) => this.uPal.value[j].set(...S(sp[k])));
    this.uP.uPc.value.set(...S(sp.pouch));
    this.uE.uIris.value.set(...S(sp.iris));
    this.uE.uLid.value.set(...S(sp.ring));
    this.uCurl.value = sp.curl;
  }
  setHat(k, color) {
    if (this.hat) {
      this.group.remove(this.hat);
      this.hat = null;
    }
    const g = this.as.hats[k];
    if (color) this.uH.value.set(...color);
    if (!g) return;
    this.hat = new THREE.Mesh(g, this.hmat);
    this.hat.matrixAutoUpdate = false;
    this.hat.castShadow = this.hat.receiveShadow = true;
    this.group.add(this.hat);
  }
  // 围巾：颈圈 + 随风飘的尾带（质点链）
  _scarf(color) {
    const N = (this.sn = 9);
    this.snode = Array.from({ length: N }, () => ({ p: V(), o: V() }));
    const g = (this.sgeo = new THREE.BufferGeometry());
    const RN = 36,
      rows = 10;
    const cnt = (RN + 1) * rows + N * 2;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cnt * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(cnt * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const uv = new Float32Array(cnt * 2),
      I = [];
    for (let i = 0; i <= RN; i++)
      for (let j = 0; j < rows; j++) {
        uv[(i * rows + j) * 2] = (i / RN) * 6;
        uv[(i * rows + j) * 2 + 1] = j / (rows - 1);
        if (i < RN && j < rows - 1) {
          const a = i * rows + j;
          I.push(a, a + 1, a + rows, a + 1, a + rows + 1, a + rows);
        }
      }
    const b = (RN + 1) * rows;
    for (let i = 0; i < N; i++) {
      uv[(b + i * 2) * 2] = i * 0.62;
      uv[(b + i * 2 + 1) * 2] = i * 0.62;
      uv[(b + i * 2 + 1) * 2 + 1] = 1;
      if (i < N - 1) {
        const a = b + i * 2;
        I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(I);
    this.srn = RN;
    this.srow = rows;
    this.uS = { value: Array.isArray(color) ? new THREE.Vector3(...color) : new THREE.Vector3(0.62, 0.05, 0.035) };
    this.smat = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.92, metalness: 0 }), {
      key: 'scarf',
      uniforms: { uS: this.uS },
      vHead: 'varying vec2 vU;',
      vBegin: 'vU = uv;',
      fHead: 'varying vec2 vU; uniform vec3 uS;',
      fColor:
        'float st = step( 0.72, fract( vU.x ) ); diffuseColor.rgb = mix( uS, vec3( 0.82, 0.80, 0.74 ), st ) * ( 0.80 + 0.2 * sin( vU.y * 90.0 ) * sin( vU.x * 60.0 ) );',
    });
    const m = (this.scarf = new THREE.Mesh(g, this.smat));
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
    this.sInit = false;
  }

  _fk(i, qx, qy, qz) {
    // 相对父骨骼旋转
    const p = this.par[i];
    _q.setFromEuler(_e.set(qx, qy, qz));
    this.Q[i].copy(this.Q[p]).multiply(_q);
    this.pos[i].copy(this.off[i]).multiplyScalar(this.sc[p]).applyQuaternion(this.Q[p]).add(this.pos[p]);
  }
  _child(i, q) {
    const p = this.par[i];
    this.pos[i].copy(this.off[i]).applyQuaternion(this.Q[p]).add(this.pos[p]);
    if (q) this.Q[i].copy(q);
  }

  /**
   * bike：Bike 实例（提供握把 / 脚踏位置）
   * st：{ crank, cadence, lean, pitch, speed, accel, effort 0-1, tuck 0-1, stand 0-1, open 0-1 展翼, flap 拍翼相位速率, look 偏航, lookP 俯仰, brake, win, crash, pouch 0-1, windX }
   */
  update(dt, bike, st = {}) {
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const t = this.t,
      B = BI,
      K = (k, v, r) => {
        this[k] = damp(this[k], v || 0, r, dt);
      };
    const cr = st.crank || 0,
      eff = st.effort || 0,
      spd = st.speed || 0;
    K('open', st.open, 9);
    K('tuck', st.tuck, 5);
    K('stand', st.stand, 6);
    K('look', st.look, 7);
    K('lookP', st.lookP, 6);
    K('fill', st.pouch, 6);
    K('win', st.win, 5);
    K('headRoll', st.lean, 9);
    K('headPitch', st.pitch, 9);
    K('ink', st.ink, 3);
    this.uInk.value = this.ink;
    this.flap += (st.flap || 0) * dt;
    const op = this.open,
      tk = this.tuck,
      sd0 = this.stand,
      wn = this.win;
    this.breath += dt * (1.4 + 3.2 * eff);
    const br = Math.sin(this.breath) * (0.5 + 0.5 * eff);
    // ---- 躯干 ----
    const s1 = Math.sin(cr),
      c2 = Math.cos(cr * 2),
      P = this.pos,
      Q = this.Q;
    const bob = eff * (1 + sd0);
    P[B.hips]
      .copy(this.bind[B.hips])
      .add(_a.set(-s1 * 0.007 * bob, c2 * 0.0035 * bob - 0.006 + sd0 * 0.062 + (st.hop || 0) * 0.05, -sd0 * 0.055 + tk * 0.006));
    Q[B.hips].setFromEuler(_e.set(-0.1 * tk - 0.06 * sd0 + 0.03 * (st.brake || 0) + 0.08 * wn, 0, s1 * 0.035 * bob));
    this.sc[B.chest] = 1;
    this._fk(B.spine, -0.1 * tk + 0.012 * br, 0.02 * s1 * bob, -s1 * 0.02 * bob);
    this._fk(B.chest, -0.1 * tk - 0.012 * br + 0.06 * wn, -this.look * 0.06, -s1 * 0.022 * bob);
    this._fk(
      B.tail,
      -0.1 + 0.12 * op - 0.2 * (st.brake || 0) + Math.sin(t * 2.1) * 0.02 + 0.03 * bob * c2,
      Math.sin(t * 1.3) * 0.03 + s1 * 0.05 * bob,
      (st.lean || 0) * -0.25,
    );
    // ---- 颈与头：头部稳定，侧倾与颠簸由颈部吸收 ----
    const lk = this.look,
      lp = this.lookP,
      pump = eff * 0.045 * c2 + (st.accel || 0) * -0.012;
    const hr = this.headRoll * 0.8,
      hp = this.headPitch * 0.75;
    const nP = [
      -0.2 * tk + pump * 0.6 - 0.1 * op + 0.1 * wn,
      -0.3 * tk + pump * 0.5 - 0.22 * op,
      -0.16 * tk - 0.12 * op - pump * 0.2,
      0.18 * tk + 0.1 * op - pump * 0.5,
      0.24 * tk + 0.16 * op - pump * 0.4,
    ];
    const nY = [0.08, 0.13, 0.18, 0.2, 0.2],
      nR = [0.1, 0.16, 0.18, 0.18, 0.16];
    ['neck0', 'neck1', 'neck2', 'neck3', 'neck4'].forEach((k, i) =>
      this._fk(B[k], nP[i] + lp * 0.1 - hp * 0.08 + 0.01 * br * (i < 2 ? 1 : -1), lk * nY[i], -hr * nR[i]),
    );
    this._child(B.head);
    Q[B.head].setFromEuler(
      _e.set(
        -hp + lp + 0.02 * tk + 0.05 * op + 0.24 * wn + Math.sin(t * 0.9) * 0.012,
        lk + Math.sin(t * 0.53) * 0.02 * (1 - eff),
        -hr * 1.0,
      ),
    );
    const jaw = Math.max(st.jaw || 0, wn * (0.5 + 0.5 * Math.sin(t * 9)), 0.1 * eff * (0.5 + 0.5 * Math.sin(this.breath)));
    this.jaw = damp(this.jaw, jaw, 14, dt);
    this._fk(B.jaw, -this.jaw * 0.34, 0, 0);
    // ---- 翼 ----
    const ph = this.flap,
      fs = Math.sin(ph),
      fcs = Math.cos(ph),
      flapOn = sat((st.flap || 0) / 6);
    const flut = sat(spd / 16);
    for (const [sd, K2] of [
      [1, 'R'],
      [-1, 'L'],
    ]) {
      const h = B['hum' + K2],
        f = B['far' + K2],
        n = B['han' + K2];
      this._child(h);
      const A = P[h];
      const grip = sd > 0 ? bike.gripR : bike.gripL;
      const tgt = _x.copy(grip);
      tgt.y += 0.02;
      tgt.z += 0.006;
      const T = this._t || (this._t = V());
      T.copy(tgt);
      const E = this._e || (this._e = V());
      ik(A, T, W1, W2, _y.set(sd * 1.0, -0.32 - 0.2 * tk, 0.42), E);
      const qa = this._qa || (this._qa = new THREE.Quaternion()),
        qb = this._qb || (this._qb = new THREE.Quaternion()),
        qc = this._qc || (this._qc = new THREE.Quaternion());
      const u1 = this._u1 || (this._u1 = V()),
        u2 = this._u2 || (this._u2 = V()),
        u3 = this._u3 || (this._u3 = V());
      u1.subVectors(E, A);
      u2.subVectors(T, E);
      wingQ(u1, V(sd * 0.05, -0.55, 1), sd, qa);
      wingQ(u2, V(sd * 0.42, -1, 0.3), sd, qb);
      u3.set(sd * 0.16, -0.4, 1);
      wingQ(u3, V(sd * 0.25, -1, -0.45), sd, qc);
      if (op > 0.002 || wn > 0.002) {
        const o = Math.max(op, wn),
          wv = wn * Math.sin(t * 6 + (sd > 0 ? 0 : 0.5)) * 0.22;
        const el = lerp(0.1, 0.1 + 0.72 * fs, flapOn) * (1 - wn) + wn * (0.95 + wv),
          sw = lerp(0.1, 0.22 - 0.2 * fcs, flapOn),
          fo = lerp(0.1, 0.38 * Math.max(0, fcs), flapOn);
        const d1 = _a
            .set(sd * Math.cos(el) * Math.cos(sw), Math.sin(el), Math.sin(sw) * 0.8)
            .normalize()
            .clone(),
          e2 = el - 0.3 * fo - (1 - wn) * (0.1 + 0.24 * flapOn * Math.max(0, fcs)),
          d2 = V(sd * Math.cos(e2), Math.sin(e2), -0.16 + fo * 0.2).normalize(),
          e3 = e2 - 0.12 + 0.3 * flapOn * -fcs * 0.6,
          d3 = V(sd * Math.cos(e3), Math.sin(e3), 0.05 + fo).normalize();
        const zb = V(0, 0.06 - 0.22 * flapOn * -fcs, 1);
        const s = smooth(0, 1, o);
        qa.slerp(wingQ(d1, zb, sd, _q2), s);
        qb.slerp(wingQ(d2, zb, sd, _q2), s);
        qc.slerp(wingQ(d3, zb, sd, _q2), s);
      }
      Q[h].copy(qa);
      this._child(f, qb);
      this._child(n, qc);
      const o = smooth(0, 1, Math.max(op, wn));
      const bend = -flapOn * fcs * 0.22 * op;
      const yw = (k, fold, sp2, bz = 0, sc = 1) => {
        const i = B[k + K2];
        const a = lerp(fold, sp2, o) + Math.sin(t * (13 + i) + i * 1.7) * 0.022 * flut * (1 - o * 0.5);
        this.sc[i] = lerp(sc, 1, o);
        this._fk(i, 0, sd * a, sd * (bz * o + bend * (k[0] === 'P' ? 1 : 0.4)) + sd * lerp(k[0] === 'S' ? -0.05 : 0, 0, o));
      };
      // 折翼：各组羽毛向肘部收拢（绕 Y 正向 = 朝内收）
      yw('P0', 0.04, 0.02, 0.1, 0.82);
      yw('P1', 0.52, 0, 0.05, 0.8);
      yw('P2', 1.02, 0, 0, 0.78);
      yw('S0', -0.62, 0, 0, 0.8);
      yw('S1', -0.7, 0, 0, 0.84);
      yw('S2', -0.72, 0, 0, 0.9);
      yw('T0', -0.3, 0, 0, 0.95);
      const fi = B['fin' + K2];
      this._child(fi);
      if (o < 0.5) {
        P[fi].copy(grip);
        P[fi].y += 0.022;
        const flatBar = bike.motor || bike.type === 'gravel';
        const ax =
          bike.type === 'road'
            ? _x.set(0.1 * sd, 0.42, -0.9)
            : flatBar
              ? _x.set(0.965 * sd, 0.09, 0.24)
              : _x.set(0.02 * sd, 0.05, 0.999);
        ax.multiplyScalar(sd * (flatBar ? sd : bike.type === 'road' ? 1 : -1)).normalize();
        _y.set(sd * (flatBar ? 0 : 0.35), 1, 0);
        _z.crossVectors(ax, _y).normalize();
        _y.crossVectors(_z, ax);
        Q[fi].setFromRotationMatrix(_m.makeBasis(ax, _y, _z));
        P[fi].addScaledVector(_y, 0.0);
      } else Q[fi].copy(Q[n]);
    }
    // ---- 腿 ----
    for (const [sd, K2] of [
      [1, 'R'],
      [-1, 'L'],
    ]) {
      const h = B['thi' + K2],
        k = B['shi' + K2],
        fo = B['foo' + K2],
        to = B['toe' + K2];
      this._child(h);
      if (bike.motor) P[h].x += sd * 0.04;
      const ang = cr + (sd > 0 ? 0 : Math.PI);
      let fp = bike.motor ? 0.04 : 0.1 + 0.24 * Math.sin(ang + 0.5) * (0.5 + 0.5 * eff) - 0.1 * tk;
      const ped = sd > 0 ? bike.pedR : bike.pedL;
      const FT = this._ft || (this._ft = V());
      const la = st.legs || 0;
      fp = lerp(fp, 0.9, la);
      _q.setFromEuler(_e.set(-fp, 0, 0));
      FT.set(sd * 0.002, 0.0225, 0.04)
        .applyQuaternion(_q)
        .add(ped);
      if (la > 0) FT.lerp(_a.set(sd * (0.13 + 0.05 * Math.sin(t * 9 + sd)), 0.4 + 0.06 * Math.sin(t * 11 + sd * 2), 0.26), la);
      const KN = this._kn || (this._kn = V());
      // 固定脚踏时让膝盖绕开油箱与电池舱。
      const pole = bike.motor ? _y.set(sd, 0.1, 0.64) : _y.set(sd * 0.1, 0.1, 1);
      ik(P[h], FT, L1, L2, pole, KN);
      const ld = this._ld || (this._ld = V());
      ld.subVectors(KN, P[h]);
      legQ(ld, _z.set(0, 0.35, 1).clone(), Q[h]);
      P[k].copy(KN);
      ld.subVectors(FT, KN);
      legQ(ld, V(0, 0.5, 1), Q[k]);
      P[fo].copy(FT);
      Q[fo].setFromEuler(_e.set(-fp, sd * -0.05, 0));
      this._child(to);
      _q.setFromEuler(_e.set(0.22 * fp + 0.05 + la * 0.3, 0, 0));
      Q[to].copy(Q[fo]).multiply(_q);
    }
    // ---- 写入骨骼矩阵 ----
    const bm = this.skel.boneMatrices;
    for (let i = 0; i < RIG.length; i++) {
      const s = this.sc[i];
      const isFan = s !== 1;
      _m.compose(P[i], Q[i], isFan ? _c.set(s, s, s) : ONE);
      const b = this.bind[i],
        e = _m.elements;
      const ox = i * 16;
      for (let k = 0; k < 12; k++) bm[ox + k] = e[k];
      bm[ox + 12] = e[12] - (e[0] * b.x + e[4] * b.y + e[8] * b.z);
      bm[ox + 13] = e[13] - (e[1] * b.x + e[5] * b.y + e[9] * b.z);
      bm[ox + 14] = e[14] - (e[2] * b.x + e[6] * b.y + e[10] * b.z);
      bm[ox + 15] = 1;
    }
    this.dirty = true;
    const setM = (mesh, i) => {
      const m = mesh.matrix.elements;
      for (let k = 0; k < 16; k++) m[k] = bm[i * 16 + k];
      mesh.matrixWorldNeedsUpdate = true;
    };
    setM(this.eyes, B.head);
    setM(this.pouch, B.jaw);
    if (this.hat) setM(this.hat, B.head);
    // ---- 喉囊：弹簧阻尼晃动 ----
    const acY = (st.bump || 0) * 1.0,
      tgt = 0.006 + this.fill * 0.05 + spd * 0.0006 + this.jaw * 0.02;
    this.sagV += ((tgt - this.sag) * 260 - this.sagV * 13 + acY * 2.2) * dt;
    this.sag = clamp(this.sag + this.sagV * dt, -0.02, 0.13);
    this.swXv +=
      ((-(st.lean || 0) * 0.02 - lk * 0.01 - this.swX) * 190 - this.swXv * 9 + (st.latA || 0) * 0.35 + s1 * bob * 0.5) * dt;
    this.swX = clamp(this.swX + this.swXv * dt, -0.045, 0.045);
    this.swZv += ((spd * 0.0012 - this.swZ) * 190 - this.swZv * 9 + (st.accel || 0) * 0.12) * dt;
    this.swZ = clamp(this.swZ + this.swZv * dt, -0.03, 0.05);
    this.uP.uSag.value.set(this.sag, this.swX, this.swZ, this.fill * 0.55 + 0.04 * Math.sin(t * 17) * flut);
    // ---- 眨眼 ----
    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.blink = 1;
      this.nextBlink = 1.6 + Math.random() * 4;
    }
    this.blink = Math.max(0, this.blink - dt * 7);
    this.uE.uBl.value = Math.max(Math.sin(this.blink * Math.PI), st.hurt ? 0.9 : 0, wn * 0.35);
    if (this.scarf) this._simScarf(dt, spd, st);
  }
  _simScarf(dt, spd, st) {
    const p = this.sgeo.attributes.position.array,
      nn = this.sgeo.attributes.normal.array,
      RN = this.srn,
      rw = this.srow;
    const b0 = BI.neck0,
      b1 = BI.neck1;
    const cx = _a.copy(this.pos[b1]).lerp(this.pos[b0], 0.42).clone(),
      up = V(0, 1, 0).applyQuaternion(this.Q[b1]),
      bk = V(0, 0.12, 1).applyQuaternion(this.Q[b1]).normalize(),
      rt = V(1, 0, 0).applyQuaternion(this.Q[b1]);
    const rx = 0.088,
      rz = 0.086;
    let k = 0;
    for (let i = 0; i <= RN; i++) {
      const a = (i / RN) * TAU,
        c = Math.cos(a),
        s = Math.sin(a);
      for (let j = 0; j < rw; j++) {
        const e = (j / (rw - 1)) * TAU,
          ce = Math.cos(e),
          se = Math.sin(e),
          fold = 1 + 0.14 * Math.sin(a * 5 + e * 2) + 0.07 * Math.sin(a * 11 - e);
        const bulge = ce * 0.017 * fold;
        const r1 = rx + bulge,
          r2 = rz + bulge,
          h = se * 0.027 * fold + 0.004 * Math.sin(a * 3 + 1) + 0.018 * c;
        p[k] = cx.x + rt.x * s * r1 + bk.x * c * r2 + up.x * h;
        p[k + 1] = cx.y + rt.y * s * r1 + bk.y * c * r2 + up.y * h;
        p[k + 2] = cx.z + rt.z * s * r1 + bk.z * c * r2 + up.z * h;
        const nx = (rt.x * s + bk.x * c) * ce + up.x * se,
          ny = (rt.y * s + bk.y * c) * ce + up.y * se,
          nz = (rt.z * s + bk.z * c) * ce + up.z * se,
          l = Math.hypot(nx, ny, nz);
        nn[k] = nx / l;
        nn[k + 1] = ny / l;
        nn[k + 2] = nz / l;
        k += 3;
      }
    }
    const root = cx
      .clone()
      .addScaledVector(bk, rz + 0.012)
      .addScaledVector(rt, 0.045)
      .addScaledVector(up, 0.01);
    const S2 = this.snode,
      L = 0.046;
    if (!this.sInit) {
      S2.forEach((n, i) => {
        n.p.copy(root).add(V(0.01 * i, -0.01 * i, L * i));
        n.o.copy(n.p);
      });
      this.sInit = true;
    }
    const w = clamp(spd, 0.5, 20);
    for (let i = 1; i < S2.length; i++) {
      const n = S2[i],
        vx = (n.p.x - n.o.x) * 0.965,
        vy = (n.p.y - n.o.y) * 0.965,
        vz = (n.p.z - n.o.z) * 0.965;
      n.o.copy(n.p);
      const g = Math.sin(this.t * 11 - i * 0.9) * w * 0.55,
        g2 = Math.cos(this.t * 8.3 - i * 0.7) * w * 0.35;
      n.p.x += vx + (g + (st.lean || 0) * 14) * dt * dt * 3;
      n.p.y += vy + (-7.5 + g2 * 1.6 + w * 0.36) * dt * dt;
      n.p.z += vz + w * 4.6 * dt * dt;
    }
    for (let it = 0; it < 4; it++) {
      S2[0].p.copy(root);
      for (let i = 1; i < S2.length; i++) {
        const a = S2[i - 1].p,
          b = S2[i].p;
        _b.subVectors(b, a);
        const d = _b.length() || 1e-4;
        _b.multiplyScalar((d - L) / d);
        if (i > 1) {
          a.addScaledVector(_b, 0.5);
          b.addScaledVector(_b, -0.5);
        } else b.addScaledVector(_b, -1);
      }
    }
    for (let i = 0; i < S2.length; i++) {
      const a = S2[Math.max(0, i - 1)].p,
        b = S2[Math.min(S2.length - 1, i + 1)].p;
      _b.subVectors(b, a).normalize();
      _c.set(0.35, 1, 0).addScaledVector(rt, 0.2).cross(_b);
      _c.crossVectors(_b, _c).normalize();
      const wd = 0.03;
      _d.crossVectors(_b, _c);
      for (const e of [-1, 1]) {
        p[k] = S2[i].p.x + _c.x * wd * e;
        p[k + 1] = S2[i].p.y + _c.y * wd * e;
        p[k + 2] = S2[i].p.z + _c.z * wd * e;
        nn[k] = _d.x;
        nn[k + 1] = _d.y;
        nn[k + 2] = _d.z;
        k += 3;
      }
    }
    this.sgeo.attributes.position.needsUpdate = true;
    this.sgeo.attributes.normal.needsUpdate = true;
  }
  /** 喙尖 / 喉囊位置（鸟局部空间），用于发射道具与吃鱼 */
  billTip(out) {
    return out.set(0, 1.45, -0.71).sub(this.bind[BI.head]).applyQuaternion(this.Q[BI.head]).add(this.pos[BI.head]);
  }
  headPos(out) {
    return out.copy(this.pos[BI.head]);
  }
  dispose() {
    [this.mat, this.pmat, this.emat, this.hmat, this.smat, this.sgeo].forEach((m) => m?.dispose());
    this.skel.dispose();
  }
}
