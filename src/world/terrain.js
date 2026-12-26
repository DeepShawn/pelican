// 地形：CPU 生成高度图并按赛道开挖 / 填筑，GPU 用几何裁剪图（clipmap）渲染，近处 0.5 m 网格，一直画到 8 km 外。
import * as THREE from 'three';
import { clamp, lerp, sat, smooth, hypot2 } from '../core/math.js';
import { seaLight, seabedFog } from './underwater.js';
import { patch, G } from '../gfx/shared.js';
import { fsMaterial, fsRender } from '../gfx/fsq.js';
import { HALF, FAR_HALF } from './biomes.js';

const N = 1024,
  CELL = (HALF * 2) / N; // 近景：2 m
const FN = 384,
  FCELL = (FAR_HALF * 2) / FN; // 远景：约 43 m
const BLEND_START = HALF - 130,
  BLEND_END = HALF - 10;

// 骑手、地表、植被和水底共用同一段过渡。远景网格在末端镜像延伸，边缘高度连续。
function farIndex(x) {
  const end = FN - 1;
  const f = Math.abs((x / FCELL + FN / 2) % (2 * end));
  return end - Math.abs(f - end);
}
function sample(H, n, x, z) {
  const i = Math.min(x | 0, n - 2),
    j = Math.min(z | 0, n - 2),
    k = j * n + i;
  return lerp(lerp(H[k], H[k + 1], x - i), lerp(H[k + n], H[k + n + 1], x - i), z - j);
}
export const farGridGLSL = /* glsl */ `
  vec2 farGrid(vec2 w) {
    vec2 g = w / ${FCELL.toFixed(8)} + ${FN / 2}.0;
    return ${FN - 1}.0 - abs(mod(g, ${2 * (FN - 1)}.0) - ${FN - 1}.0);
  }`;
export const heightGLSL = /* glsl */ `
  uniform highp sampler2D uH, uHF;
  ${farGridGLSL}
  float gridH(highp sampler2D tex, vec2 g, int last) {
    ivec2 p = min(ivec2(g), ivec2(last - 1));
    vec2 f = g - vec2(p);
    return mix(mix(texelFetch(tex,p,0).r, texelFetch(tex,p+ivec2(1,0),0).r, f.x),
               mix(texelFetch(tex,p+ivec2(0,1),0).r, texelFetch(tex,p+ivec2(1,1),0).r, f.x), f.y);
  }
  float terrainH(vec2 w) {
    float b = smoothstep(${BLEND_START}.0, ${BLEND_END}.0, max(abs(w.x),abs(w.y)));
    float nearH = 0.0;
    if (b < 1.0) nearH = gridH(uH, (w + ${HALF}.0) / ${CELL}.0, ${N - 1});
    if (b <= 0.0) return nearH;
    return mix(nearH, gridH(uHF, farGrid(w), ${FN - 1}), b);
  }`;

/** 编辑器预览用的低分辨率高度场 */
export function previewHeights(fn, size, half) {
  const h = new Float32Array(size * size),
    c = (half * 2) / size;
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) h[j * size + i] = fn(-half + (i + 0.5) * c, -half + (j + 0.5) * c);
  return h;
}

export class Terrain {
  constructor(biome, seed) {
    this.biome = biome;
    this.fn = biome.make(seed);
  }

  async build(track, tick) {
    this.hasTunnel = !!track?.tunnel;
    // 粗网格求值，再双三次插值到 2 m
    const C = N / 2 + 4,
      base = new Float32Array(C * C),
      fn = track?.lift ? (x, z) => this.fn(x, z) + track.lift(x, z) : this.fn;
    for (let j = 0; j < C; j++) {
      const z = -HALF + (j - 1) * CELL * 2;
      for (let i = 0; i < C; i++) base[j * C + i] = fn(-HALF + (i - 1) * CELL * 2, z);
      if ((j & 127) === 127) await tick();
    }
    const H = (this.H = new Float32Array(N * N)),
      cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    for (let j = 0; j < N; j++) {
      const jj = (j >> 1) + 1,
        tz = (j & 1) * 0.5;
      for (let i = 0; i < N; i++) {
        const ii = (i >> 1) + 1,
          tx = (i & 1) * 0.5;
        const row = (r) => {
          const o = r * C + ii;
          return tx ? cr(base[o - 1], base[o], base[o + 1], base[o + 2], 0.5) : base[o];
        };
        H[j * N + i] = tz ? cr(row(jj - 1), row(jj), row(jj + 1), row(jj + 2), 0.5) : row(jj);
      }
    }
    await tick();
    this.ctl = new Uint8Array(N * N * 4);
    for (let i = 3; i < this.ctl.length; i += 4) this.ctl[i] = 255;
    this.roadD = new Float32Array(N * N).fill(1e3);
    if (track) this._carve(track);
    await tick();
    const F = (this.F = new Float32Array(FN * FN));
    for (let j = 0; j < FN; j++)
      for (let i = 0; i < FN; i++) F[j * FN + i] = this.fn(-FAR_HALF + i * FCELL, -FAR_HALF + j * FCELL);
    await tick();
  }

  // 沿赛道修整地形：路基平整，两侧按边坡坡度与自然地形相接；桥梁段保留原地形
  _carve(tr) {
    const { H, roadD } = this,
      inner = tr.hw + 1.7,
      R = inner + 34;
    const LB = new Float32Array(N * N).fill(-1e9),
      UB = new Float32Array(N * N).fill(1e9),
      deck = new Float32Array(N * N).fill(Infinity),
      W = new Float32Array(N * N),
      Y = new Float32Array(N * N);
    const segs = tr.closed ? tr.n : tr.n - 1;
    const cut = 0.95,
      fill = 0.58;
    for (let i = 0; i < segs; i++) {
      const j = tr.i(i + 1);
      const br = tr.bridge[i] && tr.bridge[j];
      const ax = tr.x[i],
        az = tr.z[i],
        dx = tr.x[j] - ax,
        dz = tr.z[j] - az,
        l2 = dx * dx + dz * dz || 1;
      const mx = ax + dx / 2,
        mz = az + dz / 2,
        r = br ? inner + 4 : R;
      const i0 = Math.max(0, Math.floor((mx - r + HALF) / CELL)),
        i1 = Math.min(N - 1, Math.ceil((mx + r + HALF) / CELL)),
        j0 = Math.max(0, Math.floor((mz - r + HALF) / CELL)),
        j1 = Math.min(N - 1, Math.ceil((mz + r + HALF) / CELL));
      for (let gj = j0; gj <= j1; gj++) {
        const wz = -HALF + gj * CELL;
        for (let gi = i0; gi <= i1; gi++) {
          const wx = -HALF + gi * CELL;
          const along = ((wx - ax) * dx + (wz - az) * dz) / l2;
          let t = along;
          if (t < -0.02 || t > 1.02) {
            if (t < -1.2 || t > 2.2) continue;
            t = t < 0 ? 0 : 1;
          }
          const ex = wx - ax - t * dx,
            ez = wz - az - t * dz,
            d = Math.sqrt(ex * ex + ez * ez);
          if (d > r) continue;
          const k = gj * N + gi;
          // 以垂足处的实际桥面限制四周网格。坡道端点的加权均值可能高过下坡一侧，
          // 尤其是桥与土路相接处。立交两层取较低一层。
          if (d < tr.hw + CELL * Math.SQRT2 && (along === t || (!tr.closed && (i === 0 || j === tr.n - 1)))) {
            const lat = clamp(ex * -tr.tz[i] + ez * tr.tx[i], -tr.hw, tr.hw);
            const top = lerp(tr.y[i], tr.y[j], t) - lat * Math.tan(lerp(tr.bank[i], tr.bank[j], t)) - 0.012 * Math.abs(lat);
            deck[k] = Math.min(deck[k], top - 0.23);
          }
          if (br) {
            if (d < inner + 3) {
              const y = lerp(tr.y[i], tr.y[j], t);
              if (H[k] > y - 1.6) UB[k] = Math.min(UB[k], y - 1.6 + Math.max(0, d - inner) * 0.5);
              if (tr.tunnel?.[i]) {
                // A 通道存水面与隧道相交处的边界，避免海面穿过进出口。
                const { radius: r, wall, arch } = tr.tube;
                const roof = y + wall + arch * Math.sqrt(sat(1 - (d / r) ** 2));
                const outside = Math.max(d - r, y - 0.75, -roof - 0.5);
                this.ctl[k * 4 + 3] = Math.min(this.ctl[k * 4 + 3], Math.round(255 * sat(0.5 + outside / 4)));
              }
            }
            continue;
          }
          const lat = ex * -tr.tz[i] + ez * tr.tx[i],
            y = lerp(tr.y[i], tr.y[j], t) - clamp(lat, -inner, inner) * Math.tan(tr.bank[i]);
          if (d < roadD[k]) roadD[k] = d;
          if (d < inner) {
            const w = 1 / (d * d + 0.4) ** 2;
            W[k] += w;
            Y[k] += w * y;
          } else {
            const e = d - inner;
            if (y - fill * e > LB[k]) LB[k] = y - fill * e;
            if (y + cut * e < UB[k]) UB[k] = y + cut * e;
          }
        }
      }
    }
    const hw = tr.hw,
      sm = (a, b, k) => {
        const h = sat(0.5 + (0.5 * (b - a)) / k);
        return lerp(b, a, h) - k * h * (1 - h);
      };
    for (let k = 0; k < N * N; k++) {
      if (W[k] > 0) {
        const d = roadD[k];
        H[k] = Y[k] / W[k] - (d < hw - 0.4 ? 0.42 : lerp(0.42, 0.1, smooth(hw - 0.4, hw + 1.2, d)));
      } else if (LB[k] > -1e8 || UB[k] < 1e8) {
        let h = H[k];
        const lb = LB[k],
          ub = UB[k];
        if (lb > ub) h = (lb + ub) / 2;
        else {
          h = -sm(-h, -lb, 1.1);
          h = sm(h, ub, 1.1);
        }
        H[k] = h;
      }
      H[k] = Math.min(H[k], deck[k]);
      const c = this.ctl,
        d = roadD[k];
      if (d < 60) c[k * 4] = Math.round(255 * sat(1 - (d - hw) / 7));
    }
  }

  heightAt(x, z) {
    const d = Math.max(Math.abs(x), Math.abs(z));
    const near = d < BLEND_END ? sample(this.H, N, (x + HALF) / CELL, (z + HALF) / CELL) : 0;
    if (d <= BLEND_START) return near;
    const far = sample(this.F, FN, farIndex(x), farIndex(z));
    return lerp(near, far, smooth(BLEND_START, BLEND_END, d));
  }
  normalAt(x, z, out = { x: 0, y: 1, z: 0 }) {
    const e = 1.5,
      hx = this.heightAt(x + e, z) - this.heightAt(x - e, z),
      hz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    const l = Math.hypot(hx, 2 * e, hz);
    out.x = -hx / l;
    out.y = (2 * e) / l;
    out.z = -hz / l;
    return out;
  }
  slopeAt(x, z) {
    return 1 - this.normalAt(x, z, this._n || (this._n = {})).y;
  }
  roadDist(x, z) {
    const i = Math.round((x + HALF) / CELL),
      j = Math.round((z + HALF) / CELL);
    return i < 0 || j < 0 || i >= N || j >= N ? 1e3 : this.roadD[j * N + i];
  }
  /** 在控制图 G 通道累加树冠覆盖 */
  splatCanopy(x, z, r, k) {
    const c = this.ctl,
      i0 = Math.max(0, Math.floor((x - r + HALF) / CELL)),
      i1 = Math.min(N - 1, Math.ceil((x + r + HALF) / CELL)),
      j0 = Math.max(0, Math.floor((z - r + HALF) / CELL)),
      j1 = Math.min(N - 1, Math.ceil((z + r + HALF) / CELL));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const d = hypot2(-HALF + i * CELL - x, -HALF + j * CELL - z) / r;
        if (d < 1) {
          const q = (j * N + i) * 4 + 1;
          c[q] = Math.min(255, c[q] + 255 * k * (1 - d * d));
        }
      }
  }

  /** 路灯光池：写入控制图 B 通道，夜间由共享光照读取 */
  splatLight(x, z, r, k) {
    const c = this.ctl,
      i0 = Math.max(0, Math.floor((x - r + HALF) / CELL)),
      i1 = Math.min(N - 1, Math.ceil((x + r + HALF) / CELL)),
      j0 = Math.max(0, Math.floor((z - r + HALF) / CELL)),
      j1 = Math.min(N - 1, Math.ceil((z + r + HALF) / CELL));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(-HALF + i * CELL - x, -HALF + j * CELL - z) / r;
        if (d < 1) {
          const q = (j * N + i) * 4 + 2;
          c[q] = Math.min(255, c[q] + (255 * k * (1 - d) * (1 - d)) / (1 + 5 * d * d));
        }
      }
  }
  /** 整平房基：半径 r 内取高度 y，向外过渡；不动路基 */
  flatten(x, z, r, y, keep) {
    const R = r * 1.9,
      H = this.H,
      i0 = Math.max(0, Math.floor((x - R + HALF) / CELL)),
      i1 = Math.min(N - 1, Math.ceil((x + R + HALF) / CELL)),
      j0 = Math.max(0, Math.floor((z - R + HALF) / CELL)),
      j1 = Math.min(N - 1, Math.ceil((z + R + HALF) / CELL));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const k = j * N + i,
          d = Math.hypot(-HALF + i * CELL - x, -HALF + j * CELL - z);
        if (d > R) continue;
        const w = (1 - smooth(r, R, d)) * smooth(keep, keep + 5, this.roadD[k]);
        H[k] = lerp(H[k], y, w);
      }
  }

  // ---------- GPU ----------
  initGPU(app, tex) {
    const r = app.renderer,
      q = app.q;
    this.app = app;
    const fl = (d, n) => {
      const t = new THREE.DataTexture(d, n, n, THREE.RedFormat, THREE.FloatType);
      t.needsUpdate = true;
      return t;
    };
    this.hTex = fl(this.H, N);
    this.fTex = fl(this.F, FN);
    this.ctlTex = new THREE.DataTexture(this.ctl, N, N);
    this.ctlTex.minFilter = THREE.LinearMipmapLinearFilter;
    this.ctlTex.magFilter = THREE.LinearFilter;
    this.ctlTex.generateMipmaps = true;
    this.ctlTex.needsUpdate = true;
    const mkN = (tex, n, cell) => {
      const t = new THREE.WebGLRenderTarget(n, n, {
        type: THREE.HalfFloatType,
        format: THREE.RGFormat,
        depthBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        anisotropy: 4,
      });
      const m = fsMaterial(
        `precision highp float; uniform highp sampler2D tH; uniform float uC; float h( ivec2 p ) { return texelFetch( tH, clamp( p, ivec2( 0 ), ivec2( ${n - 1} ) ), 0 ).r; } void main() { ivec2 p = ivec2( gl_FragCoord.xy ); vec3 n = normalize( vec3( h( p - ivec2( 1, 0 ) ) - h( p + ivec2( 1, 0 ) ), 2.0 * uC, h( p - ivec2( 0, 1 ) ) - h( p + ivec2( 0, 1 ) ) ) ); gl_FragColor = vec4( n.x, n.z, 0.0, 1.0 ); }`,
        { tH: { value: tex }, uC: { value: cell } },
      );
      fsRender(r, m, t);
      m.dispose();
      return t;
    };
    this.nRT = mkN(this.hTex, N, CELL);
    this.fnRT = mkN(this.fTex, FN, FCELL);
    this.shadeRT = new THREE.WebGLRenderTarget(N, N, {
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.shadeMat = fsMaterial(
      /* glsl */ `precision highp float; varying vec2 vUv; uniform highp sampler2D tH, tF; uniform sampler2D tC; uniform vec3 uS; uniform float uTree;
      float hn( vec2 w ) { vec2 g = ( w + ${HALF}.0 ) / ${CELL}.0; vec2 i = floor( g ), f = g - i; ivec2 p = clamp( ivec2( i ), ivec2( 0 ), ivec2( ${N - 2} ) ); return mix( mix( texelFetch( tH, p, 0 ).r, texelFetch( tH, p + ivec2( 1, 0 ), 0 ).r, f.x ), mix( texelFetch( tH, p + ivec2( 0, 1 ), 0 ).r, texelFetch( tH, p + ivec2( 1, 1 ), 0 ).r, f.x ), f.y ); }
      float hf( vec2 w ) { vec2 g = ( w + ${FAR_HALF}.0 ) / ${FCELL.toFixed(6)}; vec2 i = floor( g ), f = g - i; ivec2 p = clamp( ivec2( i ), ivec2( 0 ), ivec2( ${FN - 2} ) ); return mix( mix( texelFetch( tF, p, 0 ).r, texelFetch( tF, p + ivec2( 1, 0 ), 0 ).r, f.x ), mix( texelFetch( tF, p + ivec2( 0, 1 ), 0 ).r, texelFetch( tF, p + ivec2( 1, 1 ), 0 ).r, f.x ), f.y ); }
      float ht( vec2 w ) { vec2 a = abs( w ); return max( a.x, a.y ) < ${HALF - 6}.0 ? hn( w ) : hf( w ); }
      void main() { vec2 w = vUv * ${HALF * 2}.0 - ${HALF}.0 - ${(CELL / 2).toFixed(2)}; float h0 = max( ht( w ), 0.0 ) + 0.35; vec2 sd = uS.xz / max( length( uS.xz ), 1e-3 ); float tl = uS.y / max( length( uS.xz ), 1e-3 ); float vis = 1.0, t = 3.0;
        for ( int i = 0; i < 56; i ++ ) { float dh = h0 + t * tl - ht( w + sd * t ); vis = min( vis, 0.5 + 0.5 * dh / ( 0.035 * t + 0.25 ) ); t *= 1.115; t += 1.2; if ( vis <= 0.0 || t > 5200.0 ) break; }
        vis = smoothstep( 0.0, 1.0, clamp( vis, 0.0, 1.0 ) );
        float ao = 0.0; for ( int k = 0; k < 8; k ++ ) { float a = float( k ) * 0.7853982 + 0.3; vec2 d = vec2( cos( a ), sin( a ) ); float m = 0.0, r = 5.0; for ( int j = 0; j < 5; j ++ ) { m = max( m, ( ht( w + d * r ) - h0 ) / r ); r *= 2.1; } ao += 1.0 - m / sqrt( 1.0 + m * m ); } ao = ao / 8.0;
        float off = min( uTree * 0.55 / max( tl, 0.12 ), 40.0 ); float c = texture2D( tC, vUv + sd * off / ${HALF * 2}.0 ).g; float cc = texture2D( tC, vUv ).g;
        gl_FragColor = vec4( vis, clamp( c * 1.15, 0.0, 1.0 ), ao * ( 1.0 - 0.42 * cc ), texture2D( tC, vUv ).b ); }`,
      {
        tH: { value: this.hTex },
        tF: { value: this.fTex },
        tC: { value: this.ctlTex },
        uS: { value: new THREE.Vector3() },
        uTree: { value: 9 },
      },
    );
    this._mesh(app, tex, q);
  }
  /** 太阳移动或树木种好后更新远影 */
  updateShade() {
    this.shadeMat.uniforms.uS.value.copy(G.uSunDir.value);
    fsRender(this.app.renderer, this.shadeMat, this.shadeRT);
    G.uShadeTex.value = this.shadeRT.texture;
    G.uShadeXf.value.set(1 / (HALF * 2), 0.5, this.app.q.shadowFar, 0);
  }

  _mesh(app, tex, q) {
    const b = this.biome,
      GN = q.terrainGrid,
      half = GN / 2,
      group = (this.group = new THREE.Group());
    group.name = 'terrain';
    const mk = (hole) => {
      const pos = [],
        idx = [];
      for (let j = 0; j <= GN; j++) for (let i = 0; i <= GN; i++) pos.push(i - half, 0, j - half);
      const h = GN / 4 - 1;
      for (let j = 0; j < GN; j++)
        for (let i = 0; i < GN; i++) {
          const x = i - half,
            z = j - half;
          if (hole && x >= -h && x < h && z >= -h && z < h) continue;
          const a = j * (GN + 1) + i,
            c = a + GN + 1;
          if ((i + j) & 1) idx.push(a, c, a + 1, a + 1, c, c + 1);
          else idx.push(a, c, c + 1, a, c + 1, a + 1);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
      return g;
    };
    const g0 = mk(false),
      g1 = mk(true);
    const L = b.layers,
      T = b.tint;
    const v3 = (a) => new THREE.Vector3(...a);
    const uni = (this.uni = {
      uH: { value: this.hTex },
      uHF: { value: this.fTex },
      uHN: { value: this.nRT.texture },
      uHFN: { value: this.fnRT.texture },
      uCtl: { value: this.ctlTex },
      uAlb: { value: tex.map },
      uNrm: { value: tex.nrm },
      uTG: { value: v3(T.grass) },
      uTD: { value: v3(T.dry) },
      uTR: { value: v3(T.rock) },
      uTS: { value: v3(T.shore) },
      uPar: { value: new THREE.Vector4(b.shoreH, b.snowH, b.dryness, b.strata || 0) },
      uForest: { value: v3(b.farForest || [0.035, 0.062, 0.022]) },
      uForestK: { value: b.farForestK ?? 1 },
    });
    const vHead = heightGLSL;
    const vBegin = /* glsl */ `
      { vec2 gp = position.xz; float sp = modelMatrix[ 0 ][ 0 ]; vec2 org = modelMatrix[ 3 ].xz, w = org + gp * sp; float e = max( abs( w.x - cameraPosition.x ), abs( w.y - cameraPosition.z ) ) / ( sp * ${half}.0 ); float mo = clamp( ( e - 0.70 ) / 0.20, 0.0, 1.0 ); w -= mod( gp, 2.0 ) * sp * mo; float y = terrainH( w );
        float ed = max( abs( gp.x ), abs( gp.y ) ); if ( sp > ${(q.terrainStep * 1.5).toFixed(2)} && ed < ${(half * 0.5).toFixed(1)} ) y -= sp * 0.18; transformed = vec3( ( w.x - org.x ) / sp, y, ( w.y - org.y ) / sp ); }`;
    this.mat = patch(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), {
      key: 'terrain' + JSON.stringify([L, b.strata, q.terrainDetail, this.hasTunnel]),
      uniforms: uni,
      vHead,
      vNormal: 'objectNormal = vec3( 0.0, 1.0, 0.0 );',
      vBegin,
      fHead: /* glsl */ `
        ${this.hasTunnel ? seaLight : ''}
        ${farGridGLSL}
        precision highp sampler2DArray; uniform sampler2DArray uAlb, uNrm; uniform sampler2D uHN, uHFN, uCtl; uniform vec3 uTG, uTD, uTR, uTS, uForest; uniform vec4 uPar; uniform float uForestK;
        vec3 gTN; float gTR, gTA;
        void lay( vec2 uv, vec2 dx, vec2 dy, float layer, vec3 tint, float w, inout vec3 c, inout vec3 n, inout float r, inout float a, inout float ws, float far ) {
          vec4 s = textureGrad( uAlb, vec3( uv, layer ), dx, dy ); vec4 m = textureGrad( uNrm, vec3( uv, layer ), dx, dy );
          if ( far > 0.0 ) { vec4 s2 = textureGrad( uAlb, vec3( uv * 0.137 + 0.31, layer ), dx * 0.137, dy * 0.137 ); vec4 m2 = textureGrad( uNrm, vec3( uv * 0.137 + 0.31, layer ), dx * 0.137, dy * 0.137 ); s = mix( s, s2, far ); m = mix( m, m2, far ); }
          float k = w * ( 0.25 + 1.5 * s.a ); k *= k; c += s.rgb * s.rgb * tint * k; n += vec3( m.x * 2.0 - 1.0, 0.0, m.y * 2.0 - 1.0 ) * k; r += m.z * k; a += m.w * k; ws += k; }`,
      fColor: /* glsl */ `
        vec3 wp = cameraPosition + vFogRay; float dist = length( vFogRay );
        float nearK = 1.0 - smoothstep( ${BLEND_START}.0, ${BLEND_END}.0, max( abs( wp.x ), abs( wp.z ) ) ); vec2 uvn = ( wp.xz + ${HALF}.0 ) / ${HALF * 2}.0 + ${0.5 / N}; vec2 uvf = (farGrid(wp.xz) + 0.5) / ${FN}.0;
        vec2 nx = vec2( 0.0 ); vec4 ctl = vec4( 0.0 ); if ( nearK < 1.0 ) nx = texture2D( uHFN, uvf ).xy; if ( nearK > 0.0 ) { nx = mix( nx, texture2D( uHN, uvn ).xy, nearK ); ctl = texture2D( uCtl, uvn ) * nearK; }
        if ( nearK < 1.0 ) { // 远山：用山脊噪声补出 43 m 网格丢掉的沟壑
          vec2 fq = wp.xz * 0.00115; const float e = 0.0011; vec2 g = vec2( 0.0 ); float am = 1.0; for ( int o = 0; o < 3; o ++ ) { float a0 = abs( texture2D( uNoiseTex, fq ).r - 0.5 ), ax = abs( texture2D( uNoiseTex, fq + vec2( e, 0.0 ) ).r - 0.5 ), ay = abs( texture2D( uNoiseTex, fq + vec2( 0.0, e ) ).r - 0.5 ); g += vec2( ax - a0, ay - a0 ) * am; fq = fq * 2.17 + 0.31; am *= 0.72; }
          nx = clamp( nx + g * 9.0 * ( 1.0 - nearK ) * smoothstep( 30.0, 260.0, wp.y ), -0.92, 0.92 ); }
        vec3 Nw = normalize( vec3( nx.x, sqrt( max( 0.0, 1.0 - dot( nx, nx ) ) ), nx.y ) ); float slope = ( 1.0 - Nw.y ) * mix( 1.55, 1.0, nearK );
        vec4 ma = texture2D( uNoiseTex, wp.xz * 0.0047 ), mb = texture2D( uNoiseTex, wp.xz * 0.031 + 0.37 ), mc = texture2D( uNoiseTex, wp.xz * 0.17 );
        float wR = smoothstep( 0.17, 0.36, slope + ( mb.g - 0.5 ) * 0.20 + ( mc.r - 0.5 ) * 0.06 ); wR = max( wR, (1.0 - smoothstep( -5.0, -0.8, wp.y )) * 0.35 );
        // 无水地貌的 shoreH 为负值，不能用作沙滩混合高度。
        float beach = uPar.x * 0.42;
        float shore = max(beach + 0.08, uPar.x + (mb.r - 0.5) * 2.2);
        float wS = uPar.x > 0.0 ? (1.0 - smoothstep(beach, shore, wp.y)) * (1.0 - wR) : 0.0;
        float wP = smoothstep( uPar.y - 26.0, uPar.y + 30.0, wp.y + ( mb.r - 0.5 ) * 46.0 + ( ma.g - 0.5 ) * 80.0 ) * ( 1.0 - smoothstep( 0.30, 0.52, slope ) );
        float wF = ctl.g * smoothstep( 0.25, 0.6, ctl.g + ( mc.g - 0.5 ) * 0.5 ) * ( 1.0 - wR ) * ( 1.0 - wS );
        float wD = smoothstep( 0.78 - uPar.z * 0.42, 1.02 - uPar.z * 0.42, ma.r * 0.58 + mb.b * 0.30 + mc.b * 0.12 ) * ( 1.0 - wR ) * ( 1.0 - wS );
        float wG = smoothstep( 0.52, 0.86, ctl.r + ( mc.g - 0.5 ) * 0.42 ) * ( 1.0 - wS * 0.5 );
        float g0 = ( 1.0 - wR ) * ( 1.0 - wS ) * ( 1.0 - wD ) * ( 1.0 - wF * 0.85 ), g1 = wD * ( 1.0 - wF * 0.7 );
        float inv = 1.0 - wG; g0 *= inv; g1 *= inv; wR *= inv; wS *= inv; wF *= inv; float ip = 1.0 - wP; g0 *= ip; g1 *= ip; wR *= ip; wF *= ip; wS *= ip;
        vec2 uv = wp.xz / 2.6, dx = dFdx( uv ), dy = dFdy( uv ); float far = smoothstep( 14.0, 70.0, dist ); vec3 c = vec3( 0.0 ), nn = vec3( 0.0 ); float rr = 0.0, aa = 0.0, ws = 1e-4;
        float lush = 0.80 + 0.45 * ma.g; vec3 tg = uTG * mix( vec3( 1.06, 0.98, 0.80 ), vec3( 0.90, 1.05, 1.0 ), ma.b ) * lush;
        if ( g0 > 0.01 ) lay( uv, dx, dy, ${L.ground}.0, tg, g0, c, nn, rr, aa, ws, far );
        if ( g1 > 0.01 ) lay( uv, dx, dy, ${L.ground2}.0, uTD * ( 0.85 + 0.3 * ma.g ), g1, c, nn, rr, aa, ws, far );
        if ( wF > 0.01 ) lay( uv * 0.9, dx * 0.9, dy * 0.9, ${L.floor}.0, vec3( 0.86, 0.80, 0.70 ), wF, c, nn, rr, aa, ws, far );
        if ( wS > 0.01 ) lay( uv * 0.8, dx * 0.8, dy * 0.8, ${L.shore}.0, uTS, wS, c, nn, rr, aa, ws, far );
        if ( wG > 0.01 ) lay( uv * 1.9, dx * 1.9, dy * 1.9, ${L.road}.0, vec3( 0.92, 0.88, 0.80 ), wG, c, nn, rr, aa, ws, far );
        if ( wP > 0.01 ) lay( uv * 0.7, dx * 0.7, dy * 0.7, 7.0, vec3( 1.0 ), wP, c, nn, rr, aa, ws, far );
        if ( wR > 0.01 ) { // 陡坡岩石：侧向投影，避免纹理拉伸
          vec3 an = abs( Nw ); vec3 q = wp / 5.2; vec3 qx = dFdx( q ), qy = dFdy( q ); float kx = an.x / ( an.x + an.z + 1e-3 ); kx = smoothstep( 0.3, 0.7, kx );
          vec3 rt = uTR * ( 0.78 + 0.5 * mb.r ); if ( uPar.w > 0.0 ) { float bd = texture2D( uNoiseTex, vec2( wp.y * 0.021 + ma.r * 0.10, 0.5 ) ).g; float bd2 = texture2D( uNoiseTex, vec2( wp.y * 0.11 + ma.g * 0.05, 0.2 ) ).r; rt *= mix( vec3( 0.72, 0.60, 0.55 ), vec3( 1.22, 1.14, 1.02 ), smoothstep( 0.32, 0.68, bd * 0.6 + bd2 * 0.4 ) ); }
          vec3 c2 = vec3( 0.0 ), n2 = vec3( 0.0 ); float r2 = 0.0, a2 = 0.0, w2 = 1e-4; float up = smoothstep( 0.62, 0.86, Nw.y );
          if ( up > 0.01 ) lay( q.xz, qx.xz, qy.xz, ${L.slope}.0, rt, up, c2, n2, r2, a2, w2, far );
          if ( up < 0.99 ) { vec3 ca = vec3( 0.0 ), na = vec3( 0.0 ); float ra = 0.0, ab = 0.0, wa = 1e-4;
            if ( kx > 0.01 ) { vec3 ns = vec3( 0.0 ); lay( q.zy, qx.zy, qy.zy, ${L.slope}.0, rt, kx, ca, ns, ra, ab, wa, far ); na += vec3( 0.0, ns.z, ns.x ); }
            if ( kx < 0.99 ) { vec3 ns = vec3( 0.0 ); lay( q.xy, qx.xy, qy.xy, ${L.slope}.0, rt, 1.0 - kx, ca, ns, ra, ab, wa, far ); na += vec3( ns.x, ns.z, 0.0 ); }
            float kk = ( 1.0 - up ) * ( 1.0 - up ) / wa; c2 += ca * kk; n2 += na * kk; r2 += ra * kk; a2 += ab * kk; w2 += ( 1.0 - up ) * ( 1.0 - up ); }
          float kk = wR * wR * 1.6; c += c2 / w2 * kk; nn += n2 / w2 * kk; rr += r2 / w2 * kk; aa += a2 / w2 * kk; ws += kk; }
        c /= ws; nn /= ws; gTR = rr / ws; gTA = aa / ws;
        // 远处山林用颜色近似
        float fm = uForestK * smoothstep( 380.0, 900.0, dist ) * smoothstep( 0.36, 0.56, ma.r * 0.7 + mb.r * 0.3 ) * smoothstep( uPar.x + 1.0, uPar.x + 7.0, wp.y ) * ( 1.0 - smoothstep( 0.30, 0.45, slope ) ) * ( 1.0 - smoothstep( uPar.y - 60.0, uPar.y + 10.0, wp.y ) ) * ( 1.0 - ctl.r );
        c = mix( c, uForest * ( 0.55 + 1.1 * mb.g ), fm * 0.88 );
        c *= 0.80 + 0.42 * mb.r; 
        // 远处的路面直接画在地形上，避免粗网格盖住路带
        float rdK = smoothstep( 0.90, 0.985, ctl.r ) * smoothstep( 70.0, 160.0, dist ); c = mix( c, vec3( 0.088, 0.09, 0.094 ), rdK );
        // 水边湿润
        float wet = max( (1.0 - smoothstep( 0.05, 0.55, wp.y )) * step(0.0,uPar.x), uWet * 0.75 ); c *= mix( 1.0, 0.52, wet ); gTR = mix( gTR, 0.38, wet * 0.8 );
        float det = 1.0 - smoothstep( 90.0, 420.0, dist ); gTN = normalize( Nw + nn * ( 0.35 + 0.75 * det ) ); diffuseColor.rgb = c * mix( 1.0, gTA, 0.65 );`,
      fEnd: this.hasTunnel
        ? /* glsl */ `
        if (wp.y < 0. && cameraPosition.y < 4.) {
          vec3 light = vec3(0.26,0.72,0.78) * (0.73 + 1.25 * caustic(wp));
          outgoingLight *= mix(light,vec3(1.),smoothstep(1.,4.,cameraPosition.y));
        }`
        : '',
      raw: this.hasTunnel ? seabedFog : null,
      fRough: 'roughnessFactor = gTR;',
      fNormal: 'normal = normalize( ( viewMatrix * vec4( gTN, 0.0 ) ).xyz );',
      fLight: /* glsl */ `{ float amb = texture2D( uShadeTex, wp.xz * uShadeXf.x + uShadeXf.y ).b; amb = mix( 1.0, amb, nearK ); reflectedLight.indirectDiffuse *= amb * mix( 1.0, gTA, 0.6 ); reflectedLight.indirectSpecular *= amb * gTA; }`,
    });
    this.levels = [];
    const n = q.terrainLevels;
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(k === 0 ? g0 : g1, this.mat);
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.renderOrder = k;
      m.userData.s = q.terrainStep * 2 ** k;
      m.matrixAutoUpdate = false;
      group.add(m);
      this.levels.push(m);
    }
  }
  // 每级网格吸附到自身两倍间距，避免顶点游移；位置与间距直接编码在模型矩阵里
  update(cam) {
    for (const m of this.levels) {
      const s = m.userData.s,
        s2 = s * 2;
      m.position.set(Math.round(cam.x / s2) * s2, 0, Math.round(cam.z / s2) * s2);
      m.scale.set(s, 1, s);
      m.updateMatrix();
    }
  }
  dispose() {
    [this.hTex, this.fTex, this.ctlTex, this.nRT, this.fnRT, this.shadeRT, this.shadeMat, this.mat].forEach((t) => t?.dispose());
    this.levels?.slice(0, 2).forEach((m) => m.geometry.dispose());
  }
}
export { N as TN, CELL as TCELL };
