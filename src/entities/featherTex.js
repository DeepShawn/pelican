// 羽毛贴图：片状羽（正羽 / 覆羽 / 飞羽 / 尾羽 / 丝羽）画进一张图集，另有平铺的绒羽与皮肤纹理。
import * as THREE from 'three';
import { RNG, clamp } from '../core/math.js';

export const CELL = {
  contour: [0, 0, 0.25, 0.25],
  covert: [0.25, 0, 0.25, 0.25],
  down: [0.5, 0, 0.25, 0.25],
  solid: [0.8, 0.05, 0.12, 0.12],
  fly1: [0, 0.25, 0.25, 0.75],
  fly2: [0.25, 0.25, 0.25, 0.75],
  tail: [0.5, 0.25, 0.25, 0.5],
  crest: [0.75, 0.25, 0.25, 0.5],
  bristle: [0.5, 0.75, 0.25, 0.25],
};

function vane(x, r, X, Y, W, H, o) {
  // 沿 +y 生长的一根羽毛；half(t) 为左右半宽
  const cx = X + W * o.shaft,
    st = o.lines;
  x.lineCap = 'round';
  const wl = (t) => W * o.shaft * 0.94 * o.prof(t),
    wr = (t) => W * (1 - o.shaft) * 0.94 * o.prof(t);
  const bend = (t) => Math.sin(t * 2.2) * W * (o.bend || 0);
  // 底色
  x.save();
  x.beginPath();
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    x.lineTo(cx + bend(t) - wl(t) * (1 - 0.02 * Math.sin(t * 60)), Y + H * (0.01 + 0.975 * t));
  }
  for (let i = 40; i >= 0; i--) {
    const t = i / 40;
    x.lineTo(cx + bend(t) + wr(t) * (1 - 0.02 * Math.sin(t * 47 + 1)), Y + H * (0.01 + 0.975 * t));
  }
  x.closePath();
  const g = x.createLinearGradient(0, Y, 0, Y + H);
  g.addColorStop(0, `rgb(${o.base0},${o.base0},${o.base0})`);
  g.addColorStop(0.55, `rgb(${o.base1},${o.base1},${o.base1})`);
  g.addColorStop(1, `rgb(${o.tip},${o.tip},${o.tip})`);
  x.fillStyle = g;
  x.fill();
  x.clip();
  for (const s of [-1, 1])
    for (let i = 0; i < st; i++) {
      const t = i / st,
        y = Y + H * (0.01 + 0.96 * t),
        w = (s < 0 ? wl : wr)(Math.min(1, t + 0.06)) + W * 0.02;
      const l = clamp(o.base1 + r.gauss() * o.con, 0, 255);
      x.strokeStyle = `rgba(${l},${l},${l},0.85)`;
      x.lineWidth = (H / st) * r.range(0.45, 0.95);
      x.beginPath();
      x.moveTo(cx + bend(t), y);
      x.quadraticCurveTo(
        cx + bend(t) + s * w * 0.6,
        y + H * o.barb * 0.42,
        cx + bend(t) + s * w * 1.1,
        y + H * o.barb * r.range(0.9, 1.15),
      );
      x.stroke();
    }
  // 前缘亮、后缘暗：相当于上面那片羽毛投下的接触阴影，叠压时一根根分得开
  if (o.edge) {
    const e = x.createLinearGradient(X, 0, X + W, 0);
    const k = (v) => `rgb(${v},${v},${v})`;
    e.addColorStop(0.02, k(255));
    e.addColorStop(o.shaft, k(255 - o.edge * 0.25));
    e.addColorStop(0.98, k(255 - o.edge));
    x.globalCompositeOperation = 'multiply';
    x.fillStyle = e;
    x.fillRect(X, Y, W, H);
  }
  x.restore();
  x.save();
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < o.splits; i++) {
    const s = r.sign(),
      t = r.range(0.3, 0.95),
      w = (s < 0 ? wl : wr)(t),
      y = Y + H * t;
    const d = w * r.range(0.2, 0.65),
      h = H * r.range(0.004, 0.012);
    x.beginPath();
    x.moveTo(cx + bend(t) + s * (w * 1.1), y + H * o.barb * 0.55 - h);
    x.lineTo(cx + bend(t) + s * (w - d), y + H * o.barb * 0.1);
    x.lineTo(cx + bend(t) + s * (w * 1.1), y + H * o.barb * 0.55 + h);
    x.fill();
  }
  x.restore();
  // 羽轴
  if (o.rachis) {
    x.beginPath();
    for (let i = 0; i <= 30; i++) {
      const t = i / 30;
      x.lineTo(cx + bend(t), Y + H * 0.965 * t);
    }
    x.strokeStyle = `rgba(${o.rach},${o.rach},${o.rach},0.95)`;
    x.lineWidth = W * o.rachis;
    x.stroke();
    x.strokeStyle = 'rgba(255,255,255,0.35)';
    x.lineWidth = W * o.rachis * 0.3;
    x.stroke();
  }
}

function toNormal(src, S, k, alpha) {
  const d = src,
    o = new Uint8Array(S * S * 4),
    h = (x, y) => d[(((y + S) % S) * S + ((x + S) % S)) * 4];
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const dx = (h(x - 1, y) - h(x + 1, y)) * k,
        dy = (h(x, y - 1) - h(x, y + 1)) * k,
        l = Math.sqrt(dx * dx + dy * dy + 1);
      o[i] = 128 + (127 * dx) / l;
      o[i + 1] = 128 + (127 * dy) / l;
      o[i + 2] = alpha ? 128 + 127 / l : d[i];
      o[i + 3] = 255;
    }
  return o;
}
const tex = (data, S, mip = true, wrap = false, srgb = false, an = 8) => {
  const t = new THREE.DataTexture(data, S, S);
  t.generateMipmaps = mip;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = an;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
};

export function featherTextures(S = 1024, an = 8) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d', { willReadFrequently: true }),
    r = new RNG(77),
    Q = S / 4;
  const oval = (t) =>
    Math.pow(Math.sin(Math.PI * clamp(0.1 + 0.86 * Math.pow(t, 0.8), 0, 1)), 0.55) *
    (t > 0.9 ? Math.sqrt(Math.max(0, 1 - ((t - 0.9) / 0.101) ** 2)) : 1);
  const long = (t) => (t < 0.1 ? 0.35 + 6.5 * t : 1) * (t > 0.86 ? Math.sqrt(Math.max(0, 1 - ((t - 0.86) / 0.141) ** 2)) : 1);
  vane(x, r, 0, 0, Q, Q, {
    shaft: 0.5,
    prof: oval,
    lines: 46,
    barb: 0.24,
    base0: 150,
    base1: 236,
    tip: 252,
    con: 13,
    splits: 9,
    rachis: 0.02,
    rach: 224,
  });
  vane(x, r, Q, 0, Q, Q, {
    shaft: 0.46,
    prof: (t) => Math.pow(oval(t), 0.8),
    lines: 54,
    barb: 0.2,
    base0: 158,
    base1: 230,
    tip: 250,
    con: 11,
    splits: 6,
    rachis: 0.026,
    rach: 214,
    bend: 0.03,
    edge: 66,
  });
  // 绒羽
  for (let i = 0; i < 420; i++) {
    const a = r.range(-0.75, 0.75),
      l = Q * r.range(0.45, 0.94),
      k = r.range(195, 252),
      sx = Q * 2.5 + r.gauss() * Q * 0.05;
    x.strokeStyle = `rgba(${k},${k},${k},0.8)`;
    x.lineWidth = Q * r.range(0.006, 0.014);
    x.beginPath();
    x.moveTo(sx, Q * 0.02);
    x.quadraticCurveTo(sx + Math.sin(a) * l * 0.5 + r.gauss() * 6, l * 0.55, sx + Math.sin(a) * l * 0.62, Math.cos(a * 0.8) * l);
    x.stroke();
  }
  x.fillStyle = '#fff';
  x.fillRect(Q * 3, 0, Q, Q);
  vane(x, r, 0, Q, Q, Q * 3, {
    shaft: 0.32,
    prof: long,
    lines: 230,
    barb: 0.055,
    base0: 190,
    base1: 212,
    tip: 200,
    con: 17,
    splits: 10,
    rachis: 0.045,
    rach: 252,
    bend: 0.05,
    edge: 120,
  });
  vane(x, r, Q, Q, Q, Q * 3, {
    shaft: 0.4,
    prof: long,
    lines: 220,
    barb: 0.06,
    base0: 190,
    base1: 212,
    tip: 206,
    con: 17,
    splits: 8,
    rachis: 0.04,
    rach: 252,
    bend: 0.03,
    edge: 120,
  });
  vane(x, r, Q * 2, Q, Q, Q * 2, {
    shaft: 0.5,
    prof: long,
    lines: 130,
    barb: 0.085,
    base0: 190,
    base1: 236,
    tip: 250,
    con: 13,
    splits: 8,
    rachis: 0.03,
    rach: 210,
    edge: 46,
  });
  for (let i = 0; i < 26; i++) {
    const k = r.range(205, 252),
      a = r.range(-0.4, 0.4);
    x.strokeStyle = `rgba(${k},${k},${k},0.95)`;
    x.lineWidth = Q * r.range(0.016, 0.034);
    x.beginPath();
    x.moveTo(Q * 3.5 + r.gauss() * Q * 0.04, Q + 2);
    x.bezierCurveTo(Q * (3.5 + a * 0.4), Q * 1.6, Q * (3.5 + a), Q * 2.2, Q * (3.5 + a * 1.05), Q * r.range(2.4, 2.96));
    x.stroke();
  }
  for (let i = 0; i < 200; i++) {
    const k = r.range(195, 250),
      sx = Q * (2.06 + 0.88 * r.next());
    x.strokeStyle = `rgba(${k},${k},${k},0.95)`;
    x.lineWidth = Q * r.range(0.01, 0.02);
    x.beginPath();
    x.moveTo(sx, Q * 3 + 2);
    x.quadraticCurveTo(sx + r.gauss() * 6, Q * 3.4, sx + r.gauss() * Q * 0.05, Q * r.range(3.45, 3.97));
    x.stroke();
  }
  const im = x.getImageData(0, 0, S, S).data,
    o = new Uint8Array(im);
  for (let i = 0; i < S * S; i++) {
    const a = o[i * 4 + 3];
    if (a < 250 && a > 0) {
      /* 已是非预乘 */
    }
    if (a < 8) {
      o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = 232;
    }
  }
  const map = tex(o, S, true, false, true, an),
    nrm = tex(toNormal(o, S, 0.016, true), S, true, false, false, an);
  // 平铺绒羽（身体底层）与皮肤 / 鳞片
  const D = 512,
    c2 = document.createElement('canvas');
  c2.width = c2.height = D;
  const y = c2.getContext('2d', { willReadFrequently: true });
  y.fillStyle = '#c8c8c8';
  y.fillRect(0, 0, D, D);
  const rows = 13,
    cols = 10;
  for (let j = -1; j <= rows + 1; j++)
    for (let i = 0; i < cols; i++)
      for (const ox of [-D, 0, D])
        for (const oy of j < 1 || j > rows - 2 ? [-D, 0, D] : [0]) {
          const q = new RNG(((j + rows * 4) % rows) * 131 + i * 17 + 5);
          const px = ((i + (((j % 2) + 2) % 2) * 0.5 + q.gauss() * 0.07) / cols) * D + ox,
            py = (j / rows) * D + oy + q.gauss() * 3,
            w = (D / cols) * 0.8,
            h = (D / rows) * 1.75;
          if (px < -w || px > D + w || py < -h || py > D + h) continue;
          const g = y.createLinearGradient(0, py, 0, py + h);
          const k = q.range(222, 246);
          g.addColorStop(0, 'rgba(176,176,176,0.2)');
          g.addColorStop(0.45, `rgba(${k - 30},${k - 30},${k - 30},0.95)`);
          g.addColorStop(1, `rgba(${k + 8},${k + 8},${k + 8},1)`);
          y.fillStyle = g;
          y.beginPath();
          y.moveTo(px, py);
          y.bezierCurveTo(px + w * 0.9, py + h * 0.2, px + w * 0.75, py + h, px, py + h);
          y.bezierCurveTo(px - w * 0.75, py + h, px - w * 0.9, py + h * 0.2, px, py);
          y.fill();
          y.strokeStyle = 'rgba(150,150,150,0.35)';
          y.lineWidth = 1;
          for (let e = 0; e < 9; e++) {
            const t = q.range(0.2, 0.95),
              s = q.sign();
            y.beginPath();
            y.moveTo(px, py + h * (t - 0.18));
            y.lineTo(px + s * w * 0.55, py + h * Math.min(0.98, t + 0.08));
            y.stroke();
          }
        }
  const pl = tex(toNormal(y.getImageData(0, 0, D, D).data, D, 0.012, false), D, true, true, false, an);
  y.fillStyle = '#707070';
  y.fillRect(0, 0, D, D);
  const q = new RNG(9),
    pts = [];
  const gN = 15;
  for (let j = 0; j < gN; j++)
    for (let i = 0; i < gN; i++) pts.push([(i + 0.5 + (j % 2) * 0.5 + q.gauss() * 0.1) / gN, (j + 0.5 + q.gauss() * 0.1) / gN]);
  const sk = new Uint8Array(D * D * 4);
  for (let j = 0; j < D; j++)
    for (let i = 0; i < D; i++) {
      const u = i / D,
        v = j / D;
      let a = 9,
        b = 9;
      const cj = Math.floor(v * gN),
        ci = Math.floor(u * gN);
      for (let e = -1; e <= 1; e++)
        for (let f = -2; f <= 1; f++) {
          const p = pts[((cj + e + gN) % gN) * gN + ((ci + f + gN * 2) % gN)];
          let dx = Math.abs(p[0] - u),
            dy = Math.abs(p[1] - v);
          dx = Math.min(dx % 1, 1 - (dx % 1));
          dy = Math.min(dy, 1 - dy);
          const l = Math.hypot(dx, dy) * gN;
          if (l < a) {
            b = a;
            a = l;
          } else if (l < b) b = l;
        }
      const h = clamp((b - a) * 2.6, 0, 1);
      const k = (j * D + i) * 4;
      sk[k] = 150 + 100 * Math.pow(h, 0.6);
      sk[k + 3] = 255;
    }
  const sc = tex(toNormal(sk, D, 0.014, false), D, true, true, false, an);
  return {
    map,
    nrm,
    plume: pl,
    skin: sc,
    dispose() {
      [map, nrm, pl, sc].forEach((t) => t.dispose());
    },
  };
}
