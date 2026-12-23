// 粒子：CPU 模拟的公告板（尘土、水花、羽毛、火花、彩纸…），GPU 驱动的环境飘落物（花瓣、落叶、雨、浮尘），以及轮胎印。
import * as THREE from 'three';
import { patch, G } from '../gfx/shared.js';
import { clamp, lerp, RNG, TAU } from '../core/math.js';

export const PT = {
  puff: 0,
  drop: 1,
  feather: 2,
  leaf: 3,
  petal: 4,
  spark: 5,
  ring: 6,
  ink: 7,
  bubble: 8,
  streak: 9,
  star: 10,
  paper: 11,
  splash: 12,
  note: 13,
};

function atlas() {
  const S = 128,
    c = document.createElement('canvas');
  c.width = c.height = S * 4;
  const x = c.getContext('2d'),
    r = new RNG(3);
  const cell = (i, f) => {
    x.save();
    x.translate((i % 4) * S + S / 2, Math.floor(i / 4) * S + S / 2);
    x.beginPath();
    x.rect(-S / 2, -S / 2, S, S);
    x.clip();
    x.beginPath();
    f();
    x.restore();
  };
  const rad = (R, st) => {
    const g = x.createRadialGradient(0, 0, 0, 0, 0, R);
    st.forEach(([p, a]) => g.addColorStop(p, `rgba(255,255,255,${a})`));
    return g;
  };
  cell(PT.puff, () => {
    for (let i = 0; i < 46; i++) {
      const a = r.range(0, TAU),
        d = 26 * Math.sqrt(r.next()),
        R = r.range(14, 28);
      x.save();
      x.translate(Math.cos(a) * d, Math.sin(a) * d);
      x.fillStyle = rad(R, [
        [0, 0.11],
        [0.5, 0.06],
        [1, 0],
      ]);
      x.fillRect(-R, -R, 2 * R, 2 * R);
      x.restore();
    }
  });
  cell(PT.drop, () => {
    x.fillStyle = rad(40, [
      [0, 0.55],
      [0.55, 0.42],
      [0.8, 0.9],
      [1, 0],
    ]);
    x.beginPath();
    x.arc(0, 0, 40, 0, 7);
    x.fill();
    x.fillStyle = 'rgba(255,255,255,1)';
    x.beginPath();
    x.ellipse(-13, -15, 9, 6, -0.7, 0, 7);
    x.fill();
  });
  cell(PT.feather, () => {
    x.rotate(0.5);
    x.fillStyle = '#e8e8e8';
    x.moveTo(0, 56);
    x.bezierCurveTo(30, 30, 30, -28, 4, -56);
    x.bezierCurveTo(-24, -30, -30, 26, 0, 56);
    x.fill();
    x.strokeStyle = 'rgba(180,180,180,0.8)';
    x.lineWidth = 1.2;
    for (let i = -44; i < 46; i += 4) {
      x.beginPath();
      x.moveTo(0, i + 6);
      x.lineTo(24, i - 10);
      x.moveTo(0, i + 6);
      x.lineTo(-24, i - 10);
      x.stroke();
    }
    x.strokeStyle = '#fff';
    x.lineWidth = 3;
    x.beginPath();
    x.moveTo(0, 62);
    x.lineTo(3, -50);
    x.stroke();
  });
  cell(PT.leaf, () => {
    x.fillStyle = '#fff';
    for (let i = 0; i < 5; i++) {
      x.save();
      x.rotate((i - 2) * 0.72);
      x.beginPath();
      x.moveTo(0, 14);
      x.quadraticCurveTo(-17, -16, 0, -52 + Math.abs(i - 2) * 9);
      x.quadraticCurveTo(17, -16, 0, 14);
      x.fill();
      x.restore();
    }
    x.fillRect(-2, 8, 4, 48);
  });
  cell(PT.petal, () => {
    x.fillStyle = '#fff';
    x.moveTo(0, 50);
    x.bezierCurveTo(44, 24, 40, -36, 13, -48);
    x.lineTo(0, -34);
    x.lineTo(-13, -48);
    x.bezierCurveTo(-40, -36, -44, 24, 0, 50);
    x.fill();
    x.fillStyle = 'rgba(215,215,215,0.7)';
    x.beginPath();
    x.ellipse(0, 30, 9, 20, 0, 0, 7);
    x.fill();
  });
  cell(PT.spark, () => {
    x.fillStyle = rad(60, [
      [0, 1],
      [0.12, 0.85],
      [0.35, 0.22],
      [1, 0],
    ]);
    x.fillRect(-64, -64, 128, 128);
  });
  cell(PT.ring, () => {
    x.fillStyle = rad(62, [
      [0, 0],
      [0.7, 0],
      [0.84, 0.8],
      [0.92, 0.4],
      [1, 0],
    ]);
    x.fillRect(-64, -64, 128, 128);
  });
  cell(PT.ink, () => {
    x.fillStyle = '#fff';
    x.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * TAU,
        R = 34 + 9 * Math.sin(a * 5) + 6 * Math.sin(a * 9 + 1);
      x.lineTo(Math.cos(a) * R, Math.sin(a) * R);
    }
    x.fill();
    for (let i = 0; i < 12; i++) {
      const a = r.range(0, TAU),
        d = r.range(40, 58);
      x.beginPath();
      x.arc(Math.cos(a) * d, Math.sin(a) * d, r.range(2, 6), 0, 7);
      x.fill();
    }
  });
  cell(PT.bubble, () => {
    x.fillStyle = rad(56, [
      [0, 0.03],
      [0.75, 0.08],
      [0.93, 0.62],
      [1, 0],
    ]);
    x.fillRect(-64, -64, 128, 128);
    x.fillStyle = 'rgba(255,255,255,0.9)';
    x.beginPath();
    x.ellipse(-22, -24, 10, 6, -0.8, 0, 7);
    x.fill();
  });
  cell(PT.streak, () => {
    const g = x.createLinearGradient(0, -62, 0, 62);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(-5, -62, 10, 124);
  });
  cell(PT.star, () => {
    x.fillStyle = '#fff';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU - Math.PI / 2,
        R = i % 2 ? 22 : 54;
      x.lineTo(Math.cos(a) * R, Math.sin(a) * R);
    }
    x.fill();
  });
  cell(PT.paper, () => {
    x.fillStyle = '#fff';
    x.fillRect(-30, -44, 60, 88);
  });
  cell(PT.splash, () => {
    x.fillStyle = '#fff';
    for (let i = 0; i < 60; i++) {
      const a = -Math.PI / 2 + r.gauss() * 0.5,
        d = 100 * r.next();
      x.globalAlpha = r.range(0.2, 0.8);
      x.beginPath();
      x.arc(Math.cos(a) * d * 0.8, 58 + Math.sin(a) * d, r.range(1.5, 6), 0, 7);
      x.fill();
    }
  });
  cell(PT.note, () => {
    x.fillStyle = '#fff';
    x.beginPath();
    x.ellipse(-16, 34, 18, 13, -0.4, 0, 7);
    x.fill();
    x.fillRect(-1, -44, 6, 80);
    x.beginPath();
    x.moveTo(5, -44);
    x.quadraticCurveTo(40, -26, 24, 6);
    x.quadraticCurveTo(26, -16, 5, -22);
    x.fill();
  });
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}
let AT = null;
const quad = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};
const PREMUL = (v, f) => [
  v,
  f.replace('#include <premultiplied_alpha_fragment>', 'gl_FragColor.rgb *= gl_FragColor.a; gl_FragColor.a *= 1.0 - gAdd;'),
];
const matBase = (o = {}) =>
  new THREE.MeshStandardMaterial({
    transparent: true,
    depthWrite: false,
    roughness: 1,
    metalness: 0,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquation: THREE.AddEquation,
    side: THREE.DoubleSide,
    ...o,
  });

export class Particles {
  constructor(app, max = 1100) {
    AT ||= atlas();
    this.max = max;
    this.n = 0;
    this.P = [];
    const g = (this.geo = quad());
    const A = (k, n) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(k, a);
      return a.array;
    };
    this.a = A('iP', 4);
    this.c = A('iC', 4);
    this.b = A('iR', 4);
    this.mat = patch(matBase(), {
      key: 'particles',
      uniforms: { tA: { value: AT } },
      vHead: 'attribute vec4 iP, iC, iR; varying vec4 vC; varying vec2 vQ; varying float vA;',
      vBegin: /* glsl */ `{ vec3 R = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] ), U = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] ); float cs = cos( iR.x ), sn = sin( iR.x ); vec2 q = position.xy; q.y *= iR.z; q = vec2( q.x * cs - q.y * sn, q.x * sn + q.y * cs ) * iP.w; vec3 ax = R, ay = U; if ( iR.w > 0.5 && iR.w < 1.5 ) { ax = vec3( 1.0, 0.0, 0.0 ); ay = vec3( 0.0, 0.0, 1.0 ); } transformed = iP.xyz + ax * q.x + ay * q.y; float ty = floor( iR.y + 0.5 ); vQ = ( vec2( mod( ty, 4.0 ), floor( ty / 4.0 ) ) + mix( vec2( 0.02 ), vec2( 0.98 ), uv ) ) * 0.25; vC = iC; vA = iR.w > 1.5 ? 1.0 : 0.0; }`,
      fHead: 'uniform sampler2D tA; varying vec4 vC; varying vec2 vQ; varying float vA; float gAdd;',
      fColor:
        'vec4 pt = texture2D( tA, vQ ); gAdd = vA; diffuseColor = vec4( vC.rgb * mix( 0.72, 1.0, pt.r ), pt.a * vC.a ); if ( diffuseColor.a < 0.004 ) discard;',
      fEmissive: 'totalEmissiveRadiance += vC.rgb * vA * 2.2;',
      raw: PREMUL,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 950;
    g.instanceCount = 0;
    this.mesh.receiveShadow = true;
  }
  spawn(o) {
    if (this.P.length >= this.max) this.P.shift();
    this.P.push({
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      s: 0.2,
      g: 0,
      life: 1,
      t: 0,
      r: 1,
      gC: 1,
      b: 1,
      a: 1,
      ty: 0,
      rot: 0,
      sp: 0,
      gr: 0,
      dr: 0,
      st: 1,
      mode: 0,
      fl: null,
      fade: 0.25,
      wind: 0,
      ...o,
    });
  }
  update(dt, cam) {
    const P = this.P,
      { a, b, c } = this;
    const w = G.uWind.value;
    let n = 0;
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      p.t += dt;
      if (p.t >= p.life) continue;
      p.vy -= p.gr * dt;
      const d = Math.exp(-p.dr * dt);
      p.vx = p.vx * d + w.x * p.wind * dt;
      p.vy *= d;
      p.vz = p.vz * d + w.y * p.wind * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.fl !== null && p.y < p.fl) {
        p.y = p.fl;
        p.vy *= -0.25;
        p.vx *= 0.5;
        p.vz *= 0.5;
        p.sp *= 0.4;
      }
      p.rot += p.sp * dt;
      p.s += p.g * dt;
      const u = p.t / p.life,
        f = u < p.fade * 0.3 ? u / (p.fade * 0.3 + 1e-5) : u > 1 - p.fade ? (1 - u) / p.fade : 1;
      if (p.flut) p.x += Math.sin(p.t * 7 + p.rot) * p.flut * dt;
      const k = n * 4;
      a[k] = p.x;
      a[k + 1] = p.y;
      a[k + 2] = p.z;
      a[k + 3] = p.s;
      c[k] = p.r;
      c[k + 1] = p.gC;
      c[k + 2] = p.b;
      c[k + 3] = p.a * f;
      b[k] = p.rot;
      b[k + 1] = p.ty;
      b[k + 2] = p.st;
      b[k + 3] = p.mode;
      P[n++] = p;
    }
    P.length = n;
    const g = this.geo;
    g.instanceCount = n;
    this.mesh.visible = n > 0;
    for (const k of ['iP', 'iC', 'iR']) {
      const q = g.attributes[k];
      q.clearUpdateRanges();
      q.addUpdateRange(0, n * 4);
      q.needsUpdate = true;
    }
  }
  // ---- 常用效果 ----
  burst(n, f) {
    for (let i = 0; i < n; i++) this.spawn(f(i, Math.random));
  }
  dust(x, y, z, vx, vz, k = 1, col = [0.42, 0.36, 0.28]) {
    const R = Math.random;
    this.spawn({
      x: x + (R() - 0.5) * 0.12,
      y: y + 0.05,
      z: z + (R() - 0.5) * 0.12,
      vx: vx * 0.25 + (R() - 0.5) * 0.7,
      vy: 0.3 + R() * 0.7,
      vz: vz * 0.25 + (R() - 0.5) * 0.7,
      s: 0.14 + R() * 0.12,
      g: 0.75 * k,
      life: 0.55 + R() * 0.55,
      a: 0.42 * k,
      r: col[0],
      gC: col[1],
      b: col[2],
      ty: PT.puff,
      rot: R() * 6,
      sp: (R() - 0.5) * 2,
      dr: 2.2,
      wind: 1.5,
      fade: 0.8,
    });
  }
  spray(x, y, z, vx, vz, k = 1) {
    const R = Math.random;
    this.spawn({
      x,
      y: y + 0.04,
      z,
      vx: vx * 0.35 + (R() - 0.5) * 1.4,
      vy: 0.9 + R() * 1.6 * k,
      vz: vz * 0.35 + (R() - 0.5) * 1.4,
      s: 0.01 + R() * 0.02,
      life: 0.35 + R() * 0.3,
      a: 0.65,
      r: 0.85,
      gC: 0.9,
      b: 0.95,
      ty: PT.drop,
      gr: 9.8,
      fade: 0.4,
    });
  }
  splash(x, y, z, k = 1) {
    const R = Math.random;
    this.burst(Math.round(46 * k), () => {
      const a = R() * TAU,
        v = 1.2 + R() * 3.2;
      return {
        x,
        y: y + 0.05,
        z,
        vx: Math.cos(a) * v,
        vy: 2.2 + R() * 4.2 * k,
        vz: Math.sin(a) * v,
        s: 0.012 + R() * R() * 0.05,
        life: 0.7 + R() * 0.7,
        a: 0.62,
        r: 0.7,
        gC: 0.78,
        b: 0.82,
        ty: PT.drop,
        gr: 9.8,
        dr: 0.4,
      };
    });
    this.burst(9, () => {
      const a = R() * TAU;
      return {
        x: x + Math.cos(a) * 0.3,
        y: y + 0.3,
        z: z + Math.sin(a) * 0.3,
        vx: Math.cos(a) * 1.3,
        vy: 1.8 + R() * 2.4 * k,
        vz: Math.sin(a) * 1.3,
        s: 0.7 * k,
        g: 1.4,
        life: 0.55 + R() * 0.3,
        a: 0.5,
        r: 0.78,
        gC: 0.85,
        b: 0.88,
        ty: PT.splash,
        gr: 7,
      };
    });
    for (let i = 0; i < 3; i++)
      this.spawn({
        x,
        y: y + 0.06,
        z,
        s: 0.3,
        g: 3.4 - i * 0.7,
        life: 1.1 + i * 0.35,
        a: 0.34,
        r: 0.8,
        gC: 0.88,
        b: 0.9,
        ty: PT.ring,
        mode: 1,
        fade: 0.8,
      });
  }
  feathers(x, y, z, n, vx = 0, vz = 0, col = [0.9, 0.88, 0.85]) {
    const R = Math.random;
    this.burst(n, () => {
      const a = R() * TAU,
        v = 0.6 + R() * 2.6;
      return {
        x,
        y,
        z,
        vx: vx * 0.4 + Math.cos(a) * v,
        vy: 0.8 + R() * 2.6,
        vz: vz * 0.4 + Math.sin(a) * v,
        s: 0.07 + R() * 0.09,
        life: 1.8 + R() * 2.2,
        r: col[0],
        gC: col[1],
        b: col[2],
        a: 1,
        ty: PT.feather,
        rot: R() * 6,
        sp: (R() - 0.5) * 7,
        gr: 1.5,
        dr: 1.7,
        flut: 0.55,
        wind: 1.6,
        fade: 0.2,
      };
    });
  }
  sparkle(x, y, z, n = 10, col = [1, 0.82, 0.35]) {
    const R = Math.random;
    this.burst(n, () => {
      const a = R() * TAU,
        e = R() * 2 - 1,
        v = 1 + R() * 2.4;
      return {
        x,
        y,
        z,
        vx: Math.cos(a) * v,
        vy: e * v + 0.8,
        vz: Math.sin(a) * v,
        s: 0.06 + R() * 0.12,
        g: -0.08,
        life: 0.35 + R() * 0.4,
        a: 0.9,
        r: col[0],
        gC: col[1],
        b: col[2],
        ty: PT.spark,
        mode: 2,
        dr: 3,
        fade: 0.6,
      };
    });
  }
  confetti(x, y, z, n = 60) {
    const R = Math.random,
      C = [
        [0.85, 0.12, 0.08],
        [0.95, 0.62, 0.05],
        [0.05, 0.42, 0.75],
        [0.92, 0.92, 0.88],
        [0.1, 0.55, 0.38],
      ];
    this.burst(n, () => {
      const c = C[Math.floor(R() * 5)],
        a = R() * TAU,
        v = 1.5 + R() * 4;
      return {
        x: x + (R() - 0.5) * 2,
        y: y + R(),
        z: z + (R() - 0.5) * 2,
        vx: Math.cos(a) * v,
        vy: 3 + R() * 5,
        vz: Math.sin(a) * v,
        s: 0.05 + R() * 0.06,
        life: 3 + R() * 2.5,
        r: c[0],
        gC: c[1],
        b: c[2],
        ty: PT.paper,
        rot: R() * 6,
        sp: (R() - 0.5) * 16,
        gr: 2.4,
        dr: 1.4,
        flut: 0.9,
        wind: 1.5,
      };
    });
  }
  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}

// ---------- 环境飘落物：完全在顶点着色器里循环，跟随相机 ----------
const AMB = {
  petal: {
    n: 900,
    box: 26,
    ty: PT.petal,
    size: 0.026,
    fall: 0.55,
    col: [
      [0.95, 0.62, 0.7],
      [0.98, 0.82, 0.86],
    ],
  },
  leaf: {
    n: 420,
    box: 32,
    ty: PT.leaf,
    size: 0.075,
    fall: 0.8,
    col: [
      [0.62, 0.18, 0.03],
      [0.8, 0.46, 0.06],
    ],
  },
  dustm: {
    n: 420,
    box: 22,
    ty: PT.spark,
    size: 0.012,
    fall: 0.03,
    col: [
      [0.9, 0.75, 0.5],
      [1, 0.9, 0.7],
    ],
  },
  rain: {
    n: 3000,
    box: 24,
    ty: PT.streak,
    size: 0.011,
    fall: 9.5,
    col: [
      [0.62, 0.68, 0.74],
      [0.75, 0.8, 0.85],
    ],
  },
  pollen: {
    n: 320,
    box: 20,
    ty: PT.spark,
    size: 0.012,
    fall: 0.05,
    col: [
      [0.95, 0.95, 0.85],
      [1, 1, 0.95],
    ],
  },
};
export class Ambient {
  constructor(app, kind) {
    AT ||= atlas();
    const k = (this.k = AMB[kind]),
      rain = kind === 'rain',
      glow = kind === 'dustm' || kind === 'pollen';
    const g = (this.geo = quad());
    g.instanceCount = Math.round(k.n * app.q.petals);
    const c = (k.ty % 4) + ', ' + Math.floor(k.ty / 4);
    const v3 = (a) => `vec3( ${a.map((x) => x.toFixed(3)).join(', ')} )`;
    this.mat = patch(matBase(rain || glow ? {} : { depthWrite: true, alphaTest: 0.4 }), {
      key: 'amb' + kind,
      uniforms: { tA: { value: AT } },
      vHead:
        'varying vec3 vC; varying vec2 vQ; varying float vF; mat3 rotA( vec3 a, float t ) { float c = cos( t ), s = sin( t ), k = 1.0 - c; return mat3( c + a.x * a.x * k, a.y * a.x * k + a.z * s, a.z * a.x * k - a.y * s, a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.z * a.y * k + a.x * s, a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k ); }',
      vNormal: `float id = float( gl_InstanceID ); vec4 h = vec4( h11( id * 1.31 + 0.7 ), h11( id * 2.17 + 3.1 ), h11( id * 3.73 + 5.9 ), h11( id * 4.91 + 8.3 ) ); float B = ${k.box.toFixed(1)}; vec3 vel = vec3( uWind.x, 0.0, uWind.y ) * uWind.z * ${rain ? '1.6' : '0.9'} * ( 0.6 + 0.8 * h.w ) + vec3( 0.0, -${k.fall.toFixed(2)} * ( 0.7 + 0.6 * h.z ), 0.0 ); vec3 ap = h.xyz * B + vel * uTime; ${rain ? '' : 'ap += vec3( sin( uTime * ( 0.7 + h.x ) + h.y * 40.0 ), 0.25 * sin( uTime * 1.3 + h.x * 30.0 ), cos( uTime * ( 0.6 + h.y ) + h.z * 40.0 ) ) * 0.45;'} ap = mod( ap - cameraPosition + B * 0.5, B ) - B * 0.5; mat3 RM = rotA( normalize( h.xyz - 0.45 ), uTime * ( 1.4 + 3.0 * h.w ) + h.x * 40.0 ); ${rain || glow ? '' : 'objectNormal = RM * vec3( 0.0, 0.0, 1.0 );'}`,
      vBegin: rain
        ? 'vec3 vd = normalize( vel ); vec3 sd = normalize( cross( vd, normalize( ap ) ) ); transformed = cameraPosition + ap + sd * position.x * 0.015 - vd * position.y * 0.70; vF = 1.0 - smoothstep( B * 0.3, B * 0.5, length( ap ) ); vF *= smoothstep( 0.6, 2.0, length( ap ) );'
        : glow
          ? `transformed = cameraPosition + ap + ( vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] ) * position.x + vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] ) * position.y ) * ${k.size}; vF = ( 1.0 - smoothstep( B * 0.3, B * 0.5, length( ap ) ) ) * smoothstep( 0.5, 1.5, length( ap ) );`
          : `transformed = cameraPosition + ap + RM * ( position * ${k.size} * ( 0.7 + 0.6 * h.z ) + vec3( 0.0, 0.0, position.x * position.x * ${(k.size * 0.9).toFixed(4)} ) ); vF = step( length( ap ), B * 0.5 ) * step( 0.9, length( ap ) );`,
      vEnd: `vC = mix( ${v3(k.col[0])}, ${v3(k.col[1])}, h.w ); vQ = ( vec2( ${c} ) + mix( vec2( 0.02 ), vec2( 0.98 ), uv ) ) * 0.25;`,
      fHead: 'uniform sampler2D tA; varying vec3 vC; varying vec2 vQ; varying float vF; float gAdd;',
      fColor: `vec4 pt = texture2D( tA, vQ ); gAdd = ${glow ? '1.0' : '0.0'}; diffuseColor = vec4( vC * mix( 0.8, 1.0, pt.r ), pt.a * ${rain ? 'vF * 0.52' : glow ? 'vF * 0.5' : 'step( 0.5, vF )'} );`,
      raw: PREMUL,
      fLight:
        rain || glow
          ? ''
          : 'reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * diffuseColor.rgb * max( 0.0, -dot( normal, directLight.direction ) ) * 0.7;',
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = rain || glow ? 955 : 40;
    this.mesh.receiveShadow = !rain;
  }
  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}

// ---------- 轮胎印 ----------
export class Trails {
  constructor(max = 900) {
    this.max = max;
    this.i = 0;
    const g = (this.geo = new THREE.BufferGeometry());
    this.p = new Float32Array(max * 12);
    this.al = new Float32Array(max * 4);
    const ix = [];
    for (let i = 0; i < max; i++) ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.al, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute(
      'normal',
      new THREE.BufferAttribute(
        new Float32Array(max * 12).map((_, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    );
    g.setIndex(ix);
    this.mat = patch(
      new THREE.MeshStandardMaterial({
        transparent: true,
        depthWrite: false,
        roughness: 0.9,
        metalness: 0,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -6,
      }),
      {
        key: 'trail',
        vHead: 'attribute float aA; varying float vA;',
        vBegin: 'vA = aA;',
        fHead: 'varying float vA;',
        fColor: 'diffuseColor = vec4( vec3( 0.018 ), vA );',
      },
    );
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 30;
    this.last = new Map();
  }
  /** id 区分前后轮 / 骑手；a 为浓度，0 表示断开 */
  add(id, x, y, z, a, w = 0.022) {
    const l = this.last.get(id);
    if (a <= 0.02) {
      if (l) this.last.delete(id);
      return;
    }
    if (!l) {
      this.last.set(id, { x, y, z, a: 0, lx: 0, lz: 0, has: false });
      return;
    }
    const dx = x - l.x,
      dz = z - l.z,
      d = Math.hypot(dx, dz);
    if (d < 0.16) return;
    if (d > 2) {
      this.last.delete(id);
      return;
    }
    const nx = (-dz / d) * w,
      nz = (dx / d) * w,
      k = this.i++ % this.max,
      p = this.p,
      o = k * 12;
    if (!l.has) {
      l.lx = nx;
      l.lz = nz;
      l.has = true;
    }
    p[o] = l.x - l.lx;
    p[o + 1] = l.y;
    p[o + 2] = l.z - l.lz;
    p[o + 3] = l.x + l.lx;
    p[o + 4] = l.y;
    p[o + 5] = l.z + l.lz;
    p[o + 6] = x - nx;
    p[o + 7] = y;
    p[o + 8] = z - nz;
    p[o + 9] = x + nx;
    p[o + 10] = y;
    p[o + 11] = z + nz;
    this.al[k * 4] = this.al[k * 4 + 1] = l.a;
    this.al[k * 4 + 2] = this.al[k * 4 + 3] = a;
    l.x = x;
    l.y = y;
    l.z = z;
    l.a = a;
    l.lx = nx;
    l.lz = nz;
    this.dirty = true;
  }
  update() {
    if (!this.dirty) return;
    this.dirty = false;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aA.needsUpdate = true;
  }
  clear() {
    this.p.fill(0);
    this.al.fill(0);
    this.last.clear();
    this.dirty = true;
    this.i = 0;
  }
  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}
