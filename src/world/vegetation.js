// 植被：带种子的散布 → 近景实体 / 中景简模 / 远景替身三级 LOD（抖动淡入淡出）+ 跟随镜头的草地与野花。
import * as THREE from 'three';
import { RNG, Noise, hash2, clamp, lerp, sat, smooth, TAU, mod } from '../core/math.js';
import { patch, G } from '../gfx/shared.js';
import { leafAtlas, SPECIES } from './foliage.js';
import { HALF } from './biomes.js';
import { TN, TCELL } from './terrain.js';

const WIND = /* glsl */ `
  vec2 windAt( vec2 p ) { float g = textureLod( uNoiseTex, p * 0.0042 - uWind.xy * uWind.w * 0.030, 0.0 ).r; float g2 = textureLod( uNoiseTex, p * 0.021 - uWind.xy * uWind.w * 0.11, 0.0 ).g; return uWind.xy * uWind.z * ( 0.20 + 1.1 * smoothstep( 0.25, 0.8, g ) + 0.35 * ( g2 - 0.5 ) ); }
`;
const IGN = 'float ign = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );';
const NV = 8; // 替身视角数

function rockGeo(seed, det) {
  const g = new THREE.IcosahedronGeometry(1, det),
    p = g.attributes.position,
    n = new Noise(seed),
    r = new RNG(seed),
    pl = [];
  for (let i = 0; i < 9; i++) {
    const a = r.range(0, TAU),
      y = r.range(-0.5, 1),
      q = Math.sqrt(1 - y * y);
    pl.push([Math.cos(a) * q, y, Math.sin(a) * q, r.range(0.62, 0.9)]);
  }
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    for (const [a, b, c, d] of pl) {
      const k = x * a + y * b + z * c - d;
      if (k > 0) {
        x -= a * k * 0.9;
        y -= b * k * 0.9;
        z -= c * k * 0.9;
      }
    }
    const f = 1 + 0.16 * n.fbm(x * 1.7 + y, z * 1.7 - y, 3);
    p.setXYZ(i, x * f, y * f * 0.72, z * f * 0.86);
  }
  // 合并重复顶点以得到较平滑的法线
  const m = new Map(),
    idx = [],
    P = [];
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!m.has(k)) {
      m.set(k, P.length / 3);
      P.push(p.getX(i), p.getY(i), p.getZ(i));
    }
    idx.push(m.get(k));
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  o.setIndex(idx);
  o.computeVertexNormals();
  o.addGroup(0, idx.length, 0);
  g.dispose();
  return o;
}

export class Vegetation {
  constructor(app, biome, terrain, track, texgen, seed) {
    Object.assign(this, { app, biome, terr: terrain, track, tg: texgen, seed });
    this.group = new THREE.Group();
    this.group.name = 'veg';
    this.disposables = [];
    this.trees = [];
  }

  // ---------------- 散布 ----------------
  async plant(avoid, tick) {
    const { biome: b, terr, track: tr, app } = this,
      q = app.q,
      r = new RNG(this.seed * 7 + 3),
      n = new Noise(this.seed + 1234),
      n2 = new Noise(this.seed + 77);
    const hw = tr ? tr.hw : 3.5;
    const M = (this.mask = new Uint8Array(TN * TN));
    const stamp = (x, z, R) => {
      const c = Math.ceil(R / TCELL),
        i = Math.round((x + HALF) / TCELL),
        j = Math.round((z + HALF) / TCELL);
      for (let a = -c; a <= c; a++)
        for (let e = -c; e <= c; e++)
          if (a * a + e * e <= (R / TCELL) ** 2) {
            const u = i + a,
              v = j + e;
            if (u >= 0 && v >= 0 && u < TN && v < TN) M[v * TN + u] = 1;
          }
    };
    if (tr) for (let i = 0; i < tr.n; i++) stamp(tr.x[i], tr.z[i], hw + (tr.bridge[i] ? 4.6 : 2.7));
    for (const a of avoid) stamp(a.x, a.z, a.r);
    const blocked = (x, z) => {
      const i = Math.round((x + HALF) / TCELL),
        j = Math.round((z + HALF) / TCELL);
      return i < 2 || j < 2 || i > TN - 3 || j > TN - 3 || M[j * TN + i];
    };
    const names = b.trees.map((t) => t[0]);
    this.names = names;
    const T = this.trees;
    const nn = {};
    const add = (sp, x, z, s, tint) => {
      T.push({ sp, x, z, y: terr.heightAt(x, z), s, r: r.range(0, TAU), t: tint });
    };
    const tintOf = () => {
      const k = r.range(0.8, 1.16),
        h = r.range(-0.1, 0.1);
      return [k * (1 + h), k, k * (1 - h * 0.6)];
    };
    // 行道树
    const av = b.avenue;
    if (av && tr)
      for (const side of [-1, 1]) {
        let s = r.range(4, 10);
        while (s < tr.len - 6) {
          const i = tr.i(Math.round(s / tr.ds)),
            g = n.get(s / 210 + side * 3.3, side * 7.7) * 0.5 + 0.5;
          if (g < av.p + 0.12 && !tr.bridge[i] && !tr.over[i]) {
            const kind = av.sp[Math.floor((n2.get(s / 330 + 9, side) * 0.5 + 0.5) * av.sp.length * 0.999)] || av.sp[0],
              sp = names.indexOf(kind);
            const off = hw + (kind === 'cypress' ? 2.9 : 3.5) + r.range(0, 0.9),
              x = tr.x[i] - tr.tz[i] * side * off,
              z = tr.z[i] + tr.tx[i] * side * off,
              y = terr.heightAt(x, z);
            const o = tr.locate(x, z, -1, {});
            if (
              sp >= 0 &&
              !blocked(x, z) &&
              Math.abs(o.lat) > hw + 2.6 &&
              y > (b.water ? 0.8 : -9) &&
              terr.slopeAt(x, z) < 0.22
            ) {
              add(sp, x, z, b.treeScale * r.range(0.88, 1.14), tintOf());
              stamp(x, z, 2.6);
            }
          }
          s += av.gap * r.range(0.86, 1.2);
        }
      }
    // 林地
    const F = b.forest,
      C = F.cell,
      cnt = Math.floor((HALF * 2) / C);
    const wsum = b.trees.filter((t) => !SPECIES[t[0]].bush).reduce((a, t) => a + t[1], 0) || 1;
    for (let j = 0; j < cnt; j++) {
      if ((j & 31) === 31) await tick();
      for (let i = 0; i < cnt; i++) {
        const h = hash2(i, j, this.seed),
          x = -HALF + (i + 0.15 + 0.7 * hash2(i, j, this.seed + 1)) * C,
          z = -HALF + (j + 0.15 + 0.7 * hash2(i, j, this.seed + 2)) * C;
        const f = F.base + (1 - F.base) * smooth(F.lo, F.hi, n.fbm(x / F.s, z / F.s, 3));
        let d = f * b.treeDensity;
        if (h > d * 1.5) continue;
        if (blocked(x, z)) continue;
        const y = terr.heightAt(x, z);
        if (b.water && y < b.shoreH + 0.5) continue;
        const rd = terr.roadDist(x, z);
        if (rd < 60) d *= 1.35;
        else if (h > d * q.trees) continue;
        if (h > d) continue;
        const sl = terr.slopeAt(x, z);
        if (sl > 0.24) continue;
        if (y > b.snowH - 30 - 20 * n2.get(x / 40, z / 40)) continue;
        let u = hash2(i, j, this.seed + 3) * wsum,
          sp = -1;
        const cl = 0.55 * n2.get(x / 90 + 4, z / 90);
        u = mod(u + cl * wsum, wsum);
        for (let k = 0; k < b.trees.length; k++) {
          if (SPECIES[b.trees[k][0]].bush) continue;
          u -= b.trees[k][1];
          if (u <= 0) {
            sp = k;
            break;
          }
        }
        if (sp < 0) continue;
        add(sp, x, z, b.treeScale * lerp(0.62, 1.22, Math.pow(r.next(), 0.75)), tintOf());
      }
    }
    // 灌木与岩石：靠近路边多一些
    const bk = names.findIndex((k) => SPECIES[k].bush);
    this.rockSp = names.length;
    const RC = 5.2,
      rc = Math.floor((HALF * 2) / RC);
    const rocky = b.strata ? 0.1 : 0.035;
    for (let j = 0; j < rc; j++) {
      if ((j & 31) === 31) await tick();
      for (let i = 0; i < rc; i++) {
        const h = hash2(i, j, this.seed + 11);
        if (h > 0.3) continue;
        const x = -HALF + (i + hash2(i, j, this.seed + 12)) * RC,
          z = -HALF + (j + hash2(i, j, this.seed + 13)) * RC;
        const rd = terr.roadDist(x, z);
        if (blocked(x, z) && rd < hw + 2.2) continue;
        if (blocked(x, z) && M[Math.round((z + HALF) / TCELL) * TN + Math.round((x + HALF) / TCELL)]) continue;
        const y = terr.heightAt(x, z),
          sl = terr.slopeAt(x, z);
        const nr = rd < 40 ? 1 : 0.45 * q.trees;
        if (h < rocky * nr * (sl > 0.12 ? 2.4 : 1) * (y < b.shoreH + 0.4 && y > -1.2 ? 2.6 : 1) && y > -1.5) {
          const s = Math.pow(r.next(), 2.6) * (rd < 14 ? 0.7 : 1.9) + 0.18;
          const k = r.range(0.8, 1.15);
          T.push({ sp: this.rockSp + ((h * 1e4) & 1), x, z, y: y - s * 0.18, s, r: r.range(0, TAU), t: [k, k, k] });
        } else if (
          bk >= 0 &&
          h > 0.11 &&
          h < 0.11 + b.trees[bk][1] * 0.17 * nr * (0.4 + f01(n.fbm(x / 60, z / 60, 2))) &&
          y > (b.water ? b.shoreH + 0.2 : -9) &&
          sl < 0.3 &&
          y < b.snowH - 20
        )
          add(bk, x, z, r.range(0.65, 1.35), tintOf());
      }
    }
    // 网格索引与树冠投影
    const S = (this.cs = 32);
    this.grid = new Map();
    T.forEach((t, i) => {
      const k = (Math.floor(t.x / S) + 512) * 1024 + Math.floor(t.z / S) + 512;
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(i);
      t.id = i;
      const sp = SPECIES[names[t.sp]];
      if (sp && !sp.bush && sp.leaf) terr.splatCanopy(t.x, t.z, sp.crown * t.s * 1.2, 0.62);
    });
    return T.length;
  }
  /** 与树干 / 大石头的碰撞：返回最近的障碍或 null */
  hit(x, z, rad) {
    const S = this.cs,
      cx = Math.floor(x / S),
      cz = Math.floor(z / S);
    let best = null,
      bd = 1e9;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const l = this.grid.get((cx + a + 512) * 1024 + cz + b + 512);
        if (!l) continue;
        for (const i of l) {
          const t = this.trees[i];
          const R = t.sp >= this.rockSp ? (t.s > 0.42 ? t.s * 0.72 : 0) : (SPECIES[this.names[t.sp]].col || 0) * t.s;
          if (!R) continue;
          const d = Math.hypot(t.x - x, t.z - z) - R - rad;
          if (d < 0 && d < bd) {
            bd = d;
            best = t;
            best.R = R;
          }
        }
      }
    return best;
  }

  // ---------------- 材质与网格 ----------------
  build() {
    const { app, biome: b, tg } = this,
      q = app.q;
    const leaves = [...new Set(this.names.map((k) => SPECIES[k].leaf).filter(Boolean))];
    const at = (this.atlas = leaves.length ? leafAtlas(leaves, q.tex >= 1024 ? 1024 : 512, q.aniso) : null);
    if (at) this.disposables.push(at);
    const bark = tg.get('bark', 512);
    const a2c = q.msaa > 0;
    this.uLod = { value: new THREE.Vector4(q.treeNear, q.treeMid, q.treeFar, 0) };
    const vWind = /* glsl */ `
      { vec3 ip = ( modelMatrix * vec4( instanceMatrix[ 3 ].xyz, 1.0 ) ).xyz; float sc = length( instanceMatrix[ 1 ].xyz ); float dc = distance( cameraPosition.xz, ip.xz ); vFd = vec2( smoothstep( uLod.x - 6.0, uLod.x, dc ), smoothstep( uLod.y - 16.0, uLod.y, dc ) );
        vec2 wv = windAt( ip.xz ); float ph = dot( ip.xz, vec2( 0.13, 0.21 ) ); vec2 sw = wv * aW.x * ( 0.62 + 0.38 * sin( uTime * 1.35 + ph ) ) * 0.42; sw += vec2( -wv.y, wv.x ) * aW.x * sin( uTime * 1.9 + ph * 1.7 ) * 0.10; transformed.xz += vec2( dot( instanceMatrix[ 0 ].xz, sw ), dot( instanceMatrix[ 2 ].xz, sw ) ) / ( sc * sc );
        #ifdef LEAF
          float fl = uWind.z * 0.5 + length( wv ) * 0.7; transformed += normal * sin( uTime * ( 4.0 + aW.z * 5.0 ) + aW.z * 41.0 + ( position.x + position.y ) * 1.7 ) * 0.045 * aW.y * fl;
        #endif
      }`;
    const fade = (lod) => IGN + (lod ? 'if ( vFd.x <= ign || vFd.y > ign ) discard;' : 'if ( vFd.x > ign ) discard;');
    const vHead = 'attribute vec3 aW; varying vec2 vFd; uniform vec4 uLod;' + WIND;
    const LEAFLIT = /* glsl */ `{ vec3 V = geometryViewDir; float bk = clamp( dot( -V, directLight.direction ), 0.0, 1.0 ); float tr = 0.20 * clamp( 0.45 - dot( normal, directLight.direction ), 0.0, 1.0 ) + 0.75 * bk * bk * bk; vec3 tc = pow( diffuseColor.rgb, vec3( 0.82 ) ) * vec3( 1.12, 1.10, 0.72 ); reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * tc * tr; }`;
    const mkLeaf = (lod) =>
      patch(
        new THREE.MeshStandardMaterial({
          map: at,
          alphaTest: 0.42,
          alphaToCoverage: a2c,
          side: THREE.DoubleSide,
          vertexColors: true,
          roughness: 0.68,
          metalness: 0,
          envMapIntensity: 0.9,
        }),
        {
          key: 'leaf' + lod,
          defines: { LEAF: 1, NO_CANOPY: 1 },
          uniforms: { uLod: this.uLod },
          vHead,
          vBegin: vWind,
          fHead: 'varying vec2 vFd;',
          fColor: fade(lod) + 'diffuseColor.rgb = min( diffuseColor.rgb, vec3( 0.92 ) );',
          fRough: 'roughnessFactor = mix( roughnessFactor, 0.36, uWet * 0.7 );',
          fNormal: 'normal = normalize( vNormal );',
          fLight: LEAFLIT,
        },
      );
    const mkBark = (lod) =>
      patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }), {
        key: 'bark' + lod,
        defines: { NO_CANOPY: 1 },
        uniforms: { uLod: this.uLod, tA: { value: bark.map }, tN: { value: bark.nrm } },
        vHead: vHead + 'varying vec3 vBu;',
        vBegin: vWind + 'vBu = vec3( uv, aW.y );',
        fHead: 'varying vec2 vFd; varying vec3 vBu; uniform sampler2D tA, tN; vec4 gB;',
        fColor:
          fade(lod) +
          /* glsl */ `vec4 ba = texture2D( tA, vBu.xy ); gB = texture2D( tN, vBu.xy ); vec3 bc = ba.rgb * ba.rgb * 2.1; if ( vBu.z > 0.5 ) { float ln = texture2D( uNoiseTex, vBu.xy * vec2( 0.16, 1.35 ) ).g; float ln2 = texture2D( uNoiseTex, vBu.xy * vec2( 0.05, 0.21 ) + 0.3 ).r; float dk = smoothstep( 0.60, 0.70, ln ) + smoothstep( 0.66, 0.74, ln2 ); bc = mix( vec3( 0.86, 0.84, 0.80 ) * ( 0.8 + 0.3 * ba.a ), vec3( 0.045, 0.04, 0.036 ), clamp( dk, 0.0, 1.0 ) ); } diffuseColor.rgb *= bc * mix( 1.0, 0.6, uWet );`,
        fRough: 'roughnessFactor = gB.z;',
        fNormal: `{ vec3 dp1 = dFdx( -vViewPosition ), dp2 = dFdy( -vViewPosition ); vec2 d1 = dFdx( vBu.xy ), d2 = dFdy( vBu.xy ); vec3 p2 = cross( dp2, normal ), p1 = cross( normal, dp1 ); vec3 T = p2 * d1.x + p1 * d2.x, B = p2 * d1.y + p1 * d2.y; float im = inversesqrt( max( max( dot( T, T ), dot( B, B ) ), 1e-20 ) ); vec2 nm = ( gB.xy * 2.0 - 1.0 ) * ( vBu.z > 0.5 ? 0.25 : 1.0 ); normal = normalize( T * im * nm.x + B * im * nm.y + normal * 0.85 ); }`,
      });
    const rk = tg.get('rock', 512),
      rt = b.tint.rock;
    const mkRock = (lod) =>
      patch(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), {
        key: 'rock' + lod,
        uniforms: {
          uLod: this.uLod,
          tA: { value: rk.map },
          tN: { value: rk.nrm },
          uTn: { value: new THREE.Vector3(...rt) },
          uMs: { value: b.strata ? 0 : 1 },
        },
        vHead: 'varying vec2 vFd; varying vec3 vOp, vOn; uniform vec4 uLod;',
        vBegin:
          '{ vec3 ip = instanceMatrix[ 3 ].xyz; float dc = distance( cameraPosition.xz, ip.xz ); vFd = vec2( smoothstep( uLod.x - 6.0, uLod.x, dc ), smoothstep( uLod.y - 30.0, uLod.y, dc ) ); mat3 im = mat3( instanceMatrix ); vOp = im * position + ip; vOn = normalize( im * normal ); }',
        fHead:
          'varying vec2 vFd; varying vec3 vOp, vOn; uniform sampler2D tA, tN; uniform vec3 uTn; uniform float uMs; vec4 gB; vec3 gW;',
        fColor:
          fade(lod) +
          /* glsl */ `vec3 w3 = pow( abs( vOn ), vec3( 4.0 ) ); w3 /= w3.x + w3.y + w3.z; vec3 qq = vOp / 1.9; vec4 a = texture2D( tA, qq.zy ) * w3.x + texture2D( tA, qq.xz ) * w3.y + texture2D( tA, qq.xy ) * w3.z; vec4 nx = texture2D( tN, qq.zy ), ny = texture2D( tN, qq.xz ), nz = texture2D( tN, qq.xy ); gB = nx * w3.x + ny * w3.y + nz * w3.z; gW = vec3( 0.0, nx.y - 0.5, nx.x - 0.5 ) * w3.x + vec3( ny.x - 0.5, 0.0, ny.y - 0.5 ) * w3.y + vec3( nz.x - 0.5, nz.y - 0.5, 0.0 ) * w3.z; vec3 rc = a.rgb * a.rgb * uTn; float ms = uMs * smoothstep( 0.55, 0.85, vOn.y + ( texture2D( uNoiseTex, vOp.xz * 0.35 ).r - 0.5 ) * 0.9 ); rc = mix( rc, vec3( 0.055, 0.075, 0.022 ) * ( 0.6 + a.a ), ms * 0.75 ); float wl = smoothstep( 0.7, 0.1, vOp.y ) * uMs; diffuseColor.rgb *= rc * mix( 1.0, 0.5, max( wl, uWet * 0.8 ) ) * mix( 1.0, gB.w, 0.6 );`,
        fRough: 'roughnessFactor = mix( gB.z, 0.4, uWet * 0.7 );',
        fNormal: 'normal = normalize( normal + ( viewMatrix * vec4( gW * 1.6, 0.0 ) ).xyz );',
      });
    const L = [mkLeaf(0), mkLeaf(1)],
      B = [mkBark(0), mkBark(1)],
      R = [mkRock(0), mkRock(1)];
    this.disposables.push(...L, ...B, ...R);
    const kinds = (this.kinds = this.names.map((k) => {
      const s = SPECIES[k],
        c = s.leaf ? leaves.indexOf(s.leaf) : 0;
      return { g: [s.g(0, c), s.g(1, c)], m: [0, 1].map((i) => [B[i], L[i]]), bush: s.bush, name: k };
    }));
    for (const sd of [5, 19]) kinds.push({ g: [rockGeo(sd, 4), rockGeo(sd, 2)], m: [[R[0]], [R[1]]], rock: 1, bush: 1 });
    // 逐棵矩阵
    const T = this.trees,
      N = T.length,
      MX = (this.MX = new Float32Array(N * 16)),
      CO = (this.CO = new Float32Array(N * 3));
    T.forEach((t, i) => {
      const c = Math.cos(t.r) * t.s,
        s = Math.sin(t.r) * t.s,
        o = i * 16;
      const e = t.sp >= this.rockSp ? 0.75 + 0.5 * ((i * 0.618) % 1) : 1;
      MX[o] = c;
      MX[o + 2] = -s;
      MX[o + 5] = t.s * e;
      MX[o + 8] = s;
      MX[o + 10] = c;
      MX[o + 12] = t.x;
      MX[o + 13] = t.y;
      MX[o + 14] = t.z;
      MX[o + 15] = 1;
      CO.set(t.t, i * 3);
    });
    const cap = [Math.round(420), Math.round(2600)];
    for (const k of kinds)
      k.im = [0, 1].map((lod) => {
        const c = k.rock ? 700 : cap[lod],
          m = new THREE.InstancedMesh(k.g[lod], k.m[lod].length > 1 ? k.m[lod] : k.m[lod][0], c);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c * 3), 3);
        m.instanceColor.setUsage(THREE.DynamicDrawUsage);
        m.count = 0;
        m.cap = c;
        m.frustumCulled = false;
        m.castShadow = true;
        m.receiveShadow = true;
        m.renderOrder = 10;
        this.group.add(m);
        this.disposables.push(k.g[lod], m);
        return m;
      });
    this._impostors(bark);
    this._grass();
    this._flowers();
    this.last = null;
  }

  // ---------------- 远景替身 ----------------
  _impostors(bark) {
    const { app, kinds } = this,
      r = app.renderer,
      rows = kinds.map((k, i) => i).filter((i) => !kinds[i].bush);
    if (!rows.length) return;
    const cell = app.q.tex >= 1024 ? 256 : 160;
    const mk = () =>
      new THREE.WebGLRenderTarget(cell * NV, cell * rows.length, {
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        anisotropy: 4,
      });
    const A = mk(),
      Nn = mk();
    this.disposables.push(A, Nn);
    const mean = this.atlas?.userData.mean;
    const VS =
      'attribute vec3 aW; varying vec2 vU; varying vec3 vN, vC; varying float vK; void main() { vU = uv; vN = normalize( mat3( modelViewMatrix ) * normal ); vC = color; vK = aW.y; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }';
    const mat = (leaf, mode) =>
      new THREE.ShaderMaterial({
        side: leaf ? THREE.DoubleSide : THREE.FrontSide,
        vertexColors: true,
        blending: THREE.NoBlending,
        toneMapped: false,
        uniforms: { tM: { value: leaf ? this.atlas : bark.map } },
        vertexShader: VS,
        fragmentShader: `uniform sampler2D tM; varying vec2 vU; varying vec3 vN, vC; varying float vK; void main() { vec4 t = texture2D( tM, vU ); ${leaf ? 'if ( t.a < 0.42 ) discard; vec3 c = t.rgb * vC;' : 'vec3 c = vK > 0.5 ? vec3( 0.62 ) : t.rgb * t.rgb * 2.1 * vC;'} gl_FragColor = vec4( ${mode ? 'normalize( vN ) * 0.5 + 0.5' : 'sqrt( clamp( c, 0.0, 1.0 ) )'}, 1.0 ); }`,
      });
    const ms = [
      [mat(0, 0), mat(1, 0)],
      [mat(0, 1), mat(1, 1)],
    ];
    const sc = new THREE.Scene(),
      cam = new THREE.OrthographicCamera(-1, 1, 1, 0, 0.1, 100),
      old = r.getRenderTarget(),
      ac = r.autoClear,
      cc = new THREE.Color(),
      ca = r.getClearAlpha();
    r.getClearColor(cc);
    r.autoClear = false;
    const sh = r.shadowMap.enabled;
    r.shadowMap.enabled = false;
    rows.forEach((ki, row) => {
      const k = kinds[ki],
        g = k.g[0],
        bb = g.boundingBox,
        w = 2 * Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z),
        S = (k.S = Math.max(w, bb.max.y) * 1.03);
      k.row = row;
      const me = new THREE.Mesh(g, ms[0]);
      me.frustumCulled = false;
      sc.add(me);
      cam.left = -S / 2;
      cam.right = S / 2;
      cam.top = S;
      cam.bottom = 0;
      cam.updateProjectionMatrix();
      const leaf = SPECIES[k.name].leaf;
      const mc =
        leaf && mean ? mean[[...new Set(this.names.map((n) => SPECIES[n].leaf).filter(Boolean))].indexOf(leaf)] : [90, 100, 60];
      for (let v = 0; v < NV; v++) {
        const a = (v / NV) * TAU;
        cam.position.set(Math.sin(a) * 40, 0, Math.cos(a) * 40);
        cam.lookAt(0, 0, 0);
        cam.updateMatrixWorld();
        for (const [i, rt] of [
          [0, A],
          [1, Nn],
        ]) {
          me.material = ms[i];
          rt.viewport.set(v * cell, row * cell, cell, cell);
          rt.scissor.copy(rt.viewport);
          rt.scissorTest = true;
          r.setRenderTarget(rt);
          if (i) r.setClearColor(new THREE.Color().setRGB(0.5, 0.62, 0.9), 0);
          else
            r.setClearColor(new THREE.Color().setRGB(...mc.slice(0, 3).map((e) => Math.sqrt(Math.pow(e / 255, 2.2)) * 0.75)), 0);
          r.clear();
          r.render(sc, cam);
        }
      }
      sc.remove(me);
    });
    r.setRenderTarget(old);
    r.autoClear = ac;
    r.setClearColor(cc, ca);
    r.shadowMap.enabled = sh;
    ms.flat().forEach((m) => m.dispose());
    for (const t of [A, Nn]) {
      t.scissorTest = false;
      t.viewport.set(0, 0, t.width, t.height);
    }
    // 分块的实例化广告牌
    const CH = 256,
      chunks = new Map();
    for (const t of this.trees) {
      const k = kinds[t.sp];
      if (k.bush) continue;
      const c = Math.floor(t.x / CH) * 64 + Math.floor(t.z / CH);
      if (!chunks.has(c)) chunks.set(c, []);
      chunks.get(c).push(t);
    }
    const mt = patch(
      new THREE.MeshStandardMaterial({
        roughness: 0.85,
        metalness: 0,
        alphaTest: 0.4,
        alphaToCoverage: app.q.msaa > 0,
        side: THREE.DoubleSide,
      }),
      {
        key: 'imp' + rows.length,
        defines: { NO_CANOPY: 1 },
        uniforms: { tI: { value: A.texture }, tJ: { value: Nn.texture }, uLod: this.uLod },
        vHead: 'attribute vec4 aI, aJ; varying vec4 vI; varying vec2 vF; varying vec3 vT; varying float vFd; uniform vec4 uLod;',
        vNormal: 'objectNormal = vec3( 0.0, 1.0, 0.0 );',
        vBegin: /* glsl */ `{ vec2 d2 = cameraPosition.xz - aI.xz; float dl = length( d2 ); vec2 f = d2 / max( dl, 0.01 ); vFd = smoothstep( uLod.y - 16.0, uLod.y, dl ) * ( 1.0 - smoothstep( uLod.z * 0.88, uLod.z, dl ) ); vF = f; float an = ( atan( f.x, f.y ) - aJ.y ) / ${TAU.toFixed(6)}; float vw = mod( floor( an * ${NV}.0 + 0.5 ), ${NV}.0 ); vI = vec4( ( vw + 0.004 + 0.992 * ( position.x + 0.5 ) ) / ${NV}.0, ( aJ.x + 0.004 + 0.992 * position.y ) / ${rows.length}.0, position.y, 0.0 ); vT = vec3( 1.0 + aJ.w, 1.0, 1.0 - aJ.w * 0.6 ) * aJ.z; vec3 P = aI.xyz + vec3( f.y, 0.0, -f.x ) * position.x * aI.w + vec3( 0.0, position.y * aI.w, 0.0 ); if ( vFd <= 0.0 ) P = vec3( 0.0, -1e4, 0.0 ); transformed = P; }`,
        fHead: 'varying vec4 vI; varying vec2 vF; varying vec3 vT; varying float vFd; uniform sampler2D tI, tJ; vec3 gJ;',
        fColor:
          IGN +
          /* glsl */ `if ( vFd <= ign ) discard; vec4 a = texture2D( tI, vI.xy ); vec2 tx = vI.xy * vec2( textureSize( tI, 0 ) ); float lod = max( 0.0, 0.5 * log2( max( dot( dFdx( tx ), dFdx( tx ) ), dot( dFdy( tx ), dFdy( tx ) ) ) ) ); vec3 wp = cameraPosition + vFogRay; float can = texture2D( uShadeTex, wp.xz * uShadeXf.x + uShadeXf.y ).g; diffuseColor = vec4( a.rgb * a.rgb * vT * mix( 1.0, 0.30 + 0.70 * smoothstep( 0.05, 0.62, vI.z ), can ), a.a * ( 1.0 + lod * 0.28 ) ); vec3 nj = texture2D( tJ, vI.xy ).xyz * 2.0 - 1.0; gJ = vec3( vF.y, 0.0, -vF.x ) * nj.x + vec3( 0.0, nj.y, 0.0 ) + vec3( vF.x, 0.0, vF.y ) * nj.z;`,
        fNormal: 'normal = normalize( ( viewMatrix * vec4( gJ, 0.0 ) ).xyz );',
        fLight: LEAFLIT_FAR,
      },
    );
    this.disposables.push(mt);
    for (const list of chunks.values()) {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      const I = new Float32Array(list.length * 4),
        J = new Float32Array(list.length * 4);
      const bx = new THREE.Box3(),
        v = new THREE.Vector3();
      list.forEach((t, i) => {
        const k = kinds[t.sp];
        I.set([t.x, t.y, t.z, k.S * t.s], i * 4);
        J.set([k.row, t.r, t.t[1], t.t[0] / t.t[1] - 1], i * 4);
        bx.expandByPoint(v.set(t.x, t.y, t.z));
      });
      g.setAttribute('aI', new THREE.InstancedBufferAttribute(I, 4));
      g.setAttribute('aJ', new THREE.InstancedBufferAttribute(J, 4));
      g.instanceCount = list.length;
      bx.expandByScalar(18);
      g.boundingBox = bx;
      g.boundingSphere = bx.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, mt);
      m.renderOrder = 12;
      this.group.add(m);
      this.disposables.push(g);
    }
  }

  // ---------------- 草 ----------------
  _groundUni() {
    const t = this.terr;
    return { uH: { value: t.hTex }, uCtl: { value: t.ctlTex }, uHN: { value: t.nRT.texture } };
  }
  _grass() {
    const { app, biome: b } = this,
      q = app.q,
      gr = b.grass;
    if (!gr || q.grass <= 0) return;
    const R = q.grassDist,
      P = (this.gp = 10);
    const dens = Math.sqrt(q.grass * Math.min(1, gr.density * 1.0));
    const blades = (n, rows, wid) => {
      const g = new THREE.InstancedBufferGeometry(),
        B = [],
        I = [];
      const r = new RNG(n * 7 + rows);
      for (let i = 0; i < n; i++) {
        const a = r.range(0, TAU),
          rd = Math.sqrt(r.next()),
          h = r.range(0.62, 1.12),
          base = B.length / 4;
        for (let k = 0; k < rows; k++) {
          const t = k / rows;
          B.push(a, t, -1, h, a, t, 1, h);
        }
        B.push(a, 1, 0, h);
        for (let k = 0; k < rows - 1; k++) {
          const s = base + k * 2;
          I.push(s, s + 1, s + 2, s + 1, s + 3, s + 2);
        }
        const s = base + (rows - 1) * 2;
        I.push(s, s + 1, s + 2);
        const cnt = rows * 2 + 1;
        for (let k = 0; k < cnt; k++) {
          (g._o ||= []).push(Math.cos(a * 3.1) * rd, Math.sin(a * 3.1) * rd, (r.s % 97) / 97, wid);
        }
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((B.length / 4) * 3), 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array((B.length / 4) * 3).fill(0.577), 3));
      g.setAttribute('aB', new THREE.Float32BufferAttribute(B, 4));
      g.setAttribute('aO', new THREE.Float32BufferAttribute(g._o, 4));
      g.setIndex(I);
      return g;
    };
    const defs = [
      { size: P, K: Math.round(38 * dens), n: 5, rows: 2, w: 0.0085 },
      { size: P, K: Math.round(26 * dens), n: 4, rows: 2, w: 0.017 },
      { size: P * 2, K: Math.round(27 * dens), n: 4, rows: 1, w: 0.05 },
    ];
    const uni = {
      ...this._groundUni(),
      uC1: { value: new THREE.Vector3(...gr.col1) },
      uC2: { value: new THREE.Vector3(...gr.col2) },
      uP: { value: new THREE.Vector4(gr.height, gr.dry, R, b.water ? b.shoreH : -100) },
      uD: { value: gr.density },
    };
    const mat = (d) =>
      patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.62, metalness: 0, envMapIntensity: 0.75 }), {
        key: 'grass' + d.K + '_' + d.size + '_' + d.rows,
        defines: { NO_CANOPY: 0 },
        uniforms: uni,
        vHead: /* glsl */ `uniform highp sampler2D uH; uniform sampler2D uCtl, uHN; uniform vec3 uC1, uC2; uniform vec4 uP; uniform float uD; attribute vec4 aB, aO; varying vec3 vGc; varying float vGt; vec3 gPos; ${WIND}
        float gH( vec2 w ) { vec2 g = ( w + ${HALF}.0 ) / ${TCELL}.0; vec2 i = floor( g ), f = g - i; ivec2 p = clamp( ivec2( i ), ivec2( 0 ), ivec2( ${TN - 2} ) ); return mix( mix( texelFetch( uH, p, 0 ).r, texelFetch( uH, p + ivec2( 1, 0 ), 0 ).r, f.x ), mix( texelFetch( uH, p + ivec2( 0, 1 ), 0 ).r, texelFetch( uH, p + ivec2( 1, 1 ), 0 ).r, f.x ), f.y ); }`,
        vNormal: /* glsl */ `{ const int K = ${d.K}; float sp = ${(d.size / d.K).toFixed(6)}; vec2 cell = vec2( float( gl_InstanceID % K ), float( gl_InstanceID / K ) ); vec2 org = modelMatrix[ 3 ].xz; vec2 ac = floor( org / sp + 0.5 ) + cell; vec2 r1 = h22( ac + 0.37 ), r2 = h22( ac * 1.37 + 19.1 ); vec2 w = org + ( cell + r1 ) * sp + aO.xy * sp * 0.62;
          float cd = distance( cameraPosition.xz, w ); vec2 uvn = ( w + ${HALF}.0 ) / ${HALF * 2}.0 + ${(0.5 / TN).toFixed(8)}; vec4 ctl = textureLod( uCtl, uvn, 0.0 ); vec4 ma = textureLod( uNoiseTex, w * 0.0047, 0.0 ), mb = textureLod( uNoiseTex, w * 0.031 + 0.37, 0.0 ), mc = textureLod( uNoiseTex, w * 0.17, 0.0 ); vec2 nx = textureLod( uHN, uvn, 0.0 ).xy; vec3 Nw = vec3( nx.x, sqrt( max( 0.0, 1.0 - dot( nx, nx ) ) ), nx.y ); float y = gH( w );
          float m = 1.0 - smoothstep( 0.40, 0.66, ctl.r + ( mc.g - 0.5 ) * 0.42 ); m *= smoothstep( uP.w * 0.75, uP.w * 1.25 + 0.2, y + ( mb.r - 0.5 ) * 1.6 ); m *= 1.0 - smoothstep( 0.17, 0.30, 1.0 - Nw.y ); m *= 1.0 - 0.72 * smoothstep( 0.45, 0.95, ctl.g ); m *= mix( smoothstep( 0.52, 0.72, mb.b * 0.5 + mc.b * 0.5 + uD * 0.25 ), 1.0, smoothstep( 0.4, 0.8, uD ) ); float far = 1.0 - smoothstep( uP.z * 0.72, uP.z * 0.98, cd );
          float h = uP.x * aB.w * ( 0.55 + 0.75 * r2.x * r2.x ) * ( 0.55 + 0.95 * smoothstep( 0.30, 0.72, mb.g * 0.6 + mc.r * 0.4 ) ) * m * far; if ( m < 0.12 || h < 0.03 ) h = 0.0; float t = aB.y, a = aB.x + r1.x * 6.2831853; vec2 dir = vec2( cos( a ), sin( a ) ); vec2 vd = normalize( cameraPosition.xz - w + 1e-3 ); vec2 side = normalize( mix( vec2( -dir.y, dir.x ), vec2( -vd.y, vd.x ), 0.45 ) );
          vec2 wv = windAt( w ); float fl = sin( uTime * ( 3.2 + r2.y * 2.0 ) + dot( w, vec2( 1.3, 0.9 ) ) ); vec2 bend = dir * ( 0.28 + 0.42 * r2.y ) + wv * ( 0.42 + 0.16 * fl ); float tb = t * t; float wd = aO.w * ( 1.0 + cd * 0.030 ) * ( 0.8 + 0.5 * r1.y ) * ( h > 0.0 ? 1.0 : 0.0 ); float bl = length( bend ); gPos = vec3( w.x - org.x, y - modelMatrix[ 3 ].y - 0.03, w.y - org.y ); gPos.xz += bend * tb * h + side * aB.z * wd; gPos.y += t * h * ( 1.0 - 0.22 * min( bl, 1.2 ) * t );
          objectNormal = normalize( Nw + vec3( dir.x, 0.0, dir.y ) * 0.32 + vec3( side.x, 0.0, side.y ) * aB.z * 0.28 ); vec3 dry = vec3( 0.34, 0.27, 0.115 ); float dk = smoothstep( 1.0 - uP.y, 1.0 - uP.y * 0.35 + 0.05, r2.x * 0.42 + ma.r * 0.36 + mb.b * 0.30 ); vec3 c = mix( uC1, uC2, t * ( 0.55 + 0.6 * r2.y ) ) * mix( vec3( 1.06, 0.98, 0.80 ), vec3( 0.90, 1.05, 1.0 ), ma.b ) * ( 0.80 + 0.45 * ma.g ); c = mix( c, dry * ( 0.55 + 0.6 * t ), dk ); vGc = c * mix( 0.42 + 0.3 * smoothstep( 6.0, 40.0, cd ), 1.0, t ) * mix( 1.0, 0.62, uWet * 0.6 ); vGt = t; }`,
        vBegin: 'transformed = gPos;',
        fHead: 'varying vec3 vGc; varying float vGt;',
        fColor: 'diffuseColor.rgb = vGc;',
        fNormal: 'normal = normalize( vNormal );',
        fLight: `{ float bk = clamp( dot( -geometryViewDir, directLight.direction ), 0.0, 1.0 ); reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * pow( diffuseColor.rgb, vec3( 0.85 ) ) * vec3( 1.1, 1.1, 0.6 ) * ( 0.12 + 0.9 * bk * bk * bk ) * vGt; reflectedLight.directSpecular *= 0.35; }`,
      });
    this.gpool = defs.map((d) => {
      const g = blades(d.n, d.rows, d.w);
      g.instanceCount = d.K * d.K;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(d.size / 2, 1, d.size / 2), d.size * 0.72 + 5);
      const m = mat(d);
      this.disposables.push(g, m);
      return { d, g, m, list: [], used: 0 };
    });
  }
  _flowers() {
    const { app, biome: b } = this,
      q = app.q,
      F = b.grass?.flowers;
    if (!F || q.grass < 0.3) return;
    const size = 20,
      K = Math.round(22 * Math.sqrt(q.grass));
    const g = new THREE.InstancedBufferGeometry(),
      P = [],
      A = [],
      I = []; // aB.x: 0 茎 1 花瓣 2 花心
    const v = (x, y, z, k, s) => {
      P.push(x, y, z);
      A.push(k, s);
      return P.length / 3 - 1;
    };
    {
      const a = v(-0.006, 0, 0, 0, 0),
        c = v(0.006, 0, 0, 0, 0),
        d = v(0.004, 1, 0, 0, 1),
        e = v(-0.004, 1, 0, 0, 1);
      I.push(a, c, d, a, d, e);
    }
    for (let i = 0; i < 6; i++) {
      const t = (i / 6) * TAU,
        w = 0.42;
      const c0 = v(0, 1, 0, 1, 0),
        c1 = v(Math.cos(t - w) * 0.03, 1.012, Math.sin(t - w) * 0.03, 1, 0.8),
        c2 = v(Math.cos(t) * 0.046, 1.022, Math.sin(t) * 0.046, 1, 1),
        c3 = v(Math.cos(t + w) * 0.03, 1.012, Math.sin(t + w) * 0.03, 1, 0.8);
      I.push(c0, c2, c1, c0, c3, c2);
    }
    {
      const c = v(0, 1.022, 0, 2, 0);
      const ring = [];
      for (let i = 0; i < 5; i++) ring.push(v(Math.cos((i / 5) * TAU) * 0.012, 1.008, Math.sin((i / 5) * TAU) * 0.012, 2, 0));
      for (let i = 0; i < 5; i++) I.push(c, ring[(i + 1) % 5], ring[i]);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(P.length).fill(0.577), 3));
    g.setAttribute('aB', new THREE.Float32BufferAttribute(A, 2));
    g.setIndex(I);
    g.instanceCount = K * K;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(size / 2, 1, size / 2), size * 0.72 + 5);
    const cols = [0, 1, 2, 3].map((i) => new THREE.Vector3(...F[i % F.length]));
    const m = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7, metalness: 0 }), {
      key: 'flower' + K,
      uniforms: {
        ...this._groundUni(),
        uF: { value: cols },
        uP: { value: new THREE.Vector4(b.grass.height, 0, 42, b.water ? b.shoreH : -100) },
      },
      vHead: /* glsl */ `uniform highp sampler2D uH; uniform sampler2D uCtl, uHN; uniform vec3 uF[ 4 ]; uniform vec4 uP; attribute vec2 aB; varying vec3 vGc; ${WIND}`,
      vBegin: /* glsl */ `{ const int K = ${K}; float sp = ${(size / K).toFixed(6)}; vec2 cell = vec2( float( gl_InstanceID % K ), float( gl_InstanceID / K ) ), org = modelMatrix[ 3 ].xz, ac = floor( org / sp + 0.5 ) + cell; vec2 r1 = h22( ac + 5.3 ), r2 = h22( ac * 1.7 + 3.1 ); vec2 w = org + ( cell + r1 ) * sp; vec2 uvn = ( w + ${HALF}.0 ) / ${HALF * 2}.0 + ${(0.5 / TN).toFixed(8)}; vec4 ctl = textureLod( uCtl, uvn, 0.0 ); vec4 mb = textureLod( uNoiseTex, w * 0.022 + 0.11, 0.0 ), mc = textureLod( uNoiseTex, w * 0.17, 0.0 ); vec2 nx = textureLod( uHN, uvn, 0.0 ).xy;
        ivec2 ip = ivec2( ( w + ${HALF}.0 ) / ${TCELL}.0 ); vec2 f = fract( ( w + ${HALF}.0 ) / ${TCELL}.0 ); float y = mix( mix( texelFetch( uH, ip, 0 ).r, texelFetch( uH, ip + ivec2( 1, 0 ), 0 ).r, f.x ), mix( texelFetch( uH, ip + ivec2( 0, 1 ), 0 ).r, texelFetch( uH, ip + ivec2( 1, 1 ), 0 ).r, f.x ), f.y ); float cd = distance( cameraPosition.xz, w );
        float cl = smoothstep( 0.50, 0.68, mb.r ) * 0.75 + 0.05; float m = step( r2.x, cl ) * step( ctl.r + ( mc.g - 0.5 ) * 0.4, 0.42 ) * step( uP.w + 0.3, y ) * step( dot( nx, nx ), 0.22 ) * step( ctl.g, 0.55 ) * ( 1.0 - smoothstep( 30.0, uP.z, cd ) ); float h = uP.x * ( 0.62 + 0.55 * r2.y ) * m; float s = ( 0.85 + 0.7 * r1.x ) * m; float an = r1.y * 6.283; mat2 rt = mat2( cos( an ), sin( an ), -sin( an ), cos( an ) ); vec2 wv = windAt( w ); vec2 off = rt * position.xz * s; float ty = min( position.y, 1.0 ); off += ( wv * 0.35 + ( r2 - 0.5 ) * 0.3 ) * h * ty * ty;
        transformed = vec3( w.x - org.x + off.x, y - modelMatrix[ 3 ].y + ty * h + ( position.y - ty ) * s, w.y - org.y + off.y ); int ci = int( mod( floor( mb.g * 11.0 + r1.x * 1.3 ), 4.0 ) ); vec3 pc = uF[ ci ]; vGc = aB.x < 0.5 ? vec3( 0.09, 0.15, 0.03 ) : aB.x < 1.5 ? pc * ( 0.55 + 0.45 * aB.y ) : vec3( 0.75, 0.48, 0.06 ); }`,
      vNormal: 'objectNormal = vec3( 0.0, 1.0, 0.0 );',
      fHead: 'varying vec3 vGc;',
      fColor: 'diffuseColor.rgb = vGc * vGc * 1.0 + vGc * 0.12;',
      fNormal: 'normal = normalize( vNormal );',
    });
    this.disposables.push(g, m);
    this.fpool = { g, m, size, list: [] };
  }

  // ---------------- 每帧更新 ----------------
  update(cam, fwd, tanH) {
    const L = this.last;
    if (this.kinds && (!L || (cam.x - L.x) ** 2 + (cam.z - L.z) ** 2 > 6 || fwd.x * L.fx + fwd.z * L.fz < 0.992)) {
      this.last = { x: cam.x, z: cam.z, fx: fwd.x, fz: fwd.z };
      this._lists(cam, fwd, tanH);
    }
    const gx = Math.floor(cam.x / (this.gp * 2)),
      gz = Math.floor(cam.z / (this.gp * 2));
    const gk = gx * 4096 + gz;
    if (this.gpool && (gk !== this.gk || !this.gl || (cam.x - this.gl.x) ** 2 + (cam.z - this.gl.z) ** 2 > 9)) {
      this.gk = gk;
      this.gl = { x: cam.x, z: cam.z };
      this._patches(cam);
    }
  }
  _lists(cam, fwd, tanH) {
    const q = this.app.q,
      R1 = q.treeNear + 3,
      R0 = q.treeNear - 9,
      R2 = q.treeMid + 3,
      S = this.cs,
      K = this.kinds;
    for (const k of K) k.im[0].count = k.im[1].count = 0;
    const cs = Math.cos(Math.atan(tanH) + 0.22);
    const cx = Math.floor(cam.x / S),
      cz = Math.floor(cam.z / S),
      n = Math.ceil(R2 / S);
    const fl = Math.hypot(fwd.x, fwd.z) || 1,
      fx = fwd.x / fl,
      fz = fwd.z / fl,
      keep = Math.min(42, q.treeNear);
    const put = (m, i) => {
      if (m.count >= m.cap) return;
      const c = m.count++;
      m.instanceMatrix.array.set(this.MX.subarray(i * 16, i * 16 + 16), c * 16);
      m.instanceColor.array.set(this.CO.subarray(i * 3, i * 3 + 3), c * 3);
    };
    for (let r = 0; r <= n; r++)
      for (let a = -r; a <= r; a++)
        for (let b = -r; b <= r; b++) {
          if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
          const l = this.grid.get((cx + a + 512) * 1024 + cz + b + 512);
          if (!l) continue;
          for (const i of l) {
            const t = this.trees[i],
              dx = t.x - cam.x,
              dz = t.z - cam.z,
              d = Math.sqrt(dx * dx + dz * dz);
            if (d > R2) continue;
            if (d > keep && dx * fx + dz * fz < d * cs - 6) continue;
            const k = K[t.sp];
            if (d < R1) put(k.im[0], i);
            if (d > R0) put(k.im[1], i);
          }
        }
    for (const k of K)
      for (const m of k.im) {
        m.visible = m.count > 0;
        if (!m.visible) continue;
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.addUpdateRange(0, m.count * 16);
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor.clearUpdateRanges();
        m.instanceColor.addUpdateRange(0, m.count * 3);
        m.instanceColor.needsUpdate = true;
      }
  }
  _patches(cam) {
    const P = this.gp,
      R = this.app.q.grassDist,
      n = Math.ceil(R / (P * 2)) + 1,
      gx = Math.floor(cam.x / (P * 2)),
      gz = Math.floor(cam.z / (P * 2));
    const use = [0, 0, 0];
    let fu = 0;
    const dist = (x, z, s) => Math.hypot(Math.max(x - cam.x, 0, cam.x - x - s), Math.max(z - cam.z, 0, cam.z - z - s));
    const put = (pool, i, x, z, s) => {
      let m = pool.list[i];
      if (!m) {
        m = new THREE.Mesh(pool.g, pool.m);
        m.receiveShadow = true;
        m.renderOrder = 15;
        m.matrixAutoUpdate = false;
        pool.list.push(m);
        this.group.add(m);
      }
      m.visible = true;
      m.position.set(x, this.terr.heightAt(x + s / 2, z + s / 2), z);
      m.updateMatrix();
      m.updateMatrixWorld(true);
    };
    for (let a = -n; a <= n; a++)
      for (let b = -n; b <= n; b++) {
        const x = (gx + a) * P * 2,
          z = (gz + b) * P * 2,
          d = dist(x, z, P * 2);
        if (d > R) continue;
        if (d > 27) put(this.gpool[2], use[2]++, x, z, P * 2);
        else
          for (let i = 0; i < 2; i++)
            for (let j = 0; j < 2; j++) {
              const e = dist(x + i * P, z + j * P, P),
                l = e < 11 ? 0 : 1;
              put(this.gpool[l], use[l]++, x + i * P, z + j * P, P);
            }
        if (this.fpool && d < 40) put(this.fpool, fu++, x, z, P * 2);
      }
    this.gpool.forEach((p, l) => {
      for (let i = use[l]; i < p.list.length; i++) p.list[i].visible = false;
    });
    if (this.fpool) for (let i = fu; i < this.fpool.list.length; i++) this.fpool.list[i].visible = false;
  }
  dispose() {
    for (const d of this.disposables) d.dispose();
  }
}
const f01 = (v) => clamp(v * 0.5 + 0.5, 0, 1);
const LEAFLIT_FAR = /* glsl */ `{ float bk = clamp( dot( -geometryViewDir, directLight.direction ), 0.0, 1.0 ); reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * pow( diffuseColor.rgb, vec3( 0.85 ) ) * vec3( 1.1, 1.08, 0.75 ) * ( 0.10 + 0.6 * bk * bk * bk ); reflectedLight.directSpecular *= 0.4; }`;
