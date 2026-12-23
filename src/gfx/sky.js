// 天空：基于物理的大气散射（Hillaire 2020 的简化实现）+ 体积云全景 + 星空 / 月亮。
// 大气结果写进一张小 LUT，天空、雾、水面反射、环境光全部从它取色，所以整个画面的光色是一致的。
import * as THREE from 'three';
import { G, SKY_UV_GLSL } from './shared.js';
import { fsMaterial, fsRender } from './fsq.js';
import { clamp, sat, lerp, DEG } from '../core/math.js';

const RG = 6360,
  RT = 6460; // km
const RAY = [5.802e-3, 13.558e-3, 33.1e-3];
const OZO = [0.65e-3, 1.881e-3, 0.085e-3];
const MIE_S = 3.996e-3,
  MIE_A = 0.444e-3;

const half = (arr, w, h, wrapS = THREE.ClampToEdgeWrapping) => {
  const d = new Uint16Array(w * h * 4);
  for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(arr[i]);
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = wrapS;
  t.needsUpdate = true;
  return t;
};

const sphereHit = (r0, mu, R) => {
  // 从半径 r0、天顶角余弦 mu 出发到半径 R 球面的距离；不相交返回 -1
  const b = r0 * mu,
    c = r0 * r0 - R * R,
    d = b * b - c;
  if (d < 0) return -1;
  const s = Math.sqrt(d);
  if (c > 0 && b > 0) return -1;
  return d > b * b ? -b + s : -b - s;
};

function medium(h, mie, out) {
  const r = Math.exp(-h / 8),
    m = Math.exp(-h / 1.2) * mie,
    o = Math.max(0, 1 - Math.abs(h - 25) / 15);
  for (let i = 0; i < 3; i++) {
    out.rs[i] = RAY[i] * r;
    out.ext[i] = RAY[i] * r + (MIE_S + MIE_A) * m + OZO[i] * o;
  }
  out.ms = MIE_S * m;
  return out;
}

const TW = 192,
  TH = 48;
function buildLUTs(mie) {
  const T = new Float32Array(TW * TH * 4),
    md = { rs: [0, 0, 0], ext: [0, 0, 0], ms: 0 };
  for (let y = 0; y < TH; y++) {
    const r0 = RG + ((y + 0.5) / TH) * (RT - RG);
    for (let x = 0; x < TW; x++) {
      const mu = ((x + 0.5) / TW) * 2 - 1,
        k = (y * TW + x) * 4;
      T[k + 3] = 1;
      if (sphereHit(r0, mu, RG) > 0) continue;
      const L = sphereHit(r0, mu, RT),
        n = 32;
      let o0 = 0,
        o1 = 0,
        o2 = 0,
        tp = 0;
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.3) / n) ** 1.5 * L,
          dt = t - tp;
        tp = t;
        medium(Math.sqrt(r0 * r0 + t * t + 2 * r0 * mu * t) - RG, mie, md);
        o0 += md.ext[0] * dt;
        o1 += md.ext[1] * dt;
        o2 += md.ext[2] * dt;
      }
      T[k] = Math.exp(-o0);
      T[k + 1] = Math.exp(-o1);
      T[k + 2] = Math.exp(-o2);
    }
  }
  const sampleT = (h, mu, out) => {
    const fx = clamp((mu * 0.5 + 0.5) * TW - 0.5, 0, TW - 1.001),
      fy = clamp((h / (RT - RG)) * TH - 0.5, 0, TH - 1.001);
    const x = fx | 0,
      y = fy | 0,
      a = fx - x,
      b = fy - y;
    for (let i = 0; i < 3; i++) {
      const p = (y * TW + x) * 4 + i,
        q = p + TW * 4;
      out[i] = (T[p] * (1 - a) + T[p + 4] * a) * (1 - b) + (T[q] * (1 - a) + T[q + 4] * a) * b;
    }
    return out;
  };
  // 多次散射 LUT
  const MN = 20,
    M = new Float32Array(MN * MN * 4),
    tr = [0, 0, 0];
  for (let y = 0; y < MN; y++)
    for (let x = 0; x < MN; x++) {
      const sunMu = ((x + 0.5) / MN) * 2 - 1,
        r0 = RG + Math.max(((y + 0.5) / MN) * (RT - RG), 0.05);
      const sx = Math.sqrt(1 - sunMu * sunMu),
        L2 = [0, 0, 0],
        F = [0, 0, 0],
        NA = 6,
        NB = 6;
      for (let a = 0; a < NA; a++)
        for (let b = 0; b < NB; b++) {
          const phi = (Math.PI * (a + 0.5)) / NA,
            mu = 1 - (2 * (b + 0.5)) / NB,
            s = Math.sqrt(1 - mu * mu);
          const dx = s * Math.cos(phi),
            dy = mu;
          const g = sphereHit(r0, mu, RG),
            len = g > 0 ? g : sphereHit(r0, mu, RT),
            n = 14,
            dt = len / n;
          const tv = [1, 1, 1];
          for (let i = 0; i < n; i++) {
            const t = (i + 0.4) * dt,
              px = dx * t,
              py = r0 + dy * t,
              r = Math.sqrt(px * px + py * py + (s * Math.sin(phi) * t) ** 2),
              h = r - RG;
            medium(Math.max(h, 0), mie, md);
            const smu = (px * sx + py * sunMu) / r;
            sampleT(h, smu, tr);
            for (let c = 0; c < 3; c++) {
              const st = Math.exp(-md.ext[c] * dt),
                sc = md.rs[c] + md.ms,
                itg = (1 - st) / Math.max(md.ext[c], 1e-9);
              F[c] += tv[c] * sc * itg;
              L2[c] += (tv[c] * sc * tr[c] * itg) / (4 * Math.PI);
              tv[c] *= st;
            }
          }
          if (g > 0) {
            // 地面反照
            const gm = (dx * g * sx + (r0 + dy * g) * sunMu) / RG;
            if (gm > 0) {
              sampleT(0, gm, tr);
              for (let c = 0; c < 3; c++) L2[c] += (tv[c] * tr[c] * gm * 0.3) / Math.PI;
            }
          }
        }
      const k = (y * MN + x) * 4,
        N = NA * NB;
      for (let c = 0; c < 3; c++) M[k + c] = L2[c] / N / (1 - F[c] / N);
      M[k + 3] = 1;
    }
  return { tTex: half(T, TW, TH), mTex: half(M, MN, MN), sampleT };
}

const SKYVIEW_FS = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tT, tM;
uniform vec3 uSD; uniform float uE, uMie, uOver, uNightK, uG; uniform vec3 uTint;
const float RG = 6360.0, RT = 6460.0, PI = 3.14159265;
vec3 lutT( float h, float mu ) { return texture2D( tT, vec2( mu * 0.5 + 0.5, h / ( RT - RG ) ) ).rgb; }
vec3 lutM( float h, float mu ) { return texture2D( tM, vec2( mu * 0.5 + 0.5, h / ( RT - RG ) ) ).rgb; }
void main() {
  float az = ( vUv.x - 0.5 ) * 2.0 * PI;
  float s = vUv.y * 2.0 - 1.0; float el = sign( s ) * s * s * PI * 0.5;
  el = max( el, -0.02 );
  vec3 d = vec3( cos( el ) * cos( az ), sin( el ), cos( el ) * sin( az ) );
  vec3 p = vec3( 0.0, RG + 0.25, 0.0 );
  float b = p.y * d.y, c = p.y * p.y - RT * RT;
  float L = -b + sqrt( b * b - c );
  float cg = p.y * p.y - RG * RG, dg = b * b - cg;
  if ( dg > 0.0 && b < 0.0 ) L = min( L, -b - sqrt( dg ) );
  float mu = dot( d, uSD );
  float pr = 3.0 / ( 16.0 * PI ) * ( 1.0 + mu * mu );
  float g = uG, g2 = g * g;
  float pm = 3.0 / ( 8.0 * PI ) * ( 1.0 - g2 ) * ( 1.0 + mu * mu ) / ( ( 2.0 + g2 ) * pow( 1.0 + g2 - 2.0 * g * mu, 1.5 ) );
  vec3 col = vec3( 0.0 ), tv = vec3( 1.0 ); float tp = 0.0;
  const int N = 40;
  for ( int i = 0; i < N; i ++ ) {
    float x = ( float( i ) + 0.3 ) / float( N ); float t = x * x * L; float x1 = ( float( i ) + 1.0 ) / float( N ); float te = x1 * x1 * L;
    float dt = te - tp; tp = te;
    vec3 q = p + d * t; float r = length( q ), h = max( r - RG, 0.0 );
    float er = exp( -h / 8.0 ), em = exp( -h / 1.2 ) * uMie, eo = max( 0.0, 1.0 - abs( h - 25.0 ) / 15.0 );
    vec3 rs = vec3( 5.802e-3, 13.558e-3, 33.1e-3 ) * er; float ms = 3.996e-3 * em;
    vec3 ext = rs + 4.44e-3 * em + vec3( 0.650e-3, 1.881e-3, 0.085e-3 ) * eo;
    float smu = dot( q, uSD ) / r;
    vec3 ts = lutT( h, smu ), mm = lutM( h, smu );
    vec3 S = rs * ( pr * ts + mm ) + ms * ( pm * ts + mm );
    vec3 st = exp( -ext * dt );
    col += tv * ( S - S * st ) / max( ext, vec3( 1e-7 ) );
    tv *= st;
  }
  col *= uE * uTint;
  float lum = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 grey = vec3( 0.92, 0.97, 1.05 ) * ( 0.55 * lum + uE * 0.018 * ( 0.75 + 0.5 * max( d.y, 0.0 ) ) );
  col = mix( col, grey, uOver );
  col += uNightK * vec3( 0.006, 0.010, 0.022 ) * ( 1.3 - 0.6 * max( d.y, 0.0 ) );
  gl_FragColor = vec4( max( col, 0.0 ), 1.0 );
}`;

// 可平铺的 3D Perlin-Worley 噪声（逐层渲染到 3D 纹理）
const NOISE3_FS = /* glsl */ `
varying vec2 vUv; uniform float uZ;
vec3 h33( vec3 p, float per ) { p = mod( p, per ); p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.xxy + p.yxx ) * p.zyx ); }
float grad( vec3 i, vec3 f, float per ) { return dot( h33( i, per ) * 2.0 - 1.0, f ); }
float perlin( vec3 x, float per ) { x *= per; vec3 i = floor( x ), f = fract( x ), u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
  return mix( mix( mix( grad( i, f, per ), grad( i + vec3( 1, 0, 0 ), f - vec3( 1, 0, 0 ), per ), u.x ), mix( grad( i + vec3( 0, 1, 0 ), f - vec3( 0, 1, 0 ), per ), grad( i + vec3( 1, 1, 0 ), f - vec3( 1, 1, 0 ), per ), u.x ), u.y ),
    mix( mix( grad( i + vec3( 0, 0, 1 ), f - vec3( 0, 0, 1 ), per ), grad( i + vec3( 1, 0, 1 ), f - vec3( 1, 0, 1 ), per ), u.x ), mix( grad( i + vec3( 0, 1, 1 ), f - vec3( 0, 1, 1 ), per ), grad( i + vec3( 1, 1, 1 ), f - vec3( 1, 1, 1 ), per ), u.x ), u.y ), u.z ); }
float worley( vec3 x, float per ) { x *= per; vec3 i = floor( x ), f = fract( x ); float m = 1.0;
  for ( int a = -1; a <= 1; a ++ ) for ( int b = -1; b <= 1; b ++ ) for ( int c = -1; c <= 1; c ++ ) { vec3 g = vec3( a, b, c ); vec3 r = g + h33( i + g, per ) - f; m = min( m, dot( r, r ) ); }
  return 1.0 - sqrt( m ); }
void main() {
  vec3 p = vec3( vUv, uZ );
  float pf = 0.0, a = 0.6; float f = 4.0; for ( int i = 0; i < 4; i ++ ) { pf += a * perlin( p, f ); f *= 2.0; a *= 0.5; }
  pf = clamp( pf * 0.75 + 0.5, 0.0, 1.0 );
  float w0 = worley( p, 4.0 ), w1 = worley( p, 8.0 ), w2 = worley( p, 16.0 ), w3 = worley( p, 28.0 );
  float wf = w0 * 0.625 + w1 * 0.25 + w2 * 0.125;
  float pw = clamp( mix( wf, 1.0, 0.0 ) + ( pf - 1.0 ) * ( 1.0 - wf ) * 1.0, 0.0, 1.0 );
  pw = clamp( ( pf - ( wf - 1.0 ) ) / ( 1.0 - ( wf - 1.0 ) ), 0.0, 1.0 );
  gl_FragColor = vec4( pw, w1 * 0.625 + w2 * 0.25 + w3 * 0.125, w2, w3 );
}`;

const CLOUD_FS = /* glsl */ `
precision highp sampler3D;
varying vec2 vUv;
uniform sampler3D uN3; uniform sampler2D tT, uSkyTex;
uniform vec3 uSD, uTint; uniform float uE, uCov, uDensity, uSeed, uOver, uNightK, uCirrus;
${SKY_UV_GLSL}
const float RG = 6360.0, RT = 6460.0, PI = 3.14159265, HB = 1.15, HT = 3.1;
#ifndef STEPS
#define STEPS 48
#endif
float rm( float x, float a, float b, float c, float d ) { return c + ( d - c ) * clamp( ( x - a ) / ( b - a ), 0.0, 1.0 ); }
float cloud( vec3 p, float h, bool fine ) {
  vec3 q = p + vec3( uSeed * 7.3, 0.0, uSeed * 3.1 );
  float w = texture( uN3, vec3( q.xz * 0.021, 0.37 ) ).r * 0.6 + texture( uN3, vec3( q.zx * 0.057, 0.71 ) ).r * 0.4;
  float cov = clamp( uCov + ( w - 0.62 ) * 1.5, 0.0, 1.0 );
  if ( cov <= 0.01 ) return 0.0;
  float top = 0.35 + 0.65 * cov;
  float hg = smoothstep( 0.0, 0.07, h ) * smoothstep( top, top * 0.35, h );
  float n = texture( uN3, q * vec3( 0.115, 0.14, 0.115 ) ).r;
  float d = rm( n * hg, 1.0 - cov, 1.0, 0.0, 1.0 ) * cov;
  if ( fine && d > 0.0 ) {
    vec3 e = texture( uN3, q * 0.62 + 0.13 ).gba; float hf = e.x * 0.6 + e.y * 0.25 + e.z * 0.15;
    hf = mix( 1.0 - hf, hf, clamp( h * 6.0, 0.0, 1.0 ) );
    d = rm( d, hf * 0.34, 1.0, 0.0, 1.0 );
  }
  return d;
}
float hg( float mu, float g ) { float g2 = g * g; return ( 1.0 - g2 ) / ( 4.0 * PI * pow( 1.0 + g2 - 2.0 * g * mu, 1.5 ) ); }
float shell( vec3 p, vec3 d, float R ) { float b = dot( p, d ), c = dot( p, p ) - R * R; return -b + sqrt( max( b * b - c, 0.0 ) ); }
float h12( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
void main() {
  float az = ( vUv.x - 0.5 ) * 2.0 * PI, el = vUv.y * vUv.y * PI * 0.5;
  vec3 d = vec3( cos( el ) * cos( az ), sin( el ), cos( el ) * sin( az ) );
  vec3 o = vec3( 0.0, RG + 0.02, 0.0 );
  float mu = dot( d, uSD );
  vec3 sunC = texture2D( tT, vec2( uSD.y * 0.5 + 0.5, 2.0 / 100.0 ) ).rgb * uE * uTint;
  vec3 skyT = texture2D( uSkyTex, skyUV( vec3( 0.0, 1.0, 0.0 ) ) ).rgb;
  vec3 skyH = texture2D( uSkyTex, skyUV( normalize( vec3( d.x, 0.12, d.z ) ) ) ).rgb;
  vec3 col = vec3( 0.0 ); float T = 1.0;
  float t0 = shell( o, d, RG + HB ), t1 = shell( o, d, RG + HT );
  float seg = min( t1 - t0, 9.0 + 6.0 * ( 1.0 - d.y ) );
  float ds = seg / float( STEPS ), t = t0 + ds * h12( gl_FragCoord.xy );
  float ph = mix( hg( mu, 0.76 ), hg( mu, -0.18 ), 0.35 ) , ph2 = hg( mu, 0.3 );
  float sigma = uDensity;
  float tm = 0.0, tw = 0.0;
  for ( int i = 0; i < STEPS; i ++ ) {
    vec3 p = o + d * t; float h = ( length( p ) - RG - HB ) / ( HT - HB );
    vec3 q = p - vec3( 0.0, RG, 0.0 );
    float dn = cloud( q, h, true );
    if ( dn > 0.003 ) {
      float od = 0.0, ls = 0.10, lt = 0.0;
      for ( int j = 0; j < 6; j ++ ) { lt += ls; vec3 lp = q + uSD * ( lt - ls * 0.5 ); float lh = ( length( lp + vec3( 0.0, RG, 0.0 ) ) - RG - HB ) / ( HT - HB ); if ( lh > 1.0 ) break; od += cloud( lp, lh, j < 3 ) * ls; ls *= 1.55; }
      float tau = od * sigma;
      // 多次散射近似：三个倍频程
      float li = exp( -tau ) * ph + 0.55 * exp( -tau * 0.3 ) * ph2 + 0.28 * exp( -tau * 0.08 ) * ( 0.25 / PI );
      li *= mix( 1.0, 1.0 - exp( -dn * sigma * 0.9 ), 0.35 );
      vec3 amb = mix( skyH * 0.75, skyT * 1.05, clamp( h * 1.2, 0.0, 1.0 ) ) * ( 0.42 + 0.58 * h ) + uNightK * vec3( 0.004, 0.006, 0.01 );
      vec3 S = sunC * li * 1.9 + amb * 0.62;
      float st = exp( -dn * sigma * ds );
      col += T * S * ( 1.0 - st ); tw += T * ( 1.0 - st ); tm += T * ( 1.0 - st ) * t;
      T *= st;
      if ( T < 0.012 ) { T = 0.0; break; }
    }
    t += ds;
  }
  // 卷云
  if ( uCirrus > 0.0 && T > 0.01 ) {
    float tc = shell( o, d, RG + 8.5 ); vec3 p = o + d * tc;
    vec2 c = p.xz * 0.012 + uSeed; vec2 wv = vec2( texture( uN3, vec3( c * 0.7, 0.2 ) ).r, texture( uN3, vec3( c * 0.7, 0.8 ) ).r ) - 0.5;
    float n = texture( uN3, vec3( c * vec2( 0.55, 2.1 ) + wv * 0.7, 0.45 ) ).r * 0.65 + texture( uN3, vec3( c * vec2( 1.7, 6.0 ) + wv * 1.8, 0.15 ) ).g * 0.35;
    float a = smoothstep( 0.60, 0.95, n ) * uCirrus * smoothstep( 0.02, 0.2, d.y );
    vec3 cc = sunC * ( ph * 0.55 + 0.05 ) + skyT * 0.4;
    col += T * cc * a; T *= 1.0 - a;
  }
  // 云自身的大气透视，越靠近地平线越融入天色
  float md = tw > 0.0 ? tm / tw : 0.0;
  float ap = 1.0 - exp( -md * 0.021 );
  vec3 hz = texture2D( uSkyTex, skyUV( d ) ).rgb;
  col = mix( col, hz * ( 1.0 - T ), ap );
  float hzf = smoothstep( 0.0, 0.05, d.y ); col *= hzf; T = mix( 1.0, T, hzf );
  gl_FragColor = vec4( col, T );
}`;

const DOME_GLSL = /* glsl */ `
uniform sampler2D uCloudTex; uniform float uCloudRot, uStars, uSunSize; uniform vec3 uMoonN;
vec3 domeColor( vec3 d, float disk ) {
  vec3 col = texture2D( uSkyTex, skyUV( vec3( d.x, max( d.y, 0.0 ), d.z ) ) ).rgb;
  float up = max( d.y, 0.0 );
  float mu = dot( d, uSunDir );
  if ( uStars > 0.0 && disk > 0.0 ) {
    vec3 a = abs( d ); vec2 st; float fc;
    if ( a.y > a.x && a.y > a.z ) { st = d.xz / a.y; fc = 1.0; } else if ( a.x > a.z ) { st = d.yz / a.x; fc = 2.0; } else { st = d.xy / a.z; fc = 3.0; }
    vec2 g = st * 95.0, id = floor( g ); vec2 r = h22( id + fc * 71.0 ); float m = h21( id * 1.7 + fc );
    vec2 q = fract( g ) - 0.2 - 0.6 * r; float s = smoothstep( 0.09, 0.0, length( q ) ) * pow( m, 14.0 );
    float tw = 0.75 + 0.25 * sin( uTime * ( 2.0 + 5.0 * r.x ) + r.y * 40.0 );
    vec3 sc = mix( vec3( 0.7, 0.82, 1.0 ), vec3( 1.0, 0.86, 0.68 ), r.y );
    float band = exp( -pow( dot( d, normalize( vec3( 0.55, 0.25, 0.8 ) ) ) * 3.2, 2.0 ) );
    float mw = band * ( fbm2( st * 6.0 + fc * 3.0 ) * 1.2 - 0.25 );
    col += uStars * smoothstep( 0.0, 0.25, up ) * ( sc * s * tw * 1.6 + max( mw, 0.0 ) * vec3( 0.022, 0.024, 0.034 ) );
  }
  if ( disk > 0.0 ) {
    float c = cos( uSunSize );
    if ( uNight < 0.5 ) {
      float e = smoothstep( c, c + ( 1.0 - c ) * 0.25, mu );
      float limb = sqrt( max( 0.0, 1.0 - pow( clamp( ( 1.0 - mu ) / ( 1.0 - c ), 0.0, 1.0 ), 1.0 ) ) );
      col += uSunCol * e * ( 0.35 + 0.65 * limb ) * 26.0 * disk;
    } else {
      float R = uSunSize * 2.4; float ang = acos( clamp( mu, -1.0, 1.0 ) );
      if ( ang < R ) {
        vec3 tx = normalize( cross( uSunDir, vec3( 0, 1, 0 ) ) ), ty = cross( tx, uSunDir );
        vec2 m = vec2( dot( d, tx ), dot( d, ty ) ) / sin( R ); float z = sqrt( max( 0.0, 1.0 - dot( m, m ) ) );
        float ph = clamp( dot( vec3( m, z ), uMoonN ) * 1.6, 0.0, 1.0 );
        float mare = fbm2( m * 2.6 + 4.0 ); float cr = fbm2( m * 11.0 );
        float alb = mix( 0.42, 1.0, smoothstep( 0.32, 0.6, mare ) ) * ( 0.8 + 0.4 * cr );
        col += vec3( 0.95, 0.97, 1.0 ) * alb * ph * smoothstep( R, R * 0.97, ang ) * 1.5 * disk;
      }
    }
  }
  if ( d.y > 0.0 ) {
    float el = asin( clamp( d.y, 0.0, 1.0 ) ) * 0.63661977;
    vec4 c = texture2D( uCloudTex, vec2( atan( d.z, d.x ) * 0.15915494 + 0.5 + uCloudRot, sqrt( el ) ) );
    col = col * c.a + c.rgb;
  }
  return col;
}`;

const domeVS = /* glsl */ `
varying vec3 vRay;
void main() {
  vec4 v = vec4( ( position.x + projectionMatrix[ 2 ][ 0 ] ) / projectionMatrix[ 0 ][ 0 ], ( position.y + projectionMatrix[ 2 ][ 1 ] ) / projectionMatrix[ 1 ][ 1 ], -1.0, 0.0 );
  vRay = transpose( mat3( viewMatrix ) ) * v.xyz;
  gl_Position = vec4( position.xy, 1.0, 1.0 );
}`;

// 时段预设：太阳高度角 / 方位角 / 曝光 / 浑浊度
export const TOD = {
  dawn: { name: '清晨', el: 12, az: 62, exp: 1.5, mie: 1.7 },
  noon: { name: '正午', el: 47, az: 140, exp: 0.98, mie: 0.9 },
  dusk: { name: '黄昏', el: 9.5, az: 236, exp: 1.85, mie: 1.6 },
  night: { name: '月夜', el: 34, az: 205, exp: 1.12, mie: 0.8, night: 1 },
};
export const WEATHER = {
  clear: { name: '晴朗', cov: 0.4, over: 0, sun: 1, fog: 1, cirrus: 0.55, wind: 0.9, shadow: 0.55 },
  cloudy: { name: '多云', cov: 0.53, over: 0.16, sun: 0.92, fog: 1.35, cirrus: 0.4, wind: 1.3, shadow: 0.75 },
  mist: { name: '薄雾', cov: 0.46, over: 0.25, sun: 0.72, fog: 21, fogH: 0.011, glow: 0.9, cirrus: 0.3, wind: 0.45, shadow: 0.3 },
  rain: { name: '细雨', cov: 0.92, over: 0.88, sun: 0.16, fog: 6, cirrus: 0, wind: 1.7, shadow: 0, wet: 1 },
};

export class Sky {
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.q = quality;
    const rt = (w, h, o = {}) =>
      new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        depthBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        generateMipmaps: false,
        ...o,
      });
    this.skyRT = rt(384, 192);
    this.cloudRT = rt(quality.cloudW, quality.cloudH);
    this.lutMie = -1;
    this.skyMat = fsMaterial(SKYVIEW_FS, {
      tT: { value: null },
      tM: { value: null },
      uSD: { value: new THREE.Vector3() },
      uE: { value: 20 },
      uMie: { value: 1 },
      uOver: { value: 0 },
      uNightK: { value: 0 },
      uG: { value: 0.76 },
      uTint: { value: new THREE.Vector3(1, 1, 1) },
    });
    this.cloudMat = fsMaterial(
      CLOUD_FS,
      {
        uN3: { value: null },
        tT: { value: null },
        uSkyTex: { value: this.skyRT.texture },
        uSD: this.skyMat.uniforms.uSD,
        uE: this.skyMat.uniforms.uE,
        uTint: this.skyMat.uniforms.uTint,
        uCov: { value: 0.4 },
        uDensity: { value: 16 },
        uSeed: { value: 1 },
        uOver: this.skyMat.uniforms.uOver,
        uNightK: this.skyMat.uniforms.uNightK,
        uCirrus: { value: 0.5 },
      },
      { defines: { STEPS: quality.cloudSteps } },
    );
    this._noise3();

    const domeU = {
      ...G,
      uCloudTex: { value: this.cloudRT.texture },
      uCloudRot: { value: 0 },
      uStars: { value: 0 },
      uSunSize: { value: 0.0092 },
      uMoonN: { value: new THREE.Vector3(0.5, 0.25, 0.83).normalize() },
    };
    this.domeU = domeU;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.dome = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: domeU,
        vertexShader: domeVS,
        depthWrite: false,
        depthTest: true,
        toneMapped: false,
        fragmentShader: `#include <common>\n${DOME_GLSL}\nvarying vec3 vRay; void main() { gl_FragColor = vec4( min( domeColor( normalize( vRay ), 1.0 ), vec3( 400.0 ) ), 1.0 ); }`,
      }),
    );
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 900;
    this.dome.name = 'sky';

    // 环境光照专用场景：天空 + 地面反弹
    this.envU = { ...domeU, uGround: { value: new THREE.Vector3(0.1, 0.1, 0.08) } };
    this.envScene = new THREE.Scene();
    const em = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.envU,
        vertexShader: domeVS,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        fragmentShader: `#include <common>\n${DOME_GLSL}\nuniform vec3 uGround; varying vec3 vRay; void main() { vec3 d = normalize( vRay ); vec3 c = domeColor( d, 0.0 ); c = mix( uGround, c, smoothstep( -0.03, 0.02, d.y ) ); gl_FragColor = vec4( min( c, vec3( 60.0 ) ), 1.0 ); }`,
      }),
    );
    em.frustumCulled = false;
    this.envScene.add(em);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.sunColor = new THREE.Color();
    this.sunDir = new THREE.Vector3();
    this.exposure = 1;
    G.uSkyTex.value = this.skyRT.texture;
  }

  _noise3() {
    const N = this.q.noise3,
      r = this.renderer;
    const rt = new THREE.WebGL3DRenderTarget(N, N, N, { depthBuffer: false });
    rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = THREE.RepeatWrapping;
    const m = fsMaterial(NOISE3_FS, { uZ: { value: 0 } });
    for (let z = 0; z < N; z++) {
      m.uniforms.uZ.value = (z + 0.5) / N;
      fsRender(r, m, rt, z);
    }
    m.dispose();
    this.noise3 = rt;
    this.cloudMat.uniforms.uN3.value = rt.texture;
  }

  /** 设置天光。el/az 为角度；w 为 WEATHER 条目；ground 为环境光里的地面反照色 */
  set({ el, az, night = 0, mie = 1, exp = 1 }, w, ground = [0.13, 0.12, 0.09], seed = 1, clouds = true) {
    const r = this.renderer;
    const sd = this.sunDir.set(
      Math.cos(el * DEG) * Math.sin(az * DEG),
      Math.sin(el * DEG),
      -Math.cos(el * DEG) * Math.cos(az * DEG),
    );
    const m = mie * (1 + w.over * 1.5);
    if (Math.abs(m - this.lutMie) > 0.05) {
      if (this.lut) {
        this.lut.tTex.dispose();
        this.lut.mTex.dispose();
      }
      this.lut = buildLUTs(m);
      this.lutMie = m;
      this.skyMat.uniforms.tT.value = this.cloudMat.uniforms.tT.value = this.lut.tTex;
      this.skyMat.uniforms.tM.value = this.lut.mTex;
    }
    const E = night ? 0.62 : 20,
      su = this.skyMat.uniforms;
    su.uSD.value.copy(sd);
    su.uE.value = E;
    su.uMie.value = m;
    su.uOver.value = w.over;
    su.uNightK.value = night;
    su.uTint.value.set(night ? 0.62 : 1, night ? 0.8 : 1, night ? 1.18 : 1);
    fsRender(r, this.skyMat, this.skyRT);
    if (clouds) {
      const cu = this.cloudMat.uniforms;
      cu.uCov.value = w.cov;
      cu.uSeed.value = (seed % 97) / 9.7;
      cu.uCirrus.value = w.cirrus;
      cu.uDensity.value = lerp(15, 9, w.over);
      fsRender(r, this.cloudMat, this.cloudRT);
    }
    // 地面处的直射阳光颜色
    const t = this.lut.sampleT(0.1, sd.y, [0, 0, 0]);
    this.sunColor.setRGB(t[0] * su.uTint.value.x, t[1] * su.uTint.value.y, t[2] * su.uTint.value.z).multiplyScalar(E * w.sun);
    G.uSunDir.value.copy(sd);
    G.uSunCol.value.set(this.sunColor.r, this.sunColor.g, this.sunColor.b);
    G.uNight.value = night;
    this.domeU.uStars.value = night ? 1 - w.over : 0;
    this.exposure = exp * (night ? 5.2 : 1) * lerp(1, 1.95, w.over);
    // 环境贴图
    const gs = (sat(sd.y) * 0.8 + 0.08) / Math.PI;
    this.envU.uGround.value.set(
      ground[0] * (this.sunColor.r * gs + E * 0.03),
      ground[1] * (this.sunColor.g * gs + E * 0.035),
      ground[2] * (this.sunColor.b * gs + E * 0.045),
    );
    this.updateEnv();
  }

  updateEnv() {
    const old = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 10, { size: this.q.envSize });
    if (old) old.dispose();
  }

  dispose() {
    this.lut?.tTex.dispose();
    this.lut?.mTex.dispose();
    this.skyRT.dispose();
    this.cloudRT.dispose();
    this.noise3.dispose();
    this.pmrem.dispose();
    if (this.envRT) this.envRT.dispose();
  }
}
