// 赛道：把玩家手绘的控制点变成可骑行的 3D 中心线。
//  控制点 → 向心 Catmull-Rom → 等距重采样 → 曲率限制 → 自相交检测（自动立交）→ 纵坡限制 → 超高 → 赛车线
import { clamp, lerp, smooth, mod, catmull, RNG, hypot2, wrapAngle } from '../core/math.js';
import { BIOMES, SURFACES, HALF } from './biomes.js';

const G9 = 9.81;
const MIN_R = 8.5; // 最小转弯半径（米）
const MIN_GAP = 13; // 并行路段的最小中心距（米）
const TRIM = 12; // 削弯时控制点最多挪动的距离（米）
export const CLEAR = 5.8; // 立交净空
export const MAX_DISTANCE = 20000; // 起终点之间的米数，不含发车区和终点缓冲区
export const MIN_DISTANCE = 220;
const GRID = 30,
  RUNOUT = 24; // 单程发车区和终点缓冲区

// ---------- 序列化：路线分享码 ----------
const BI = ['coast', 'alpine', 'autumn', 'desert', 'spring', 'fjord', 'meadow', 'lagoon'],
  SU = ['asphalt', 'cobble', 'gravel'],
  TI = ['dawn', 'noon', 'dusk', 'night'],
  WE = ['clear', 'cloudy', 'mist', 'rain'];

export function defaultDef(o = {}) {
  return {
    v: 1,
    name: '未命名路线',
    pts: [],
    elev: null,
    drop: null,
    distance: null,
    closed: true,
    biome: 'coast',
    seed: 7,
    width: 7,
    surface: 'asphalt',
    tod: 'noon',
    weather: 'clear',
    laps: 2,
    ramps: true,
    tunnel: false,
    ...o,
  };
}

function checkDescent(d) {
  if (d.drop != null && (d.closed || !Number.isFinite(d.drop) || d.drop < 0)) throw new Error('单程落差须为非负数');
  if (d.distance != null && (d.closed || !Number.isInteger(d.distance) || d.distance < MIN_DISTANCE || d.distance > MAX_DISTANCE))
    throw new Error('生成里程须在 0.22 至 20 公里之间');
}

function gates(def, length) {
  let startS = def.closed ? 0 : Math.min(GRID, length * 0.1),
    finishS = def.closed ? length : length - Math.min(RUNOUT, length * 0.08);
  if (def.distance != null) {
    // 以终点门消化控制点量化带来的亚米误差。
    if (Math.abs(length - (def.distance + GRID + RUNOUT)) > 1) throw new Error('路线和里程不一致');
    startS = GRID;
    finishS = startS + def.distance;
  }
  if (finishS - startS > MAX_DISTANCE) throw new RangeError('路线最长为 20 公里');
  return { startS, finishS };
}

export function encodeTrack(d) {
  checkDescent(d);
  const b = [];
  const u8 = (x) => b.push(x & 255),
    u16 = (x) => {
      u8(x);
      u8(x >> 8);
    };
  const vi = (x) => {
    x = x < 0 ? -2 * x - 1 : 2 * x;
    while (x > 127) {
      u8((x & 127) | 128);
      x = Math.floor(x / 128);
    }
    u8(x);
  };
  // 旧路线逐字节保留原码，已有的计时纪录仍能命中。
  const ext = (d.drop != null ? 16 : 0) | (d.distance != null ? 32 : 0);
  u8(ext ? 2 : 1);
  u8(BI.indexOf(d.biome) | (SU.indexOf(d.surface) << 4));
  u8(TI.indexOf(d.tod) | (WE.indexOf(d.weather) << 4));
  u8((d.closed ? 1 : 0) | (d.elev ? 2 : 0) | (d.ramps ? 4 : 0) | (d.tunnel ? 8 : 0) | ext);
  u8(Math.round(d.width * 10));
  u8(d.laps);
  u16(d.seed & 65535);
  u16((d.seed >>> 16) & 65535);
  const nm = new TextEncoder().encode(d.name.slice(0, 24));
  u8(nm.length);
  nm.forEach(u8);
  u16(d.pts.length);
  let px = 0,
    pz = 0;
  for (const p of d.pts) {
    const x = Math.round(p[0] * 2),
      z = Math.round(p[1] * 2);
    vi(x - px);
    vi(z - pz);
    px = x;
    pz = z;
  }
  if (d.elev) {
    u8(d.elev.length);
    d.elev.forEach((e) => u8(Math.round(e) + 128));
  }
  if (d.drop != null) {
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setFloat64(0, d.drop, true);
    bytes.forEach(u8);
  }
  if (d.distance != null) u16(d.distance);
  let ck = 0;
  for (const x of b) ck = (ck * 31 + x) & 255;
  u8(ck);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeTrack(code) {
  const m = String(code)
    .trim()
    .match(/[A-Za-z0-9_-]{16,}$/);
  if (!m) throw new Error('分享码格式不对');
  let s;
  try {
    s = atob(m[0].replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    throw new Error('分享码格式不对');
  }
  const b = Uint8Array.from(s, (c) => c.charCodeAt(0));
  let ck = 0;
  for (let i = 0; i < b.length - 1; i++) ck = (ck * 31 + b[i]) & 255;
  if (![1, 2].includes(b[0]) || ck !== b[b.length - 1]) throw new Error('分享码不完整或已损坏');
  let i = 1;
  const u8 = () => b[i++],
    u16 = () => u8() | (u8() << 8);
  const vi = () => {
    let x = 0,
      m2 = 1,
      c;
    do {
      c = u8();
      x += (c & 127) * m2;
      m2 *= 128;
    } while (c & 128);
    return x % 2 ? -(x + 1) / 2 : x / 2;
  };
  const a = u8(),
    c2 = u8(),
    f = u8();
  const d = defaultDef({
    biome: BI[a & 15] || 'coast',
    surface: SU[a >> 4] || 'asphalt',
    tod: TI[c2 & 15] || 'noon',
    weather: WE[c2 >> 4] || 'clear',
    closed: !!(f & 1),
    ramps: !!(f & 4),
    tunnel: !!(f & 8),
  });
  d.width = clamp(u8() / 10, 5, 12);
  d.laps = clamp(u8(), 1, 9);
  d.seed = (u16() | (u16() << 16)) >>> 0;
  const nl = u8();
  d.name = new TextDecoder().decode(b.slice(i, i + nl)) || '未命名路线';
  i += nl;
  const n = u16();
  if (n > 400) throw new Error('路线控制点过多');
  let x = 0,
    z = 0;
  for (let k = 0; k < n; k++) {
    x += vi();
    z += vi();
    d.pts.push([clamp(x / 2, -900, 900), clamp(z / 2, -900, 900)]);
  }
  if (f & 2) {
    const k = u8();
    d.elev = [];
    for (let j = 0; j < k; j++) d.elev.push(u8() - 128);
  }
  if (b[0] === 2) {
    if (f & 16) {
      if (i + 8 >= b.length) throw new Error('落差数据不完整');
      d.drop = new DataView(b.buffer).getFloat64(i, true);
      i += 8;
    }
    if (f & 32) d.distance = u16();
    checkDescent(d);
  }
  if (i !== b.length - 1) throw new Error('分享码长度不对');
  if (d.pts.length < 2 || d.pts.some((p) => !isFinite(p[0]) || !isFinite(p[1]))) throw new Error('分享码里没有有效路线');
  // 在写入本地路线或载入世界之前拦下不匹配的计时门和超长路线。
  let polygon = 0;
  for (let j = d.closed ? 0 : 1; j < n; j++) {
    const [x, z] = d.pts[j],
      [px, pz] = d.pts.at(j - 1);
    polygon += hypot2(x - px, z - pz);
  }
  if (d.distance != null || polygon > MAX_DISTANCE / 2) gates(d, centerline(d.pts, d.closed).len);
  return d;
}

// ---------- 手绘处理 ----------
// Ramer-Douglas-Peucker 抽稀
export function simplify(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    let m = 0,
      mi = -1;
    const ax = pts[a][0],
      az = pts[a][1],
      dx = pts[b][0] - ax,
      dz = pts[b][1] - az,
      L = dx * dx + dz * dz;
    for (let i = a + 1; i < b; i++) {
      const t = L > 0 ? clamp(((pts[i][0] - ax) * dx + (pts[i][1] - az) * dz) / L, 0, 1) : 0;
      const d = hypot2(pts[i][0] - ax - t * dx, pts[i][1] - az - t * dz);
      if (d > m) {
        m = d;
        mi = i;
      }
    }
    if (m > eps) {
      keep[mi] = 1;
      st.push([a, mi], [mi, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

function resample(pts, ds, closed, count = 0) {
  const P = closed ? [...pts, pts[0]] : pts;
  let L = 0;
  const acc = [0];
  for (let i = 1; i < P.length; i++) {
    L += hypot2(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
    acc.push(L);
  }
  const n = count || Math.max(closed ? 8 : 3, Math.round(L / ds)),
    st = L / (closed ? n : n - 1),
    out = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = Math.min(i * st, L);
    while (j < P.length - 2 && acc[j + 1] < s) j++;
    const seg = acc[j + 1] - acc[j] || 1,
      t = clamp((s - acc[j]) / seg, 0, 1);
    out.push([lerp(P[j][0], P[j + 1][0], t), lerp(P[j][1], P[j + 1][1], t)]);
  }
  return { pts: out, len: L, ds: st };
}

/** 原始笔迹 → 控制点。返回 { pts, closed } */
export function strokeToPoints(raw, closeDist = 60) {
  if (raw.length < 2) return { pts: raw, closed: false };
  let L = 0;
  for (let i = 1; i < raw.length; i++) L += hypot2(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
  const a = raw[0],
    b = raw[raw.length - 1];
  const closed = hypot2(a[0] - b[0], a[1] - b[1]) < Math.min(closeDist, L * 0.25) && L > 160;
  let p = resample(raw, 6, false).pts;
  // 高斯平滑掉手抖
  const smoothPass = (q, r) =>
    q.map((_, i) => {
      let x = 0,
        z = 0,
        w = 0;
      for (let k = -r; k <= r; k++) {
        let j = i + k;
        if (closed) j = mod(j, q.length);
        else if (j < 0 || j >= q.length) continue;
        const g = Math.exp(-(k * k) / (r * r * 0.5));
        x += q[j][0] * g;
        z += q[j][1] * g;
        w += g;
      }
      return [x / w, z / w];
    });
  if (closed) {
    const gap = resample([b, a], 6, false).pts.slice(1, -1);
    p = p.concat(gap);
  }
  const e0 = p[0],
    e1 = p[p.length - 1];
  p = smoothPass(p, 3);
  if (!closed) {
    p[0] = e0;
    p[p.length - 1] = e1;
  }
  // 控制点越少越好调整：在 4 米误差内尽量精简，平均约 70 米一个点
  let s;
  for (const tol of [1.6, 2.4, 3.2, 4]) {
    s = simplify(closed ? [...p, p[0]] : p, tol);
    if (closed) s = s.slice(0, -1);
    if (s.length <= Math.max(8, L / 70)) break;
  }
  return { pts: s.map((q) => [Math.round(q[0] * 2) / 2, Math.round(q[1] * 2) / 2]), closed };
}

/**
 * 闭环路线的起点。默认就在玩家落笔处；如果那里是交叉口、桥下、并行路段旁或急弯，
 * 就沿路挪到最近的合适位置，好让起点拱门、发车格和观众区放得下。
 * 只依赖控制点，所以地图、编辑器、联机各端算出来的都一样。
 */
function pickStart(dense) {
  const q = resample(dense, 8, true),
    P = q.pts,
    n = P.length;
  if (n < 24) return dense;
  const gap = Math.ceil(64 / q.ds),
    bad = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let d = 1e9;
    for (let j = 0; j < n; j++) {
      const g = Math.abs(i - j);
      if (Math.min(g, n - g) < gap) continue;
      const e = hypot2(P[i][0] - P[j][0], P[i][1] - P[j][1]);
      if (e < d) d = e;
    }
    const a = P[mod(i - 1, n)],
      b = P[i],
      c = P[mod(i + 1, n)],
      turn = Math.abs(wrapAngle(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]))) / q.ds;
    bad[i] = 3 * clamp(1 - (d - 8) / 22, 0, 1) + Math.min(2, turn * 30);
  }
  const cost = (i) => {
    let m = 0;
    for (let k = -4; k <= 3; k++) m = Math.max(m, bad[mod(i + k, n)]);
    return m;
  };
  if (cost(0) < 0.9) return dense;
  let best = 0,
    bc = 1e9;
  for (let k = 0; k < n; k++) {
    const c = cost(k) + Math.min(k, n - k) * q.ds * 0.004;
    if (c < bc) {
      bc = c;
      best = k;
    }
  }
  if (!best) return dense;
  let l = 0,
    i = 0;
  const goal = best * q.ds,
    D = dense.length;
  while (i < D - 1 && l < goal) {
    const a = dense[i],
      b = dense[i + 1];
    l += hypot2(b[0] - a[0], b[1] - a[1]);
    i++;
  }
  return [...dense.slice(i), ...dense.slice(0, i)];
}

/** 自相交检测：网格哈希 + 线段求交。xs、zs 为等距折线，minGap 为沿路最少相隔多少段才算交叉 */
function selfCross(xs, zs, closed, minGap) {
  const n = xs.length,
    S = 12,
    map = new Map(),
    out = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    const cx = Math.floor((xs[i] + xs[j]) / 2 / S),
      cz = Math.floor((zs[i] + zs[j]) / 2 / S);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const o of map.get(cell(cx + a, cz + b)) || []) {
          let g = Math.abs(i - o);
          if (closed) g = Math.min(g, n - g);
          if (g < minGap) continue;
          const oj = (o + 1) % n;
          const rx = xs[j] - xs[i],
            rz = zs[j] - zs[i],
            sx = xs[oj] - xs[o],
            sz = zs[oj] - zs[o],
            d = rx * sz - rz * sx;
          if (Math.abs(d) < 1e-6) continue;
          const qx = xs[o] - xs[i],
            qz = zs[o] - zs[i],
            t = (qx * sz - qz * sx) / d,
            u = (qx * rz - qz * rx) / d;
          if (t >= 0 && t < 1 && u >= 0 && u < 1)
            out.push({ a: o, b: i, x: xs[i] + rx * t, z: zs[i] + rz * t, sin: Math.abs(d) / (hypot2(rx, rz) * hypot2(sx, sz)) });
        }
    const k = cell(cx, cz);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(i);
  }
  return out;
}
const cell = (a, b) => (a + 4096) * 16384 + (b + 4096);

/**
 * 把画得太急的弯撑圆：弧长 L 的两点，直线距离不得小于半径 MIN_R 的圆上对应的弦长。
 * 折返的尖角会被撑成"灯泡"形的回头弯。只动不合格的点，返回重新等距采样的折线。
 */
function roundOff(p, closed, ds) {
  const M = Math.max(2, Math.floor((Math.PI * MIN_R) / 2 / ds));
  const want = [];
  for (let m = 1; m <= M; m++) want.push(2 * MIN_R * Math.sin(Math.min((m * ds) / MIN_R, Math.PI / 2)) * 0.995);
  for (let it = 0; it < 200; it++) {
    const N = p.length;
    let worst = 0;
    for (let i = 0; i < N; i++)
      for (let m = 1; m <= M; m++) {
        if (!closed && (i - m < 0 || i + m >= N)) break;
        const ia = closed ? mod(i - m, N) : i - m,
          ib = closed ? (i + m) % N : i + m,
          a = p[ia],
          b = p[ib];
        let dx = b[0] - a[0],
          dz = b[1] - a[1],
          d = hypot2(dx, dz);
        const miss = want[m - 1] - d;
        if (miss <= 0) continue;
        worst = Math.max(worst, miss / want[m - 1]);
        if (d < 0.05) {
          // 完全折返：借用到弯心方向的法线把两侧分开
          dx = -(p[i][1] - a[1]);
          dz = p[i][0] - a[0];
          d = hypot2(dx, dz) || 1;
        }
        const f = (miss * 0.25) / d;
        if (closed || ia > 1) {
          a[0] -= dx * f;
          a[1] -= dz * f;
        }
        if (closed || ib < N - 2) {
          b[0] += dx * f;
          b[1] += dz * f;
        }
      }
    if (worst < 0.012) break;
    if (it % 6 === 5) p = resample(p, ds, closed).pts;
  }
  return p;
}

/**
 * 来回并行、贴得太近的两段路互相让开（例如顺着原路折返）。
 * 真正交叉的地方不推，留给立交；推力沿路平滑，不会推出波浪。
 */
function spreadOut(p, closed, ds) {
  const N = p.length,
    S = MIN_GAP,
    skip = Math.ceil((Math.PI * MIN_R + 8) / ds),
    near = Math.round(60 / ds);
  const w = [],
    W = Math.round(14 / ds);
  for (let k = -W; k <= W; k++) w.push(Math.exp((-2.5 * k * k) / (W * W)));
  const home = p.map((v) => v.slice());
  const at = (i) => (closed ? mod(i, N) : clamp(i, 0, N - 1));
  let ex = [],
    moved = false;
  for (let it = 0; it < 26; it++) {
    if (it % 5 === 0) {
      ex = Array.from({ length: N }, () => null);
      selfCross(
        p.map((v) => v[0]),
        p.map((v) => v[1]),
        closed,
        skip,
      ).forEach((c, id) => {
        for (const o of [c.a, c.b])
          for (let k = -near; k <= near; k++) {
            const i = at(o + k);
            (ex[i] ||= new Set()).add(id);
          }
      });
    }
    const fx = new Float32Array(N),
      fz = new Float32Array(N),
      map = new Map();
    let worst = 0;
    for (let i = 0; i < N; i++) {
      const cx = Math.floor(p[i][0] / S),
        cz = Math.floor(p[i][1] / S);
      let best = -1,
        bd = MIN_GAP;
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (const o of map.get(cell(cx + a, cz + b)) || []) {
            let g = i - o;
            if (closed) g = Math.min(g, N - g);
            if (g < skip) continue;
            const d = hypot2(p[i][0] - p[o][0], p[i][1] - p[o][1]);
            if (d < bd) {
              bd = d;
              best = o;
            }
          }
      const k = cell(cx, cz);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(i);
      if (best < 0) continue;
      const i0 = p[at(i - 1)],
        i1 = p[at(i + 1)],
        j0 = p[at(best - 1)],
        j1 = p[at(best + 1)];
      const ux = i1[0] - i0[0],
        uz = i1[1] - i0[1],
        vx = j1[0] - j0[0],
        vz = j1[1] - j0[1];
      const c = (ux * vx + uz * vz) / (hypot2(ux, uz) * hypot2(vx, vz) || 1);
      if (Math.abs(c) < 0.8) continue;
      if (ex[i] && ex[best]) {
        let same = false;
        for (const id of ex[i])
          if (ex[best].has(id)) {
            same = true;
            break;
          }
        if (same) continue;
      }
      let dx = p[best][0] - p[i][0],
        dz = p[best][1] - p[i][1];
      if (bd < 0.05) {
        dx = -uz;
        dz = ux;
      }
      const l = hypot2(dx, dz) || 1,
        f = (MIN_GAP - bd) / 2 / l;
      worst = Math.max(worst, MIN_GAP - bd);
      if (hypot2(fx[i], fz[i]) < f * l) {
        fx[i] = -dx * f;
        fz[i] = -dz * f;
      }
      if (hypot2(fx[best], fz[best]) < f * l) {
        fx[best] = dx * f;
        fz[best] = dz * f;
      }
    }
    if (worst < 0.8) break;
    moved = true;
    for (let i = closed ? 0 : 2; i < (closed ? N : N - 2); i++) {
      let x = 0,
        z = 0,
        t = 0;
      for (let k = -W; k <= W; k++) {
        const j = at(i + k),
          g = w[k + W];
        x += fx[j] * g;
        z += fz[j] * g;
        t += g;
      }
      const v = p[i],
        o = home[i];
      v[0] += (x / t) * 0.8;
      v[1] += (z / t) * 0.8;
      // 离玩家画的位置最多 MIN_GAP
      const ox = v[0] - o[0],
        oz = v[1] - o[1],
        l = hypot2(ox, oz);
      if (l > MIN_GAP) {
        v[0] = o[0] + (ox / l) * MIN_GAP;
        v[1] = o[1] + (oz / l) * MIN_GAP;
      }
    }
  }
  return moved;
}

export function centerline(ctrl, closed, ds = 2) {
  const n = ctrl.length;
  const dense = [],
    tmp = [0, 0];
  if (n === 2) {
    dense.push(...ctrl);
  } else {
    const at = (i) =>
      closed
        ? ctrl[mod(i, n)]
        : i < 0
          ? [2 * ctrl[0][0] - ctrl[1][0], 2 * ctrl[0][1] - ctrl[1][1]]
          : i >= n
            ? [2 * ctrl[n - 1][0] - ctrl[n - 2][0], 2 * ctrl[n - 1][1] - ctrl[n - 2][1]]
            : ctrl[i];
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = at(i - 1),
        b = at(i),
        c = at(i + 1),
        d = at(i + 2);
      const k = clamp(Math.ceil(hypot2(c[0] - b[0], c[1] - b[1]) / 3), 3, 40);
      for (let j = 0; j < k; j++) {
        catmull(a, b, c, d, j / k, tmp);
        if (isFinite(tmp[0]) && isFinite(tmp[1])) dense.push([tmp[0], tmp[1]]);
      }
    }
    if (!closed) dense.push(ctrl[n - 1]);
  }
  const r = resample(closed && n > 2 ? pickStart(dense) : dense, ds, closed);
  let p = resample(smoothOut(r.pts, closed), r.ds, closed).pts;
  for (let k = 0; k < 3; k++) {
    // 先让开并行的路，再撑圆急弯；一般的路线两步都是空操作
    const moved = spreadOut(p, closed, r.ds);
    p = resample(roundOff(p, closed, r.ds), r.ds, closed).pts;
    if (!moved) break;
  }
  return resample(p, ds, closed);
}

// 用宽回头弯串起缓弯长直道，20 公里也能留在可编辑、可雕刻的地图内。
export function mountainRoute(distance) {
  if (distance == null) throw new Error('请填写生成里程');
  checkDescent({ distance, closed: false });
  const length = distance + GRID + RUNOUT,
    rows = Math.ceil(length / 1480),
    radius = Math.min(135, 760 / (rows - 1)),
    half = (length - Math.PI * radius * (rows - 1)) / (2 * rows);
  const pts = [];
  const point = (x, z) => pts.push([Math.round(x * 2) / 2, Math.round(z * 2) / 2]);
  for (let i = 0; i < rows; i++) {
    const dir = i % 2 ? -1 : 1,
      z = (2 * i + 1 - rows) * radius;
    if (!i) point(-half, z);
    if (half > 250) {
      const bend = Math.min(half / 12, radius * 0.48) * (i % 3 ? 1 : -1);
      point(dir * (55 - half), z);
      point(-dir * half * 0.38, z + bend);
      point(dir * half * 0.38, z - bend);
      point(dir * (half - 55), z);
    }
    point(dir * half, z);
    if (i < rows - 1) {
      for (let j = 1; j <= 8; j++) {
        const a = (j * Math.PI) / 8;
        point(dir * (half + radius * Math.sin(a)), z + radius * (1 - Math.cos(a)));
      }
    }
  }
  // 以平滑后的弧长校准。控制点仍然只用半米精度，分享后几何完全相同。
  const scale = length / centerline(pts, false).len;
  for (const p of pts) for (let k = 0; k < 2; k++) p[k] = Math.round(p[k] * scale * 2) / 2;
  pts.at(-1)[0] += ((rows % 2 ? 1 : -1) * Math.round((length - centerline(pts, false).len) * 2)) / 2;
  return { pts, distance, closed: false, elev: null, laps: 1 };
}

/** 去掉手抖，并把偏急的弯削缓；每个点最多挪 TRIM 米，免得把小圈削没了 */
function smoothOut(p, closed) {
  const N = p.length,
    K = 3,
    home = p.map((v) => v.slice());
  const idx = (i) => (closed ? mod(i, N) : clamp(i, 0, N - 1));
  const q = p.map((v) => v.slice());
  for (let it = 0; it < 90; it++) {
    let hot = 0;
    for (let i = 0; i < N; i++) {
      if (!closed && (i < 2 || i > N - 3)) continue;
      const a = p[idx(i - K)],
        b = p[i],
        c = p[idx(i + K)];
      const ux = b[0] - a[0],
        uz = b[1] - a[1],
        vx = c[0] - b[0],
        vz = c[1] - b[1];
      const area = Math.abs(ux * vz - uz * vx),
        R = area > 1e-6 ? (hypot2(ux, uz) * hypot2(vx, vz) * hypot2(c[0] - a[0], c[1] - a[1])) / (2 * area) : 1e9;
      let k = it < 3 ? 0.25 : 0;
      if (R < MIN_R || ux * vx + uz * vz < 0) {
        k = 0.45;
        hot++;
      }
      const s = R < MIN_R ? K : 1,
        m0 = p[idx(i - s)],
        m1 = p[idx(i + s)];
      q[i][0] = lerp(b[0], (m0[0] + m1[0]) / 2, k);
      q[i][1] = lerp(b[1], (m0[1] + m1[1]) / 2, k);
    }
    for (let i = 0; i < N; i++) {
      if (!closed && (i < 2 || i > N - 3)) continue;
      const dx = q[i][0] - home[i][0],
        dz = q[i][1] - home[i][1],
        f = Math.min(1, TRIM / (hypot2(dx, dz) || 1));
      p[i][0] = home[i][0] + dx * f;
      p[i][1] = home[i][1] + dz * f;
    }
    if (it >= 3 && !hot) break;
  }
  return p;
}

export class Track {
  /** heightFn(x,z)：自然地形高度 */
  constructor(def, heightFn) {
    checkDescent(def);
    this.def = def;
    this.closed = def.closed;
    this.hw = def.width / 2;
    this.surface = SURFACES[def.surface] || SURFACES.asphalt;
    const c = centerline(def.pts, def.closed, 2);
    const p = c.pts,
      n = (this.n = p.length);
    this.ds = c.ds;
    this.len = def.closed ? c.ds * n : c.ds * (n - 1);
    Object.assign(this, gates(def, this.len));
    const F = () => new Float32Array(n);
    this.x = F();
    this.z = F();
    this.y = def.drop == null ? F() : new Float64Array(n);
    this.tx = F();
    this.tz = F();
    this.k = F();
    this.bank = F();
    this.grade = F();
    this.g0 = F();
    this.bridge = new Uint8Array(n);
    this.over = new Uint8Array(n);
    this.line = F();
    this.vmax = F();
    for (let i = 0; i < n; i++) {
      this.x[i] = p[i][0];
      this.z[i] = p[i][1];
    }
    this._tangents();
    this._cross();
    this._elevation(heightFn);
    this._bank();
    this._grid();
    this._racing();
    this._features();
  }
  i(k) {
    return this.closed ? mod(k, this.n) : clamp(k, 0, this.n - 1);
  }

  _tangents() {
    const { n, x, z, tx, tz, k } = this;
    for (let i = 0; i < n; i++) {
      const a = this.i(i - 1),
        b = this.i(i + 1);
      let dx = x[b] - x[a],
        dz = z[b] - z[a];
      const l = hypot2(dx, dz) || 1;
      tx[i] = dx / l;
      tz[i] = dz / l;
    }
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = this.i(i - 2),
        b = this.i(i + 2);
      const da = wrapAngle(Math.atan2(tz[b], tx[b]) - Math.atan2(tz[a], tx[a]));
      raw[i] = da / (4 * this.ds);
    } // 正值为右转（xz 平面，z 向下看）
    this._gauss(raw, k, 3);
  }
  _gauss(src, dst, r) {
    const n = this.n,
      w = [];
    for (let k = -r; k <= r; k++) w.push(Math.exp(-(k * k) / (r * r * 0.45)));
    const out = src instanceof Float64Array ? new Float64Array(n) : new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0,
        t = 0;
      for (let k = -r; k <= r; k++) {
        s += src[this.i(i + k)] * w[k + r];
        t += w[k + r];
      }
      out[i] = s / t;
    }
    dst.set(out);
    return dst;
  }

  _cross() {
    this.crossings = selfCross(this.x, this.z, this.closed, Math.round(36 / this.ds));
  }

  // 让起点位于坡面上，终点前平滑接回刹车区。按两道门之间的积分归一化。
  _descent() {
    const { n, ds, y, k, g0, startS, finishS } = this;
    const run = new Float64Array(n);
    const fade = (s) => smooth(2 * ds, Math.max(2 * ds + 1, Math.min(62, (finishS - startS) * 0.25)), finishS - s);
    for (let i = n - 2; i >= 0; i--) {
      const ease = 1 - 0.68 * smooth(0.003, 0.018, Math.abs(k[i]));
      run[i] = run[i + 1] + ds * ease * fade((i + 0.5) * ds);
    }
    // 仅压缩超陡坡的场景坐标，防止浮点抖动。下方会在最终路面上还原米制海拔。
    const drop = this.def.drop,
      gate = startS / ds,
      index = Math.floor(gate),
      total = lerp(run[index], run[index + 1], gate - index) || 1,
      slope = drop / total;
    const height = slope <= 0.3 ? drop : total * (0.3 + 0.1 * (1 - 0.1 / (slope - 0.2)));
    let base = 2.1;
    const first = y[0],
      last = y[n - 1];
    for (let i = 0; i < n; i++) {
      const u = run[i] / total;
      const bump = y[i] - lerp(first, last, i / (n - 1));
      const margin = Math.max(0, Math.min(i * ds - startS, finishS - i * ds) - 2 * ds) * 0.08;
      y[i] = height * u + clamp(bump, -margin, margin);
      base = Math.max(base, 2.1 - y[i], g0[i] - y[i] - 3);
      run[i] = Math.min(Number.MAX_VALUE, (drop - height) * u);
    }
    for (let i = 0; i < n; i++) y[i] += base;
    if (height < drop) this.altitude = run;
  }

  // 在高处托起山体，保留地貌原有的细节。相邻折返段之间按距离加权，
  // 立交取较低路基的上界，避免高路段的山体封住下方的车道。
  _mountain() {
    const { x, z, y, g0, ds } = this;
    const cell = 8,
      size = (2 * HALF) / cell + 1,
      r = 28;
    const sum = new Float32Array(size * size),
      weight = new Float32Array(sum.length),
      cap = new Float32Array(sum.length).fill(Infinity);
    const stride = Math.max(1, Math.round(cell / ds));
    for (let i = 0; i < this.n; i += stride) {
      const cx = (x[i] + HALF) / cell,
        cz = (z[i] + HALF) / cell;
      const lift = Math.max(0, y[i] - g0[i] - 1.5) * smooth(12, 55, y[i]);
      for (let b = Math.max(0, Math.ceil(cz - r)); b <= Math.min(size - 1, cz + r); b++)
        for (let a = Math.max(0, Math.ceil(cx - r)); a <= Math.min(size - 1, cx + r); a++) {
          const d2 = (a - cx) ** 2 + (b - cz) ** 2;
          if (d2 > r * r) continue;
          const k = b * size + a,
            w = ((1 - d2 / (r * r)) / (4 + d2)) ** 2;
          sum[k] += lift * w;
          weight[k] += w;
          cap[k] = Math.min(cap[k], lift + Math.max(0, d2 - 2) * 6);
        }
    }
    for (let i = 0; i < sum.length; i++) sum[i] = Math.min(cap[i], sum[i] / (weight[i] + 0.00008));
    this.lift = (x, z) => {
      const a = clamp((x + HALF) / cell, 0, size - 1),
        b = clamp((z + HALF) / cell, 0, size - 1);
      const i = Math.min(Math.floor(a), size - 2),
        j = Math.min(Math.floor(b), size - 2);
      const row = (k) => lerp(sum[k], sum[k + 1], a - i);
      return lerp(row(j * size + i), row((j + 1) * size + i), b - j);
    };
    for (let i = 0; i < this.n; i++) g0[i] += this.lift(x[i], z[i]);
  }

  _elevation(hf) {
    const { n, x, z, y, g0, ds } = this;
    const custom = this.def.drop != null;
    const water = 0;
    for (let i = 0; i < n; i++) {
      const a = hf(x[i], z[i]);
      g0[i] = a;
      if (custom) continue; // 自定义落差时只对手动微调量限坡，保留原地貌作路基。
      const rx = -this.tz[i],
        rz = this.tx[i];
      y[i] = Math.max((a * 2 + hf(x[i] + rx * 5, z[i] + rz * 5) + hf(x[i] - rx * 5, z[i] - rz * 5)) / 4, a * 0.6 + 0.2);
    }
    const minY = water + 2.1;
    if (!custom) {
      for (let i = 0; i < n; i++) y[i] = Math.max(y[i], minY);
      const sg = Math.round(26 / ds);
      this._gauss(y, y, sg);
      this._gauss(y, y, Math.round(sg / 2));
    }
    if (this.def.elev && this.def.elev.length > 1) {
      // 玩家自定海拔
      const e = this.def.elev,
        m = e.length;
      const off = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = this.closed ? (i / n) * m : (i / (n - 1)) * (m - 1),
          a = Math.floor(t),
          f = t - a,
          s = f * f * (3 - 2 * f);
        const p = e[this.closed ? a % m : Math.min(a, m - 1)],
          q = e[this.closed ? (a + 1) % m : Math.min(a + 1, m - 1)];
        off[i] = lerp(p, q, s);
      }
      this._gauss(off, off, 6);
      for (let i = 0; i < n; i++) y[i] = custom ? off[i] : Math.max(y[i] + off[i], minY);
    }
    const limit = (g) => {
      // 纵坡限制：双向扫描取平均
      const up = Float32Array.from(y),
        dn = Float32Array.from(y),
        m = g * ds,
        R = this.closed ? 2 * n : n;
      for (let q = 1; q < R; q++) {
        const i = q % n,
          a = this.i(i - 1);
        up[i] = Math.min(up[i], up[a] + m);
        dn[i] = Math.max(dn[i], dn[a] - m);
      }
      for (let q = R - 2; q >= 0; q--) {
        const i = q % n,
          a = this.i(i + 1);
        up[i] = Math.min(up[i], up[a] + m);
        dn[i] = Math.max(dn[i], dn[a] - m);
      }
      for (let i = 0; i < n; i++) y[i] = (up[i] + dn[i]) / 2;
    };
    limit(custom ? 0.08 : (BIOMES[this.def.biome]?.gradeLimit ?? 0.085));
    this._gauss(y, y, 7);
    if (custom) this._descent();
    const natural = this.crossings.length ? y.slice() : null;
    this._approaches(custom);
    if (!custom) {
      limit(0.125);
      this._gauss(y, y, 3);
      // 近距离重叠的路段（反复涂抹同一处）合并高度
      if (this._mergeClose()) {
        limit(0.14);
        this._gauss(y, y, 2);
      }
    }
    this._junctions(custom, natural);
    if (custom && this.junctions.length) {
      // 起终点被涂进同一片平交区时，有限的路基放不下整段落差。
      // 和超陡坡一样，只压缩场景高度，保留两道门之间的实际海拔差。
      const a = this.startS / ds,
        b = this.finishS / ds;
      const h = (i) => y[i] + (this.altitude?.[i] || 0);
      const start = lerp(h(Math.floor(a)), h(Math.ceil(a)), a % 1);
      const extra = this.def.drop - (start - h(n - 1));
      if (Math.abs(extra) > Number.EPSILON * Math.max(1, start) * 4) {
        this.altitude ||= new Float64Array(n);
        const first = Math.ceil(a),
          last = Math.floor(b);
        for (let i = 0; i < last; i++) this.altitude[i] += extra * Math.min(1, (last - i) / (last - first));
      }
    }
    for (const c of this.crossings) {
      const f = Math.round((this.hw + 9) / Math.max(c.sin, 0.35) / ds);
      for (let k = -f; k <= f; k++) if (this.closed || (c.hi + k >= 0 && c.hi + k < n)) this.over[this.i(c.hi + k)] = 1;
    }
    if (custom) this._mountain();
    this._tunnel();
    // grade 用于路面贴合、碰撞和相机，roadGrade 依据完整海拔，供动力学和仪表使用。
    if (this.altitude) {
      for (let i = 0; i < n; i++) this.altitude[i] += y[i];
      // 起点在采样点之间，超大落差下归一化和插值各自的舍入误差也会放大。
      // 把误差平移回起点所在的小段，不改变该段的坡度。
      const gate = this.startS / ds,
        i = Math.floor(gate);
      const target = this.def.drop + y[n - 1];
      const error = target - lerp(this.altitude[i], this.altitude[i + 1], gate - i);
      if (Math.abs(error) <= 4 * Number.EPSILON * target) {
        this.altitude[i] += error;
        this.altitude[i + 1] += error;
      }
    }
    this.roadGrade = this.altitude ? new Float64Array(n) : this.grade;
    for (let i = 0; i < n; i++) {
      const a = this.i(i - 1),
        b = this.i(i + 1);
      const run = hypot2(x[b] - x[a], z[b] - z[a]) || 1;
      this.grade[i] = (y[b] - y[a]) / run;
      if (this.altitude) this.roadGrade[i] = (this.altitude[b] - this.altitude[a]) / run;
    }
    // 桥：离地较高、跨水或上跨
    const raw = new Uint8Array(n);
    for (let i = 0; i < n; i++) raw[i] = this.over[i] || g0[i] < 0.35 || y[i] - g0[i] > 4.2 ? 1 : 0;
    const w = Math.round(7 / ds);
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let k = -w; k <= w; k++) if (raw[this.i(i + k)]) v = 1;
      this.bridge[i] = v;
    }
    let gap = 0;
    const m = Math.round(16 / ds);
    for (let q = 0; q < n * 2; q++) {
      const i = q % n;
      if (this.bridge[i]) {
        if (gap > 0 && gap < m && q > gap) for (let k = 1; k <= gap; k++) this.bridge[this.i(i - k)] = 1;
        gap = 0;
      } else gap++;
    }
    // 平交口用连续路基承托，避免多座短桥的桥台和栏杆横在另一条车道上。
    if (this.junctions.length) {
      const pad = Math.ceil(12 / ds);
      for (let i = 0; i < n; i++)
        if (this.junction[i])
          for (let k = -pad; k <= pad; k++) {
            const j = this.i(i + k);
            if (!this.over[j] && !this.tunnel?.[j]) this.bridge[j] = 0;
          }
    }
    let mn = 1e9,
      mx = -1e9;
    for (let i = 0; i < n; i++) {
      mn = Math.min(mn, y[i]);
      mx = Math.max(mx, y[i]);
    }
    this.minY = mn;
    this.maxY = mx;
    // 计时门可能落在两个采样点之间。只累计两门之间的坡段，环线补上末段。
    const h = this.altitude || y;
    this.startY = this.pos(this.startS).altitude;
    this.finishY = this.closed ? this.startY : this.pos(this.finishS).altitude;
    this.drop = this.startY - this.finishY;
    // 仅消除两端高海拔相减时的浮点尾差，不覆盖实际路面的高度变化。
    const roundoff = 4 * Number.EPSILON * Math.max(Math.abs(this.startY), Math.abs(this.finishY));
    if (custom && Math.abs(this.drop - this.def.drop) <= roundoff) this.drop = this.def.drop;
    this.ascent = this.descent = this.rideLength = 0;
    for (let i = Math.floor(this.startS / ds); i < (this.closed ? n : n - 1) && i * ds < this.finishS; i++) {
      const run = Math.min(this.finishS, (i + 1) * ds) - Math.max(this.startS, i * ds);
      const rise = (h[this.i(i + 1)] - h[i]) * (run / ds);
      this.ascent += Math.max(0, rise);
      this.descent += Math.max(0, -rise);
      this.rideLength += Math.hypot(run, rise);
    }
  }
  // 每座桥只相对未架桥的路面求一次抬升。重合的引桥取包络，绝不把前一座桥的
  // 高度再当作下一座的地面，否则密集交叉会把整圈路反复抬高。
  _approaches(custom) {
    const { n, ds, y, crossings } = this;
    if (!crossings.length) return;
    const rise = new Float32Array(n),
      lower = new Uint8Array(n);
    const canLift = (i) => !custom || (i * ds > this.startS + 70 && i * ds < this.finishS - 70);
    for (const c of crossings) {
      let { a, b } = c;
      if (y[a] > y[b]) [a, b] = [b, a];
      if (!canLift(b) && canLift(a) && y[b] - y[a] < 0.5) [a, b] = [b, a];
      c.lo = a;
      c.hi = b;
      lower[a] = 1;
    }
    for (const { lo, hi, sin } of crossings) {
      const need = CLEAR + 0.25 - (y[hi] - y[lo]);
      if (need <= 0 || sin < 0.26 || !canLift(hi)) continue;
      const flat = Math.ceil((this.hw + 7) / Math.max(sin, 0.35) / ds);
      const run = Math.ceil(Math.max(56, need * 17) / ds);
      // 桥面两头要有空间回到下穿道路。没有足够引坡的交叉留给平交处理。
      const room = flat + Math.ceil(need / 0.12 / ds);
      let blocked = false;
      for (let k = -room; k <= room; k++)
        if (lower[this.i(hi + k)]) {
          blocked = true;
          break;
        }
      if (blocked) continue;
      for (let k = -flat - run; k <= flat + run; k++) {
        const i = this.i(hi + k);
        const pin = custom ? smooth(2 * ds, 68, Math.min(i * ds - this.startS, this.finishS - i * ds)) : 1;
        rise[i] = Math.max(rise[i], need * (1 - smooth(flat, flat + run, Math.abs(k))) * pin);
      }
    }
    for (let i = 0; i < n; i++) y[i] += rise[i];
  }

  // 按限坡后的实际高差分层。净空不足的交叉共享路面，不能留下半层高的横墙。
  _junctions(custom, natural) {
    const { n, y } = this;
    this.junctions = [];
    this.junction = new Uint8Array(n);
    if (!this.crossings.length) return;
    const base = y.slice();
    // 平交影响到旁边的引桥时重新核验。每轮只会把不合格的立交降为平交。
    for (;;) {
      const bridges = [];
      for (const c of this.crossings) {
        if (y[c.lo] > y[c.hi]) [c.lo, c.hi] = [c.hi, c.lo];
        if (y[c.hi] - y[c.lo] >= CLEAR - 0.45) bridges.push(c);
        else this.junctions.push(c);
      }
      if (bridges.length === this.crossings.length) return;
      this.crossings = bridges;
      this._levelJunctions(base, natural, custom);
      if (!bridges.length) return;
    }
  }

  _levelJunctions(base, natural, custom) {
    const { n, ds, y, junction } = this;
    const parent = Int32Array.from({ length: n }, (_, i) => i);
    function root(i) {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    }
    // 把交叉口覆盖的两段路合成一个高度节点。多条路交于同一点也只计算一次。
    for (const { a, b, sin } of this.junctions) {
      const r = Math.ceil((2 * this.hw + 2.2) / Math.max(0.32, sin) / ds) + 1;
      const id = root(a);
      for (const arm of [a, b])
        for (let k = -r - 3; k <= r + 3; k++) {
          const i = this.i(arm + k);
          parent[root(i)] = id;
          if (Math.abs(k) <= r) junction[i] = 1;
        }
    }
    const count = new Int32Array(n),
      height = new Float64Array(n);
    const edges = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i++) {
      const a = root(i),
        b = root(this.i(i + 1));
      height[a] += junction[i] || !this.crossings.length ? natural[i] : base[i];
      count[a]++;
      if (a !== b) {
        edges[a].push(b);
        edges[b].push(a);
      }
    }
    const nodes = [];
    for (let i = 0; i < n; i++)
      if (count[i]) {
        height[i] /= count[i];
        nodes.push(i);
      }
    // 顺着路网传播纵坡上下界。只收紧已知界限，结果始终在原始高度范围内。
    let step = ds * 0.12;
    if (custom) for (let i = 1; i < n; i++) step = Math.max(step, Math.abs(natural[i] - natural[i - 1]));
    const envelope = (sign) => {
      const h = height.slice(),
        queue = nodes.slice(),
        waiting = new Uint8Array(n).fill(1);
      for (let k = 0; k < queue.length; k++) {
        const a = queue[k];
        waiting[a] = 0;
        for (const b of edges[a])
          if ((h[b] - h[a]) * sign > step + 1e-7) {
            h[b] = h[a] + sign * step;
            if (!waiting[b]) {
              queue.push(b);
              waiting[b] = 1;
            }
          }
      }
      return h;
    };
    const up = envelope(1),
      down = envelope(-1);
    // 计时门若靠近平交口，在路网节点上约束高度。沿单条车道逐点混合会把同一
    // 个路口重新撕成两层。广度优先搜索给出各节点到两门的最短路程及可用高差。
    const gateOverlap = custom && junction.some((v, i) => v && (i * ds < this.startS + 68 || i * ds > this.finishS - 68));
    if (gateOverlap) {
      const reach = (from, to) => {
        const d = new Float64Array(n).fill(Infinity),
          q = [];
        for (let i = from; i <= to; i++) {
          const a = root(i);
          if (d[a] === 0) continue;
          d[a] = 0;
          q.push(a);
        }
        for (let k = 0; k < q.length; k++) {
          const a = q[k];
          for (const b of edges[a])
            if (!Number.isFinite(d[b])) {
              d[b] = d[a] + step;
              q.push(b);
            }
        }
        return d;
      };
      const a = this.startS / ds,
        first = Math.floor(a),
        last = Math.floor(this.finishS / ds) - 3;
      const from = reach(Math.max(0, first - 3), Math.ceil(a) + 3),
        to = reach(last, n - 1);
      const finish = natural[n - 1],
        start = lerp(natural[first], natural[first + 1], a - first);
      let available = start - finish;
      for (let i = last; i < n; i++) available = Math.min(available, from[root(i)]);
      const high = finish + available;
      for (const i of nodes) {
        const low = Math.max(high - from[i], finish - to[i]);
        const top = Math.min(high + from[i], finish + to[i]);
        up[i] = down[i] = clamp((up[i] + down[i]) / 2, low, top);
      }
    }
    for (let i = 0; i < n; i++) {
      const a = root(i);
      y[i] = (up[a] + down[a]) * 0.5;
    }
    this._gauss(y, y, 3);
    if (custom && !gateOverlap)
      for (let i = 0; i < n; i++) {
        const pin = smooth(2 * ds, 68, Math.min(i * ds - this.startS, this.finishS - i * ds));
        y[i] = lerp(base[i], y[i], pin);
      }
  }

  // 只替换最长的一段低跨水桥。洞口避开龙门、立交和急弯，进出洞平滑接回原标高。
  _tunnel() {
    if (!BIOMES[this.def.biome]?.water) return;
    const { n, ds, g0, y, k } = this;
    const margin = Math.ceil(70 / ds);
    let first = margin,
      last = margin,
      start = margin;
    for (let i = margin; i < n - margin; i++) {
      if (
        g0[i] >= 0 ||
        y[i] > 4 ||
        Math.abs(k[i]) > 0.035 ||
        this.over[i] ||
        this.junction[i] ||
        this.crossings.some((c) => Math.hypot(c.x - this.x[i], c.z - this.z[i]) < 28)
      ) {
        start = i + 1;
      } else if (i - start > last - first) {
        first = start;
        last = i;
      }
    }
    const length = (last - first) * ds;
    if (length < 310) return;
    // 刚好铺满整数个拱跨，所有表面按同一比例换算成每跨 12 米的灯具坐标。
    const spans = Math.round(length / 12);
    const spanScale = (12 * spans) / length;
    this.tube = { first, last, length, spans, spanScale, radius: this.hw + 0.4, wall: 4.5, arch: 2.3, depth: 9 };
    if (!this.def.tunnel) return;
    this.tunnel = new Uint8Array(n);
    this.tunnel.fill(1, first, last);
    const approach = Math.min(165, length * 0.48);
    for (let i = first + 1; i < last; i++) {
      const edge = i - first < last - i ? first : last;
      y[i] = lerp(y[edge], -this.tube.depth, smooth(0, approach, Math.abs(i - edge) * ds));
    }
  }
  _mergeClose() {
    const { n, x, z, y } = this;
    const S = 10,
      map = new Map(),
      key = (a, b) => (a + 4096) * 16384 + (b + 4096),
      R = this.hw * 2 + 1.5,
      gapMin = Math.round(30 / this.ds);
    for (let i = 0; i < n; i++) {
      const k = key(Math.floor(x[i] / S), Math.floor(z[i] / S));
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(i);
    }
    // 只查这一段附近的交叉，避免每个贴近的采样点都扫描全部立交。
    const near = Array.from({ length: n }, () => []);
    for (const c of this.crossings)
      for (const a of [c.a, c.b]) {
        const b = a === c.a ? c.b : c.a;
        for (let k = -45; k <= 45; k++) {
          const i = this.i(a + k);
          near[i].push(b, 46 - Math.abs(k));
        }
      }
    const isX = (i, j) => {
      const l = near[i];
      for (let k = 0; k < l.length; k += 2) {
        const d = Math.abs(j - l[k]);
        if ((this.closed ? Math.min(d, n - d) : d) < l[k + 1]) return true;
      }
      return false;
    };
    for (let it = 0; it < 4; it++) {
      const t = Float32Array.from(y);
      let hit = false;
      for (let i = 0; i < n; i++) {
        let s = y[i],
          w = 1;
        const cx = Math.floor(x[i] / S),
          cz = Math.floor(z[i] / S);
        for (let a = -1; a <= 1; a++)
          for (let b = -1; b <= 1; b++)
            for (const j of map.get(key(cx + a, cz + b)) || []) {
              let g = Math.abs(i - j);
              if (this.closed) g = Math.min(g, n - g);
              if (g < gapMin) continue;
              const d = hypot2(x[i] - x[j], z[i] - z[j]);
              if (d < R && !isX(i, j)) {
                const k = 1 - d / R;
                s += y[j] * k;
                w += k;
                hit = true;
              }
            }
        t[i] = s / w;
      }
      if (!hit) return false;
      y.set(t);
      this._gauss(y, y, 4);
    }
    return true;
  }

  _bank() {
    const t = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) t[i] = clamp(this.k[i] * 3.4, -0.11, 0.11) * (this.over[i] ? 0.5 : 1);
    this._gauss(t, this.bank, 7);
    for (let i = 0; i < this.n; i++)
      if (this.junction[i]) {
        this.bank[i] = 0;
        for (const dir of [-1, 1])
          if (!this.junction[this.i(i + dir)]) {
            for (let k = 1; k <= 5; k++) this.bank[this.i(i + dir * k)] *= smooth(0, 6, k);
          }
      }
  }

  _grid() {
    const S = (this.cell = 16);
    this.map = new Map();
    for (let i = 0; i < this.n; i++) {
      const k = (Math.floor(this.x[i] / S) + 4096) * 16384 + Math.floor(this.z[i] / S) + 4096;
      if (!this.map.has(k)) this.map.set(k, []);
      this.map.get(k).push(i);
    }
  }

  // ---------- 查询 ----------
  // 急弯和近乎平行的下穿路段也要避开桥墩，不能只检查两条中心线的交点。
  pierBlocked(i) {
    const { x, z, y, cell, map } = this;
    const cx = Math.floor(x[i] / cell),
      cz = Math.floor(z[i] / cell);
    const r = this.hw + 3.4;
    for (let a = cx - 1; a <= cx + 1; a++)
      for (let b = cz - 1; b <= cz + 1; b++) {
        const list = map.get((a + 4096) * 16384 + b + 4096);
        if (!list) continue;
        for (const j of list) {
          if (y[j] >= y[i] - 1.05) continue;
          const delta = Math.abs(j - i);
          if ((this.closed ? Math.min(delta, this.n - delta) : delta) * this.ds < 2 * r) continue;
          if ((x[i] - x[j]) ** 2 + (z[i] - z[j]) ** 2 < r * r) return true;
        }
      }
    return false;
  }
  /** 在 (x,z) 附近找最近的路段；hint 为上次的索引（浮点）。yRef 用来区分立交上下层 */
  locate(px, pz, hint = -1, out = {}, yRef = null) {
    const { n, x, z } = this;
    let bi = -1,
      bd = 1e18;
    const segs = this.closed ? n : n - 1;
    const test = (i) => {
      const j = this.i(i + 1),
        dx = x[j] - x[i],
        dz = z[j] - z[i],
        l2 = dx * dx + dz * dz || 1;
      const t = clamp(((px - x[i]) * dx + (pz - z[i]) * dz) / l2, 0, 1);
      const ex = px - x[i] - t * dx,
        ez = pz - z[i] - t * dz;
      let d = ex * ex + ez * ez;
      if (yRef !== null) {
        const h = lerp(this.y[i], this.y[j], t) - yRef;
        d += h > 1.2 ? 900 : h < -8 ? 60 : 0;
      }
      if (d < bd) {
        bd = d;
        bi = i + t;
      }
    };
    if (hint >= 0) {
      const h = Math.floor(hint);
      for (let k = -10; k <= 14; k++) {
        const i = h + k;
        if (this.closed) test(mod(i, n));
        else if (i >= 0 && i < segs) test(i);
      }
    }
    if (hint < 0 || bd > 196) {
      const S = this.cell,
        cx = Math.floor(px / S),
        cz = Math.floor(pz / S);
      const b0 = bd;
      let any = false;
      for (let r = 0; r <= 4; r++) {
        for (let a = -r; a <= r; a++)
          for (let b = -r; b <= r; b++) {
            if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
            const l = this.map.get((cx + a + 4096) * 16384 + cz + b + 4096);
            if (l) {
              any = true;
              for (const i of l) {
                if (i < segs) test(i);
                if (i > 0 || this.closed) test(this.i(i - 1));
              }
            }
          }
        if (any && r >= 1 && Math.sqrt(bd) < r * S) break;
      }
      if (!any && b0 > 1e17) for (let i = 0; i < segs; i += 6) test(i);
    }
    return this.at(bi, px, pz, out);
  }
  /** 浮点索引处的插值信息 */
  at(fi, px, pz, o = {}) {
    const n = this.n;
    if (this.closed) fi = mod(fi, n);
    else fi = clamp(fi, 0, n - 1);
    const i = Math.floor(fi),
      t = fi - i,
      j = this.i(i + 1);
    const L = (a) => a[i] + (a[j] - a[i]) * t;
    o.fi = fi;
    o.i = i;
    o.s = fi * this.ds;
    o.x = L(this.x);
    o.z = L(this.z);
    o.y = L(this.y);
    o.altitude = this.altitude ? L(this.altitude) : o.y;
    let tx = L(this.tx),
      tz = L(this.tz);
    const l = hypot2(tx, tz) || 1;
    o.tx = tx / l;
    o.tz = tz / l;
    o.k = L(this.k);
    o.bank = L(this.bank);
    o.grade = L(this.grade);
    o.roadGrade = L(this.roadGrade);
    o.bridge = this.bridge[i];
    o.junction = !!this.junction[i];
    o.over = !!this.over[i];
    o.tunnel = !!this.tunnel?.[i];
    if (px !== undefined) {
      o.lat = (px - o.x) * -o.tz + (pz - o.z) * o.tx;
    }
    return o;
  }
  /** 路面高度（含超高与路拱） */
  deckY(o) {
    return o.y - o.lat * Math.tan(o.bank) - (o.junction ? 0 : 0.012 * Math.abs(o.lat));
  }
  pos(s, lat = 0, o = {}) {
    this.at(s / this.ds, undefined, undefined, o);
    o.lat = lat;
    o.px = o.x - o.tz * lat;
    o.pz = o.z + o.tx * lat;
    o.py = this.deckY(o);
    return o;
  }
  wrapS(s) {
    return this.closed ? mod(s, this.len) : clamp(s, 0, this.len);
  }

  // ---------- 赛车线 + 速度上限 ----------
  _racing() {
    const { n, x, z, tx, tz, line } = this;
    const st = 2,
      m = Math.floor(n / st);
    const px = new Float32Array(m),
      pz = new Float32Array(m),
      o = new Float32Array(m),
      lim = Math.max(0.4, this.hw - 1.15);
    const ix = (k) => (this.closed ? mod(k, m) : clamp(k, 0, m - 1));
    const X = (k) => x[k * st],
      Z = (k) => z[k * st],
      TX = (k) => tx[k * st],
      TZ = (k) => tz[k * st];
    const upd = (k) => {
      px[k] = X(k) - TZ(k) * o[k];
      pz[k] = Z(k) + TX(k) * o[k];
    };
    for (let k = 0; k < m; k++) upd(k);
    for (const [step, it] of [
      [8, 60],
      [4, 80],
      [2, 60],
      [1, 40],
    ])
      for (let q = 0; q < it; q++)
        for (let k = 0; k < m; k++) {
          const a = ix(k - step),
            b = ix(k + step);
          if (!this.closed && (k < step || k >= m - step)) continue;
          const ex = (px[a] + px[b]) / 2 - px[k],
            ez = (pz[a] + pz[b]) / 2 - pz[k];
          o[k] = clamp(o[k] + 0.55 * (ex * -TZ(k) + ez * TX(k)), -lim, lim);
          upd(k);
        }
    for (let i = 0; i < n; i++) {
      const a = Math.min(Math.floor(i / st), m - 1),
        b = ix(a + 1);
      line[i] = lerp(o[a], o[b], (i % st) / st);
    }
    this._gauss(line, line, 3);
    // 曲率 → 过弯速度 → 反向刹车约束
    const v = this.vmax,
      mu = this.surface.mu;
    const lk = (this.lk = new Float32Array(n));
    for (let i = 0; i < n; i++) {
      const a = this.i(i - 3),
        b = this.i(i + 3);
      const P = (q) => [x[q] - tz[q] * line[q], z[q] + tx[q] * line[q]];
      const A = P(a),
        B = P(i),
        C = P(b);
      const ux = B[0] - A[0],
        uz = B[1] - A[1],
        vx = C[0] - B[0],
        vz = C[1] - B[1];
      lk[i] = (2 * (ux * vz - uz * vx)) / (hypot2(ux, uz) * hypot2(vx, vz) * hypot2(C[0] - A[0], C[1] - A[1]) || 1);
    }
    this._gauss(lk, lk, 2);
    for (let i = 0; i < n; i++) v[i] = Math.min(48, Math.sqrt((mu * 0.86 * G9) / Math.max(Math.abs(lk[i]), 1e-4)));
    const R = this.closed ? 2 * n : n;
    for (let q = R - 2; q >= 0; q--) {
      const i = q % n,
        b = this.i(i + 1);
      const g = this.roadGrade[i],
        scale = Math.hypot(1, g);
      const dec = clamp(5.2 * mu + (g / scale) * G9, 1.5, 8);
      v[i] = Math.min(v[i], Math.sqrt(v[b] * v[b] + 2 * dec * this.ds * scale));
    }
    // 两类车都遵守弯道和制动距离约束，单车保留原有的直道上限。
    this.motorVmax = v.slice();
    for (let i = 0; i < n; i++) v[i] = Math.min(30, v[i]);
  }

  // ---------- 赛道元素：跳台、道具箱、起终点、观景点 ----------
  _features() {
    const rng = new RNG(this.def.seed * 131 + this.n),
      L = this.len;
    this.splits =
      this.drop > 100 || (this.def.drop != null && this.drop > 0)
        ? [1 / 3, 2 / 3].map((k) => lerp(this.startS, this.finishS, k))
        : [];
    this.ramps = [];
    this.boxes = [];
    this.fish = [];
    const curvy = (s, a, b) => {
      let m = 0;
      for (let d = a; d <= b; d += 4) m = Math.max(m, Math.abs(this.k[this.i(Math.round((s + d) / this.ds))]));
      return m;
    };
    const isBr = (s, a, b) => {
      for (let d = a; d <= b; d += 4) {
        const i = this.i(Math.round((s + d) / this.ds));
        if (this.over[i] || this.junction[i] || this.tunnel?.[i]) return true;
      }
      return false;
    };
    if (this.def.ramps)
      for (let s = 130 + rng.range(0, 60); s < L - 100; s += rng.range(170, 330)) {
        let best = null;
        for (let d = 0; d < 90; d += 8) {
          const q = s + d;
          if (q > L - 90) break;
          const c = curvy(q, -22, 46);
          if (c < 0.011 && !isBr(q, -10, 40) && Math.abs(this.roadGrade[this.i(Math.round(q / this.ds))]) < 0.06) {
            best = q;
            break;
          }
        }
        if (best !== null) {
          this.ramps.push({ s: best, lat: rng.pick([-1, 0, 1]) * Math.max(0, this.hw - 2.2), w: 2.6, len: 3.4, h: 0.78 });
          s = best;
        }
      }
    const cnt = Math.max(2, Math.round(L / 210));
    for (let k = 0; k < cnt; k++) {
      const s = ((k + 0.5) / cnt) * L;
      if (this.ramps.some((r) => Math.abs(r.s - s) < 14)) continue;
      const m = Math.max(3, Math.min(5, Math.floor((this.hw * 2) / 1.7)));
      for (let j = 0; j < m; j++)
        this.boxes.push({ s, lat: lerp(-this.hw + 1.0, this.hw - 1.0, j / (m - 1)), id: this.boxes.length });
    }
    // 小鱼：成串排列在赛车线附近，跳台后抛物线排列
    for (let s = 40; s < L - 30; s += rng.range(46, 90)) {
      const lat = clamp(this.line[this.i(Math.round(s / this.ds))] + rng.range(-1.4, 1.4), -this.hw + 0.8, this.hw - 0.8),
        c = rng.int(4, 6);
      for (let j = 0; j < c; j++) this.fish.push({ s: s + j * 2.6, lat, h: 0.75, id: this.fish.length });
    }
    for (const r of this.ramps)
      for (let j = 0; j < 5; j++)
        this.fish.push({
          s: r.s + r.len + 1.8 + j * 2.6,
          lat: r.lat,
          h: 2.0 + 0.9 * Math.sin((j / 4) * Math.PI),
          id: this.fish.length,
          air: 1,
        });
  }
}

/** 随机路线：在圆周上扰动半径并做松弛，保证不自撞得太厉害 */
export function randomTrack(seed, opts = {}) {
  const r = new RNG(seed),
    n = r.int(9, 14),
    size = opts.size || r.range(210, 420),
    pts = [],
    asp = r.range(0.62, 1.0),
    rot = r.range(0, 6.28),
    eight = r.chance(0.22),
    cx = opts.cx || 0,
    cz = opts.cz || 0;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r.range(-0.16, 0.16),
      R = size * r.range(0.52, 1.08);
    let x = Math.cos(a) * R,
      z = Math.sin(a) * R * asp;
    if (eight) {
      x = Math.sin(a) * size * r.range(0.85, 1.1);
      z = Math.sin(2 * a) * size * 0.55 * r.range(0.8, 1.15);
    }
    pts.push([cx + x * Math.cos(rot) - z * Math.sin(rot), cz + x * Math.sin(rot) + z * Math.cos(rot)]);
  }
  return pts.map((p) => [clamp(Math.round(p[0]), -790, 790), clamp(Math.round(p[1]), -790, 790)]);
}
