// 载具以米为单位，前方为 -Z。三款自行车与四款机车共用车轮基准和转向机构。
// 零件使用顶点色与材质参数合批，换漆只需更新 uniform。机车分车架、车把与两轮四次绘制，喷焰另计。
import * as THREE from 'three';
import { TAU, lerp, clamp } from '../core/math.js';
import { patch } from '../gfx/shared.js';
import { MOTORS, validBike } from '../game/motors.js';
import { motorFrame, motorFork, motorWheel, exhaustPlumes } from './motor.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const GEO = {
  R: 0.3,
  rear: V(0, 0.3, 0.4),
  front: V(0, 0.3, -0.5),
  bb: V(0, 0.27, 0.0),
  crank: 0.105,
  q: 0.098,
  hTop: V(0, 0.715, -0.318),
  hBot: V(0, 0.625, -0.346),
  seat: V(0, 0.7, 0.15),
};
export const AXIS = GEO.hBot.clone().sub(GEO.hTop).normalize();

export const BIKES = {
  road: {
    name: '疾风公路',
    desc: '气动车架，擅长公路巡航',
    tire: 0.0125,
    grip: V(0.186, 0.815, -0.425),
    stats: { speed: 5, grip: 3, accel: 4, off: 1 },
    cda: 0.94,
    mu: 1.0,
    roll: 0.92,
    off: 1.25,
    mass: 7.2,
    turn: 1,
  },
  gravel: {
    name: '砺石越野',
    desc: '宽胎抓地强，跑野地不掉速',
    tire: 0.021,
    grip: V(0.215, 0.838, -0.352),
    stats: { speed: 3, grip: 5, accel: 4, off: 5 },
    cda: 1.03,
    mu: 1.12,
    roll: 1.1,
    off: 0.55,
    mass: 9.4,
    turn: 1.08,
  },
  retro: {
    name: '海风复古',
    desc: '藤筐铃铛，起步轻快又稳当',
    tire: 0.018,
    grip: V(0.214, 0.872, -0.262),
    stats: { speed: 3, grip: 4, accel: 5, off: 3 },
    cda: 1.05,
    mu: 1.05,
    roll: 1.0,
    off: 0.85,
    mass: 10.2,
    turn: 1.04,
  },
};
for (const [key, spec] of Object.entries(MOTORS)) {
  BIKES[key] = { ...spec, motor: true, grip: V(...spec.bar) };
}
export const PAINTS = [
  { name: '鹈鹕黄', a: [0.86, 0.46, 0.02], b: [0.03, 0.04, 0.05] },
  { name: '海湾蓝', a: [0.012, 0.16, 0.42], b: [0.82, 0.84, 0.86] },
  { name: '珊瑚红', a: [0.62, 0.045, 0.03], b: [0.86, 0.82, 0.74] },
  { name: '薄荷绿', a: [0.1, 0.46, 0.33], b: [0.86, 0.84, 0.78] },
  { name: '樱粉', a: [0.78, 0.26, 0.36], b: [0.92, 0.9, 0.9] },
  { name: '夜行黑', a: [0.014, 0.015, 0.018], b: [0.8, 0.34, 0.02] },
  { name: '奶油白', a: [0.76, 0.72, 0.62], b: [0.36, 0.13, 0.04] },
  { name: '鸢尾紫', a: [0.15, 0.06, 0.4], b: [0.7, 0.86, 0.1] },
];

// 顶点属性 aP：x 颜色槽（0 顶点色 1 主漆 2 副漆），y 金属度，z 粗糙度，w 自发光
class PB {
  constructor() {
    this.P = [];
    this.N = [];
    this.C = [];
    this.A = [];
    this.I = [];
  }
  add(g, col, met = 0, rough = 0.5, slot = 0, em = 0) {
    const n = g.attributes.position.count,
      b = this.P.length / 3;
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position.array,
      q = g.attributes.normal.array;
    for (let i = 0; i < n; i++) {
      this.P.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      this.N.push(q[i * 3], q[i * 3 + 1], q[i * 3 + 2]);
      this.C.push(...col);
      this.A.push(slot, met, rough, em);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.I.push(g.index.array[i] + b);
    else for (let i = 0; i < n; i++) this.I.push(b + i);
    g.dispose();
    return this;
  }
  tube(pts, r, col, met, rough, slot = 0, sides = 10, sx = 1) {
    // r 可为常数或数组；沿折线放样
    const n = pts.length,
      P = [],
      N = [],
      I = [];
    let S = null;
    const T = V(0, 0, 0),
      Q = V(0, 0, 0),
      o = V(0, 0, 0);
    for (let i = 0; i < n; i++) {
      T.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      if (!S) S = Math.abs(T.x) > 0.9 ? V(0, 1, 0) : V(1, 0, 0);
      S = S.clone().addScaledVector(T, -S.dot(T)).normalize();
      Q.crossVectors(T, S);
      const rr = Array.isArray(r) ? r[i] : r;
      for (let j = 0; j <= sides; j++) {
        const a = (j / sides) * TAU,
          c = Math.cos(a),
          s = Math.sin(a);
        o.copy(S)
          .multiplyScalar(c * sx)
          .addScaledVector(Q, s);
        P.push(pts[i].x + o.x * rr, pts[i].y + o.y * rr, pts[i].z + o.z * rr);
        o.copy(S)
          .multiplyScalar(c / sx)
          .addScaledVector(Q, s)
          .normalize();
        N.push(o.x, o.y, o.z);
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < sides; j++) {
        const a = i * (sides + 1) + j,
          c = a + sides + 1;
        I.push(a, a + 1, c, a + 1, c + 1, c);
      }
    for (const [i, sg] of [
      [0, -1],
      [n - 1, 1],
    ]) {
      const b = P.length / 3;
      T.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])
        .normalize()
        .multiplyScalar(sg);
      P.push(pts[i].x, pts[i].y, pts[i].z);
      N.push(T.x, T.y, T.z);
      for (let j = 0; j <= sides; j++) {
        const k = (i * (sides + 1) + j) * 3;
        P.push(P[k], P[k + 1], P[k + 2]);
        N.push(T.x, T.y, T.z);
      }
      for (let j = 0; j < sides; j++)
        if (sg > 0) I.push(b, b + 1 + j, b + 2 + j);
        else I.push(b, b + 2 + j, b + 1 + j);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setIndex(I);
    return this.add(g, col, met, rough, slot);
  }
  /** 绕 X 轴的旋转体：profile [[半径, x]...] */
  latheX(prof, seg, col, met, rough, slot = 0, em = 0, at = null) {
    const g = new THREE.LatheGeometry(
      prof.map(([r, x]) => new THREE.Vector2(Math.max(r, 1e-4), x)),
      seg,
    );
    g.rotateZ(-Math.PI / 2);
    if (at) g.translate(at.x, at.y, at.z);
    return this.add(g, col, met, rough, slot, em);
  }
  box(w, h, d, p, col, met, rough, slot = 0, rot = null, em = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
    g.translate(p.x, p.y, p.z);
    return this.add(g, col, met, rough, slot, em);
  }
  build() {
    const g = new THREE.BufferGeometry();
    const S = (k, a, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    S('position', this.P, 3);
    S('normal', this.N, 3);
    S('color', this.C, 3);
    S('aP', this.A, 4);
    g.setIndex(this.I);
    g.computeBoundingSphere();
    return g;
  }
}
const smoothPath = (pts, n = 24) => new THREE.CatmullRomCurve3(pts, false, 'centripetal').getPoints(n);
const BLK = [0.022, 0.022, 0.024],
  ALU = [0.62, 0.63, 0.65],
  STL = [0.5, 0.5, 0.51],
  RUB = [0.02, 0.02, 0.021],
  TAN = [0.36, 0.2, 0.1],
  LEA = [0.23, 0.085, 0.035],
  W1 = [1, 1, 1];

function wheelGeo(type) {
  const b = new PB(),
    R = GEO.R,
    t = BIKES[type].tire;
  const prof = [];
  for (let i = 0; i <= 14; i++) {
    const a = -Math.PI * 0.62 + (i / 14) * Math.PI * 1.24;
    prof.push([R - t + Math.cos(a) * t, Math.sin(a) * t * 0.98]);
  }
  b.latheX(
    prof.map(([r, x]) => [r, x]),
    72,
    RUB,
    0,
    0.82,
  );
  if (type === 'gravel')
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * TAU;
      for (const s of [-1, 0, 1]) {
        const g = new THREE.BoxGeometry(0.007, 0.004, 0.009);
        g.translate(s * 0.0105, R - (s ? 0.0026 : -0.0006), 0);
        g.rotateX(a + (s ? 0.05 : 0));
        b.add(g, RUB, 0, 0.85);
      }
    }
  if (type === 'retro') {
    for (const s of [-1, 1])
      b.latheX(
        s > 0
          ? [
              [R - 0.03, 0.0125],
              [R - 0.016, 0.0172],
              [R - 0.008, 0.0162],
            ]
          : [
              [R - 0.008, -0.0162],
              [R - 0.016, -0.0172],
              [R - 0.03, -0.0125],
            ],
        72,
        TAN,
        0,
        0.75,
      );
  }
  const rd = type === 'road' ? 0.052 : 0.02,
    ro = R - t * 1.55,
    ri = ro - rd,
    w = type === 'road' ? 0.0105 : 0.0125;
  b.latheX(
    [
      [ri, -0.002],
      [ri + rd * 0.35, -w * 0.75],
      [ro - 0.004, -w],
      [ro + 0.004, -w * 0.92],
      [ro + 0.002, 0],
      [ro + 0.004, w * 0.92],
      [ro - 0.004, w],
      [ri + rd * 0.35, w * 0.75],
      [ri, 0.002],
    ].reverse(),
    72,
    type === 'road' ? BLK : ALU,
    type === 'road' ? 0.2 : 0.95,
    type === 'road' ? 0.32 : 0.28,
  );
  if (type === 'road')
    for (const s of [-1, 1])
      b.latheX(
        s > 0
          ? [
              [ro - 0.03, w * 0.93],
              [ro - 0.014, w * 1.03],
            ].reverse()
          : [
              [ro - 0.03, -w * 0.93],
              [ro - 0.014, -w * 1.03],
            ],
        72,
        W1,
        0.1,
        0.35,
        1,
      );
  // 辐条
  const n = type === 'road' ? 20 : 28;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU,
      s = i % 2 ? 1 : -1,
      off = (i % 4 < 2 ? 1 : -1) * (type === 'road' ? 0.0 : 0.95);
    const h = V(s * 0.026, Math.cos(a + off * 0.42) * 0.019, Math.sin(a + off * 0.42) * 0.019),
      e = V(s * 0.002, Math.cos(a) * (ri + 0.002), Math.sin(a) * (ri + 0.002));
    b.tube([h, e], 0.00085, type === 'road' ? BLK : STL, 0.9, 0.3, 0, 4);
  }
  b.latheX(
    [
      [0.001, -0.036],
      [0.009, -0.036],
      [0.01, -0.03],
      [0.022, -0.028],
      [0.022, -0.024],
      [0.011, -0.02],
      [0.011, 0.02],
      [0.022, 0.024],
      [0.022, 0.028],
      [0.01, 0.03],
      [0.009, 0.036],
      [0.001, 0.036],
    ].reverse(),
    20,
    type === 'road' ? BLK : ALU,
    0.9,
    0.28,
  );
  return b.build();
}

function frameGeo(type) {
  const b = new PB(),
    G = GEO,
    bb = G.bb,
    seatTop = V(0, 0.625, 0.122);
  const ht = G.hTop.clone().lerp(G.hBot, 0.16),
    hb = G.hTop.clone().lerp(G.hBot, 0.82);
  const L = (a, c, t) => a.clone().lerp(c, t);
  const slim = type === 'retro' ? 0.0125 : 0.0155;
  const cl = type === 'retro';
  b.tube([G.hTop, G.hBot], type === 'retro' ? 0.0165 : 0.021, W1, 0.15, 0.3, 1, 16);
  if (cl) {
    // 弯梁：低跨 + 双曲管
    const dn = smoothPath([hb, V(0, 0.46, -0.2), V(0, 0.33, -0.06), V(0, 0.285, 0.004)]);
    b.tube(dn, 0.0145, W1, 0.15, 0.28, 1, 14);
    const dn2 = smoothPath([ht, V(0, 0.52, -0.19), V(0, 0.4, -0.03), V(0, 0.42, 0.062)]);
    b.tube(dn2, 0.0125, W1, 0.15, 0.28, 1, 14);
  } else {
    b.tube([hb, L(hb, bb, 0.5), bb], [0.0195, 0.0175, 0.0175], W1, 0.15, 0.25, 1, 16, 0.86);
    const tt = L(bb, seatTop, type === 'gravel' ? 0.82 : 0.93);
    b.tube([ht, tt], [0.0155, 0.0125], W1, 0.15, 0.25, 1, 14);
    const mid = L(hb, bb, 0.42),
      m2 = L(hb, bb, 0.62);
    b.tube([mid, m2], 0.0181, W1, 0.1, 0.3, 2, 16, 0.88);
  }
  b.tube([bb, seatTop], [slim * 1.05, slim * 0.95], W1, 0.15, 0.25, 1, 14);
  b.latheX(
    [
      [0.001, -0.034],
      [0.02, -0.034],
      [0.021, -0.03],
      [0.021, 0.03],
      [0.02, 0.034],
      [0.001, 0.034],
    ].reverse(),
    20,
    W1,
    0.15,
    0.3,
    1,
    0,
    bb,
  );
  const rd = G.rear;
  for (const s of [-1, 1]) {
    b.tube(
      [V(s * 0.016, 0.268, 0.02), V(s * 0.026, 0.276, 0.09), V(s * 0.038, rd.y, rd.z)],
      [0.0085, 0.0082, 0.0062],
      W1,
      0.15,
      0.28,
      1,
      9,
    );
    const sy = cl ? seatTop : L(bb, seatTop, type === 'gravel' ? 0.8 : 0.86);
    b.tube(
      [V(s * 0.012, sy.y, sy.z + 0.008), V(s * 0.027, lerp(sy.y, rd.y, 0.38), lerp(sy.z, rd.z, 0.38)), V(s * 0.038, rd.y, rd.z)],
      [0.0068, 0.0065, 0.0052],
      W1,
      0.15,
      0.28,
      type === 'road' ? 2 : 1,
      9,
    );
    b.box(0.005, 0.03, 0.03, V(s * 0.04, rd.y, rd.z), STL, 0.9, 0.35);
  }
  // 座杆与坐垫
  const sp = V(0, 0.678, 0.14);
  b.tube([L(bb, seatTop, 0.98), sp], 0.0105, type === 'road' ? BLK : ALU, type === 'road' ? 0.3 : 0.95, 0.3, 0, 14);
  b.tube(
    [seatTop.clone().addScaledVector(V(0, -0.012, -0.004), 1), seatTop.clone().addScaledVector(V(0, 0.004, 0.001), 1)],
    0.0155,
    BLK,
    0.8,
    0.35,
    0,
    14,
  );
  {
    const sc = cl ? LEA : BLK,
      n = 22,
      m = 12,
      P = [],
      I = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        z = lerp(0.005, 0.255, t),
        w =
          lerp(0.017, cl ? 0.078 : 0.062, Math.pow(clamp((t - 0.25) / 0.6, 0, 1), 1.15)) *
          (t > 0.92 ? Math.sqrt(Math.max(0.05, 1 - ((t - 0.92) / 0.09) ** 2)) : 1) *
          (t < 0.08 ? Math.sqrt(0.2 + (0.8 * t) / 0.08) : 1),
        y = 0.7 + 0.01 * (t * t) - 0.004 * Math.sin(t * Math.PI);
      for (let j = 0; j <= m; j++) {
        const a = -Math.PI * 0.62 + (j / m) * Math.PI * 1.24;
        P.push(Math.sin(a) * w, y + (Math.cos(a) - 1) * (0.016 + 0.012 * t), z);
      }
      if (i < n)
        for (let j = 0; j < m; j++) {
          const a = i * (m + 1) + j,
            c = a + m + 1;
          I.push(a, c, a + 1, a + 1, c, c + 1);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    b.add(g, sc, 0, cl ? 0.42 : 0.55);
    for (const s of [-1, 1])
      b.tube(
        smoothPath(
          [V(s * 0.012, 0.69, 0.02), V(s * 0.02, 0.676, 0.08), V(s * 0.021, 0.676, 0.18), V(s * 0.034, 0.692, 0.235)],
          10,
        ),
        0.0032,
        STL,
        0.95,
        0.25,
        0,
        6,
      );
    if (cl)
      for (const s of [-1, 1])
        for (let k = 0; k < 6; k++) {
          const c = [];
          for (let q = 0; q <= 14; q++) {
            const a = (q / 14) * TAU;
            c.push(V(s * 0.04 + Math.cos(a) * 0.012, 0.664 + k * 0.0052 + q * 0.00037, 0.222 + Math.sin(a) * 0.012));
          }
          b.tube(c, 0.0016, STL, 0.95, 0.25, 0, 5);
        }
  }
  // 飞轮与后拨
  for (let i = 0; i < 7; i++)
    b.latheX(
      [
        [0.012, 0.018 + i * 0.0028],
        [0.04 - i * 0.0036, 0.018 + i * 0.0028],
        [0.04 - i * 0.0036, 0.0193 + i * 0.0028],
        [0.012, 0.0193 + i * 0.0028],
      ].reverse(),
      26,
      STL,
      0.95,
      0.3,
      0,
      0,
      rd,
    );
  if (!cl) {
    b.box(0.012, 0.055, 0.012, V(0.034, 0.247, 0.405), BLK, 0.7, 0.35, 0, [0.35, 0, 0]);
    for (const [y, z] of [
      [0.262, 0.402],
      [0.222, 0.424],
    ])
      b.latheX(
        [
          [0.001, 0.027],
          [0.0125, 0.027],
          [0.0125, 0.031],
          [0.001, 0.031],
        ].reverse(),
        12,
        BLK,
        0.3,
        0.4,
        0,
        0,
        V(0, y, z),
      );
  }
  // 刹车
  if (type !== 'retro')
    b.latheX(
      [
        [0.03, -0.0285],
        [0.048, -0.0285],
        [0.048, -0.0268],
        [0.03, -0.0268],
      ].reverse(),
      30,
      STL,
      0.95,
      0.25,
      0,
      0,
      rd,
    );
  // 水壶
  if (!cl) {
    const a = L(hb, bb, 0.4),
      c = L(hb, bb, 0.8),
      up = V(0, 0.72, 0.69).normalize().multiplyScalar(0.046);
    const p0 = c.clone().add(up),
      p1 = a.clone().add(up);
    b.tube(
      [p0, L(p0, p1, 0.62), L(p0, p1, 0.7), L(p0, p1, 0.78), L(p0, p1, 0.86)],
      [0.026, 0.026, 0.0215, 0.0235, 0.018],
      [0.72, 0.8, 0.84],
      0,
      0.34,
      0,
      16,
    );
    b.tube([L(p0, p1, 0.86), L(p0, p1, 0.95)], [0.0085, 0.0065], [0.85, 0.3, 0.05], 0, 0.4, 0, 10);
    for (const s of [-1, 1])
      b.tube(
        smoothPath(
          [
            c.clone().add(V(0, 0.012, 0.012)),
            p0.clone().add(V(s * 0.027, -0.004, -0.006)),
            L(p0, p1, 0.45).add(V(s * 0.0275, 0, 0)),
            L(p0, p1, 0.5).add(V(s * 0.012, 0.016, 0.018)),
          ],
          10,
        ),
        0.0021,
        BLK,
        0.4,
        0.4,
        0,
        6,
      );
  }
  // 尾灯
  b.box(0.022, 0.03, 0.012, V(0, 0.655, 0.155), [0.75, 0.02, 0.01], 0, 0.25, 0, null, 1.6);
  if (cl) {
    // 挡泥板与后货架
    for (const [c, a0, a1, off] of [[G.rear, -2.5, 0.75, 0.024]]) fender(b, c, a0, a1, off);
    for (const s of [-1, 1]) {
      b.tube([V(s * 0.045, 0.632, 0.22), V(s * 0.05, 0.636, 0.52)], 0.0035, STL, 0.95, 0.25, 0, 6);
      b.tube([V(s * 0.05, 0.634, 0.47), V(s * 0.042, 0.31, 0.402)], 0.003, STL, 0.95, 0.25, 0, 6);
    }
    for (let k = 0; k < 6; k++)
      b.tube([V(-0.048, 0.636, 0.24 + k * 0.054), V(0.048, 0.636, 0.24 + k * 0.054)], 0.0028, STL, 0.95, 0.25, 0, 6);
    // 链罩
    const cg = [];
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI;
      cg.push(V(0.04, bb.y + Math.cos(a) * 0.058, bb.z - Math.sin(a) * 0.058));
    }
    b.tube([...cg, V(0.04, 0.272, 0.4)].concat([V(0.04, 0.33, 0.395)], [cg[0]]), 0.005, W1, 0.15, 0.3, 2, 7);
  }
  return b.build();
}
function fender(b, c, a0, a1, off) {
  const P = [],
    I = [],
    n = 34,
    R = GEO.R + off;
  for (let i = 0; i <= n; i++) {
    const a = lerp(a0, a1, i / n);
    for (let j = 0; j <= 6; j++) {
      const e = -1.15 + (j / 6) * 2.3,
        rr = R + Math.cos(e) * 0.011 - 0.004;
      P.push(c.x + Math.sin(e) * 0.026, c.y + Math.cos(a) * rr, c.z - Math.sin(a) * rr);
    }
    if (i < n)
      for (let j = 0; j < 6; j++) {
        const q = i * 7 + j;
        I.push(q, q + 1, q + 7, q + 1, q + 8, q + 7);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  b.add(g, W1, 0.15, 0.25, 1);
}

/** 转向总成：前叉、把立、车把、刹把、车头灯、车筐 */
function steerGeo(type) {
  const b = new PB(),
    G = GEO,
    f = G.front,
    ax = AXIS;
  const at = (d) => G.hBot.clone().addScaledVector(ax, d);
  const cr = at(0.004);
  const up = (d) => G.hTop.clone().addScaledVector(ax, -d);
  for (const s of [-1, 1])
    b.tube(
      smoothPath(
        [
          cr.clone().add(V(0, 0.002, 0)),
          cr.clone().add(V(s * 0.024, -0.01, -0.004)),
          cr.clone().add(V(s * 0.033, -0.045, -0.015)),
          V(s * 0.037, 0.44, -0.42),
          V(s * 0.037, 0.345, -0.468),
          V(s * 0.037, f.y, f.z),
        ],
        18,
      ),
      Array.from({ length: 19 }, (_, i) => lerp(0.0125, 0.0066, i / 18)),
      W1,
      0.15,
      0.26,
      type === 'road' ? 2 : 1,
      10,
    );
  b.tube(
    [cr.clone().addScaledVector(ax, -0.004), cr.clone().addScaledVector(ax, 0.012)],
    0.0215,
    W1,
    0.15,
    0.3,
    type === 'road' ? 2 : 1,
    14,
  );
  b.tube([up(0.0), up(0.016)], 0.0185, BLK, 0.8, 0.35, 0, 14);
  const st = up(0.034),
    gp = BIKES[type].grip;
  const lever = (s, p, q) =>
    b.tube(
      smoothPath(
        [
          p,
          p
            .clone()
            .lerp(q, 0.5)
            .add(V(0, 0, -0.012)),
          q,
        ],
        8,
      ),
      [0.0055, 0.005, 0.0048, 0.0046, 0.0044, 0.0042, 0.004, 0.0038, 0.0034],
      type === 'retro' ? ALU : BLK,
      type === 'retro' ? 0.95 : 0.5,
      0.3,
      0,
      7,
    );
  if (type === 'road') {
    const c = V(0, 0.785, -0.385);
    b.tube([st, c], [0.0125, 0.0115], BLK, 0.3, 0.35, 0, 12);
    b.tube([up(0.02), up(0.046)], 0.0155, BLK, 0.3, 0.35, 0, 12);
    b.latheX(
      [
        [0.001, -0.02],
        [0.0165, -0.02],
        [0.0165, 0.02],
        [0.001, 0.02],
      ].reverse(),
      14,
      BLK,
      0.3,
      0.35,
      0,
      0,
      c,
    );
    for (const s of [-1, 1]) {
      const p = smoothPath(
        [
          V(0, 0.785, -0.385),
          V(s * 0.1, 0.786, -0.386),
          V(s * 0.16, 0.787, -0.392),
          V(s * 0.182, 0.783, -0.425),
          V(s * 0.186, 0.76, -0.462),
          V(s * 0.189, 0.712, -0.47),
          V(s * 0.192, 0.672, -0.432),
          V(s * 0.194, 0.664, -0.36),
        ],
        30,
      );
      b.tube(p.slice(0, 8), 0.0098, BLK, 0.3, 0.35, 0, 10);
      b.tube(p.slice(7), 0.0122, W1, 0, 0.75, 2, 10);
      b.tube(
        smoothPath(
          [V(s * 0.183, 0.786, -0.42), V(s * 0.186, 0.804, -0.462), V(s * 0.186, 0.822, -0.486), V(s * 0.186, 0.834, -0.488)],
          10,
        ),
        [0.0145, 0.0148, 0.015, 0.015, 0.0148, 0.0146, 0.0143, 0.014, 0.013, 0.0115, 0.008],
        BLK,
        0,
        0.65,
        0,
        10,
      );
      lever(s, V(s * 0.186, 0.795, -0.492), V(s * 0.19, 0.705, -0.486));
    }
  } else if (type === 'gravel') {
    const c = V(0, 0.808, -0.372);
    b.tube([st, c], [0.013, 0.0125], BLK, 0.7, 0.35, 0, 12);
    b.tube([up(0.02), up(0.046)], 0.0155, BLK, 0.7, 0.35, 0, 12);
    for (const s of [-1, 1]) {
      const p = smoothPath([c, V(s * 0.05, 0.809, -0.374), V(s * 0.11, 0.822, -0.366), V(s * 0.262, 0.828, -0.338)], 20);
      b.tube(p, 0.0095, BLK, 0.7, 0.35, 0, 10);
      b.tube([p[12], p[20]], 0.0145, W1, 0, 0.8, 2, 12);
      lever(s, V(s * 0.15, 0.816, -0.378), V(s * 0.235, 0.81, -0.392));
    }
  } else {
    const c = V(0, 0.842, -0.378);
    b.tube([up(0.0), up(0.05), up(0.115), c], 0.0095, ALU, 0.95, 0.22, 0, 12);
    for (const s of [-1, 1]) {
      const p = smoothPath(
        [
          c,
          V(s * 0.05, 0.846, -0.398),
          V(s * 0.13, 0.862, -0.424),
          V(s * 0.196, 0.866, -0.392),
          V(s * 0.215, 0.862, -0.32),
          V(s * 0.214, 0.856, -0.205),
        ],
        28,
      );
      b.tube(p, 0.0088, ALU, 0.95, 0.22, 0, 10);
      b.tube([p[18], p[23], p[28]], [0.0135, 0.0142, 0.0138], LEA, 0, 0.6, 0, 12);
      lever(s, V(s * 0.196, 0.85, -0.392), V(s * 0.224, 0.832, -0.282));
    }
    // 铃铛
    b.add(
      new THREE.SphereGeometry(0.019, 16, 8, 0, TAU, 0, Math.PI / 2).translate(-0.085, 0.866, -0.408),
      [0.8, 0.56, 0.16],
      1,
      0.18,
    );
    fender(b, G.front, -1.9, 0.42, 0.024);
    // 藤筐
    const wk = [0.46, 0.27, 0.12],
      bx = V(0, 0.735, -0.545),
      hw = 0.115,
      hd = 0.08,
      H = 0.135;
    for (let k = 0; k <= 8; k++) {
      const y = bx.y + (k / 8) * H,
        e = 1 + (0.16 * k) / 8,
        c2 = [];
      for (let i = 0; i <= 28; i++) {
        const a = (i / 28) * TAU,
          cx = Math.cos(a),
          sx = Math.sin(a),
          q = 1 / Math.pow(Math.pow(Math.abs(cx), 4) + Math.pow(Math.abs(sx), 4), 0.25);
        c2.push(V(bx.x + cx * q * hw * e, y + ((i + k) % 2 ? 0.0012 : -0.0012), bx.z + sx * q * hd * e));
      }
      b.tube(c2, k === 8 ? 0.0062 : 0.0042, wk, 0, 0.8, 0, 5);
    }
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * TAU,
        cx = Math.cos(a),
        sx = Math.sin(a),
        q = 1 / Math.pow(Math.pow(Math.abs(cx), 4) + Math.pow(Math.abs(sx), 4), 0.25);
      b.tube(
        [V(cx * q * hw, bx.y, bx.z + sx * q * hd), V(cx * q * hw * 1.16, bx.y + H, bx.z + sx * q * hd * 1.16)],
        0.003,
        wk,
        0,
        0.8,
        0,
        4,
      );
    }
    b.box(hw * 1.9, 0.005, hd * 1.9, bx, wk, 0, 0.85);
    b.tube([V(0, 0.735, -0.5), up(0.03)], 0.005, STL, 0.95, 0.25, 0, 6);
    // 筐里的几条鱼
    for (const [x, z, r, t] of [
      [-0.05, -0.55, 0.5, 0.2],
      [0.03, -0.53, -0.35, 0.35],
      [0.0, -0.58, 1.3, 0.1],
    ]) {
      const g = new THREE.SphereGeometry(1, 14, 9);
      g.scale(0.017, 0.026, 0.074);
      const g2 = new THREE.ConeGeometry(0.028, 0.04, 4);
      g2.scale(0.25, 1, 1);
      g2.rotateX(-Math.PI / 2);
      g2.translate(0, 0, 0.085);
      for (const e of [g, g2]) {
        e.rotateX(0.5 + t);
        e.rotateY(r);
        e.translate(x, bx.y + 0.105 + t * 0.06, z);
      }
      b.add(g, [0.42, 0.52, 0.6], 0.55, 0.28);
      b.add(g2, [0.3, 0.4, 0.48], 0.5, 0.35);
    }
  }
  // 车头灯
  const lp = type === 'retro' ? V(0, 0.672, -0.42) : up(0.012).add(V(0, 0, -0.036));
  {
    const g = new THREE.CylinderGeometry(0.0165, 0.0125, 0.034, 16);
    g.rotateX(-Math.PI / 2);
    g.translate(lp.x, lp.y, lp.z);
    b.add(g, type === 'retro' ? ALU : BLK, 0.8, 0.3);
    const l = new THREE.CircleGeometry(0.0145, 16);
    l.rotateY(Math.PI);
    l.translate(lp.x, lp.y, lp.z - 0.0175);
    b.add(l, [1, 0.96, 0.86], 0, 0.2, 0, 2.4);
  }
  if (type !== 'retro')
    b.latheX(
      [
        [0.03, -0.0285],
        [0.048, -0.0285],
        [0.048, -0.0268],
        [0.03, -0.0268],
      ].reverse(),
      30,
      STL,
      0.95,
      0.25,
      0,
      0,
      f,
    );
  // 线管
  for (const s of [-1, 1])
    b.tube(
      smoothPath(
        [V(s * gp.x * 0.62, gp.y - 0.018, gp.z - 0.03), V(s * 0.055, gp.y - 0.055, gp.z - 0.075), V(s * 0.018, 0.66, -0.375)],
        12,
      ),
      0.0022,
      BLK,
      0,
      0.5,
      0,
      5,
    );
  return b.build();
}

function crankGeo(type) {
  // 以中轴为原点
  const b = new PB(),
    L = GEO.crank,
    m = type === 'road' ? BLK : ALU,
    mt = type === 'road' ? 0.4 : 0.95;
  for (const s of [-1, 1]) {
    const y = -s * L;
    b.tube([V(s * 0.044, 0, 0), V(s * 0.05, y * 0.5, 0), V(s * 0.056, y, 0)], [0.0125, 0.0098, 0.0092], m, mt, 0.28, 0, 10, 0.62);
    b.latheX(
      [
        [0.001, s * 0.052 - 0.006],
        [0.0135, s * 0.052 - 0.006],
        [0.0135, s * 0.052 + 0.006],
        [0.001, s * 0.052 + 0.006],
      ].reverse(),
      14,
      m,
      mt,
      0.28,
    );
  }
  const cx = 0.036;
  for (let i = 0; i < 40; i++) {
    const g = new THREE.BoxGeometry(0.0022, 0.0055, 0.0045);
    g.translate(cx, 0.0535, 0);
    g.rotateX((i / 40) * TAU);
    b.add(g, STL, 0.95, 0.3);
  }
  b.latheX(
    [
      [0.043, cx - 0.0012],
      [0.052, cx - 0.0012],
      [0.052, cx + 0.0012],
      [0.043, cx + 0.0012],
    ].reverse(),
    44,
    STL,
    0.95,
    0.28,
  );
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.3;
    b.tube([V(cx, 0, 0), V(cx, Math.cos(a) * 0.046, Math.sin(a) * 0.046)], [0.0085, 0.0048], m, mt, 0.3, 0, 7, 0.4);
  }
  b.tube([V(-0.05, 0, 0), V(0.05, 0, 0)], 0.0095, STL, 0.95, 0.3, 0, 12);
  return b.build();
}
function pedalGeo() {
  const b = new PB();
  for (const z of [-0.024, 0.024]) b.box(0.074, 0.01, 0.009, V(0, 0, z), BLK, 0.5, 0.45);
  for (const x of [-0.033, 0, 0.033]) b.box(0.007, 0.009, 0.046, V(x, 0, 0), BLK, 0.5, 0.45);
  b.tube([V(-0.042, 0, 0), V(0.042, 0, 0)], 0.0042, STL, 0.95, 0.3, 0, 8);
  for (const z of [-0.0288, 0.0288]) b.box(0.034, 0.006, 0.001, V(0, 0, z), [0.95, 0.42, 0.04], 0, 0.25, 0, null, 0.8);
  return b.build();
}
function chainGeo() {
  // 绕链轮与飞轮的闭环链条，u 为弧长
  const G = GEO,
    r1 = 0.0545,
    r2 = 0.0335,
    a = G.bb,
    c = G.rear,
    pts = [],
    d = V(0, c.y - a.y, c.z - a.z),
    L = Math.hypot(d.y, d.z),
    th = Math.atan2(d.y, d.z),
    be = Math.asin((r1 - r2) / L);
  const P = (o, r, an) => [o.y + Math.sin(an) * r, o.z + Math.cos(an) * r];
  for (let i = 0; i <= 26; i++) pts.push(P(a, r1, th + Math.PI / 2 - be + (i / 26) * (Math.PI + 2 * be)));
  for (let i = 0; i <= 16; i++) pts.push(P(c, r2, th - Math.PI / 2 + be + (i / 16) * (Math.PI - 2 * be)));
  pts.push(pts[0]);
  const PP = [],
    N = [],
    U = [],
    I = [];
  let s = 0;
  const x = 0.036,
    h = 0.0036,
    w = 0.0032;
  pts.forEach((p, i) => {
    if (i) s += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const q = pts[(i + 1) % (pts.length - 1)],
      o = pts[(i - 1 + pts.length - 1) % (pts.length - 1)];
    let ty = q[0] - o[0],
      tz = q[1] - o[1];
    const l = Math.hypot(ty, tz) || 1;
    ty /= l;
    tz /= l;
    const ny = -tz,
      nz = ty;
    for (const [dx, dn, nx, nn] of [
      [w, -h, 1, 0],
      [w, h, 1, 0],
      [w, h, 0, 1],
      [-w, h, 0, 1],
      [-w, h, -1, 0],
      [-w, -h, -1, 0],
      [-w, -h, 0, -1],
      [w, -h, 0, -1],
    ]) {
      PP.push(x + dx, p[0] - ny * dn, p[1] - nz * dn);
      N.push(nx, -ny * nn, -nz * nn);
      U.push(s, dn / h);
    }
    if (i < pts.length - 1)
      for (let k = 0; k < 8; k += 2) {
        const e = i * 8 + k;
        I.push(e, e + 1, e + 8, e + 1, e + 9, e + 8);
      }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(PP, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  return g;
}

const cache = {};
const geo = (k, f) => cache[k] || (cache[k] = f());
export class Bike {
  constructor(type = 'road', paint = 0) {
    this.type = type = validBike(type);
    const spec = BIKES[type];
    this.motor = !!spec.motor;
    const g = (this.group = new THREE.Group());
    this.uni = {
      uA: { value: new THREE.Vector3(...PAINTS[paint].a) },
      uB: { value: new THREE.Vector3(...PAINTS[paint].b) },
      uLit: { value: 0 },
      uBrk: { value: 0 },
    };
    this.mat = patch(
      new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 1,
        metalness: 1,
        clearcoat: 1,
        clearcoatRoughness: 0.12,
        side: THREE.DoubleSide,
      }),
      {
        key: 'bike',
        uniforms: this.uni,
        vHead: 'attribute vec4 aP; varying vec4 vP;',
        vBegin: 'vP = aP;',
        fHead: 'varying vec4 vP; uniform vec3 uA, uB; uniform float uLit, uBrk;',
        fColor: 'float slot = floor( vP.x + 0.5 ); if ( slot > 0.5 ) diffuseColor.rgb = slot > 1.5 ? uB : uA;',
        fRough: 'metalnessFactor = vP.y; roughnessFactor = vP.z;',
        fMaterial: 'material.clearcoat = slot > 0.5 ? 0.85 : 0.0;',
        fEmissive:
          'if ( vP.w > 0.0 ) totalEmissiveRadiance += diffuseColor.rgb * vP.w * ( vColor.g < 0.2 ? 0.35 + 3.0 * uBrk + 0.8 * uNight : 0.25 + 3.5 * uLit );',
      },
    );
    const M = (k, f) => {
      const m = new THREE.Mesh(geo(k, f), this.mat);
      m.castShadow = m.receiveShadow = true;
      return m;
    };
    this.frame = M('frame' + type, () => (this.motor ? motorFrame(new PB(), type, spec) : frameGeo(type)));
    g.add(this.frame);
    this.steerPivot = new THREE.Group();
    this.steerPivot.position.copy(GEO.hTop);
    g.add(this.steerPivot);
    this.steer = M('steer' + type, () => (this.motor ? motorFork(new PB(), type, spec) : steerGeo(type)));
    this.steer.position.copy(GEO.hTop).negate();
    this.steerPivot.add(this.steer);
    this.wf = this.motor ? M('wheelf' + type, () => motorWheel(new PB(), spec, true)) : M('wheel' + type, () => wheelGeo(type));
    this.wf.position.copy(GEO.front).sub(GEO.hTop);
    this.steerPivot.add(this.wf);
    this.wr = this.motor ? M('wheelr' + type, () => motorWheel(new PB(), spec, false)) : M('wheel' + type, () => wheelGeo(type));
    this.wr.position.copy(GEO.rear);
    g.add(this.wr);
    if (type === 'nitro') g.add((this.plumes = exhaustPlumes()));
    if (!this.motor) {
      this.crank = M('crank' + type, () => crankGeo(type));
      this.crank.position.copy(GEO.bb);
      g.add(this.crank);
      this.pedals = [M('pedal', pedalGeo), M('pedal', pedalGeo)];
      this.pedals.forEach((p) => g.add(p));
      this.chU = { uS: { value: 0 } };
      const cm = (this.cmat = patch(new THREE.MeshStandardMaterial({ color: 0x9a9a9c, metalness: 0.95, roughness: 0.34 }), {
        key: 'chain',
        uniforms: this.chU,
        vHead: 'varying vec2 vU;',
        vBegin: 'vU = uv;',
        fHead: 'varying vec2 vU; uniform float uS;',
        fColor:
          'float ck = fract( ( vU.x + uS ) / 0.0127 ); float md = 1.0 - smoothstep( 0.30, 0.36, length( vec2( ( ck - 0.5 ) * 1.6, vU.y * 0.55 ) ) ); diffuseColor.rgb *= mix( 0.10, 1.0, md );',
      }));
      this.chain = new THREE.Mesh(geo('chain', chainGeo), cm);
      this.chain.castShadow = true;
      g.add(this.chain);
    }
    this.grip = BIKES[type].grip;
    this.q = new THREE.Quaternion();
    this.ax = AXIS.clone().negate();
    this.gripL = V(0, 0, 0);
    this.gripR = V(0, 0, 0);
    this.pedL = V(0, 0, 0);
    this.pedR = V(0, 0, 0);
    this.set({ steer: 0, wheel: 0, crank: 0 });
  }
  setPaint(i) {
    this.uni.uA.value.set(...PAINTS[i].a);
    this.uni.uB.value.set(...PAINTS[i].b);
  }
  /** steer：转把角（正为左转）；wheel：轮子转角；crank：曲柄角（正向前踩） */
  set({ steer, wheel, crank, wheelF }) {
    this.steerPivot.quaternion.setFromAxisAngle(this.ax, steer);
    this.wr.rotation.x = -wheel;
    this.wf.rotation.x = -(wheelF ?? wheel);
    if (this.motor) {
      const ev = this.type === 'electric';
      this.pedR.set(ev ? 0.145 : 0.177, ev ? 0.301 : 0.278, ev ? -0.117 : 0.016);
      this.pedL.copy(this.pedR);
      this.pedL.x *= -1;
    } else {
      this.crank.rotation.x = -crank;
      this.chU.uS.value = (crank * 0.0535) % 12.7;
      const L = GEO.crank,
        B = GEO.bb;
      for (const s of [1, -1]) {
        const a = -crank,
          y = -s * L;
        const p = s > 0 ? this.pedR : this.pedL;
        p.set(s * GEO.q, B.y + y * Math.cos(a), B.z + y * Math.sin(a));
        const m = this.pedals[s > 0 ? 1 : 0];
        m.position.copy(p);
      }
    }
    for (const s of [1, -1]) {
      const p = s > 0 ? this.gripR : this.gripL;
      p.set(s * this.grip.x, this.grip.y, this.grip.z)
        .sub(GEO.hTop)
        .applyQuaternion(this.steerPivot.quaternion)
        .add(GEO.hTop);
    }
  }
  dispose() {
    this.mat.dispose();
    this.cmat?.dispose();
    if (this.plumes) {
      this.plumes.dispose();
      this.plumes.geometry.dispose();
      this.plumes.material.dispose();
    }
  }
}
