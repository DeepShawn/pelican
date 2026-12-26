// 数学工具：插值、随机数、噪声。世界生成必须在所有客户端得到同样的结果，
// 所以随机数一律走带种子的 RNG，不使用 Math.random。

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => (x - a) / (b - a);
export const remap = (x, a, b, c, d) => c + (d - c) * sat((x - a) / (b - a));
export const smooth = (a, b, x) => {
  const t = sat((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const smoother = (a, b, x) => {
  const t = sat((x - a) / (b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
export const mod = (x, n) => ((x % n) + n) % n;
// 与帧率无关的指数逼近
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrapAngle = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
export const angleLerp = (a, b, t) => a + wrapAngle(b - a) * t;
export const dampAngle = (a, b, k, dt) => a + wrapAngle(b - a) * (1 - Math.exp(-k * dt));
export const hypot2 = (x, y) => Math.sqrt(x * x + y * y);
export const approach = (a, b, d) => (a < b ? Math.min(a + d, b) : Math.max(a - d, b));

export function strSeed(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export class RNG {
  constructor(seed = 1) {
    this.s = seed >>> 0 || 1;
  }
  next() {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) {
    return a + (b - a) * this.next();
  }
  int(a, b) {
    return Math.floor(this.range(a, b + 1));
  }
  sign() {
    return this.next() < 0.5 ? -1 : 1;
  }
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
  gauss() {
    return Math.sqrt(-2 * Math.log(this.next() + 1e-9)) * Math.cos(TAU * this.next());
  }
  chance(p) {
    return this.next() < p;
  }
  shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}

export const hash2 = (x, y, s = 0) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 2147483647 ^ 0x5bd1e995)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// 2D 梯度噪声（带种子的置换表），返回约 [-1, 1]
export class Noise {
  constructor(seed = 1) {
    const r = new RNG(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r.next() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    this.p = new Uint8Array(512);
    for (let i = 0; i < 512; i++) this.p[i] = p[i & 255];
    this.gx = new Float32Array(256);
    this.gy = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const a = (i / 256) * TAU;
      this.gx[i] = Math.cos(a);
      this.gy[i] = Math.sin(a);
    }
  }
  get(x, y) {
    const { p, gx, gy } = this;
    const xi = Math.floor(x),
      yi = Math.floor(y);
    const xf = x - xi,
      yf = y - yi;
    const X = xi & 255,
      Y = yi & 255;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const A = p[X] + Y,
      B = p[X + 1] + Y;
    const h00 = p[A],
      h10 = p[B],
      h01 = p[A + 1],
      h11 = p[B + 1];
    const a = gx[h00] * xf + gy[h00] * yf;
    const b = gx[h10] * (xf - 1) + gy[h10] * yf;
    const c = gx[h01] * xf + gy[h01] * (yf - 1);
    const d = gx[h11] * (xf - 1) + gy[h11] * (yf - 1);
    return 1.5 * (a + u * (b - a) + v * (c + u * (d - c) - a - u * (b - a)));
  }
  fbm(x, y, oct = 5, lac = 2.03, gain = 0.5) {
    let s = 0,
      a = 0.5,
      f = 1;
    for (let i = 0; i < oct; i++) {
      s += a * this.get(x * f + i * 17.3, y * f - i * 9.1);
      f *= lac;
      a *= gain;
    }
    return s;
  }
  // 山脊噪声，[0,1]
  ridged(x, y, oct = 5, lac = 2.07, gain = 0.5) {
    let s = 0,
      a = 0.5,
      f = 1,
      w = 1;
    for (let i = 0; i < oct; i++) {
      let n = 1 - Math.abs(this.get(x * f + i * 31.7, y * f + i * 11.9));
      n *= n;
      n *= w;
      w = sat(n * 2);
      s += n * a;
      f *= lac;
      a *= gain;
    }
    return s;
  }
}

// Catmull-Rom（向心参数化，避免手绘点疏密不均时产生打圈）
export function catmull(p0, p1, p2, p3, t, out, dim = 2) {
  const al = 0.5;
  let t0 = 0;
  const d = (a, b) => {
    let s = 0;
    for (let k = 0; k < dim; k++) s += (a[k] - b[k]) ** 2;
    return Math.max(Math.pow(s, al * 0.5), 1e-4);
  };
  const t1 = t0 + d(p0, p1),
    t2 = t1 + d(p1, p2),
    t3 = t2 + d(p2, p3);
  const u = t1 + (t2 - t1) * t;
  for (let k = 0; k < p1.length; k++) {
    const A1 = ((t1 - u) / (t1 - t0)) * p0[k] + ((u - t0) / (t1 - t0)) * p1[k];
    const A2 = ((t2 - u) / (t2 - t1)) * p1[k] + ((u - t1) / (t2 - t1)) * p2[k];
    const A3 = ((t3 - u) / (t3 - t2)) * p2[k] + ((u - t2) / (t3 - t2)) * p3[k];
    const B1 = ((t2 - u) / (t2 - t0)) * A1 + ((u - t0) / (t2 - t0)) * A2;
    const B2 = ((t3 - u) / (t3 - t1)) * A2 + ((u - t1) / (t3 - t1)) * A3;
    out[k] = ((t2 - u) / (t2 - t1)) * B1 + ((u - t1) / (t2 - t1)) * B2;
  }
  return out;
}

// 一维 PCHIP/单调三次插值，用于截面轮廓（不会过冲）
export function profile(keys) {
  const n = keys.length;
  const x = keys.map((k) => k[0]),
    y = keys.map((k) => k[1]);
  const d = [],
    m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const h0 = x[i] - x[i - 1],
        h1 = x[i + 1] - x[i];
      const w1 = 2 * h1 + h0,
        w2 = h1 + 2 * h0;
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return (t) => {
    if (t <= x[0]) return y[0];
    if (t >= x[n - 1]) return y[n - 1];
    let i = 0;
    while (t > x[i + 1]) i++;
    const h = x[i + 1] - x[i],
      s = (t - x[i]) / h,
      s2 = s * s,
      s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * y[i] + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * y[i + 1] + (s3 - s2) * h * m[i + 1];
  };
}

export const fmtMeters = (m) => `${Math.abs(m) >= 1e7 ? m.toExponential(3) : +m.toPrecision(9)} m`;
export const fmtGrade = (g) => {
  const percent = g * 100;
  return `${Math.abs(percent) >= 1e5 ? percent.toExponential(2) : +percent.toFixed(1)}%`;
};

/** 秒 → 1:23.4；d 为小数位数 */
export const fmtTime = (t, d = 2) => {
  if (!isFinite(t) || t === null) return '--:--';
  if (t >= 360000) return `${+(t / 3600).toPrecision(4)} 小时`;
  const k = 10 ** d,
    n = Math.floor(Math.max(0, t) * k + 1e-6),
    m = Math.floor(n / (60 * k)),
    s = (n - m * 60 * k) / k;
  return `${m}:${s.toFixed(d).padStart(d ? d + 3 : 2, '0')}`;
};
