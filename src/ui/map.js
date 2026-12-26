// 地图：晕渲地形底图、路线绘制、缩略图与海拔剖面。编辑器、路线卡片、载入画面与小地图共用。
import { BIOMES } from '../world/biomes.js';
import { centerline } from '../world/track.js';
import { clamp, lerp, sat } from '../core/math.js';

export const MAP_HALF = 900;
// 每种地貌一套印刷地图色：低地 → 丘陵 → 高地 → 顶部；浅水 → 深水
const PAL = {
  coast: {
    s: [
      [0, 236, 224, 186],
      [4, 214, 217, 165],
      [18, 178, 199, 132],
      [45, 150, 172, 116],
      [90, 186, 170, 130],
      [200, 238, 232, 220],
    ],
    w: [142, 203, 205],
    d: [46, 112, 138],
  },
  alpine: {
    s: [
      [0, 206, 214, 188],
      [8, 164, 192, 142],
      [40, 126, 164, 118],
      [90, 146, 158, 134],
      [160, 188, 188, 182],
      [260, 246, 248, 250],
    ],
    w: [138, 200, 210],
    d: [40, 104, 138],
  },
  autumn: {
    s: [
      [0, 226, 214, 170],
      [6, 219, 190, 126],
      [25, 206, 156, 92],
      [60, 180, 126, 84],
      [120, 190, 170, 142],
      [220, 238, 230, 218],
    ],
    w: [134, 180, 188],
    d: [52, 96, 118],
  },
  desert: {
    s: [
      [-20, 236, 208, 164],
      [4, 232, 192, 142],
      [25, 219, 162, 110],
      [60, 200, 128, 86],
      [110, 184, 110, 78],
      [200, 236, 204, 170],
    ],
    w: [142, 190, 190],
    d: [60, 110, 124],
  },
  spring: {
    s: [
      [0, 224, 226, 188],
      [5, 192, 212, 158],
      [20, 164, 196, 136],
      [50, 146, 178, 128],
      [110, 172, 186, 158],
      [220, 232, 236, 226],
    ],
    w: [158, 204, 206],
    d: [70, 128, 148],
  },
  fjord: {
    s: [
      [0, 194, 208, 178],
      [50, 112, 153, 129],
      [135, 121, 135, 132],
      [210, 237, 244, 252],
    ],
    w: [108, 174, 195],
    d: [28, 83, 112],
  },
  meadow: {
    s: [
      [0, 170, 186, 109],
      [50, 215, 200, 113],
      [130, 224, 176, 97],
      [210, 239, 220, 182],
    ],
    w: [142, 190, 190],
    d: [60, 110, 124],
  },
  lagoon: {
    s: [
      [0, 252, 236, 193],
      [4, 182, 216, 145],
      [22, 91, 161, 113],
      [45, 103, 129, 90],
    ],
    w: [139, 227, 201],
    d: [13, 113, 153],
  },
};

const cache = new Map();
/** 渲染任意窗口的晕渲图：世界范围 [x0, x0+sx] × [z0, z0+sz]，w×h 像素 */
export function reliefWindow(biome, seed, x0, z0, sx, sz, w, h, lift) {
  const b = BIOMES[biome] || BIOMES.coast,
    P = PAL[biome] || PAL.coast,
    fn = b.make(seed),
    cx = sx / w,
    cz = sz / h;
  const Y = new Float32Array(w * h);
  let peak = 0;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = x0 + (i + 0.5) * cx,
        z = z0 + (j + 0.5) * cz;
      const y = fn(x, z) + (lift ? lift(x, z) : 0);
      Y[j * w + i] = y;
      peak = Math.max(peak, y);
    }
  // 高山地图拉开等高线间距，并保留水岸的位置。
  if (lift && peak > P.s.at(-1)[0]) {
    const scale = P.s.at(-1)[0] / peak;
    for (let i = 0; i < Y.length; i++) if (Y[i] > 0) Y[i] *= scale;
  }
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d'),
    im = g.createImageData(w, h),
    D = im.data;
  const H = (i, j) => Y[clamp(j, 0, h - 1) * w + clamp(i, 0, w - 1)];
  const ci = b.water ? 10 : 12;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const y = Y[j * w + i],
        q = (j * w + i) * 4;
      const gx = (H(i + 1, j) - H(i - 1, j)) / (2 * cx),
        gz = (H(i, j + 1) - H(i, j - 1)) / (2 * cz);
      let r, gg, bb;
      if (y < 0 && b.water) {
        const t = Math.sqrt(sat(-y / 16));
        r = lerp(P.w[0], P.d[0], t);
        gg = lerp(P.w[1], P.d[1], t);
        bb = lerp(P.w[2], P.d[2], t);
        const e = Math.max(H(i + 1, j), H(i - 1, j), H(i, j + 1), H(i, j - 1));
        if (e >= 0) {
          r *= 0.72;
          gg *= 0.8;
          bb *= 0.84;
        }
      } else {
        let k = 1;
        while (k < P.s.length - 1 && y > P.s[k][0]) k++;
        const A = P.s[k - 1],
          B = P.s[k],
          t = sat((y - A[0]) / (B[0] - A[0]));
        r = lerp(A[1], B[1], t);
        gg = lerp(A[2], B[2], t);
        bb = lerp(A[3], B[3], t);
        const nl = (0.62 * gx + 0.62 * gz + 0.72) / Math.sqrt(1 + gx * gx + gz * gz);
        const sh = 0.62 + 0.56 * clamp(nl, 0, 1.2);
        r *= sh;
        gg *= sh;
        bb *= lerp(1, sh, 0.92);
        const lv = Math.floor(y / ci),
          cross = lv !== Math.floor(H(i + 1, j) / ci) || lv !== Math.floor(H(i, j + 1) / ci);
        if (cross) {
          const m = lv % 5 === 4 ? 0.76 : 0.88;
          r *= m;
          gg *= m;
          bb *= m;
        }
      }
      D[q] = r;
      D[q + 1] = gg;
      D[q + 2] = bb;
      D[q + 3] = 255;
    }
  g.putImageData(im, 0, 0);
  return cv;
}
/** 整张底图（带缓存），返回 { canvas, size, half } */
export function relief(biome, seed, size = 512, half = MAP_HALF) {
  const key = `${biome}:${seed}:${size}:${half}`;
  let v = cache.get(key);
  if (v) cache.delete(key);
  else v = { canvas: reliefWindow(biome, seed, -half, -half, half * 2, half * 2, size, size), size, half };
  cache.set(key, v);
  if (cache.size > 10) cache.delete(cache.keys().next().value);
  return v;
}

/** 在 ctx 上描出路线；X/Y 为世界 → 屏幕变换 */
export function strokeRoute(ctx, P, closed, X, Y, o = {}) {
  if (P.length < 2) return;
  const w = o.width || 5;
  const path = () => {
    ctx.beginPath();
    P.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
    if (closed) ctx.closePath();
  };
  ctx.lineJoin = ctx.lineCap = 'round';
  if (o.casing !== null) {
    path();
    ctx.strokeStyle = o.casing || '#14242c';
    ctx.lineWidth = w + (o.edge ?? 3.2);
    ctx.stroke();
  }
  path();
  ctx.strokeStyle = o.color || '#ffb21a';
  ctx.lineWidth = w;
  ctx.stroke();
}
export function startMark(ctx, x, y, dx, dy, s = 6) {
  const l = Math.hypot(dx, dy) || 1;
  dx /= l;
  dy /= l;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dy, dx));
  const n = 6,
    c = s / 2;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 2; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#fff' : '#14242c';
      ctx.fillRect((j - 1) * c, (i - n / 2) * c, c, c);
    }
  ctx.restore();
}

/** 路线外接框 → 适配到 w×h 的变换 */
export function fit(P, w, h, pad = 18, minSpan = 240) {
  let x0 = 1e9,
    x1 = -1e9,
    z0 = 1e9,
    z1 = -1e9;
  for (const p of P) {
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
    z0 = Math.min(z0, p[1]);
    z1 = Math.max(z1, p[1]);
  }
  const s = Math.min((w - pad * 2) / Math.max(minSpan, x1 - x0), (h - pad * 2) / Math.max(minSpan, z1 - z0));
  const cx = (x0 + x1) / 2,
    cz = (z0 + z1) / 2;
  return {
    s,
    cx,
    cz,
    X: (x) => (x - cx) * s + w / 2,
    Y: (z) => (z - cz) * s + h / 2,
    ix: (x) => (x - w / 2) / s + cx,
    iy: (y) => (y - h / 2) / s + cz,
  };
}

const thumbs = new Map();
/** 路线缩略图（带晕渲底图），返回 canvas */
export function thumb(def, w = 320, h = 200, o = {}) {
  const key = JSON.stringify([def.biome, def.seed, def.pts, def.closed, def.drop, def.elev, w, h, o.line]);
  if (thumbs.has(key)) return thumbs.get(key);
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  const P = def.pts.length > 1 ? centerline(def.pts, def.closed, 6).pts : [];
  const f = P.length
    ? fit(P, w, h, o.pad ?? 22, 300)
    : fit(
        [
          [-600, -600],
          [600, 600],
        ],
        w,
        h,
        0,
      );
  const r = o.res || 0.5,
    R = reliefWindow(def.biome, def.seed, f.ix(0), f.iy(0), w / f.s, h / f.s, Math.round(w * r), Math.round(h * r), o.lift);
  g.imageSmoothingQuality = 'high';
  g.drawImage(R, 0, 0, w, h);
  if (P.length) {
    strokeRoute(g, P, def.closed, f.X, f.Y, { width: o.line || 4 });
    const a = P[0],
      b = P[1];
    startMark(g, f.X(a[0]), f.Y(a[1]), b[0] - a[0], b[1] - a[1], 7);
    if (!def.closed) {
      const e = P[P.length - 1];
      g.fillStyle = '#14242c';
      g.beginPath();
      g.arc(f.X(e[0]), f.Y(e[1]), 5, 0, 7);
      g.fill();
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(f.X(e[0]), f.Y(e[1]), 2.6, 0, 7);
      g.fill();
    }
  }
  thumbs.set(key, cv);
  if (thumbs.size > 60) thumbs.delete(thumbs.keys().next().value);
  return cv;
}

/** 海拔剖面：把 Track 的高度抽样成 n 个点（归一化到 0–1），并返回范围 */
export function profile(track, n = 160) {
  const a = new Float64Array(n),
    heights = track.altitude || track.y;
  let mn = Infinity,
    mx = -Infinity;
  for (let i = 0; i < n; i++) {
    const f = (i / (n - 1)) * (track.n - 1),
      k = Math.floor(f),
      t = f - k;
    const y = lerp(heights[k], heights[Math.min(k + 1, track.n - 1)], t);
    a[i] = y;
    mn = Math.min(mn, y);
    mx = Math.max(mx, y);
  }
  const span = Math.max(mx - mn, 14);
  return {
    a,
    mn,
    mx,
    span,
    at: (u) => {
      const f = clamp(u, 0, 1) * (n - 1),
        k = Math.floor(f);
      return lerp(a[k], a[Math.min(k + 1, n - 1)], f - k);
    },
    y: (v) => (v - mn) / span,
  };
}
/** 用坡度给剖面上色：绿缓、黄中、橙陡、红墙，下坡为蓝灰 */
export function gradeColor(g) {
  return g > 0.075 ? '#d8432b' : g > 0.05 ? '#e8792b' : g > 0.025 ? '#ffb21a' : g > -0.02 ? '#9db58a' : '#6fa3b0';
}
