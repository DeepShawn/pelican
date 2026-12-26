// 路面：沿赛道拉出带路肩的路带，标线 / 裂缝 / 补丁 / 轮迹全部在着色器里按里程和横距解析计算；
// 另外生成桥梁（桥面侧板、桥墩）、护栏、路缘石、起点门、公里牌、弯道诱导标。
import * as THREE from 'three';
import { patch } from '../gfx/shared.js';
import { clamp, RNG } from '../core/math.js';
import { seaLight, seabedFog, tunnelLight } from './underwater.js';
import { buildTunnel } from './tunnel.js';

const box = (w, h, d, x = 0, y = 0, z = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
};

/** 合并几何体，可给每块指定颜色 */
export function merge(list) {
  let nv = 0,
    ni = 0;
  for (const { g } of list) {
    nv += g.attributes.position.count;
    ni += g.index ? g.index.count : g.attributes.position.count;
  }
  const P = new Float32Array(nv * 3),
    Nn = new Float32Array(nv * 3),
    C = new Float32Array(nv * 3),
    U = new Float32Array(nv * 2),
    M = new Float32Array(nv * 3),
    I = new Uint32Array(ni);
  let v = 0,
    k = 0;
  const col = new THREE.Color();
  for (const { g, c = 0xffffff, m = [0, 0.8, 0], mat } of list) {
    if (mat) g.applyMatrix4(mat);
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    P.set(g.attributes.position.array.subarray(0, n * 3), v * 3);
    Nn.set(g.attributes.normal.array.subarray(0, n * 3), v * 3);
    if (g.attributes.uv) U.set(g.attributes.uv.array.subarray(0, n * 2), v * 2);
    if (g.attributes.color) C.set(g.attributes.color.array.subarray(0, n * 3), v * 3);
    else {
      if (Array.isArray(c)) col.setRGB(...c);
      else col.set(c);
      for (let i = 0; i < n; i++) {
        C[(v + i) * 3] = col.r;
        C[(v + i) * 3 + 1] = col.g;
        C[(v + i) * 3 + 2] = col.b;
      }
    }
    for (let i = 0; i < n; i++) {
      M[(v + i) * 3] = m[0];
      M[(v + i) * 3 + 1] = m[1];
      M[(v + i) * 3 + 2] = m[2];
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) I[k++] = g.index.array[i] + v;
    else for (let i = 0; i < n; i++) I[k++] = i + v;
    v += n;
    g.dispose();
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.BufferAttribute(P, 3));
  o.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
  o.setAttribute('color', new THREE.BufferAttribute(C, 3));
  o.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  o.setAttribute('aMat', new THREE.BufferAttribute(M, 3));
  o.setIndex(new THREE.BufferAttribute(I, 1));
  return o;
}

/** 顶点色 + 顶点材质参数（金属度 / 粗糙度 / 自发光）的通用道具材质 */
export function propMaterial({ submerged = false, ...o } = {}) {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, ...o }), {
    key: 'prop' + (o.side || 0) + submerged,
    raw: submerged ? seabedFog : null,
    vHead: 'attribute vec3 aMat; varying vec3 vMatP;',
    vBegin: 'vMatP = aMat;',
    fHead: (submerged ? seaLight : '') + 'varying vec3 vMatP;',
    fRough: 'metalnessFactor = vMatP.x; roughnessFactor = mix( vMatP.y, vMatP.y * 0.45, uWet );',
    fEmissive: 'totalEmissiveRadiance += diffuseColor.rgb * vMatP.z * mix( 0.15, 1.0, uNight );',
  });
}

/** 路面贴字：车队标语、箭头，像真实环赛那样喷在路上 */
function decalAtlas() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 1024, 1024);
  x.fillStyle = '#fff';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  const f = (s) => `${s}px "Pelican Display","PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif`;
  const cell = (i, fn) => {
    x.save();
    x.translate((i % 4) * 256 + 128, Math.floor(i / 4) * 256 + 128);
    fn();
    x.restore();
  };
  ['加油', '冲啊', '鹈鹕', '环鹕', '拼了', '大嘴', '减速', '终点'].forEach((t, i) =>
    cell(i, () => {
      x.font = 'bold ' + f(116);
      x.fillText(t, 0, 6);
    }),
  );
  cell(8, () => {
    x.beginPath();
    x.moveTo(0, -110);
    x.lineTo(58, -20);
    x.lineTo(20, -20);
    x.lineTo(20, 110);
    x.lineTo(-20, 110);
    x.lineTo(-20, -20);
    x.lineTo(-58, -20);
    x.fill();
  });
  cell(9, () => {
    x.beginPath();
    x.ellipse(-12, 0, 74, 34, 0, 0, 7);
    x.moveTo(50, 0);
    x.lineTo(104, -38);
    x.lineTo(104, 38);
    x.fill();
    x.globalCompositeOperation = 'destination-out';
    x.beginPath();
    x.arc(-54, -8, 7, 0, 7);
    x.fill();
  });
  cell(10, () => {
    x.font = 'bold ' + f(92);
    x.fillText('500m', 0, 0);
  });
  cell(11, () => {
    x.font = 'bold ' + f(92);
    x.fillText('200m', 0, 0);
  });
  cell(12, () => {
    x.font = 'bold ' + f(92);
    x.fillText('1km', 0, 0);
  });
  cell(13, () => {
    for (let k = 0; k < 3; k++) {
      x.beginPath();
      x.moveTo(-70, 60 - k * 60);
      x.lineTo(0, 10 - k * 60);
      x.lineTo(70, 60 - k * 60);
      x.lineTo(70, 90 - k * 60);
      x.lineTo(0, 40 - k * 60);
      x.lineTo(-70, 90 - k * 60);
      x.fill();
    }
  });
  cell(14, () => {
    x.font = 'bold ' + f(104);
    x.fillText('起点', 0, 0);
  });
  // 斑驳磨损
  x.globalCompositeOperation = 'destination-out';
  const r = new RNG(5);
  for (let i = 0; i < 16000; i++) {
    x.globalAlpha = r.range(0.2, 0.9);
    const s = r.range(1, 4.5);
    x.fillRect(r.range(0, 1024), r.range(0, 1024), s, s);
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class Road {
  constructor(app, track, terrain, texgen) {
    this.app = app;
    this.tr = track;
    this.terr = terrain;
    this.group = new THREE.Group();
    this.group.name = 'road';
    this.disposables = [];
    this._surface(texgen);
    this._decals();
    this._bridges(texgen);
    this._sides();
    if (track.junctions.length) this._directions();
    if (track.tunnel) buildTunnel(this, merge);
    this._gate();
    this._ramps(texgen);
  }
  _add(m, cast = false, recv = true) {
    m.castShadow = cast;
    m.receiveShadow = recv;
    this.group.add(m);
    this.disposables.push(m.geometry);
    if (m.isInstancedMesh) this.disposables.push(m);
    if (m.material.dispose) this.disposables.push(m.material);
    return m;
  }

  _surface(tg) {
    const tr = this.tr,
      hw = tr.hw,
      sh = 1.35,
      prof = [-hw - sh, -hw - 0.35, -hw, -hw * 0.5, 0, hw * 0.5, hw, hw + 0.35, hw + sh],
      M = prof.length,
      segs = tr.closed ? tr.n : tr.n - 1,
      chunk = 40;
    const o = {};
    const name = tr.def.surface === 'cobble' ? 'cobble' : tr.def.surface === 'gravel' ? 'gravel' : 'asphalt';
    const t = tg.get(name, this.app.q.tex),
      g2 = tg.get('gravel', 512);
    const isA = name === 'asphalt';
    this.mat = patch(
      new THREE.MeshStandardMaterial({
        roughness: 1,
        metalness: 0,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      {
        key: 'road' + name + tr.closed + !!tr.tunnel,
        uniforms: {
          tA: { value: t.map },
          tN: { value: t.nrm },
          tA2: { value: g2.map },
          tN2: { value: g2.nrm },
          uR: { value: new THREE.Vector4(hw, tr.len, tr.startS, tr.finishS) },
          ...(tr.tunnel && {
            uSpan: { value: new THREE.Vector2(tr.tube.first * tr.ds, tr.tube.spanScale) },
            uBike: { value: (this.bikePosition = new THREE.Vector3(0, 1e4, 0)) },
            uForward: { value: (this.bikeDirection = new THREE.Vector2()) },
          }),
        },
        vHead: 'attribute vec4 aR; varying vec4 vR; varying vec3 vRT;',
        vBegin: 'vR = aR; vRT = normalize( ( modelMatrix * vec4( cross( vec3( 0.0, 1.0, 0.0 ), normal ), 0.0 ) ).xyz + 1e-5 );',
        fHead:
          (tr.tunnel ? tunnelLight + 'uniform vec2 uSpan; uniform vec3 uBike; uniform vec2 uForward;' : '') +
          'uniform sampler2D tA, tN, tA2, tN2; uniform vec4 uR; varying vec4 vR; varying vec3 vRT; vec3 gN2; float gR2, gMark;',
        fColor: /* glsl */ `
        float junction = smoothstep(0., 1., -vR.w); float s = vR.x, lat = vR.y, br = vR.z; float al = abs( lat ); vec3 wp = cameraPosition + vFogRay; float dist = length( vFogRay ); vec2 uv = wp.xz / ${name === 'cobble' ? '2.4' : '1.6'}; ${name === 'cobble' ? 'if (junction < 0.5) uv = vec2( lat, s ) / 2.4;' : ''}
        vec4 a = texture2D( tA, uv ), n = texture2D( tN, uv ); vec4 mb = texture2D( uNoiseTex, wp.xz * 0.043 ), mc = texture2D( uNoiseTex, wp.xz * 0.23 ), md = texture2D( uNoiseTex, vec2( lat * 0.31, s * 0.012 ) );
        float far = smoothstep( 12.0, 60.0, dist ); vec4 a2 = texture2D( tA, uv * 0.171 ); a = mix( a, a2, far * 0.7 );
        vec3 c = a.rgb * a.rgb; vec3 nn = vec3( n.x * 2.0 - 1.0, 0.0, n.y * 2.0 - 1.0 ); float r = n.z; gMark = 0.0;
        ${
          isA
            ? /* glsl */ `
        c *= 1.18; c *= 0.80 + 0.42 * mb.r + 0.16 * ( md.g - 0.5 );
        float tk = exp( -pow( abs( al - uR.x * 0.48 ) / 0.62, 2.0 ) ); c *= 1.0 - 0.13 * tk; r -= 0.07 * tk;          // 轮迹磨光
        float pch = step( 0.80, h21( vec2( floor( s / 17.0 ), floor( ( lat + 1.4 ) / 2.8 ) ) ) ) ; vec2 pf = vec2( fract( s / 17.0 ) * 17.0, fract( ( lat + 1.4 ) / 2.8 ) * 2.8 ); float pe = step( 3.0, pf.x ) * step( pf.x, 8.5 ) * step( 0.25, pf.y ) * step( pf.y, 2.55 ) * pch * step( al, uR.x - 0.3 ); float pl = pe * ( 1.0 - step( 3.06, pf.x ) * step( pf.x, 8.44 ) * step( 0.31, pf.y ) * step( pf.y, 2.49 ) ); c = mix( c, c * 0.70, pe * 0.8 ); c = mix( c, vec3( 0.015 ), pl * 0.8 );
        float ck = abs( texture2D( uNoiseTex, wp.xz * 0.062 + mc.rg * 0.035 ).g - 0.5 ); float ckm = smoothstep( 0.60, 0.74, texture2D( uNoiseTex, wp.xz * 0.009 + 0.2 ).b ); float crk = smoothstep( 0.0075, 0.002, ck ) * ckm * ( 1.0 - far ); c = mix( c, vec3( 0.016 ), crk * 0.8 );
        float w = fwidth( lat ) * 0.8 + 0.004; float ed = smoothstep( 0.06 + w, 0.06, abs( al - ( uR.x - 0.28 ) ) ); float ds = fract( s / 9.0 ); float cd = smoothstep( 0.065 + w, 0.065, al ) * step( ds, 0.44 );
        gMark = max( ed, cd ) * smoothstep( 0.16, 0.42, mc.r * 0.55 + a.a * 0.55 ) * 0.92;`
            : name === 'cobble'
              ? /* glsl */ `
        c *= 0.95 + 0.5 * mb.r; float w = fwidth( lat ) + 0.004; float gut = smoothstep( 0.16 + w, 0.16, abs( al - ( uR.x - 0.35 ) ) ); c *= 1.0 - 0.35 * gut;`
              : /* glsl */ `
        c *= vec3( 1.05, 0.98, 0.88 ) * ( 0.72 + 0.6 * mb.r ); float tk = exp( -pow( abs( al - uR.x * 0.42 ) / 0.55, 2.0 ) ); c *= 1.0 - 0.18 * tk; nn *= 1.0 - 0.45 * tk;`
        }
        // 平交覆盖区的铺装按世界坐标采样，消除重合路面上闪动的轮迹和标线。
        c = mix(c, a.rgb * a.rgb * (0.95 + 0.5 * mb.r), junction);
        gMark *= 1.0 - junction;
        r = mix(r, n.z, junction);
        // 起终点棋盘格
        float ss = mod( s - uR.z + uR.y * 0.5, uR.y ) - uR.y * 0.5; float fs = mod( s - uR.w + uR.y * 0.5, uR.y ) - uR.y * 0.5; float ln = min( abs( ss ), abs( fs ) );
        if ( ln < 0.9 && al < uR.x - 0.1 ) { vec2 q = floor( vec2( ( ( abs( ss ) < abs( fs ) ? ss : fs ) + 0.9 ) / 0.45, ( lat + 40.0 ) / 0.45 ) ); float k = mod( q.x + q.y, 2.0 ); float we = smoothstep( 0.1, 0.4, mc.r * 0.5 + a.a * 0.5 ); c = mix( c, mix( vec3( 0.02 ), vec3( 0.74 ), k ), we ); gMark *= 1.0 - we; }
        c = mix( c, vec3( 0.72, 0.72, 0.70 ) * ( 0.85 + 0.25 * mb.r ), gMark ); r = mix( r, 0.62, gMark );
        // 破碎的路边与砂石路肩
        vec4 ga = texture2D( tA2, wp.xz / 1.37 ), gn = texture2D( tN2, wp.xz / 1.37 ); float edge = smoothstep( uR.x - 0.10, uR.x + 0.16, al + ( mc.g - 0.5 ) * 0.42 + ( a.a - 0.5 ) * 0.12 ) * ( 1.0 - br );
        c = mix( c, ga.rgb * ga.rgb * vec3( 0.92, 0.88, 0.80 ) * ( 0.7 + 0.5 * mb.r ), edge ); nn = mix( nn, vec3( gn.x * 2.0 - 1.0, 0.0, gn.y * 2.0 - 1.0 ), edge ); r = mix( r, gn.z, edge );
        float cut = smoothstep( uR.x + 0.55, uR.x + 1.25, al + ( mc.r - 0.5 ) * 0.9 + ( ga.a - 0.5 ) * 0.5 ) * ( 1.0 - br ); if ( cut > 0.72 ) discard;
        // 雨天积水。隧道内的地面保留透过拱顶的光影。
        float wet = uWet * (1.0 - max(0., vR.w));
        float pud = wet * smoothstep( 0.50, 0.70, mb.g * 0.6 + mb.r * 0.4 - 0.35 * a.a + 0.12 * smoothstep( 0.3, 1.0, al / uR.x ) + 0.09 ) * ( 1.0 - edge ); c *= mix( 1.0, 0.50, wet ); r = mix( r, 0.34, wet * 0.8 ); r = mix( r, 0.045, pud ); nn *= 1.0 - pud * 0.97;
        if ( pud > 0.05 ) { vec2 rp = wp.xz * 3.2; vec2 rc = floor( rp ); vec2 rf = fract( rp ) - 0.5; float ph = fract( h21( rc ) + uTime * ( 0.9 + 0.5 * h21( rc + 3.1 ) ) ); float rr = length( rf + ( h22( rc + floor( uTime + h21( rc ) ) ) - 0.5 ) * 0.4 ); float rw = sin( ( rr - ph * 0.5 ) * 46.0 ) * smoothstep( 0.07, 0.0, abs( rr - ph * 0.5 ) ) * ( 1.0 - ph ); nn += vec3( rf.x, 0.0, rf.y ) / max( rr, 0.05 ) * rw * 0.45 * pud * ( 1.0 - far ); }
        gN2 = nn * ( 1.0 - 0.6 * far ); gR2 = r; diffuseColor.rgb = c * mix( 1.0, n.w, 0.5 );`,
        fEnd: tr.tunnel
          ? /* glsl */ `
          if (vR.w > 0.) {
            float section = (s - uSpan.x) * uSpan.y;
            float curb = max(0., uR.x-al);
            vec3 lane = filteredSun(wp, outgoingLight, gSolarDirect);
            lane *= 0.47 + 0.53*smoothstep(0.,0.7,curb);
            lane += tunnelLamps(diffuseColor.rgb,section,curb,0.);
            // 轮胎下的接触暗部由车身在路面的实际投影决定，起跳后淡出。
            vec3 delta = wp - uBike;
            float along = dot(delta.xz,uForward);
            float across = dot(delta.xz,vec2(-uForward.y,uForward.x));
            float tyre = min(abs(along+0.4),abs(along-0.5));
            float contact = exp(-120.*across*across - 34.*tyre*tyre);
            float ambient = exp(-6.*across*across - 1.7*along*along);
            lane *= 1. - (0.46*contact + 0.28*ambient) * (1.-smoothstep(0.04,0.52,abs(delta.y)));
            outgoingLight = mix(outgoingLight,lane,vR.w);
          }`
          : '',
        fRough: 'roughnessFactor = gR2;',
        fNormal: 'normal = normalize( normal + ( viewMatrix * vec4( gN2 * 0.8, 0.0 ) ).xyz );',
        fLight:
          '{ float amb = texture2D( uShadeTex, wp.xz * uShadeXf.x + uShadeXf.y ).b; reflectedLight.indirectDiffuse *= amb; }',
      },
    );
    for (let c0 = 0; c0 < segs; c0 += chunk) {
      const c1 = Math.min(c0 + chunk, segs),
        P = [],
        N = [],
        R = [],
        I = [];
      let r = 0;
      for (let i = c0; i <= c1; i++, r++) {
        const k = tr.i(i),
          s = i * tr.ds;
        tr.at(k, undefined, undefined, o);
        const rx = -tr.tz[k],
          rz = tr.tx[k],
          tb = Math.tan(tr.bank[k]),
          gr = tr.grade[k];
        for (let j = 0; j < M; j++) {
          const w = prof[j],
            al = Math.abs(w);
          o.lat = clamp(w, -hw, hw);
          let y = tr.deckY(o);
          if (al > hw) y -= tr.bridge[k] ? 0 : al > hw + 0.5 ? 0.3 : 0.02;
          const e = tr.bridge[k] ? clamp(w, -hw - 0.35, hw + 0.35) : w;
          P.push(tr.x[k] + rx * e, y, tr.z[k] + rz * e);
          const nx = rx * tb - tr.tx[k] * gr,
            nz = rz * tb - tr.tz[k] * gr,
            l = Math.hypot(nx, 1, nz);
          N.push(nx / l, 1 / l, nz / l);
          // 第四分量在隧道内为 1，平交口为 -1。
          R.push(s, e, tr.bridge[k], tr.tunnel?.[k] || -tr.junction[k]);
        }
        if (i < c1)
          for (let j = 0; j < M - 1; j++) {
            const a = r * M + j,
              b = a + 1,
              c = a + M,
              d = c + 1;
            I.push(a, b, c, b, d, c);
          }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('aR', new THREE.Float32BufferAttribute(R, 4));
      g.setIndex(I);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.mat);
      m.receiveShadow = true;
      m.renderOrder = 20;
      this.group.add(m);
      this.disposables.push(g);
    }
    this.disposables.push(this.mat);
  }

  _decals() {
    const tr = this.tr;
    if (tr.def.surface !== 'asphalt') return;
    const rng = new RNG(tr.def.seed + 5),
      P = [],
      U = [],
      N = [],
      I = [],
      C = [];
    const o = {};
    const put = (s, lat, cell, w, h, col, flip) => {
      if (tr.pos(tr.wrapS(s), lat, o).junction) return;
      const n = 6,
        b = P.length / 3;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        for (const e of [-0.5, 0.5]) {
          tr.pos(tr.wrapS(s + (t - 0.5) * h), lat + e * w, o);
          P.push(o.px, o.py + 0.012, o.pz);
          N.push(0, 1, 0);
          const u = ((cell % 4) + (flip ? 0.5 - e : 0.5 + e)) / 4,
            v = 1 - (Math.floor(cell / 4) + (flip ? t : 1 - t)) / 4;
          U.push(u, v);
          C.push(...col);
        }
        if (i < n) {
          const a = b + i * 2;
          I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
    };
    const W = [0.8, 0.8, 0.78],
      Y = [0.86, 0.62, 0.08],
      R = [0.72, 0.13, 0.08],
      B = [0.1, 0.32, 0.62];
    for (let s = 60; s < tr.len - 60; s += rng.range(38, 96)) {
      const c = rng.pick([0, 1, 2, 3, 4, 5, 9, 9]);
      put(s, rng.range(-0.45, 0.45) * tr.hw, c, rng.range(2.0, 2.9), rng.range(2.6, 3.8), rng.pick([W, W, Y, R, B]));
    }
    for (const [d, c] of [
      [1000, 12],
      [500, 10],
      [200, 11],
    ])
      if (tr.len > d * 1.4) put(tr.finishS - d, 0, c, 3.0, 4.2, W);
    for (const r of tr.ramps) {
      put(r.s - 7, r.lat, 13, 2.0, 3.4, Y);
      put(r.s - 12, r.lat, 13, 2.0, 3.4, Y);
    }
    // 急弯前的减速提示
    for (let i = 0; i < tr.n; i += 4) {
      if (tr.vmax[i] < 9.5 && tr.vmax[tr.i(i - 8)] > 12) {
        put(i * tr.ds - 14, 0, 6, 2.6, 4.0, W);
        i += 40;
      }
    }
    if (!P.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setIndex(I);
    const tex = decalAtlas();
    this.disposables.push(tex);
    const mat = patch(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.75,
        metalness: 0,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
      {
        key: 'decal',
        uniforms: { tD: { value: tex } },
        vHead: 'varying vec2 vU;',
        vBegin: 'vU = uv;',
        fHead: 'uniform sampler2D tD; varying vec2 vU;',
        fColor: 'diffuseColor.a = texture2D( tD, vU ).a * 0.86;',
      },
    );
    const m = this._add(new THREE.Mesh(g, mat));
    m.renderOrder = 21;
  }

  // 桥：连续的侧梁 + 每隔一段的桥墩
  // 只在当前路线前方的平交口铺出方向标，不把其他几圈的箭头同时叠进路口。
  _directions() {
    const tr = this.tr,
      count = 7,
      spacing = 7;
    const geo = new THREE.BufferGeometry();
    const p = new THREE.BufferAttribute(new Float32Array(count * 6 * 3), 3);
    geo.setAttribute('position', p);
    const index = [];
    for (let i = 0; i < count; i++) {
      const a = i * 6;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a + 2, a + 3, a + 4, a + 3, a + 5, a + 4);
    }
    geo.setIndex(index);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(3.6, 1.55, 0.035),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = this._add(new THREE.Mesh(geo, mat), false, false);
    mesh.name = 'junction-guide';
    mesh.visible = false;
    mesh.frustumCulled = false;
    const o = {};
    let prev;
    this.updateGuide = (s, show) => {
      const first = Math.floor(s / spacing) + 1;
      if (!show) {
        mesh.visible = false;
        return;
      }
      if (first !== prev) {
        prev = first;
        let n = 0;
        for (let k = 0; k < count; k++) {
          const at = (first + k) * spacing;
          if (!tr.closed && at >= tr.finishS) break;
          if (!tr.pos(at, 0, o).junction) continue;
          for (let side = -1; side <= 1; side++)
            for (let edge = 0; edge < 2; edge++) {
              tr.pos(at + (side ? -0.85 : 0.55) + edge * 0.56, side * 0.92, o);
              p.setXYZ(n++, o.px, o.py + 0.026, o.pz);
            }
        }
        p.needsUpdate = true;
        geo.setDrawRange(0, n * 2);
      }
      mesh.visible = geo.drawRange.count > 0;
    };
  }

  _bridges(tg) {
    const tr = this.tr,
      hw = tr.hw + 0.42,
      P = [],
      N = [],
      U = [],
      I = [],
      o = {};
    const segs = tr.closed ? tr.n : tr.n - 1;
    const piers = (this.piers = []);
    let since = 99;
    const deep = 1.05;
    for (let i = 0; i < segs; i++) {
      const j = tr.i(i + 1);
      if (!(tr.bridge[i] && tr.bridge[j])) {
        since = 99;
        continue;
      }
      const b = P.length / 3;
      for (const k of [i, j]) {
        tr.at(k, undefined, undefined, o);
        const rx = -tr.tz[k],
          rz = tr.tx[k];
        const V = (w, dy, nx, ny, nz, u, v) => {
          o.lat = clamp(w, -tr.hw, tr.hw);
          if (o.junction && dy > 0) dy = -0.03;
          P.push(tr.x[k] + rx * w, tr.deckY(o) + dy, tr.z[k] + rz * w);
          N.push(nx, ny, nz);
          U.push(u, v);
        };
        const s = ((k === i ? i : i + 1) * tr.ds) / 3;
        V(-hw, 0.22, -rx, 0, -rz, s, 0.44);
        V(-hw, -deep, -rx, 0, -rz, s, 0);
        V(-hw, -deep, 0, -1, 0, s, 0);
        V(hw, -deep, 0, -1, 0, s, 2.6);
        V(hw, -deep, rx, 0, rz, s, 0);
        V(hw, 0.22, rx, 0, rz, s, 0.44);
        V(-hw, 0.22, 0, 1, 0, s, 0);
        V(-hw + 0.36, 0.22, 0, 1, 0, s, 0.12);
        V(-hw + 0.36, 0.22, rx, 0, rz, s, 0.1);
        V(-hw + 0.36, -0.05, rx, 0, rz, s, 0);
        V(hw, 0.22, 0, 1, 0, s, 0.12);
        V(hw - 0.36, 0.22, 0, 1, 0, s, 0);
        V(hw - 0.36, 0.22, -rx, 0, -rz, s, 0.1);
        V(hw - 0.36, -0.05, -rx, 0, -rz, s, 0);
      }
      const q = (a, c, f) => {
        const A = b + a,
          B = b + c,
          C = b + 14 + a,
          D = b + 14 + c;
        if (f) I.push(A, C, B, B, C, D);
        else I.push(A, B, C, B, D, C);
      };
      q(0, 1, 1);
      q(2, 3, 1);
      q(4, 5, 1);
      q(6, 7, 0);
      q(8, 9, 0);
      q(11, 10, 0);
      q(12, 13, 1);
      since += tr.ds;
      if (since > 17) {
        const y = tr.y[i] - deep,
          gy = this.terr.heightAt(tr.x[i], tr.z[i]);
        const block = tr.pierBlocked(i);
        if (block) {
          since = 13;
        } else {
          if (y - gy > 1.2) piers.push([i, y, gy]);
          since = 0;
        }
      }
    }
    if (!P.length) return;
    const t = tg.get('stone', 512);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I);
    const mat = (this.stoneMat = stoneMaterial(t, 1, [1, 1, 1], { submerged: !!tr.tunnel }));
    const m = this._add(new THREE.Mesh(g, mat), true);
    m.material.side = THREE.DoubleSide;
    if (piers.length) {
      const pl = [];
      for (const [i, y, gy] of piers) {
        const h = y - gy + 2.5,
          a = Math.atan2(tr.tx[i], tr.tz[i]);
        const M = new THREE.Matrix4().makeRotationY(a);
        M.setPosition(tr.x[i], gy - 2.5, tr.z[i]);
        const p = new THREE.CylinderGeometry(0.72, 0.95, h, 14, 1);
        p.scale(Math.min(tr.hw * 0.62, 2.6), 1, 1);
        p.translate(0, h / 2, 0);
        uvScale(p, 3.2, h / 3);
        pl.push({ g: p, mat: M.clone() });
        const c = new THREE.BoxGeometry(tr.hw * 1.7, 0.7, 1.7);
        c.translate(0, h - 0.35, 0);
        uvScale(c, 2, 0.4);
        pl.push({ g: c, mat: M.clone() });
      }
      this._add(new THREE.Mesh(merge(pl), mat), true);
    }
  }

  // 护栏（临崖、桥面、急弯外侧）、反光柱、路缘石、诱导标
  _sides() {
    const tr = this.tr,
      terr = this.terr,
      rail = [],
      curb = [],
      posts = [],
      chev = [];
    const segs = tr.closed ? tr.n : tr.n - 1;
    const o = {};
    this.railMask = [new Uint8Array(tr.n), new Uint8Array(tr.n)];
    for (const side of [-1, 1]) {
      const need = new Uint8Array(tr.n),
        cb = new Uint8Array(tr.n);
      for (let i = 0; i < tr.n; i++) {
        const rx = -tr.tz[i] * side,
          rz = tr.tx[i] * side;
        const drop = tr.y[i] - terr.heightAt(tr.x[i] + rx * (tr.hw + 7), tr.z[i] + rz * (tr.hw + 7));
        const k = tr.k[i] * side;
        if (!tr.bridge[i] && (drop > 3.0 || (k < -0.035 && drop > 0.9))) need[i] = 1;
        if (k > (tr.splits.length ? 0.014 : 0.028) && !tr.bridge[i]) cb[i] = 1;
        if (Math.abs(tr.k[i]) > 0.05 && k < 0) cb[i] = 1;
      }
      const dil = (a, w) => {
        const b = a.slice();
        for (let i = 0; i < tr.n; i++) if (a[i]) for (let k = -w; k <= w; k++) b[tr.i(i + k)] = 1;
        return b;
      };
      const R = dil(need, 4),
        C = dil(cb, 2);
      for (let i = 0; i < segs; i++) {
        const j = tr.i(i + 1);
        if (tr.junction[i] || tr.junction[j]) continue;
        // 不能让护栏挡住立交下方的路
        const clash = tr.crossings.some((c) => Math.hypot(c.x - tr.x[i], c.z - tr.z[i]) < tr.hw * 2.4) && !tr.over[i];
        const near = clash && !tr.bridge[i];
        if ((R[i] && R[j] && !near) || (tr.bridge[i] && tr.bridge[j])) {
          this.railMask[side > 0 ? 1 : 0][i] = 1;
          if (tr.tunnel?.[i]) continue; // 玻璃下方的连续防撞台替代桥栏，保留原有碰撞范围
          rail.push([i, j, side, tr.bridge[i] && tr.bridge[j]]);
        }
        if (C[i] && C[j]) curb.push([i, j, side]);
        if (i % 12 === 0 && !R[i] && !tr.bridge[i]) posts.push([i, side]);
        if (Math.abs(tr.k[i]) > (tr.splits.length ? 0.014 : 0.034) && tr.k[i] * side < 0 && i % 4 === 0)
          chev.push([i, side, tr.k[i] > 0 ? 1 : -1]);
      }
    }
    const mat = (this.propMat = propMaterial());
    this.disposables.push(mat);
    if (rail.length) {
      // W 形波纹护栏，桥上为双横杆
      const P = [],
        N = [],
        C = [],
        M = [],
        I = [];
      const prof = [
        [0.5, 0.0],
        [0.545, 0.055],
        [0.6, 0.0],
        [0.655, 0.055],
        [0.71, 0.0],
      ];
      for (const [i, j, side, br] of rail) {
        const b = P.length / 3;
        const off = br ? tr.hw + 0.24 : tr.hw + 0.95,
          y0 = br ? 0.24 : 0;
        [i, j].forEach((k) => {
          const rx = -tr.tz[k] * side,
            rz = tr.tx[k] * side;
          o.lat = 0;
          tr.at(k, undefined, undefined, o);
          o.lat = tr.hw * side;
          const by = br ? tr.deckY(o) : Math.max(tr.deckY(o) - 0.12, terr.heightAt(tr.x[k] + rx * off, tr.z[k] + rz * off));
          const pr = br
            ? [
                [0.34, 0],
                [0.4, 0.03],
                [0.62, 0],
                [0.8, 0.0],
                [0.86, 0.03],
              ]
            : prof;
          pr.forEach(([y, d], q) => {
            P.push(tr.x[k] + rx * (off - d), by + y0 + y, tr.z[k] + rz * (off - d));
            N.push(-rx * 0.8, q % 2 ? 0.1 : 0.5 - q * 0.2, -rz * 0.8);
            const c = br ? [0.62, 0.64, 0.66] : [0.56, 0.58, 0.6];
            C.push(...c);
            M.push(0.85, 0.42, 0);
          });
        });
        for (let q = 0; q < 4; q++) {
          if (br && (q === 1) | br && q === 2) continue;
          const a = b + q,
            c = a + 5;
          I.push(a, a + 1, c, a + 1, c + 1, c);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.setAttribute('aMat', new THREE.Float32BufferAttribute(M, 3));
      g.setIndex(I);
      const rm = propMaterial({ side: THREE.DoubleSide });
      this._add(new THREE.Mesh(g, rm), true);
      const pg = merge([{ g: box(0.09, 0.78, 0.13, 0, 0.36, 0), c: [0.45, 0.46, 0.47], m: [0.8, 0.5, 0] }]);
      const inst = [];
      rail.forEach(([i, , side, br]) => {
        if (i % (br ? 1 : 2)) return;
        const off = br ? tr.hw + 0.24 : tr.hw + 1.02,
          rx = -tr.tz[i] * side,
          rz = tr.tx[i] * side;
        tr.at(i, undefined, undefined, o);
        o.lat = tr.hw * side;
        const x = tr.x[i] + rx * off,
          z = tr.z[i] + rz * off;
        inst.push([
          x,
          br ? tr.deckY(o) + 0.24 : Math.max(tr.deckY(o) - 0.12, terr.heightAt(x, z)),
          z,
          Math.atan2(tr.tx[i], tr.tz[i]),
          1,
        ]);
      });
      this._inst(pg, mat, inst);
    }
    if (curb.length) {
      const P = [],
        N = [],
        C = [],
        M = [],
        I = [];
      for (const [i, j, side] of curb) {
        const b = P.length / 3;
        const red = Math.floor(i / 1) % 2;
        const c = red ? [0.6, 0.045, 0.03] : [0.8, 0.79, 0.76];
        for (const k of [i, j]) {
          const rx = -tr.tz[k] * side,
            rz = tr.tx[k] * side;
          tr.at(k, undefined, undefined, o);
          for (const [w, h] of [
            [-0.02, 0.012],
            [0.1, 0.065],
            [0.46, 0.075],
            [0.5, -0.1],
          ]) {
            o.lat = tr.hw * side;
            const e = tr.hw + w;
            P.push(tr.x[k] + rx * e, tr.deckY(o) + h, tr.z[k] + rz * e);
            N.push(w > 0.45 ? rx : -rx * 0.2, 1, w > 0.45 ? rz : -rz * 0.2);
            C.push(...c);
            M.push(0, 0.72, 0);
          }
        }
        for (let q = 0; q < 3; q++) {
          const a = b + q,
            c2 = a + 4;
          if (side > 0) I.push(a, a + 1, c2, a + 1, c2 + 1, c2);
          else I.push(a, c2, a + 1, a + 1, c2, c2 + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.setAttribute('aMat', new THREE.Float32BufferAttribute(M, 3));
      g.setIndex(I);
      this._add(new THREE.Mesh(g, mat));
    }
    if (tr.def.surface === 'asphalt') {
      // 路缘反光道钉，在弯道和隧道里缩短间距。
      const stud = merge([
        { g: box(0.16, 0.036, 0.15, 0, 0.012), c: [0.21, 0.22, 0.24], m: [0.5, 0.4, 0] },
        { g: box(0.11, 0.032, 0.045, 0, 0.026, 0.058), c: [0.96, 0.56, 0.08], m: [0.06, 0.25, 1.8] },
        { g: box(0.11, 0.032, 0.045, 0, 0.026, -0.058), c: [0.7, 0.9, 0.94], m: [0.06, 0.25, 1.6] },
      ]);
      const inst = [];
      for (let s = 6; s < tr.len; s += o.tunnel || Math.abs(o.k) > 0.012 ? 6 : 12) {
        for (const side of [-1, 1]) {
          tr.pos(s, side * (tr.hw - 0.35), o);
          if (o.junction) continue;
          inst.push([o.px, o.py, o.pz, Math.atan2(-o.tx, -o.tz), 1]);
        }
      }
      this._inst(stud, mat, inst, false);
    }
    if (posts.length) {
      const pg = merge([
        { g: new THREE.CylinderGeometry(0.045, 0.055, 0.95, 8).translate(0, 0.4, 0), c: [0.82, 0.82, 0.8], m: [0, 0.6, 0] },
        { g: new THREE.CylinderGeometry(0.0565, 0.0565, 0.17, 8).translate(0, 0.7, 0), c: [0.03, 0.03, 0.035], m: [0, 0.5, 0] },
        { g: box(0.05, 0.1, 0.02, 0, 0.7, 0.052), c: [0.95, 0.35, 0.08], m: [0, 0.25, 1.4] },
        { g: box(0.05, 0.1, 0.02, 0, 0.7, -0.052), c: [0.95, 0.9, 0.8], m: [0, 0.25, 1.4] },
      ]);
      const inst = posts.map(([i, side]) => {
        const off = tr.hw + 1.25,
          x = tr.x[i] - tr.tz[i] * side * off,
          z = tr.z[i] + tr.tx[i] * side * off;
        return [x, terr.heightAt(x, z), z, Math.atan2(-tr.tx[i], -tr.tz[i]), 1];
      });
      this._inst(pg, mat, inst);
    }
    if (chev.length) {
      const mk = (dir) => {
        const l = [
          { g: box(0.86, 0.62, 0.035, 0, 1.02, 0), c: [0.05, 0.05, 0.055], m: [0.1, 0.5, 0] },
          { g: new THREE.CylinderGeometry(0.03, 0.03, 0.95, 6).translate(0, 0.35, -0.03), c: [0.5, 0.5, 0.5], m: [0.8, 0.45, 0] },
        ];
        for (const cx of [-0.2, 0.18])
          for (const s of [-1, 1]) {
            const b = box(0.4, 0.13, 0.045);
            b.applyMatrix4(new THREE.Matrix4().makeRotationZ(s * dir * -0.86));
            b.translate(cx * dir, 1.02 + s * 0.135, 0.004);
            l.push({ g: b, c: [0.96, 0.7, 0.06], m: [0, 0.35, 0.55] });
          }
        return merge(l);
      };
      for (const dir of [-1, 1]) {
        const inst = chev
          .filter((c) => c[2] === dir)
          .map(([i, side]) => {
            const off = tr.hw + 2.0,
              x = tr.x[i] - tr.tz[i] * side * off,
              z = tr.z[i] + tr.tx[i] * side * off;
            return [x, terr.heightAt(x, z), z, Math.atan2(-tr.tx[tr.i(i - 5)], -tr.tz[tr.i(i - 5)]), 1];
          });
        if (inst.length) this._inst(mk(dir), mat, inst);
      }
    }
  }
  _inst(g, mat, list, cast = true) {
    const m = new THREE.InstancedMesh(g, mat, list.length),
      M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      p = new THREE.Vector3(),
      s = new THREE.Vector3();
    list.forEach(([x, y, z, a, k], i) => {
      M.compose(p.set(x, y, z), Q.setFromAxisAngle(up, a), s.set(k, k, k));
      m.setMatrixAt(i, M);
    });
    m.computeBoundingSphere();
    return this._add(m, cast);
  }

  // 起终点龙门
  _gate() {
    const tr = this.tr,
      o = {};
    const mk = (s, label, col) => {
      tr.pos(tr.wrapS(s), 0, o);
      const W = tr.hw * 2 + 2.6,
        H = 5.2,
        g = new THREE.Group();
      const l = [];
      for (const sd of [-1, 1]) {
        const x = (sd * W) / 2;
        for (const [dx, dz] of [
          [-0.22, -0.22],
          [0.22, -0.22],
          [-0.22, 0.22],
          [0.22, 0.22],
        ])
          l.push({
            g: new THREE.CylinderGeometry(0.035, 0.035, H + 2, 8).translate(x + dx, (H + 2) / 2 - 2, dz),
            c: [0.72, 0.73, 0.75],
            m: [0.9, 0.35, 0],
          });
        for (let y = 0; y < H; y += 0.55) {
          for (const [a, b, c, d] of [
            [-0.22, -0.22, 0.22, -0.22],
            [0.22, 0.22, -0.22, 0.22],
            [-0.22, 0.22, -0.22, -0.22],
            [0.22, -0.22, 0.22, 0.22],
          ]) {
            const v = new THREE.Vector3(c - a, 0.55, d - b),
              L = v.length();
            const r = new THREE.CylinderGeometry(0.016, 0.016, L, 5);
            r.applyMatrix4(
              new THREE.Matrix4().makeRotationFromQuaternion(
                new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()),
              ),
            );
            r.translate(x + (a + c) / 2, y + 0.275, (b + d) / 2);
            l.push({ g: r, c: [0.7, 0.71, 0.73], m: [0.9, 0.35, 0] });
          }
        }
        l.push({ g: box(1.1, 0.5, 1.1, x, -0.05, 0), c: [0.25, 0.25, 0.26], m: [0, 0.9, 0] });
      }
      for (const [y, z] of [
        [H, -0.22],
        [H, 0.22],
        [H + 0.5, -0.22],
        [H + 0.5, 0.22],
      ])
        l.push({
          g: new THREE.CylinderGeometry(0.035, 0.035, W + 0.5, 8).rotateZ(Math.PI / 2).translate(0, y, z),
          c: [0.72, 0.73, 0.75],
          m: [0.9, 0.35, 0],
        });
      g.add(this._add(new THREE.Mesh(merge(l), this.propMat), true));
      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 160;
      const x = c.getContext('2d');
      const gr = x.createLinearGradient(0, 0, 1024, 0);
      gr.addColorStop(0, col[0]);
      gr.addColorStop(1, col[1]);
      x.fillStyle = gr;
      x.fillRect(0, 0, 1024, 160);
      x.fillStyle = 'rgba(255,255,255,.14)';
      for (let i = -2; i < 14; i++) {
        x.beginPath();
        x.moveTo(i * 90, 160);
        x.lineTo(i * 90 + 46, 160);
        x.lineTo(i * 90 + 126, 0);
        x.lineTo(i * 90 + 80, 0);
        x.fill();
      }
      x.fillStyle = '#fff';
      x.textBaseline = 'middle';
      x.textAlign = 'center';
      x.font = 'italic bold 104px "Pelican Display","PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
      x.fillText(label, 512, 84);
      x.fillStyle = '#ffd23c';
      x.font = 'italic bold 44px "Pelican Display","PingFang SC","Microsoft YaHei",sans-serif';
      x.fillText('TOUR DE PELICAN', 185, 84);
      x.fillText(tr.def.name.slice(0, 9), 845, 84);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      this.disposables.push(t);
      const bm = new THREE.MeshStandardMaterial({
        map: t,
        roughness: 0.7,
        side: THREE.FrontSide,
        emissive: 0xffffff,
        emissiveMap: t,
        emissiveIntensity: 0.06,
      });
      for (const f of [1, -1]) {
        const b = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.6, 1.15), bm);
        b.position.set(0, H + 0.24, f * 0.27);
        if (f < 0) b.rotation.y = Math.PI;
        g.add(b);
        this.disposables.push(b.geometry);
      }
      this.disposables.push(bm);
      g.position.set(o.px, o.py, o.pz);
      g.rotation.y = Math.atan2(-o.tx, -o.tz);
      g.children.forEach((m) => {
        m.castShadow = true;
      });
      this.group.add(g);
    };
    if (tr.closed) mk(0, '环 鹕 赛', ['#0e5a78', '#0a3d5c']);
    else {
      mk(tr.startS, '出 发', ['#0e5a78', '#0a3d5c']);
      tr.splits.forEach((s, i) => mk(s, `计时点  0${i + 1}`, ['#087c7b', '#104459']));
      mk(tr.finishS, '终 点', ['#b83a1e', '#7a1f14']);
    }
  }

  _ramps(tg) {
    const tr = this.tr;
    if (!tr.ramps.length) return;
    const t = tg.get('wood', 512),
      l = [],
      o = {};
    for (const r of tr.ramps) {
      const n = 8,
        P = [],
        I = [],
        U = [];
      for (let i = 0; i <= n; i++) {
        const u = i / n,
          h = r.h * Math.pow(u, 1.45),
          s = r.s + u * r.len;
        for (const e of [-1, 1]) {
          tr.pos(tr.wrapS(s), r.lat + (e * r.w) / 2, o);
          P.push(o.px, o.py + h + 0.015, o.pz, o.px, o.py - 0.1, o.pz);
          U.push(((e + 1) * 0.5 * r.w) / 2.4, s / 2.4, ((e + 1) * 0.5 * r.w) / 2.4, s / 2.4);
        }
        if (i < n) {
          const a = i * 4,
            b = a + 4;
          I.push(a, a + 2, b, a + 2, b + 2, b, a, b, a + 1, a + 1, b, b + 1, a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
        } else {
          const a = i * 4;
          I.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setIndex(I);
      const ng = g.toNonIndexed();
      ng.computeVertexNormals();
      l.push({ g: ng });
    }
    const mat = stoneMaterial(t, 1);
    mat.side = THREE.DoubleSide;
    this._add(new THREE.Mesh(merge(l), mat), true);
  }
  dispose() {
    for (const d of this.disposables) d.dispose();
  }
}

export function uvScale(g, u, v) {
  const a = g.attributes.uv;
  for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * u, a.getY(i) * v);
  return g;
}
/** 使用程序化材质（开方编码 albedo + 法线包）的通用材质 */
export function stoneMaterial(t, scale = 1, tint = [1, 1, 1], { submerged = false, ...extra } = {}) {
  return patch(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...extra }), {
    key: 'texmat' + (extra.vertexColors ? 'v' : '') + submerged,
    uniforms: { tA: { value: t.map }, tN: { value: t.nrm }, uTn: { value: new THREE.Vector4(...tint, scale) } },
    vHead: 'varying vec2 vU;',
    vBegin: 'vU = uv;',
    raw: submerged ? seabedFog : null,
    fHead: `${submerged ? seaLight : ''} uniform sampler2D tA, tN; uniform vec4 uTn; varying vec2 vU; vec4 gT;`,
    fColor:
      'vec2 uq = vU * uTn.w; vec4 ta = texture2D( tA, uq ); gT = texture2D( tN, uq ); diffuseColor.rgb *= ta.rgb * ta.rgb * uTn.rgb * mix( 1.0, gT.w, 0.6 ) * mix( 1.0, 0.6, uWet );',
    fRough: 'roughnessFactor = mix( gT.z, 0.4, uWet * 0.7 );',
    fNormal: `{ vec3 dp1 = dFdx( -vViewPosition ), dp2 = dFdy( -vViewPosition ); vec2 d1 = dFdx( uq ), d2 = dFdy( uq ); vec3 p2 = cross( dp2, normal ), p1 = cross( normal, dp1 ); vec3 T = p2 * d1.x + p1 * d2.x, B = p2 * d1.y + p1 * d2.y; float im = inversesqrt( max( max( dot( T, T ), dot( B, B ) ), 1e-20 ) ); vec2 nm = gT.xy * 2.0 - 1.0; normal = normalize( T * im * nm.x + B * im * nm.y + normal * sqrt( max( 0.0, 1.0 - dot( nm, nm ) ) ) ); }`,
  });
}
