// HDR 后处理：MSAA 主渲染 → GTAO → 泛光 → 体积光 → 合成（曝光 / AgX / 调色 / 速度模糊 / 暗角 / 颗粒 / 锐化）
import * as THREE from 'three';
import { fsMaterial, fsRender } from './fsq.js';

// 半浮点颜色出现非有限值时，只替换这一采样，避免锐化、泛光和速度模糊把它传到相邻像素。
const HDR_GLSL = /* glsl */ `
bool validHDR( vec3 c ) { return !any(isnan(c)) && !any(isinf(c)); }
vec3 safeHDR( vec3 c, vec3 backup ) {
  return validHDR(c) ? clamp(c, 0.0, 60.0) : backup;
}
`;

const DEPTH_GLSL = /* glsl */ `
uniform highp sampler2D tDepth; uniform vec4 uProj; // P00, P11, near, far
float linZ( float d ) { return uProj.z * uProj.w / ( uProj.w * (1.0 - d) + uProj.z * d ); }
float zAt( vec2 uv ) { return linZ( textureLod( tDepth, uv, 0.0 ).r ); }
vec3 vpos( vec2 uv ) { float z = zAt( uv ); return vec3( ( uv * 2.0 - 1.0 ) * z / uProj.xy, -z ); }
`;

const AO_FS = /* glsl */ `
varying vec2 vUv; uniform vec2 uTexel; uniform float uRadius, uPower;
${DEPTH_GLSL}
const float PI = 3.14159265;
#define SLICES 2
#define STEPS 4
void main() {
  float d0 = texture2D( tDepth, vUv ).r;
  if ( d0 >= 0.99999 ) { gl_FragColor = vec4( 1.0 ); return; }
  vec3 P = vpos( vUv );
  float fadeOut = 1.0 - smoothstep( 60.0, 130.0, -P.z );
  if ( fadeOut <= 0.0 ) { gl_FragColor = vec4( 1.0, 0.0, 0.0, 1.0 ); return; }
  vec3 r = vpos( vUv + vec2( uTexel.x, 0.0 ) ) - P, l = P - vpos( vUv - vec2( uTexel.x, 0.0 ) );
  vec3 u = vpos( vUv + vec2( 0.0, uTexel.y ) ) - P, d = P - vpos( vUv - vec2( 0.0, uTexel.y ) );
  vec3 dx = abs( r.z ) < abs( l.z ) ? r : l, dy = abs( u.z ) < abs( d.z ) ? u : d;
  vec3 area = cross( dx, dy );
  vec3 N = area * inversesqrt(max(dot(area,area), 1e-18));
  vec3 V = normalize( -P );
  float rad = uRadius * ( 1.0 + 0.035 * -P.z );
  float px = rad * uProj.y * 0.5 / uTexel.y / -P.z;
  px = min( px, 90.0 );
  if ( px < 1.2 ) { gl_FragColor = vec4( 1.0 ); return; }
  vec2 ip = floor( gl_FragCoord.xy );
  float n1 = fract( 52.9829189 * fract( dot( ip, vec2( 0.06711056, 0.00583715 ) ) ) );
  float n2 = mod( ip.x + ip.y * 2.0, 4.0 ) * 0.25;
  float vis = 0.0;
  for ( int s = 0; s < SLICES; s ++ ) {
    float phi = ( float( s ) + mod( ip.x * 1.0 + ip.y * 3.0, 4.0 ) * 0.25 + 0.06 ) * PI / float( SLICES );
    vec2 om = vec2( cos( phi ), sin( phi ) );
    vec3 dirV = vec3( om, 0.0 );
    vec3 od = dirV - dot( dirV, V ) * V;
    vec3 ax = normalize( cross( od, V ) );
    vec3 pn = N - ax * dot( N, ax );
    float ln = length( pn ) + 1e-5;
    float cn = clamp( dot( pn, V ) / ln, 0.0, 1.0 );
    float n = sign( dot( od, pn ) ) * acos( cn );
    float h1 = -1.0, h2 = -1.0;
    for ( int j = 0; j < STEPS; j ++ ) {
      float q = ( float( j ) + 0.35 + 0.65 * n1 ) / float( STEPS ); q = q * q * 0.95 + 0.05;
      vec2 o = om * ( q * px + 1.0 ) * uTexel;
      vec3 s1 = vpos( vUv + o ) - P, s2 = vpos( vUv - o ) - P;
      float l1 = length( s1 ), l2 = length( s2 );
      float f1 = clamp( 1.0 - ( l1 * l1 ) / ( rad * rad ), 0.0, 1.0 ), f2 = clamp( 1.0 - ( l2 * l2 ) / ( rad * rad ), 0.0, 1.0 );
      h1 = max( h1, mix( -1.0, dot( s1, V ) / max( l1, 1e-4 ), f1 ) );
      h2 = max( h2, mix( -1.0, dot( s2, V ) / max( l2, 1e-4 ), f2 ) );
    }
    float a1 = n + min( acos( clamp( h1, -1.0, 1.0 ) ) - n, PI * 0.5 );
    float a2 = n + max( -acos( clamp( h2, -1.0, 1.0 ) ) - n, -PI * 0.5 );
    vis += ln * 0.25 * ( ( cn + 2.0 * a1 * sin( n ) - cos( 2.0 * a1 - n ) ) + ( cn + 2.0 * a2 * sin( n ) - cos( 2.0 * a2 - n ) ) );
  }
  vis = clamp( vis / float( SLICES ), 0.0, 1.0 );
  vis = pow( vis, uPower );
  gl_FragColor = vec4( mix( 1.0, vis, fadeOut ), 0.0, 0.0, 1.0 );
}`;

const AOBLUR_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tAO; uniform vec2 uTexel;
${DEPTH_GLSL}
void main() {
  float z = zAt( vUv ), s = 0.0, w = 0.0;
  for ( int y = -2; y < 2; y ++ ) for ( int x = -2; x < 2; x ++ ) {
    vec2 u = vUv + ( vec2( x, y ) + 0.5 ) * uTexel;
    float zz = zAt( u ); float k = exp( -abs( zz - z ) / ( 0.02 * z + 0.02 ) * 2.0 ) + 1e-4;
    s += texture2D( tAO, u ).r * k; w += k;
  }
  gl_FragColor = vec4( s / w, 0.0, 0.0, 1.0 );
}`;

const DOWN_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst;
${HDR_GLSL}
vec3 smp( vec2 o ) { return safeHDR( texture2D( tSrc, vUv + o * uTexel ).rgb, vec3( 0.0 ) ); }
float kw( vec3 c ) { return 1.0 / ( 1.0 + max( c.r, max( c.g, c.b ) ) ); }
void main() {
  vec3 a = smp( vec2( -2, 2 ) ), b = smp( vec2( 0, 2 ) ), c = smp( vec2( 2, 2 ) ), d = smp( vec2( -2, 0 ) ), e = smp( vec2( 0 ) ), f = smp( vec2( 2, 0 ) ), g = smp( vec2( -2, -2 ) ), h = smp( vec2( 0, -2 ) ), i = smp( vec2( 2, -2 ) );
  vec3 j = smp( vec2( -1, 1 ) ), k = smp( vec2( 1, 1 ) ), l = smp( vec2( -1, -1 ) ), m = smp( vec2( 1, -1 ) );
  vec3 r;
  if ( uFirst > 0.5 ) {
    vec3 g0 = ( j + k + l + m ) * 0.25, g1 = ( a + b + d + e ) * 0.25, g2 = ( b + c + e + f ) * 0.25, g3 = ( d + e + g + h ) * 0.25, g4 = ( e + f + h + i ) * 0.25;
    float w0 = kw( g0 ) * 0.5, w1 = kw( g1 ) * 0.125, w2 = kw( g2 ) * 0.125, w3 = kw( g3 ) * 0.125, w4 = kw( g4 ) * 0.125;
    r = ( g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4 ) / ( w0 + w1 + w2 + w3 + w4 );
  } else r = e * 0.125 + ( a + c + g + i ) * 0.03125 + ( b + d + f + h ) * 0.0625 + ( j + k + l + m ) * 0.125;
  gl_FragColor = vec4( max( r, 0.0 ), 1.0 );
}`;
const UP_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tSrc, tBase; uniform vec2 uTexel; uniform float uMix;
void main() {
  vec3 s = vec3( 0.0 );
  s += texture2D( tSrc, vUv + uTexel * vec2( -1, 1 ) ).rgb + texture2D( tSrc, vUv + uTexel * vec2( 1, 1 ) ).rgb + texture2D( tSrc, vUv + uTexel * vec2( -1, -1 ) ).rgb + texture2D( tSrc, vUv + uTexel * vec2( 1, -1 ) ).rgb;
  s += 2.0 * ( texture2D( tSrc, vUv + uTexel * vec2( 0, 1 ) ).rgb + texture2D( tSrc, vUv + uTexel * vec2( 0, -1 ) ).rgb + texture2D( tSrc, vUv + uTexel * vec2( 1, 0 ) ).rgb + texture2D( tSrc, vUv + uTexel * vec2( -1, 0 ) ).rgb );
  s += 4.0 * texture2D( tSrc, vUv ).rgb; s /= 16.0;
  gl_FragColor = vec4( mix( texture2D( tBase, vUv ).rgb, s, uMix ), 1.0 );
}`;
// 人眼适应：取最小一级泛光图估算画面平均亮度（对数域），与上一帧平滑过渡，输出曝光补偿（档）
const ADAPT_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tSrc, tPrev; uniform float uK, uKey, uExpo;
void main() {
  float s = 0.0, w = 0.0;
  for ( int y = 0; y < 6; y ++ ) for ( int x = 0; x < 8; x ++ ) {
    vec2 u = ( vec2( float( x ), float( y ) ) + 0.5 ) / vec2( 8.0, 6.0 );
    float k = mix( 1.0, 0.3, smoothstep( 0.55, 0.85, u.y ) ); // 天空少算一些
    float l = dot( texture2D( tSrc, u ).rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) * uExpo;
    s += log2( clamp( l, 0.002, 8.0 ) ) * k; w += k;
  }
  float m = s / w, t = clamp( ( uKey - m ) * 0.55, -0.5, 0.9 );
  gl_FragColor = vec4( mix( texture2D( tPrev, vec2( 0.5 ) ).r, t, uK ), m, 0.0, 1.0 );
}`;
const RAYMASK_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tSrc, tDepth; uniform vec2 uSun; uniform float uAspect;
void main() {
  float d = texture2D( tDepth, vUv ).r; vec3 c = min( texture2D( tSrc, vUv ).rgb, vec3( 24.0 ) );
  vec2 q = ( vUv - uSun ) * vec2( uAspect, 1.0 );
  float r = exp( -dot( q, q ) * 7.0 );
  gl_FragColor = vec4( d >= 0.99999 ? c * r : vec3( 0.0 ), 1.0 );
}`;
const RAYBLUR_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uSun; uniform float uLen;
void main() {
  vec2 dv = ( uSun - vUv ) * uLen / 10.0; vec3 s = vec3( 0.0 ); float w = 0.0, k = 1.0; vec2 u = vUv;
  for ( int i = 0; i < 10; i ++ ) { s += texture2D( tSrc, u ).rgb * k; w += k; k *= 0.93; u += dv; }
  gl_FragColor = vec4( s / w, 1.0 );
}`;

const DOF_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform vec3 uDof; // 焦距, 光圈, 最大半径像素
${DEPTH_GLSL}
float coc( vec2 uv ) { float z = min( zAt( uv ), 4000.0 ); return clamp( uDof.y * ( z - uDof.x ) / z, -1.0, 1.0 ) * uDof.z; }
void main() {
  float c0 = coc( vUv ); float z0 = zAt( vUv ); vec3 s = texture2D( tSrc, vUv ).rgb; float w = 1.0;
  float r = 0.0; const float GA = 2.39996323;
  float ang = 0.0, R = uDof.z;
  for ( int i = 1; i < 44; i ++ ) {
    float rr = sqrt( float( i ) / 44.0 ) * R; ang += GA;
    vec2 u = vUv + vec2( cos( ang ), sin( ang ) ) * rr * uTexel;
    float c = coc( u ), z = zAt( u ); float ac = abs( c );
    if ( z > z0 ) ac = min( ac, abs( c0 ) * 1.6 );
    float k = smoothstep( rr - 1.2, rr + 0.8, ac );
    vec3 q = min( texture2D( tSrc, u ).rgb, vec3( 40.0 ) );
    s += mix( s / w, q, k ); w += 1.0;
  }
  gl_FragColor = vec4( s / w, 1.0 );
}`;

const COMP_FS = /* glsl */ `
varying vec2 vUv;
uniform highp sampler2D tSrc, tAO, tBloom, tRays, tDrops, tAdapt;
${HDR_GLSL}
uniform vec2 uTexel, uOutTexel; uniform float uExp, uAO, uBloom, uRays, uVig, uGrain, uT, uSpeed, uSharp, uSat, uCon, uFade, uWarm, uWetLens, uFlash;
uniform vec2 uFoe; uniform vec3 uGain, uLift; uniform vec3 uFadeCol;
${DEPTH_GLSL}
const mat3 A1 = mat3( 0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104 );
const mat3 A2 = mat3( 1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116 );
vec3 agx( vec3 v ) {
  v = A1 * max( v, vec3( 1e-6 ) );
  v = clamp( ( log2( v ) + 12.47393 ) / 16.5, 0.0, 1.0 );
  vec3 x2 = v * v, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + 0.4298 * x2 + 0.1191 * v - 0.00232;
}
vec3 fetch( vec2 uv ) {
  vec3 c = textureLod( tSrc, uv, 0.0 ).rgb;
  if (!validHDR(c)) c = safeHDR(textureLod(tSrc, uv + 2.0 * uTexel, 0.0).rgb, vec3(0.12));
  c = clamp(c,0.0,60.0);
  #ifdef USE_AO
    float ao = texture2D( tAO, uv ).r;
    if (isnan(ao) || isinf(ao)) ao = 1.0;
    float l = dot( c, vec3( 0.3, 0.59, 0.11 ) ) * uExp;
    c *= mix( 1.0, ao, uAO * ( 1.0 - 0.45 * smoothstep( 0.5, 2.0, l ) ) );
  #endif
  return c;
}
float h12( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
void main() {
  vec2 uv = vUv;
  if ( uWetLens > 0.0 ) { vec3 dn = texture2D( tDrops, vUv ).rgb; uv += ( dn.xy - 0.5 ) * dn.z * 0.09 * uWetLens; }
  vec3 c = fetch( uv );
  #ifdef USE_SHARP
    if ( uSharp > 0.0 ) {
      vec3 n = safeHDR(texture2D(tSrc, uv + vec2(0.,uTexel.y)).rgb, c);
      vec3 s = safeHDR(texture2D(tSrc, uv - vec2(0.,uTexel.y)).rgb, c);
      vec3 e = safeHDR(texture2D(tSrc, uv + vec2(uTexel.x,0.)).rgb, c);
      vec3 w = safeHDR(texture2D(tSrc, uv - vec2(uTexel.x,0.)).rgb, c);
      vec3 mn = min( c, min( min( n, s ), min( e, w ) ) ), mx = max( c, max( max( n, s ), max( e, w ) ) );
      c = clamp( c + ( c * 4.0 - n - s - e - w ) * uSharp, mn, mx );
    }
  #endif
  if ( uSpeed > 0.001 ) { // 速度模糊：从视线消失点向外，保留近处主体
    vec2 dir = uv - uFoe;
    vec2 pixels = dir / uOutTexel;
    float r = length(pixels) * uOutTexel.y;
    float z = zAt(uv);
    float k = uSpeed * smoothstep(0.16,0.85,r) * smoothstep(5.2,8.0,z + r * 5.0);
    // 以输出像素限制拖影长度，不跨越前景轮廓或把树叶的零星像素拉成放射线。
    float span = min(0.065 * length(pixels), 24.0) * k;
    if (span > 0.15) {
      vec2 stepUV = dir * (span / (6.0 * max(1.0,length(pixels))));
      float j = h12( gl_FragCoord.xy + fract( uT ) * 61.0 );
      vec3 s = c;
      float w = 1.0;
      for (int i = 0; i < 6; i++) {
        vec2 u = uv - stepUV * (float(i) + j);
        float zz = zAt(u);
        if (zz < 5.5 || abs(zz-z) > 0.35*z + 1.0) continue;
        vec3 tap = textureLod(tSrc, u, 0.0).rgb;
        if (!validHDR(tap)) continue;
        s += clamp(tap,0.0,60.0);
        w += 1.0;
      }
      c = s / w;
    }
  }
  c = mix( c, safeHDR(texture2D(tBloom, uv).rgb,c), uBloom );
  c += safeHDR(texture2D(tRays, uv).rgb,vec3(0.0)) * uRays;
  vec2 q = vUv - 0.5; float vg = 1.0 - uVig * smoothstep( 0.15, 0.95, dot( q, q ) * 2.0 );
  c *= uExp * exp2( texture2D( tAdapt, vec2( 0.5 ) ).r ) * vg;
  c *= vec3( 1.0 + 0.09 * uWarm, 1.0, 1.0 - 0.10 * uWarm );
  vec3 o = agx( c );
  float l = dot( o, vec3( 0.2126, 0.7152, 0.0722 ) );
  o = max( l + ( o - l ) * uSat, 0.0 );
  o = pow( max(o * uGain + uLift, 0.0), vec3( uCon ) );
  o = A2 * o;
  o += ( h12( gl_FragCoord.xy + fract( uT * 7.13 ) * 113.0 ) - 0.5 ) * uGrain;
  o = mix( o, vec3( 1.0 ), uFlash );
  o = mix( o, uFadeCol, uFade );
  gl_FragColor = vec4( clamp( o, 0.0, 1.0 ), 1.0 );
}`;

const FXAA_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
float L( vec3 c ) { return dot( c, vec3( 0.299, 0.587, 0.114 ) ); }
void main() {
  vec3 m = texture2D( tSrc, vUv ).rgb; float lm = L( m );
  float nw = L( texture2D( tSrc, vUv + vec2( -1, -1 ) * uTexel ).rgb ), ne = L( texture2D( tSrc, vUv + vec2( 1, -1 ) * uTexel ).rgb ), sw = L( texture2D( tSrc, vUv + vec2( -1, 1 ) * uTexel ).rgb ), se = L( texture2D( tSrc, vUv + vec2( 1, 1 ) * uTexel ).rgb );
  float mn = min( lm, min( min( nw, ne ), min( sw, se ) ) ), mx = max( lm, max( max( nw, ne ), max( sw, se ) ) );
  if ( mx - mn < max( 0.035, mx * 0.11 ) ) { gl_FragColor = vec4( m, 1.0 ); return; }
  vec2 d = vec2( -( ( nw + ne ) - ( sw + se ) ), ( nw + sw ) - ( ne + se ) );
  float rd = max( ( nw + ne + sw + se ) * 0.03125, 0.0078125 ); float rc = 1.0 / ( min( abs( d.x ), abs( d.y ) ) + rd );
  d = clamp( d * rc, -8.0, 8.0 ) * uTexel;
  vec3 a = 0.5 * ( texture2D( tSrc, vUv + d * ( 1.0 / 3.0 - 0.5 ) ).rgb + texture2D( tSrc, vUv + d * ( 2.0 / 3.0 - 0.5 ) ).rgb );
  vec3 b = a * 0.5 + 0.25 * ( texture2D( tSrc, vUv - d * 0.5 ).rgb + texture2D( tSrc, vUv + d * 0.5 ).rgb );
  float lb = L( b ); gl_FragColor = vec4( lb < mn || lb > mx ? a : b, 1.0 );
}`;

export class Post {
  constructor(renderer, q) {
    this.r = renderer;
    this.q = q;
    this.mats = {
      ao: fsMaterial(AO_FS, {
        tDepth: { value: null },
        uProj: { value: new THREE.Vector4() },
        uTexel: { value: new THREE.Vector2() },
        uRadius: { value: 0.75 },
        uPower: { value: 1.35 },
      }),
      aob: fsMaterial(AOBLUR_FS, {
        tDepth: { value: null },
        uProj: { value: new THREE.Vector4() },
        tAO: { value: null },
        uTexel: { value: new THREE.Vector2() },
      }),
      down: fsMaterial(DOWN_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } }),
      up: fsMaterial(UP_FS, {
        tSrc: { value: null },
        tBase: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uMix: { value: 0.6 },
      }),
      adapt: fsMaterial(ADAPT_FS, {
        tSrc: { value: null },
        tPrev: { value: null },
        uK: { value: 1 },
        uKey: { value: -2.4 },
        uExpo: { value: 1 },
      }),
      mask: fsMaterial(RAYMASK_FS, {
        tSrc: { value: null },
        tDepth: { value: null },
        uSun: { value: new THREE.Vector2() },
        uAspect: { value: 1.6 },
      }),
      rays: fsMaterial(RAYBLUR_FS, { tSrc: { value: null }, uSun: { value: new THREE.Vector2() }, uLen: { value: 0.35 } }),
      dof: fsMaterial(DOF_FS, {
        tSrc: { value: null },
        tDepth: { value: null },
        uProj: { value: new THREE.Vector4() },
        uTexel: { value: new THREE.Vector2() },
        uDof: { value: new THREE.Vector3(6, 0, 12) },
      }),
      comp: fsMaterial(
        COMP_FS,
        {
          tSrc: { value: null },
          tAO: { value: null },
          tBloom: { value: null },
          tRays: { value: null },
          tDepth: { value: null },
          tDrops: { value: null },
          tAdapt: { value: null },
          uProj: { value: new THREE.Vector4() },
          uTexel: { value: new THREE.Vector2() },
          uOutTexel: { value: new THREE.Vector2() },
          uExp: { value: 1 },
          uAO: { value: 0.9 },
          uBloom: { value: 0.05 },
          uRays: { value: 0 },
          uVig: { value: 0.42 },
          uGrain: { value: 0.022 },
          uT: { value: 0 },
          uSpeed: { value: 0 },
          uSharp: { value: 0.12 },
          uSat: { value: 1.18 },
          uCon: { value: 1.12 },
          uFade: { value: 0 },
          uFadeCol: { value: new THREE.Vector3(0.02, 0.05, 0.08) },
          uWarm: { value: 0 },
          uWetLens: { value: 0 },
          uFlash: { value: 0 },
          uFoe: { value: new THREE.Vector2(0.5, 0.5) },
          uGain: { value: new THREE.Vector3(1.04, 1.04, 1.04) },
          uLift: { value: new THREE.Vector3(0, 0, 0) },
        },
        { defines: { ...(q.ao ? { USE_AO: 1 } : {}), USE_SHARP: 1 } },
      ),
      fxaa: fsMaterial(FXAA_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }),
    };
    const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    black.needsUpdate = true;
    this.black = black;
    this.u = this.mats.comp.uniforms;
    this.u.tDrops.value = black;
    this.u.tRays.value = black;
    this.dof = { on: false, focus: 6, aperture: 0.5, max: 14 };
    this.w = this.h = 0;
    /** 目标亮度（log2）；夜里另设。snap：换场景时立即到位 */
    this.key = -2.4;
    this.snap = true;
    this.ad = [this._rt(1, 1), this._rt(1, 1)];
  }

  _rt(w, h, o = {}) {
    return new THREE.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      ...o,
    });
  }

  setSize(outW, outH, scale) {
    const w = Math.max(2, Math.round(outW * scale)),
      h = Math.max(2, Math.round(outH * scale));
    this.outW = outW;
    this.outH = outH;
    if (w === this.w && h === this.h) return;
    this.dispose();
    this.w = w;
    this.h = h;
    this.main = this._rt(w, h, {
      depthBuffer: true,
      samples: this.q.msaa,
      depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
    });
    this.main.depthTexture.minFilter = this.main.depthTexture.magFilter = THREE.NearestFilter;
    if (this.q.ao) {
      const s = this.q.aoScale;
      this.ao1 = this._rt(w * s, h * s, { type: THREE.UnsignedByteType });
      this.ao2 = this._rt(w * s, h * s, { type: THREE.UnsignedByteType });
    }
    this.mips = [];
    this.ups = [];
    let mw = w / 2,
      mh = h / 2;
    for (let i = 0; i < this.q.bloomMips && mw > 4 && mh > 4; i++) {
      this.mips.push(this._rt(mw, mh));
      this.ups.push(this._rt(mw, mh));
      mw /= 2;
      mh /= 2;
    }
    if (this.q.rays) {
      this.ray1 = this._rt(w / 4, h / 4);
      this.ray2 = this._rt(w / 4, h / 4);
    }
    if (!this.q.msaa) this.ldr = this._rt(outW, outH, { type: THREE.UnsignedByteType });
  }

  render(scene, camera, dt, sunScreen) {
    const { r, mats: m, q } = this;
    r.setRenderTarget(this.main);
    r.clear();
    r.render(scene, camera);
    const P = camera.projectionMatrix.elements,
      proj = (u) => u.uProj.value.set(P[0], P[5], camera.near, camera.far);
    const depth = this.main.depthTexture;
    let src = this.main.texture;
    if (q.ao) {
      const u = m.ao.uniforms;
      u.tDepth.value = depth;
      proj(u);
      u.uTexel.value.set(1 / this.ao1.width, 1 / this.ao1.height);
      fsRender(r, m.ao, this.ao1);
      const b = m.aob.uniforms;
      b.tDepth.value = depth;
      proj(b);
      b.tAO.value = this.ao1.texture;
      b.uTexel.value.copy(u.uTexel.value);
      fsRender(r, m.aob, this.ao2);
      this.u.tAO.value = this.ao2.texture;
    }
    if (this.dof.on) {
      if (!this.dofRT || this.dofRT.width !== this.w || this.dofRT.height !== this.h) {
        this.dofRT?.dispose();
        this.dofRT = this._rt(this.w, this.h);
      }
      const u = m.dof.uniforms;
      u.tSrc.value = src;
      u.tDepth.value = depth;
      proj(u);
      u.uTexel.value.set(1 / this.w, 1 / this.h);
      u.uDof.value.set(this.dof.focus, this.dof.aperture, (this.dof.max * this.h) / 720);
      fsRender(r, m.dof, this.dofRT);
      src = this.dofRT.texture;
    }
    // 泛光
    let prev = src,
      pw = this.w,
      ph = this.h;
    const d = m.down.uniforms;
    this.mips.forEach((t, i) => {
      d.tSrc.value = prev;
      d.uTexel.value.set(1 / pw, 1 / ph);
      d.uFirst.value = i === 0 ? 1 : 0;
      fsRender(r, m.down, t);
      prev = t.texture;
      pw = t.width;
      ph = t.height;
    });
    const u = m.up.uniforms;
    let up = this.mips[this.mips.length - 1];
    for (let i = this.mips.length - 2; i >= 0; i--) {
      u.tSrc.value = up.texture;
      u.tBase.value = this.mips[i].texture;
      u.uTexel.value.set(1 / up.width, 1 / up.height);
      u.uMix.value = 0.62;
      fsRender(r, m.up, this.ups[i]);
      up = this.ups[i];
    }
    this.u.tBloom.value = up.texture;
    // 人眼适应
    const e = m.adapt.uniforms,
      [A, B] = this.ad;
    e.tSrc.value = this.mips[this.mips.length - 1].texture;
    e.tPrev.value = A.texture;
    e.uK.value = this.snap ? 1 : 1 - Math.exp(-1.6 * dt);
    e.uKey.value = this.key;
    e.uExpo.value = this.u.uExp.value;
    fsRender(r, m.adapt, B);
    this.ad.reverse();
    this.snap = false;
    this.u.tAdapt.value = B.texture;
    // 体积光
    if (q.rays && sunScreen && sunScreen.k > 0.01) {
      const a = m.mask.uniforms;
      a.tSrc.value = this.main.texture;
      a.tDepth.value = depth;
      a.uSun.value.set(sunScreen.x, sunScreen.y);
      a.uAspect.value = this.w / this.h;
      fsRender(r, m.mask, this.ray1);
      const b = m.rays.uniforms;
      b.uSun.value.copy(a.uSun.value);
      b.tSrc.value = this.ray1.texture;
      b.uLen.value = 0.72;
      fsRender(r, m.rays, this.ray2);
      b.tSrc.value = this.ray2.texture;
      b.uLen.value = 0.12;
      fsRender(r, m.rays, this.ray1);
      this.u.tRays.value = this.ray1.texture;
      this.u.uRays.value = sunScreen.k;
    } else {
      this.u.uRays.value = 0;
      this.u.tRays.value = this.black;
    }
    const c = this.u;
    c.tSrc.value = src;
    c.tDepth.value = depth;
    proj(c);
    c.uTexel.value.set(1 / this.w, 1 / this.h);
    c.uOutTexel.value.set(1 / this.outW, 1 / this.outH);
    c.uT.value = (c.uT.value + dt) % 100;
    if (this.ldr) {
      fsRender(r, m.comp, this.ldr);
      const f = m.fxaa.uniforms;
      f.tSrc.value = this.ldr.texture;
      f.uTexel.value.set(1 / this.outW, 1 / this.outH);
      fsRender(r, m.fxaa, null);
    } else fsRender(r, m.comp, null);
  }

  /** 换画质时整体释放（dispose 只管随窗口大小变化的缓冲） */
  destroy() {
    this.dispose();
    this.ad.forEach((t) => t.dispose());
    this.black.dispose();
    Object.values(this.mats).forEach((m) => m.dispose());
  }
  dispose() {
    this.main?.depthTexture?.dispose();
    this.main?.dispose();
    this.ao1?.dispose();
    this.ao2?.dispose();
    this.mips?.forEach((t) => t.dispose());
    this.ups?.forEach((t) => t.dispose());
    this.ray1?.dispose();
    this.ray2?.dispose();
    this.ldr?.dispose();
    this.dofRT?.dispose();
    this.dofRT = null;
  }
}
