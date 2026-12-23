// 树木与灌木：叶片贴图用 Canvas 现画（带保覆盖率的 mipmap），枝干和叶簇用规则生长生成。
import * as THREE from 'three';
import { RNG, lerp, clamp, sat, TAU } from '../core/math.js';

// ---------------------------------------------------------------- 叶片贴图
const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const vary = (r, c, v) => {
  const k = 1 + r.gauss() * v;
  return [
    clamp(c[0] * k + r.gauss() * 5, 0, 255),
    clamp(c[1] * k + r.gauss() * 5, 0, 255),
    clamp(c[2] * k + r.gauss() * 4, 0, 255),
  ];
};

function leafPath(x, type, L, W) {
  x.beginPath();
  if (type === 'maple') {
    const p = [
      [0, 0],
      [0.12, 0.1],
      [0.5, 0.02],
      [0.42, 0.2],
      [0.78, 0.36],
      [0.6, 0.44],
      [0.66, 0.6],
      [0.34, 0.52],
      [0.3, 0.74],
      [0.16, 0.7],
      [0, 1],
    ];
    p.forEach(([a, b], i) => (i ? x.lineTo(a * W, b * L) : x.moveTo(a * W, b * L)));
    for (let i = p.length - 2; i > 0; i--) x.lineTo(-p[i][0] * W, p[i][1] * L);
  } else if (type === 'oak') {
    x.moveTo(0, 0);
    const n = 4;
    for (const s of [1, -1]) {
      for (let i = 0; i < n; i++) {
        const a = s > 0 ? i / n : 1 - i / n,
          b = s > 0 ? (i + 1) / n : 1 - (i + 1) / n,
          m = (a + b) / 2,
          w = W * (0.55 + 0.6 * Math.sin(m * Math.PI * 0.9 + 0.3));
        x.quadraticCurveTo(s * w * 1.25, m * L, s * w * 0.55 * (b > 0.98 || b < 0.02 ? 0 : 1), b * L);
      }
    }
  } else if (type === 'narrow') {
    x.moveTo(0, 0);
    x.bezierCurveTo(W, L * 0.25, W * 0.7, L * 0.7, 0, L);
    x.bezierCurveTo(-W * 0.7, L * 0.7, -W, L * 0.25, 0, 0);
  } else {
    x.moveTo(0, 0);
    x.bezierCurveTo(W * 1.25, L * 0.18, W * 0.85, L * 0.72, 0, L);
    x.bezierCurveTo(-W * 0.85, L * 0.72, -W * 1.25, L * 0.18, 0, 0);
  }
  x.closePath();
}
function leaf(x, r, px, py, ang, L, W, type, col, shade = 1) {
  x.save();
  x.translate(px, py);
  x.rotate(ang);
  const c = vary(r, col, 0.1).map((v) => v * shade);
  leafPath(x, type, L, W);
  const g = x.createLinearGradient(-W, 0, W, 0);
  g.addColorStop(0, rgb(c[0] * 0.8, c[1] * 0.8, c[2] * 0.8));
  g.addColorStop(0.49, rgb(...c));
  g.addColorStop(0.51, rgb(c[0] * 1.12, c[1] * 1.12, c[2] * 1.05));
  g.addColorStop(1, rgb(...c));
  x.fillStyle = g;
  x.fill();
  x.strokeStyle = rgb(c[0] * 1.35, c[1] * 1.3, c[2] * 1.2, 0.55);
  x.lineWidth = Math.max(0.8, W * 0.07);
  x.beginPath();
  x.moveTo(0, 0);
  x.lineTo(0, L * 0.92);
  x.stroke();
  x.restore();
}
/** 阔叶簇：从中心发散的细枝 + 叶片 */
function cluster(x, r, S, o) {
  const tw = [];
  const n = o.twigs || 7;
  x.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r.range(-0.3, 0.3),
      len = S * r.range(0.27, 0.4);
    const pts = [];
    let px = S / 2,
      py = S / 2,
      an = a;
    const st = 9;
    for (let k = 0; k < st; k++) {
      pts.push([px, py, an]);
      px += (Math.cos(an) * len) / st;
      py += (Math.sin(an) * len) / st;
      an += r.range(-0.18, 0.18);
    }
    tw.push(pts);
    x.strokeStyle = o.wood || 'rgb(66,50,36)';
    x.lineWidth = S * 0.009;
    x.beginPath();
    pts.forEach((p, k) => (k ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
    x.stroke();
  }
  const L = S * o.leaf;
  for (let pass = 0; pass < 3; pass++) {
    const sh = [0.56, 0.8, 1.06][pass],
      cnt = Math.round(o.count * [0.35, 0.35, 0.3][pass]);
    for (let i = 0; i < cnt; i++) {
      const t = r.pick(tw),
        p = t[Math.min(t.length - 1, Math.floor(Math.pow(r.next(), 0.75) * t.length))];
      const ang = p[2] - Math.PI / 2 + r.range(-1.15, 1.15),
        s = r.range(0.72, 1.2);
      const ox = r.gauss() * S * 0.028,
        oy = r.gauss() * S * 0.028;
      leaf(x, r, p[0] + ox, p[1] + oy, ang, L * s, L * s * (o.aspect || 0.42), o.type, r.pick(o.cols), sh * r.range(0.88, 1.14));
    }
  }
}
const PAINT = {
  oak: (x, r, S) =>
    cluster(x, r, S, {
      leaf: 0.135,
      count: 210,
      type: 'oak',
      aspect: 0.4,
      cols: [
        [74, 96, 38],
        [88, 110, 44],
        [64, 88, 34],
        [102, 118, 50],
      ],
    }),
  generic: (x, r, S) =>
    cluster(x, r, S, {
      leaf: 0.115,
      count: 250,
      type: 'ovate',
      aspect: 0.44,
      cols: [
        [80, 104, 42],
        [92, 118, 48],
        [70, 94, 38],
      ],
    }),
  birch: (x, r, S) =>
    cluster(x, r, S, {
      leaf: 0.092,
      count: 230,
      type: 'ovate',
      aspect: 0.52,
      wood: 'rgb(90,74,60)',
      cols: [
        [104, 126, 48],
        [118, 138, 56],
        [92, 114, 42],
      ],
    }),
  birchA: (x, r, S) =>
    cluster(x, r, S, {
      leaf: 0.095,
      count: 220,
      type: 'ovate',
      aspect: 0.54,
      wood: 'rgb(90,74,60)',
      cols: [
        [212, 160, 42],
        [226, 178, 58],
        [196, 140, 36],
        [178, 150, 60],
      ],
    }),
  maple: (x, r, S) =>
    cluster(x, r, S, {
      leaf: 0.15,
      count: 165,
      type: 'maple',
      aspect: 0.74,
      cols: [
        [196, 74, 26],
        [214, 98, 30],
        [176, 48, 24],
        [220, 130, 40],
        [160, 40, 24],
      ],
    }),
  bushA: (x, r, S) =>
    cluster(x, r, S, {
      leaf: 0.11,
      count: 250,
      type: 'ovate',
      aspect: 0.46,
      cols: [
        [166, 88, 34],
        [188, 112, 40],
        [128, 96, 42],
        [150, 58, 30],
      ],
    }),
  sakura(x, r, S) {
    cluster(x, r, S, {
      leaf: 0.07,
      count: 16,
      type: 'ovate',
      aspect: 0.38,
      wood: 'rgb(72,48,44)',
      cols: [
        [134, 92, 60],
        [120, 110, 60],
      ],
    });
    const fl = (px, py, R, sh) => {
      const b = r.range(0, TAU),
        c = r
          .pick([
            [250, 214, 224],
            [246, 196, 212],
            [252, 226, 232],
            [242, 184, 204],
          ])
          .map((v) => v * sh);
      x.save();
      x.translate(px, py);
      x.scale(1, r.range(0.6, 1));
      x.rotate(b);
      for (let i = 0; i < 5; i++) {
        x.save();
        x.rotate((i / 5) * TAU);
        const g = x.createLinearGradient(0, 0, 0, R);
        g.addColorStop(0, rgb(c[0] * 0.86, c[1] * 0.58, c[2] * 0.7));
        g.addColorStop(0.5, rgb(...c));
        g.addColorStop(1, rgb(Math.min(255, c[0] * 1.02), Math.min(255, c[1] * 1.05), Math.min(255, c[2] * 1.04)));
        x.fillStyle = g;
        x.beginPath();
        x.moveTo(0, 0);
        x.bezierCurveTo(R * 0.52, R * 0.3, R * 0.46, R * 0.95, R * 0.08, R * 0.94);
        x.lineTo(0, R * 0.84);
        x.lineTo(-R * 0.08, R * 0.94);
        x.bezierCurveTo(-R * 0.46, R * 0.95, -R * 0.52, R * 0.3, 0, 0);
        x.fill();
        x.restore();
      }
      x.fillStyle = rgb(196 * sh, 92 * sh, 110 * sh);
      x.beginPath();
      x.arc(0, 0, R * 0.13, 0, TAU);
      x.fill();
      x.restore();
    };
    for (let k = 0; k < 330; k++) {
      const a = r.range(0, TAU),
        q = Math.sqrt(r.next()) * S * 0.41;
      const lump = 0.86 + 0.14 * Math.sin(a * 5 + 1.3) + 0.1 * Math.sin(a * 9);
      if (q > S * 0.41 * lump) continue;
      fl(S / 2 + Math.cos(a) * q, S / 2 + Math.sin(a) * q, S * r.range(0.026, 0.04), k < 110 ? 0.72 : k < 210 ? 0.88 : 1);
    }
  },
  // 沿 +u 方向伸展的针叶枝
  spruce(x, r, S) {
    const needle = (px, py, a, L, sh) => {
      const c = r
        .pick([
          [40, 66, 40],
          [48, 78, 44],
          [58, 88, 52],
          [36, 58, 40],
        ])
        .map((v) => v * sh * r.range(0.85, 1.2));
      x.strokeStyle = rgb(...c);
      x.lineWidth = S * r.range(0.0042, 0.0066);
      x.beginPath();
      x.moveTo(px, py);
      x.lineTo(px + Math.cos(a) * L, py + Math.sin(a) * L);
      x.stroke();
    };
    const twig = (x0, y0, a0, len, w, sh) => {
      let px = x0,
        py = y0,
        a = a0;
      const st = Math.max(6, Math.round(len / (S * 0.0085)));
      x.strokeStyle = rgb(84 * sh, 62 * sh, 44 * sh);
      for (let i = 0; i < st; i++) {
        const t = i / st,
          nx = px + (Math.cos(a) * len) / st,
          ny = py + (Math.sin(a) * len) / st;
        x.lineWidth = w * (1 - t * 0.7);
        x.beginPath();
        x.moveTo(px, py);
        x.lineTo(nx, ny);
        x.stroke();
        const nl = S * 0.034 * (1 - 0.35 * t);
        for (const s of [-1, 1])
          for (let q = 0; q < 2; q++) needle(px, py, a + s * r.range(0.45, 1.05), nl * r.range(0.8, 1.2), sh);
        if (r.chance(0.7)) needle(px, py, a + r.range(-0.3, 0.3), nl, sh * 1.15);
        px = nx;
        py = ny;
        a += r.range(-0.05, 0.05);
      }
      for (let q = 0; q < 6; q++) needle(px, py, a + r.range(-0.7, 0.7), S * 0.03, sh * 1.25);
    };
    for (const pass of [0, 1]) {
      const n = 12;
      for (let i = 0; i < n; i++) {
        const t = (i + 0.35 + pass * 0.4) / n,
          px = S * (0.02 + 0.9 * t),
          py = S / 2 + Math.sin(t * 3) * S * 0.012;
        const len = S * 0.47 * Math.pow(1 - t, 0.72) * Math.min(1, 0.45 + t * 3.2) * r.range(0.8, 1.05);
        for (const s of [-1, 1]) if (len > S * 0.03) twig(px, py, s * r.range(0.62, 0.86), len, S * 0.007, pass ? 1.08 : 0.66);
      }
    }
    twig(S * 0.01, S / 2, 0, S * 0.96, S * 0.014, 1.0);
  },
  // 松针簇
  pine(x, r, S) {
    const tuft = (cx, cy, dir, R, sh) => {
      for (let i = 0; i < 46; i++) {
        const a = dir + r.gauss() * 0.72,
          L = R * r.range(0.7, 1.1);
        const c = r
          .pick([
            [62, 92, 44],
            [74, 106, 50],
            [52, 82, 40],
            [88, 116, 56],
          ])
          .map((v) => v * sh * r.range(0.85, 1.15));
        x.strokeStyle = rgb(...c);
        x.lineWidth = S * r.range(0.0035, 0.0055);
        x.beginPath();
        x.moveTo(cx, cy);
        x.quadraticCurveTo(
          cx + Math.cos(a) * L * 0.55,
          cy + Math.sin(a) * L * 0.55,
          cx + Math.cos(a + 0.12) * L,
          cy + Math.sin(a + 0.12) * L,
        );
        x.stroke();
      }
    };
    x.lineCap = 'round';
    const ends = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + r.range(-0.25, 0.25),
        len = S * r.range(0.14, 0.3);
      x.strokeStyle = 'rgb(96,70,50)';
      x.lineWidth = S * 0.011;
      x.beginPath();
      x.moveTo(S / 2, S / 2);
      const ex = S / 2 + Math.cos(a) * len,
        ey = S / 2 + Math.sin(a) * len;
      x.lineTo(ex, ey);
      x.stroke();
      ends.push([ex, ey, a], [S / 2 + Math.cos(a) * len * 0.5, S / 2 + Math.sin(a) * len * 0.5, a + r.range(-0.8, 0.8)]);
    }
    for (const sh of [0.58, 0.82, 1.05])
      for (const e of r.shuffle(ends.slice()))
        tuft(e[0] + r.gauss() * S * 0.02, e[1] + r.gauss() * S * 0.02, e[2] + r.range(-0.5, 0.5), S * 0.175, sh);
  },
  cypress(x, r, S) {
    x.lineCap = 'round';
    for (const sh of [0.52, 0.76, 1.0])
      for (let i = 0; i < 46; i++) {
        const px0 = S * r.range(0.24, 0.76),
          py0 = S * r.range(0.52, 0.94);
        let px = px0,
          py = py0,
          a = -Math.PI / 2 + (px0 / S - 0.5) * 1.0 + r.range(-0.25, 0.25);
        const L = S * r.range(0.2, 0.42);
        for (let k = 0; k < 15; k++) {
          const c = r
            .pick([
              [44, 68, 34],
              [54, 80, 38],
              [38, 60, 32],
            ])
            .map((v) => v * sh * r.range(0.85, 1.2));
          x.strokeStyle = rgb(...c);
          x.lineWidth = S * 0.0115 * (1 - k / 22);
          const nx = px + (Math.cos(a) * L) / 15,
            ny = py + (Math.sin(a) * L) / 15;
          x.beginPath();
          x.moveTo(px, py);
          x.lineTo(nx, ny);
          x.stroke();
          for (const s of [-1, 1]) {
            const l2 = S * r.range(0.014, 0.034),
              b = a + s * r.range(0.4, 0.8);
            x.lineWidth = S * 0.008;
            x.beginPath();
            x.moveTo(px, py);
            x.lineTo(px + Math.cos(b) * l2, py + Math.sin(b) * l2);
            x.stroke();
          }
          px = nx;
          py = ny;
          a += r.range(-0.09, 0.09);
        }
      }
  },
  // 椰子叶：主脉沿 +u，两侧长小叶
  palm(x, r, S) {
    x.lineCap = 'round';
    const n = 62;
    for (const pass of [0, 1])
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n,
          px = S * (0.03 + 0.92 * t);
        for (const s of [-1, 1]) {
          const L = S * 0.46 * Math.pow(Math.sin(Math.PI * (0.1 + 0.86 * t)), 0.62) * r.range(0.86, 1.04),
            a = s * lerp(1.25, 0.42, t) + r.range(-0.05, 0.05);
          const c = r
            .pick([
              [84, 108, 40],
              [98, 122, 46],
              [72, 96, 36],
              [112, 128, 54],
            ])
            .map((v) => v * (pass ? 1.05 : 0.68) * r.range(0.88, 1.1));
          x.fillStyle = rgb(...c);
          const w = S * 0.0085,
            ex = px + Math.cos(a) * L,
            ey = S / 2 + Math.sin(a) * L,
            mx = px + Math.cos(a) * L * 0.4,
            my = S / 2 + Math.sin(a) * L * 0.4,
            qx = -Math.sin(a) * w,
            qy = Math.cos(a) * w;
          x.beginPath();
          x.moveTo(px, S / 2);
          x.quadraticCurveTo(mx + qx, my + qy, ex, ey);
          x.quadraticCurveTo(mx - qx, my - qy, px, S / 2);
          x.fill();
        }
      }
    x.strokeStyle = 'rgb(150,140,78)';
    x.lineWidth = S * 0.013;
    x.beginPath();
    x.moveTo(0, S / 2);
    x.lineTo(S * 0.95, S / 2);
    x.stroke();
  },
  // 垂柳：沿 +v（向下）垂落的枝条
  willow(x, r, S) {
    x.lineCap = 'round';
    for (const sh of [0.62, 0.84, 1.06])
      for (let i = 0; i < 7; i++) {
        let px = S * (0.12 + (0.76 * (i + r.next())) / 7),
          py = 0;
        const L = S * r.range(0.72, 0.99),
          st = 46;
        const ph = r.range(0, 6);
        for (let k = 0; k < st; k++) {
          const nx = px + Math.sin(k * 0.12 + ph) * S * 0.0022,
            ny = py + L / st;
          x.strokeStyle = rgb(112 * sh, 116 * sh, 54 * sh);
          x.lineWidth = S * 0.0045;
          x.beginPath();
          x.moveTo(px, py);
          x.lineTo(nx, ny);
          x.stroke();
          if (py > S * 0.03)
            for (const s of [-1, 1])
              if (r.chance(0.8))
                leaf(
                  x,
                  r,
                  px,
                  py,
                  s * r.range(-0.62, -0.3),
                  S * r.range(0.052, 0.082),
                  S * 0.0085,
                  'narrow',
                  r.pick([
                    [122, 142, 56],
                    [136, 156, 64],
                    [106, 128, 48],
                  ]),
                  sh,
                );
          px = nx;
          py = ny;
        }
      }
  },
  // 约书亚树的尖叶簇
  spike(x, r, S) {
    for (const sh of [0.5, 0.75, 1.0])
      for (let i = 0; i < 90; i++) {
        const a = r.range(0, TAU),
          L = S * r.range(0.3, 0.48),
          c = r
            .pick([
              [104, 116, 72],
              [120, 128, 82],
              [88, 102, 62],
              [140, 132, 86],
            ])
            .map((v) => v * sh * r.range(0.86, 1.14));
        const w = S * 0.0085;
        x.fillStyle = rgb(...c);
        x.beginPath();
        x.moveTo(S / 2 - Math.sin(a) * w, S / 2 + Math.cos(a) * w);
        x.lineTo(S / 2 + Math.cos(a) * L, S / 2 + Math.sin(a) * L);
        x.lineTo(S / 2 + Math.sin(a) * w, S / 2 - Math.cos(a) * w);
        x.fill();
      }
  },
  scrub(x, r, S) {
    x.lineCap = 'round';
    for (const sh of [0.62, 0.85, 1.06])
      for (let i = 0; i < 26; i++) {
        let px = S / 2 + r.gauss() * S * 0.03,
          py = S * 0.93,
          a = -Math.PI / 2 + r.range(-0.95, 0.95);
        const L = S * r.range(0.4, 0.86);
        for (let k = 0; k < 16; k++) {
          const nx = px + (Math.cos(a) * L) / 16,
            ny = py + (Math.sin(a) * L) / 16;
          x.strokeStyle = rgb(116 * sh, 98 * sh, 72 * sh);
          x.lineWidth = S * 0.006 * (1 - k / 20);
          x.beginPath();
          x.moveTo(px, py);
          x.lineTo(nx, ny);
          x.stroke();
          if (k > 4)
            for (const s of [-1, 1])
              if (r.chance(0.8))
                leaf(
                  x,
                  r,
                  px,
                  py,
                  a - Math.PI / 2 + s * r.range(0.4, 1.0),
                  S * r.range(0.024, 0.042),
                  S * 0.0095,
                  'ovate',
                  r.pick([
                    [126, 130, 88],
                    [140, 140, 96],
                    [110, 118, 76],
                  ]),
                  sh,
                );
          px = nx;
          py = ny;
          a += r.range(-0.13, 0.13);
        }
      }
  },
};

/** 把最多 4 种叶片画进一张图集，并生成保持覆盖率的 mipmap */
export function leafAtlas(names, size, aniso) {
  const S = size / 2,
    c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d', { willReadFrequently: true });
  names.forEach((n, i) => {
    x.save();
    x.beginPath();
    x.rect((i % 2) * S + 1, (i >> 1) * S + 1, S - 2, S - 2);
    x.clip();
    x.translate((i % 2) * S, (i >> 1) * S);
    PAINT[n](x, new RNG(i * 91 + 17), S);
    x.restore();
  });
  let d = x.getImageData(0, 0, size, size).data,
    w = size;
  const mips = [];
  const TH = 0.42;
  const cov = names.map(() => 0);
  const mean = names.map(() => [0, 0, 0, 0]);
  const cellOf = (i, j, w) => (i >= w / 2 ? 1 : 0) + (j >= w / 2 ? 2 : 0);
  for (let j = 0; j < w; j++)
    for (let i = 0; i < w; i++) {
      const k = (j * w + i) * 4,
        q = cellOf(i, j, w);
      if (q >= names.length) continue;
      const a = d[k + 3];
      if (a > TH * 255) cov[q]++;
      const m = mean[q];
      m[0] += d[k] * a;
      m[1] += d[k + 1] * a;
      m[2] += d[k + 2] * a;
      m[3] += a;
    }
  for (let q = 0; q < names.length; q++) {
    cov[q] /= S * S;
    for (let k = 0; k < 3; k++) mean[q][k] /= mean[q][3] || 1;
  }
  let lv = new Float32Array(w * w * 4);
  for (let k = 0; k < w * w; k++) {
    const a = d[k * 4 + 3] / 255;
    const q = Math.min(names.length - 1, cellOf(k % w, (k / w) | 0, w));
    for (let e = 0; e < 3; e++) lv[k * 4 + e] = (a > 0.02 ? d[k * 4 + e] : mean[q][e]) * a;
    lv[k * 4 + 3] = a;
  }
  while (true) {
    const o = new Uint8Array(w * w * 4),
      scale = names.map(() => 1);
    if (w < size && w >= 4)
      for (let q = 0; q < names.length; q++) {
        let lo = 0.6,
          hi = 6;
        for (let it = 0; it < 9; it++) {
          const m = (lo + hi) / 2;
          let n = 0;
          const h = w / 2,
            ox = (q % 2) * h,
            oy = (q >> 1) * h;
          for (let j = 0; j < h; j++) for (let i = 0; i < h; i++) if (lv[((oy + j) * w + ox + i) * 4 + 3] * m > TH) n++;
          if (n / (h * h) < cov[q]) lo = m;
          else hi = m;
        }
        scale[q] = (lo + hi) / 2;
      }
    for (let k = 0; k < w * w; k++) {
      const q = Math.min(names.length - 1, cellOf(k % w, (k / w) | 0, w)),
        a = lv[k * 4 + 3];
      for (let e = 0; e < 3; e++) o[k * 4 + e] = a > 0.004 ? Math.min(255, lv[k * 4 + e] / a) : mean[q][e];
      o[k * 4 + 3] = Math.min(255, a * scale[q] * 255);
    }
    mips.push({ data: o, width: w, height: w });
    if (w === 1) break;
    const h = w >> 1,
      nx = new Float32Array(h * h * 4);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < h; i++)
        for (let e = 0; e < 4; e++)
          nx[(j * h + i) * 4 + e] =
            (lv[(2 * j * w + 2 * i) * 4 + e] +
              lv[(2 * j * w + 2 * i + 1) * 4 + e] +
              lv[((2 * j + 1) * w + 2 * i) * 4 + e] +
              lv[((2 * j + 1) * w + 2 * i + 1) * 4 + e]) /
            4;
    lv = nx;
    w = h;
  }
  const t = new THREE.DataTexture(mips[0].data, size, size);
  t.mipmaps = mips;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = aniso;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  t.userData = { mean };
  return t;
}

// ---------------------------------------------------------------- 树形
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
class TB {
  constructor(seed) {
    this.r = new RNG(seed);
    this.b = this._buf();
    this.l = this._buf();
  }
  _buf() {
    return { P: [], N: [], U: [], C: [], W: [], I: [] };
  }
  /** 沿路径的锥形管；sw 为风摆权重函数 */
  tube(pts, rad, sides, col, sw, uv = 1, ribs = 0) {
    const B = this.b,
      base = B.P.length / 3,
      n = pts.length;
    let T = V(0, 1, 0),
      S = V(1, 0, 0),
      len = 0;
    const tmp = V(0, 0, 0);
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)],
        c = pts[Math.min(n - 1, i + 1)];
      T = c.clone().sub(a).normalize();
      if (i === 0) {
        S = Math.abs(T.y) > 0.9 ? V(1, 0, 0) : UP.clone().cross(T);
      }
      S.addScaledVector(T, -S.dot(T)).normalize();
      const Q = T.clone().cross(S);
      if (i) len += pts[i].distanceTo(pts[i - 1]);
      const w = sw(pts[i]);
      for (let j = 0; j <= sides; j++) {
        const an = (j / sides) * TAU,
          rr = rad[i] * (ribs ? 1 + ribs * (j % 2 ? -1 : 1) : 1);
        tmp.copy(S).multiplyScalar(Math.cos(an)).addScaledVector(Q, Math.sin(an));
        B.P.push(pts[i].x + tmp.x * rr, pts[i].y + tmp.y * rr, pts[i].z + tmp.z * rr);
        B.N.push(tmp.x, tmp.y, tmp.z);
        B.U.push((j / sides) * Math.max(1, Math.round((rad[0] * TAU) / 0.9)) * uv, (len / 1.3) * uv);
        const k = ribs ? (j % 2 ? 0.55 : 1.05) : 1;
        B.C.push(col[0] > 1 ? 0.78 : col[0] * k, col[0] > 1 ? 0.76 : col[1] * k, col[0] > 1 ? 0.71 : col[2] * k);
        B.W.push(w, col[0] > 1 ? 1 : 0, 0);
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < sides; j++) {
        const a = base + i * (sides + 1) + j,
          c = a + sides + 1;
        B.I.push(a, c, a + 1, a + 1, c, c + 1);
      }
  }
  /** 叶片卡：中心 c，横轴 X（半宽向量），纵轴 Y（半高向量） */
  card(c, X, Y, cell, N, ao, sw, fl, uv = null) {
    const L = this.l,
      b = L.P.length / 3,
      ph = this.r.next();
    const u0 = (cell % 2) * 0.5,
      v0 = (cell >> 1) * 0.5,
      e = 0.004;
    const f = uv || [0, 1, 0, 1];
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].forEach(([a, d]) => {
      L.P.push(c.x + X.x * a + Y.x * d, c.y + X.y * a + Y.y * d, c.z + X.z * a + Y.z * d);
      const nn = typeof N === 'function' ? N(L.P.slice(-3)) : N;
      L.N.push(nn.x, nn.y, nn.z);
      L.U.push(u0 + e + (0.5 - 2 * e) * lerp(f[0], f[1], (a + 1) / 2), v0 + e + (0.5 - 2 * e) * lerp(f[3], f[2], (d + 1) / 2));
      const k = ao;
      L.C.push(k, k, k);
      L.W.push(sw, fl, ph);
    });
    L.I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  /** 弯曲的条带（针叶枝 / 棕榈叶），u 沿长度方向 */
  strip(pts, wid, side, cell, nrm, ao, sw0, sw1, fold = 0) {
    const L = this.l,
      ph = this.r.next(),
      u0 = (cell % 2) * 0.5,
      v0 = (cell >> 1) * 0.5,
      e = 0.004,
      n = pts.length;
    const rows = fold ? 3 : 2,
      b = L.P.length / 3;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1),
        S = typeof side === 'function' ? side(t) : side;
      for (let j = 0; j < rows; j++) {
        const s = fold ? j - 1 : j * 2 - 1;
        const dy = fold ? -Math.abs(s) * wid * fold : 0;
        L.P.push(pts[i].x + S.x * s * wid, pts[i].y + S.y * s * wid + dy, pts[i].z + S.z * s * wid);
        const N = nrm(t, s);
        L.N.push(N.x, N.y, N.z);
        L.U.push(u0 + e + (0.5 - 2 * e) * t, v0 + e + (0.5 - 2 * e) * (s * 0.5 + 0.5));
        const k = ao(t);
        L.C.push(k, k, k);
        L.W.push(lerp(sw0, sw1, t), 0.25 + 0.75 * t, ph);
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < rows - 1; j++) {
        const a = b + i * rows + j,
          c = a + rows;
        L.I.push(a, c, a + 1, a + 1, c, c + 1);
      }
  }
  build() {
    const { b, l } = this,
      nb = b.P.length / 3,
      g = new THREE.BufferGeometry();
    const A = (k, s) =>
      g.setAttribute(
        { P: 'position', N: 'normal', U: 'uv', C: 'color', W: 'aW' }[k],
        new THREE.Float32BufferAttribute(b[k].concat(l[k]), s),
      );
    A('P', 3);
    A('N', 3);
    A('U', 2);
    A('C', 3);
    A('W', 3);
    g.setIndex(b.I.concat(l.I.map((i) => i + nb)));
    if (b.I.length) g.addGroup(0, b.I.length, 0);
    if (l.I.length) g.addGroup(b.I.length, l.I.length, 1);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
const fib = (i, n) => {
  const y = 1 - (2 * (i + 0.5)) / n,
    r = Math.sqrt(1 - y * y),
    a = i * 2.399963;
  return V(Math.cos(a) * r, y, Math.sin(a) * r);
};
const curve = (a, c, b, n) => {
  const o = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      u = 1 - t;
    o.push(
      V(
        u * u * a.x + 2 * u * t * c.x + t * t * b.x,
        u * u * a.y + 2 * u * t * c.y + t * t * b.y,
        u * u * a.z + 2 * u * t * c.z + t * t * b.z,
      ),
    );
  }
  return o;
};

function broadleaf(o, lod) {
  const T = new TB(o.seed || 1),
    r = T.r,
    H = o.H,
    sw = (p) => 0.9 * Math.pow(sat(p.y / H), 1.7);
  const cc = V(r.range(-0.2, 0.2), o.cy, r.range(-0.2, 0.2));
  const R = V(o.rx, o.ry, o.rx * 0.95);
  const bend = V(r.range(-1, 1) * (o.lean || 0.35), 0, r.range(-1, 1) * (o.lean || 0.35));
  const top = V(cc.x, o.cy + o.ry * 0.25, cc.z);
  const trunk = curve(V(0, -0.5, 0), V(bend.x, o.cy * 0.5, bend.z), top, lod ? 3 : 7);
  const tr = o.tr;
  T.tube(
    trunk,
    trunk.map((p, i) => {
      const t = i / (trunk.length - 1);
      return tr * lerp(1, 0.32, t) * (t < 0.12 ? 1.35 - 2.9 * t : 1);
    }),
    lod ? 5 : 9,
    o.bark,
    sw,
  );
  const puffs = [],
    n = o.puffs;
  for (let i = 0; i < n; i++) {
    const d = fib(i + r.range(-0.2, 0.2), n);
    d.y = Math.max(d.y, o.minY ?? -0.45);
    d.normalize();
    const k = r.range(0.52, 0.7),
      pr = o.pr * r.range(0.84, 1.2);
    puffs.push({ c: V(cc.x + d.x * R.x * k, cc.y + d.y * R.y * k, cc.z + d.z * R.z * k), r: pr, d });
  }
  puffs.push({ c: V(cc.x, cc.y + R.y * 0.42, cc.z), r: o.pr * 1.1, d: UP });
  for (const p of puffs) {
    const t = clamp(0.42 + (0.5 * (p.c.y - cc.y)) / R.y + r.range(-0.08, 0.08), 0.3, 0.92),
      k = t * (trunk.length - 1),
      i = Math.floor(k),
      a = trunk[i].clone().lerp(trunk[Math.min(i + 1, trunk.length - 1)], k - i);
    const m = a.clone().lerp(p.c, 0.5);
    m.y += (p.c.y - a.y) * 0.1 - 0.25 * a.distanceTo(p.c) * (o.arch ?? 0.4);
    m.x += r.gauss() * 0.15;
    const pts = curve(a, m, p.c, lod ? 2 : 4),
      r0 = tr * lerp(0.52, 0.3, t);
    if (!lod || r.chance(0.6))
      T.tube(
        pts,
        pts.map((_, q) => r0 * lerp(1, 0.22, q / (pts.length - 1))),
        lod ? 3 : 5,
        o.bark,
        sw,
      );
    if (!lod)
      for (let s = 0; s < 2; s++) {
        const a2 = pts[2 + (s % 2)],
          e = p.c.clone().addScaledVector(fib(r.int(0, 40), 41), p.r * 0.75);
        T.tube(
          curve(
            a2,
            a2
              .clone()
              .lerp(e, 0.5)
              .add(V(0, 0.15, 0)),
            e,
            2,
          ),
          [r0 * 0.45, r0 * 0.3, r0 * 0.12],
          4,
          o.bark,
          sw,
        );
      }
  }
  const per = Math.round((lod ? o.cards * 0.21 : o.cards) / puffs.length),
    sz = o.size * (lod ? 1.95 : 1);
  const X = V(0, 0, 0),
    Y = V(0, 0, 0);
  for (const p of puffs)
    for (let i = 0; i < per; i++) {
      const d = fib(i + r.range(-0.35, 0.35), per)
        .addScaledVector(V(r.gauss(), r.gauss(), r.gauss()), 0.16)
        .normalize();
      const c = p.c.clone().addScaledVector(d, p.r * r.range(lod ? 0.55 : 0.5, 0.98));
      let deep = 0;
      for (const q of puffs) if (q !== p) deep = Math.max(deep, 1 - c.distanceTo(q.c) / q.r);
      if (deep > 0.55) continue;
      const f = d
        .clone()
        .addScaledVector(V(r.gauss(), r.gauss() + 0.25, r.gauss()), 0.5)
        .normalize();
      X.crossVectors(Math.abs(f.y) > 0.95 ? V(1, 0, 0) : UP, f).normalize();
      Y.crossVectors(f, X);
      const a = r.range(0, TAU),
        s = sz * r.range(0.78, 1.2) * 0.5;
      const xx = X.clone()
          .multiplyScalar(Math.cos(a) * s)
          .addScaledVector(Y, Math.sin(a) * s),
        yy = X.clone()
          .multiplyScalar(-Math.sin(a) * s)
          .addScaledVector(Y, Math.cos(a) * s);
      const g = V((c.x - cc.x) / R.x, (c.y - cc.y) / R.y, (c.z - cc.z) / R.z),
        gl = g.length();
      const nn = g
        .clone()
        .multiplyScalar(0.7 / Math.max(gl, 0.2))
        .addScaledVector(d, 0.55)
        .addScaledVector(UP, 0.28)
        .normalize();
      const ao = clamp(lerp(0.36, 1.05, sat((gl - 0.25) / 0.72)) * (0.8 + 0.22 * d.y) * (1 - deep * 0.5), 0.2, 1.12);
      T.card(c, xx, yy, o.cell, nn, ao, sw(c), 1);
    }
  return T.build();
}
function conifer(o, lod) {
  const T = new TB(o.seed || 2),
    r = T.r,
    H = o.H,
    sw = (p) => 0.75 * Math.pow(sat(p.y / H), 1.8);
  const tk = curve(V(0, -0.5, 0), V(r.range(-0.1, 0.1), H * 0.5, 0), V(0, H * 0.985, 0), lod ? 2 : 6);
  T.tube(
    tk,
    tk.map((_, i) => o.tr * lerp(1.1, 0.05, i / (tk.length - 1))),
    lod ? 4 : 8,
    o.bark,
    sw,
  );
  const wh = lod ? 15 : 30,
    y0 = H * (o.y0 || 0.1);
  for (let i = 0; i < wh; i++) {
    const t = Math.pow(i / (wh - 1), 0.92),
      y = lerp(y0, H * 0.975, t),
      L = lerp(o.w, 0.28, Math.pow(t, 0.82)) * (t < 0.08 ? 0.82 : 1),
      n = lod ? 5 : Math.round(lerp(7, 4, t)),
      ph = r.range(0, TAU);
    for (let k = 0; k < n; k++) {
      const a = ph + (k / n) * TAU + r.range(-0.25, 0.25),
        l = L * r.range(0.82, 1.12) * (lod ? 1.08 : 1),
        dx = Math.cos(a),
        dz = Math.sin(a),
        rise = lerp(-0.3, 0.55, t) + r.range(-0.07, 0.07),
        dr = lerp(0.3, 0.04, t);
      const yy = y + (r.range(-0.12, 0.12) * H) / wh;
      const p0 = V(0, yy, 0),
        p1 = V(dx * l * 0.5, yy + l * (rise * 0.5 - dr * 0.16), dz * l * 0.5),
        p2 = V(dx * l, yy + l * (rise - dr * 0.6), dz * l);
      const side = V(-dz, 0, dx);
      const w = l * (lod ? 0.62 : 0.43) * lerp(1, 1.15, t);
      const out = V(dx, 0, dz);
      const ao = (q) => lerp(0.42, 1.0, Math.pow(q, 0.7)) * lerp(0.8, 1.08, t);
      const sws = sw(p0);
      const nr = (q, s) =>
        out
          .clone()
          .multiplyScalar(0.62)
          .addScaledVector(side, s * 0.25)
          .addScaledVector(UP, 0.75)
          .normalize();
      const pts = lod ? [p0, p2] : [p0, p1, p2];
      if (lod) {
        for (const m of [1, -1])
          T.strip(
            pts,
            w * 0.8,
            side
              .clone()
              .multiplyScalar(0.62 * m)
              .addScaledVector(UP, 0.78),
            o.cell,
            (q, s) =>
              out
                .clone()
                .multiplyScalar(0.75)
                .addScaledVector(UP, 0.5 + 0.2 * s)
                .normalize(),
            ao,
            sws,
            sws + 0.1 * l,
          );
      } else T.strip(pts, w, side, o.cell, nr, ao, sws, sws + 0.1 * l);
      if (!lod) {
        const sd = side.clone().multiplyScalar(0.35).addScaledVector(UP, 0.94);
        T.strip(
          [p0, p1, p2],
          w * 0.55,
          sd,
          o.cell,
          (q, s) =>
            out
              .clone()
              .multiplyScalar(0.8)
              .addScaledVector(UP, 0.35 + 0.3 * s)
              .normalize(),
          (q) => ao(q) * 0.86,
          sws,
          sws + 0.1 * l,
        );
      }
    }
  }
  // 顶端
  for (const a of [0, 1.05, 2.1])
    T.strip(
      [V(0, H * 0.9, 0), V(0, H * 1.02, 0)],
      (0.42 * o.w) / 3,
      V(Math.cos(a), 0, Math.sin(a)),
      o.cell,
      () => V(Math.cos(a + 1.57) * 0.3, 0.95, Math.sin(a + 1.57) * 0.3).normalize(),
      () => 1.05,
      sw(V(0, H * 0.9, 0)),
      sw(V(0, H, 0)),
    );
  return T.build();
}
function cypress(o, lod) {
  const T = new TB(o.seed || 3),
    r = T.r,
    H = o.H,
    sw = (p) => 0.9 * Math.pow(sat(p.y / H), 1.6);
  T.tube([V(0, -0.4, 0), V(0, H * 0.4, 0), V(0, H * 0.8, 0)], [o.tr, o.tr * 0.7, o.tr * 0.2], lod ? 4 : 7, o.bark, sw);
  const N = lod ? 60 : 330;
  const rad = (t) => o.w * Math.pow(Math.sin(Math.PI * clamp(0.07 + 0.93 * Math.pow(t, 0.72), 0, 1)), 0.72) * (1 - t * 0.35);
  for (let i = 0; i < N; i++) {
    const t = (i + r.next()) / N,
      y = lerp(0.35, H, t),
      a = i * 2.39996 + r.range(-0.4, 0.4),
      rr = rad(t) * r.range(0.62, 1.0);
    const c = V(Math.cos(a) * rr, y, Math.sin(a) * rr),
      out = V(Math.cos(a), 0, Math.sin(a));
    const s = (lod ? 1.05 : 0.6) * lerp(1.1, 0.72, t) * r.range(0.85, 1.2);
    const tw = r.range(-0.6, 0.6);
    const X = V(-Math.sin(a + tw), 0, Math.cos(a + tw)).multiplyScalar(s * 0.62),
      Y = V(out.x * -0.1, 1, out.z * -0.1).multiplyScalar(s);
    const nn = out.clone().multiplyScalar(0.85).addScaledVector(UP, 0.32).normalize();
    T.card(c, X, Y, o.cell, nn, lerp(0.5, 1.05, rr / Math.max(rad(t), 0.01)) * lerp(0.82, 1.05, t), sw(c), 0.4);
  }
  return T.build();
}
function palm(o, lod) {
  const T = new TB(o.seed || 4),
    r = T.r,
    H = o.H,
    sw = (p) => 1.1 * Math.pow(sat(p.y / H), 2);
  const lean = o.lean ?? 1.6,
    a0 = r.range(0, TAU),
    top = V(Math.cos(a0) * lean, H, Math.sin(a0) * lean);
  const tk = curve(V(0, -0.4, 0), V(Math.cos(a0) * lean * 0.15, H * 0.55, Math.sin(a0) * lean * 0.15), top, lod ? 4 : 14);
  T.tube(
    tk,
    tk.map((_, i) => {
      const t = i / (tk.length - 1);
      return o.tr * (t < 0.08 ? 1.45 - 5 * t : lerp(1.02, 0.72, t)) * (lod ? 1 : 1 + 0.05 * (i % 2));
    }),
    lod ? 5 : 9,
    o.bark,
    sw,
    1.6,
  );
  const n = lod ? 11 : 24,
    sg = lod ? 3 : 6;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996,
      e = lerp(1.15, -0.55, Math.pow((i + 0.5) / n, 0.9)),
      L = o.w * r.range(0.86, 1.1);
    const dx = Math.cos(a),
      dz = Math.sin(a),
      pts = [];
    let p = top.clone(),
      an = e;
    for (let k = 0; k <= sg; k++) {
      pts.push(p.clone());
      const st = L / sg;
      p = p.clone().add(V(dx * Math.cos(an) * st, Math.sin(an) * st, dz * Math.cos(an) * st));
      an -= (1.75 / sg) * (0.7 + (0.5 * k) / sg);
    }
    const side = V(-dz, 0, dx),
      s0 = sw(top);
    T.strip(
      pts,
      L * 0.21,
      side,
      o.cell,
      (t, s) =>
        V(dx * 0.35, 0.86, dz * 0.35)
          .addScaledVector(side, s * 0.35)
          .normalize(),
      (t) => lerp(0.62, 1.05, t) * (e < -0.1 ? 0.72 : 1),
      s0,
      s0 + 0.35,
      lod ? 0 : 0.42,
    );
  }
  if (!lod)
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26,
        c = top.clone().add(V(Math.cos(a) * 0.24, -0.28, Math.sin(a) * 0.24));
      T.tube([c.clone().add(V(0, -0.15, 0)), c, c.clone().add(V(0, 0.15, 0))], [0.05, 0.13, 0.05], 7, [0.42, 0.36, 0.16], sw);
    }
  return T.build();
}
function willow(o, lod) {
  const T = new TB(o.seed || 6),
    r = T.r,
    H = o.H,
    sw = (p) => 0.7 * Math.pow(sat(p.y / H), 1.6);
  const top = V(r.range(-0.4, 0.4), H * 0.62, r.range(-0.4, 0.4));
  const tk = curve(V(0, -0.5, 0), V(0.35, H * 0.3, 0.2), top, lod ? 3 : 6);
  T.tube(
    tk,
    tk.map((_, i) => o.tr * lerp(1.2, 0.5, i / (tk.length - 1))),
    lod ? 5 : 9,
    o.bark,
    sw,
  );
  const limbs = 9;
  for (let i = 0; i < limbs; i++) {
    const a = (i / limbs) * TAU + r.range(-0.2, 0.2),
      R = o.w * r.range(0.5, 0.95),
      e = V(Math.cos(a) * R, H * r.range(0.8, 0.99), Math.sin(a) * R),
      b = tk[tk.length - 1 - (i % 2)];
    const pts = curve(b, V(e.x * 0.35, e.y + 0.5, e.z * 0.35), e, lod ? 2 : 5);
    T.tube(
      pts,
      pts.map((_, q) => o.tr * 0.45 * lerp(1, 0.15, q / (pts.length - 1))),
      lod ? 3 : 5,
      o.bark,
      sw,
    );
  }
  const N = lod ? 58 : 260;
  for (let i = 0; i < N; i++) {
    const q = Math.sqrt((i + 0.5) / N),
      a = i * 2.39996 + r.range(-0.2, 0.2),
      R = o.w * q * r.range(0.94, 1.08);
    const yTop = H * (1.0 - 0.3 * Math.pow(q, 2.6)) + r.range(-0.4, 0.3),
      L = Math.min(yTop - 0.5, lerp(H * 0.26, H * 0.74, Math.pow(q, 1.3)) * r.range(0.8, 1.08));
    const c = V(Math.cos(a) * R, yTop - L / 2, Math.sin(a) * R);
    const b = a + r.range(-0.9, 0.9),
      w = (lod ? 1.15 : 0.62) * r.range(0.85, 1.2);
    const X = V(-Math.sin(b), 0, Math.cos(b)).multiplyScalar(w * 0.5 * 1.5),
      Y = V(Math.cos(a) * 0.04, 1, Math.sin(a) * 0.04).multiplyScalar(L / 2);
    const nn = V(Math.cos(a) * 0.75, 0.55, Math.sin(a) * 0.75).normalize();
    T.card(c, X, Y, o.cell, nn, lerp(0.5, 1.06, q), sw(c) + 0.35, 1.5);
  }
  return T.build();
}
function cactus(o, lod) {
  const T = new TB(o.seed || 7),
    r = T.r,
    H = o.H,
    sw = () => 0,
    S = lod ? 8 : 22,
    col = [0.105, 0.145, 0.058];
  const cap = (pts, rad) => {
    const n = pts.length,
      d = pts[n - 1]
        .clone()
        .sub(pts[n - 2])
        .normalize(),
      R = rad[n - 1];
    for (const k of [0.35, 0.65, 0.88, 1.0]) {
      pts.push(pts[n - 1].clone().addScaledVector(d, R * k * 0.95));
      rad.push(R * Math.sqrt(Math.max(0, 1 - k * k)) + 0.002);
    }
  };
  const body = [],
    br = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    body.push(V(Math.sin(t * 2) * 0.05, -0.3 + (H - 0.1) * t, 0));
    br.push(o.tr * (0.84 + 0.2 * Math.sin(Math.PI * Math.min(1, t * 1.05))));
  }
  cap(body, br);
  T.tube(body, br, S, col, sw, 1, lod ? 0 : 0.055);
  const n = o.arms;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r.range(-0.5, 0.5),
      y = H * r.range(0.34, 0.58),
      R = o.tr * 0.68,
      out = o.tr + r.range(0.3, 0.55),
      up = H * r.range(0.22, 0.42),
      dx = Math.cos(a),
      dz = Math.sin(a);
    const p = [
        V(dx * o.tr * 0.4, y, dz * o.tr * 0.4),
        V(dx * out * 0.75, y + 0.02, dz * out * 0.75),
        V(dx * (out + R * 0.4), y + 0.18, dz * (out + R * 0.4)),
        V(dx * (out + R * 0.65), y + 0.45, dz * (out + R * 0.65)),
        V(dx * (out + R * 0.68), y + 0.45 + up * 0.5, dz * (out + R * 0.68)),
        V(dx * (out + R * 0.66), y + 0.45 + up, dz * (out + R * 0.66)),
      ],
      rd = [R * 0.8, R * 0.86, R * 0.95, R, R, R * 0.92];
    cap(p, rd);
    T.tube(p, rd, lod ? 6 : 16, col, sw, 1, lod ? 0 : 0.06);
  }
  return T.build();
}
function joshua(o, lod) {
  const T = new TB(o.seed || 8),
    r = T.r,
    H = o.H,
    sw = () => 0.05;
  const grow = (p, dir, L, R, d) => {
    const e = p.clone().addScaledVector(dir, L);
    const pts = curve(
      p,
      p
        .clone()
        .addScaledVector(dir, L * 0.5)
        .add(V(r.gauss() * 0.08, 0.05, r.gauss() * 0.08)),
      e,
      lod ? 1 : 3,
    );
    T.tube(
      pts,
      pts.map((_, i) => R * lerp(1, 0.86, i / (pts.length - 1))),
      lod ? 4 : 7,
      o.bark,
      sw,
    );
    if (d === 0) {
      const n = lod ? 3 : 9;
      for (let i = 0; i < n; i++) {
        const f = fib(i, n),
          s = 0.52 * r.range(0.9, 1.15);
        const X = V(0, 0, 0)
            .crossVectors(Math.abs(f.y) > 0.9 ? V(1, 0, 0) : UP, f)
            .normalize(),
          Y = f.clone().cross(X);
        T.card(
          e.clone().addScaledVector(dir, 0.1),
          X.multiplyScalar(s),
          Y.multiplyScalar(s),
          o.cell,
          dir.clone().multiplyScalar(0.5).addScaledVector(UP, 0.7).normalize(),
          0.95,
          0.05,
          0.05,
        );
      }
      return;
    }
    const n = d > 1 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + r.range(-0.4, 0.4);
      const nd = dir
        .clone()
        .multiplyScalar(0.62)
        .add(V(Math.cos(a) * 0.72, 0.3, Math.sin(a) * 0.72))
        .normalize();
      grow(e, nd, L * r.range(0.62, 0.82), R * 0.78, d - 1);
    }
  };
  grow(V(0, -0.3, 0), V(0.05, 1, 0.03).normalize(), H * 0.42, o.tr, 3);
  return T.build();
}
function bush(o, lod) {
  const T = new TB(o.seed || 9),
    r = T.r,
    H = o.H,
    sw = (p) => 0.18 * sat(p.y / H);
  T.tube([V(0, -0.2, 0), V(0.05, H * 0.35, 0)], [0.04, 0.02], 4, o.bark, sw);
  const n = lod ? 12 : 58;
  if (o.scrub) {
    for (let i = 0; i < (lod ? 4 : 11); i++) {
      const a = i * 1.1,
        s = H * r.range(0.85, 1.15);
      const X = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(s * 0.62),
        off = V(r.gauss() * 0.16, 0, r.gauss() * 0.16);
      T.card(
        off.add(V(0, s * 0.5 - 0.06, 0)),
        X,
        V(Math.sin(a) * r.range(-0.25, 0.25), 1, r.range(-0.25, 0.25)).multiplyScalar(s * 0.5),
        o.cell,
        V(-Math.sin(a) * 0.4, 0.9, Math.cos(a) * 0.4).normalize(),
        0.95,
        0.12,
        0.4,
      );
    }
    return T.build();
  }
  for (let i = 0; i < n; i++) {
    const d = fib(i, n);
    if (d.y < -0.4) continue;
    const c = V(d.x * o.w * r.range(0.55, 0.9), H * 0.46 + d.y * H * 0.42, d.z * o.w * r.range(0.55, 0.9));
    const f = d
      .clone()
      .addScaledVector(V(r.gauss(), r.gauss(), r.gauss()), 0.4)
      .normalize();
    const X = V(0, 0, 0)
        .crossVectors(Math.abs(f.y) > 0.95 ? V(1, 0, 0) : UP, f)
        .normalize(),
      Y = f.clone().cross(X),
      s = o.size * (lod ? 1.7 : 1) * r.range(0.8, 1.2) * 0.5,
      a = r.range(0, TAU);
    T.card(
      c,
      X.clone()
        .multiplyScalar(Math.cos(a) * s)
        .addScaledVector(Y, Math.sin(a) * s),
      X.clone()
        .multiplyScalar(-Math.sin(a) * s)
        .addScaledVector(Y, Math.cos(a) * s),
      o.cell,
      d.clone().multiplyScalar(0.7).addScaledVector(UP, 0.45).normalize(),
      clamp(0.66 + 0.38 * d.y, 0.3, 1.05),
      sw(c),
      0.7,
    );
  }
  return T.build();
}
const BK = [0.62, 0.5, 0.4];
// 每个树种：叶片画法、几何生成器、碰撞半径
export const SPECIES = {
  oak: {
    leaf: 'oak',
    col: 0.32,
    crown: 4.2,
    g: (l, c) =>
      broadleaf(
        {
          seed: 11,
          H: 10.5,
          cy: 6.4,
          rx: 4.3,
          ry: 3.6,
          puffs: 13,
          pr: 1.95,
          cards: 640,
          size: 1.3,
          tr: 0.3,
          bark: [0.6, 0.52, 0.42],
          cell: c,
        },
        l,
      ),
  },
  pine: {
    leaf: 'pine',
    col: 0.3,
    crown: 4,
    g: (l, c) =>
      broadleaf(
        {
          seed: 23,
          H: 12.5,
          cy: 10.4,
          rx: 4.6,
          ry: 1.7,
          puffs: 14,
          pr: 1.45,
          cards: 600,
          size: 1.35,
          tr: 0.27,
          bark: [0.92, 0.62, 0.44],
          minY: -0.15,
          arch: 0.9,
          lean: 0.9,
          cell: c,
        },
        l,
      ),
  },
  cypress: { leaf: 'cypress', col: 0.25, crown: 1.4, g: (l, c) => cypress({ H: 11.5, w: 1.05, tr: 0.2, bark: BK, cell: c }, l) },
  palm: {
    leaf: 'palm',
    col: 0.22,
    crown: 3,
    g: (l, c) => palm({ H: 8.6, w: 3.5, tr: 0.19, bark: [0.86, 0.78, 0.66], cell: c }, l),
  },
  bush: { leaf: 'generic', bush: 1, col: 0, crown: 1, g: (l, c) => bush({ H: 1.35, w: 0.95, size: 0.78, bark: BK, cell: c }, l) },
  spruce: {
    leaf: 'spruce',
    col: 0.28,
    crown: 2.6,
    g: (l, c) => conifer({ H: 16.5, w: 3.05, tr: 0.27, bark: [0.55, 0.44, 0.36], cell: c }, l),
  },
  birch: {
    leaf: 'birch',
    col: 0.2,
    crown: 2.8,
    g: (l, c) =>
      broadleaf(
        {
          seed: 31,
          H: 12.5,
          cy: 8.2,
          rx: 2.5,
          ry: 4.0,
          puffs: 14,
          pr: 1.25,
          cards: 560,
          size: 1.05,
          tr: 0.17,
          bark: [1.9, 1.9, 1.9],
          minY: -0.7,
          arch: 0.1,
          lean: 0.5,
          cell: c,
        },
        l,
      ),
  },
  birchA: {
    leaf: 'birchA',
    col: 0.2,
    crown: 2.8,
    g: (l, c) =>
      broadleaf(
        {
          seed: 33,
          H: 12.5,
          cy: 8.2,
          rx: 2.5,
          ry: 4.0,
          puffs: 14,
          pr: 1.25,
          cards: 540,
          size: 1.05,
          tr: 0.17,
          bark: [1.9, 1.9, 1.9],
          minY: -0.7,
          arch: 0.1,
          lean: 0.5,
          cell: c,
        },
        l,
      ),
  },
  maple: {
    leaf: 'maple',
    col: 0.28,
    crown: 3.8,
    g: (l, c) =>
      broadleaf(
        {
          seed: 41,
          H: 11,
          cy: 6.9,
          rx: 3.9,
          ry: 3.9,
          puffs: 14,
          pr: 1.8,
          cards: 660,
          size: 1.25,
          tr: 0.27,
          bark: [0.5, 0.42, 0.36],
          cell: c,
        },
        l,
      ),
  },
  bushA: { leaf: 'bushA', bush: 1, col: 0, crown: 1, g: (l, c) => bush({ H: 1.3, w: 0.95, size: 0.78, bark: BK, cell: c }, l) },
  sakura: {
    leaf: 'sakura',
    col: 0.26,
    crown: 3.6,
    g: (l, c) =>
      broadleaf(
        {
          seed: 53,
          H: 7.6,
          cy: 5.1,
          rx: 4.3,
          ry: 2.35,
          puffs: 15,
          pr: 1.5,
          cards: 640,
          size: 1.22,
          tr: 0.25,
          bark: [0.4, 0.31, 0.29],
          minY: -0.25,
          arch: -0.2,
          lean: 0.8,
          cell: c,
        },
        l,
      ),
  },
  willow: {
    leaf: 'willow',
    col: 0.34,
    crown: 4,
    g: (l, c) => willow({ H: 9.6, w: 3.9, tr: 0.32, bark: [0.5, 0.44, 0.36], cell: c }, l),
  },
  cactus: { leaf: null, col: 0.34, crown: 0.5, g: (l, c) => cactus({ H: 5.2, tr: 0.27, arms: 3, cell: c }, l) },
  joshua: {
    leaf: 'spike',
    col: 0.22,
    crown: 1.6,
    g: (l, c) => joshua({ H: 4.6, tr: 0.17, bark: [0.62, 0.48, 0.34], cell: c }, l),
  },
  bushD: {
    leaf: 'scrub',
    bush: 1,
    col: 0,
    crown: 0.6,
    g: (l, c) => bush({ H: 0.85, w: 0.8, size: 0.7, scrub: 1, bark: BK, cell: c }, l),
  },
};
