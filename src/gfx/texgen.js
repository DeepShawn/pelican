// GPU 程序化材质：所有贴图都在启动时由着色器合成，不依赖任何外部图片。
// 每个配方输出 albedo + 高度，第二遍由高度求法线 / 粗糙度 / AO。
import * as THREE from 'three';
import { fsMaterial, fsRender } from './fsq.js';

const LIB = /* glsl */ `
#define PI 3.14159265
float h21( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
vec2 h22( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.xx + p3.yz ) * p3.zy ); }
vec3 h23( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) ); p3 += dot( p3, p3.yxz + 33.33 ); return fract( ( p3.xxy + p3.yzz ) * p3.zyx ); }
vec2 gr( vec2 i, float per, float sd ) { float a = h21( mod( i, per ) + sd * 17.13 ) * 6.2831853; return vec2( cos( a ), sin( a ) ); }
// 周期梯度噪声 [-1,1]
float pn( vec2 uv, float per, float sd ) {
  vec2 p = uv * per, i = floor( p ), f = fract( p ), u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
  float a = dot( gr( i, per, sd ), f ), b = dot( gr( i + vec2( 1, 0 ), per, sd ), f - vec2( 1, 0 ) ), c = dot( gr( i + vec2( 0, 1 ), per, sd ), f - vec2( 0, 1 ) ), d = dot( gr( i + vec2( 1, 1 ), per, sd ), f - vec2( 1, 1 ) );
  return 1.5 * mix( mix( a, b, u.x ), mix( c, d, u.x ), u.y );
}
float pfbm( vec2 uv, float per, int oct, float sd ) { float s = 0.0, a = 0.5; for ( int i = 0; i < 8; i ++ ) { if ( i >= oct ) break; s += a * pn( uv, per, sd + float( i ) ); per *= 2.0; a *= 0.5; } return s; }
float pridge( vec2 uv, float per, int oct, float sd ) { float s = 0.0, a = 0.5; for ( int i = 0; i < 8; i ++ ) { if ( i >= oct ) break; float n = 1.0 - abs( pn( uv, per, sd + float( i ) ) ); s += a * n * n; per *= 2.0; a *= 0.5; } return s; }
// 周期 Worley：返回 (F1, F2, 随机id)
vec3 pw( vec2 uv, float per, float sd, float jit ) {
  vec2 p = uv * per, i = floor( p ), f = fract( p ); float f1 = 9.0, f2 = 9.0, id = 0.0;
  for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) {
    vec2 g = vec2( x, y ), c = mod( i + g, per ) + sd * 31.7; vec2 r = g + 0.5 + ( h22( c ) - 0.5 ) * jit - f; float d = dot( r, r );
    if ( d < f1 ) { f2 = f1; f1 = d; id = h21( c + 7.7 ); } else if ( d < f2 ) f2 = d;
  }
  return vec3( sqrt( f1 ), sqrt( f2 ), id );
}
// 一层随机朝向的草叶 / 针叶（俯视），返回 (高度, 随机, 沿叶位置)
vec3 blades( vec2 uv, float per, float sd, float len, float wid ) {
  vec2 p = uv * per, i = floor( p ), f = fract( p ); vec3 best = vec3( 0.0 );
  for ( int y = -2; y <= 2; y ++ ) for ( int x = -2; x <= 2; x ++ ) {
    vec2 g = vec2( x, y ), c = mod( i + g, per ) + sd * 13.7; vec3 r = h23( c );
    float a = r.z * 6.2831853; vec2 d = vec2( cos( a ), sin( a ) ); vec2 q = f - g - r.xy;
    float t = clamp( dot( q, d ) / len, 0.0, 1.0 ); float w = wid * ( 1.0 - t * 0.85 );
    vec2 bend = vec2( -d.y, d.x ) * t * t * len * ( h21( c + 3.3 ) - 0.5 ) * 0.7;
    float e = length( q - d * t * len - bend ); float m = smoothstep( w, w * 0.35, e );
    float h = m * ( 0.35 + 0.65 * sin( t * 2.4 + 0.35 ) ) * ( 0.55 + 0.45 * h21( c + 9.1 ) );
    if ( h > best.x ) best = vec3( h, r.x, t );
  }
  return best;
}
varying vec2 vUv;
`;

export const RECIPES = {
  // ---- 地表 ----
  grass: {
    bump: 3.0,
    r: [0.92, 0.74],
    src: /* glsl */ `
    float n = pfbm( uv, 4.0, 5, 1.0 ); vec3 b1 = blades( uv, 30.0, 1.0, 1.5, 0.13 ), b2 = blades( uv, 38.0, 2.0, 1.6, 0.13 ), b3 = blades( uv, 46.0, 3.0, 1.7, 0.14 ), b4 = blades( uv, 58.0, 4.0, 1.7, 0.16 );
    vec3 b = b1; if ( b2.x > b.x ) b = b2; if ( b3.x > b.x ) b = b3; if ( b4.x * 0.85 > b.x ) b = b4 * vec3( 0.85, 1.0, 1.0 );
    h = b.x * 0.85 + 0.15 * ( n * 0.5 + 0.5 );
    vec3 g1 = vec3( 0.085, 0.145, 0.026 ), g2 = vec3( 0.185, 0.255, 0.055 ), g3 = vec3( 0.32, 0.31, 0.13 );
    c = mix( vec3( 0.055, 0.065, 0.022 ), mix( g1, g2, b.y ), smoothstep( 0.02, 0.35, b.x ) );
    c = mix( c, g3, smoothstep( 0.80, 0.95, h21( vec2( floor( b.y * 991.0 ), 3.0 ) ) ) * 0.7 * smoothstep( 0.2, 0.6, b.x ) );
    c *= 0.78 + 0.4 * b.z * b.x + 0.3 * ( n + 0.2 );`,
  },
  dry: {
    bump: 2.6,
    r: [0.95, 0.8],
    src: /* glsl */ `
    float n = pfbm( uv, 3.0, 6, 5.0 ); vec3 b = blades( uv, 24.0, 11.0, 1.8, 0.07 ), b2 = blades( uv, 40.0, 12.0, 1.8, 0.08 ); if ( b2.x > b.x ) b = b2;
    vec3 w = pw( uv, 38.0, 4.0, 1.0 );
    h = b.x * 0.7 + 0.2 * ( n * 0.5 + 0.5 ) + 0.12 * ( 1.0 - w.x );
    vec3 soil = mix( vec3( 0.16, 0.115, 0.066 ), vec3( 0.27, 0.205, 0.125 ), n * 0.6 + 0.5 ) * ( 0.75 + 0.4 * ( 1.0 - w.x ) );
    c = mix( soil, mix( vec3( 0.34, 0.27, 0.12 ), vec3( 0.50, 0.42, 0.21 ), b.y ), smoothstep( 0.12, 0.45, b.x ) * 0.9 ); c *= 0.8 + 0.4 * b.x;`,
  },
  soil: {
    bump: 2.6,
    r: [0.97, 0.86],
    src: /* glsl */ `
    float n = pfbm( uv, 5.0, 7, 2.0 ), m = pfbm( uv, 2.0, 3, 9.0 ); vec3 w = pw( uv, 22.0, 3.0, 1.0 ), w2 = pw( uv, 54.0, 5.0, 1.0 );
    float st = step( 0.72, w.z ) * smoothstep( 0.36, 0.2, w.x ), st2 = step( 0.6, w2.z ) * smoothstep( 0.4, 0.2, w2.x );
    h = 0.4 + 0.45 * n + st * 0.35 * ( 1.0 - w.x ) + st2 * 0.16;
    c = mix( vec3( 0.115, 0.076, 0.045 ), vec3( 0.265, 0.19, 0.12 ), clamp( n * 0.8 + 0.5 + m * 0.4, 0.0, 1.0 ) );
    c = mix( c, vec3( 0.30, 0.27, 0.23 ) * ( 0.7 + 0.6 * fract( w.z * 7.0 ) ), st ); c = mix( c, vec3( 0.26, 0.225, 0.18 ) * ( 0.7 + 0.6 * fract( w2.z * 9.0 ) ), st2 * 0.8 );`,
  },
  rock: {
    bump: 6.0,
    r: [0.93, 0.76],
    src: /* glsl */ `
    vec2 wq = vec2( pfbm( uv, 3.0, 5, 3.0 ), pfbm( uv, 3.0, 5, 13.0 ) ); vec2 q = uv + 0.09 * wq;
    float r1 = pridge( q, 3.0, 7, 1.0 ), n = pfbm( q, 5.0, 7, 4.0 ); vec3 w = pw( q + 0.05 * wq, 4.0, 2.0, 1.0 ), w2 = pw( q + 0.03 * wq.yx, 11.0, 6.0, 1.0 );
    float k1 = smoothstep( -0.1, 0.25, pn( uv, 4.0, 40.0 ) ), k2 = smoothstep( -0.1, 0.3, pn( uv, 7.0, 41.0 ) );
    float cr = mix( 1.0, smoothstep( 0.0, 0.06, w.y - w.x ), k1 ), cr2 = mix( 1.0, smoothstep( 0.0, 0.09, w2.y - w2.x ), k2 );
    float st = uv.y * 7.0 + pfbm( uv, 2.0, 5, 8.0 ) * 1.6; float strata = abs( fract( st ) - 0.5 ) * 2.0; strata = smoothstep( 0.1, 0.9, strata );
    h = clamp( 0.20 + 0.46 * r1 + 0.34 * n + 0.13 * w.z + 0.13 * strata, 0.0, 1.0 ) * mix( 0.7, 1.0, cr ) * mix( 0.9, 1.0, cr2 );
    c = mix( vec3( 0.125, 0.115, 0.105 ), vec3( 0.40, 0.375, 0.335 ), clamp( h * 1.35 - 0.12 + 0.3 * n, 0.0, 1.0 ) );
    c *= 0.86 + 0.24 * w.z; c = mix( c, c * vec3( 1.15, 0.98, 0.80 ), smoothstep( 0.0, 0.5, pfbm( uv, 3.0, 4, 21.0 ) + 0.1 ) );
    float li = smoothstep( 0.18, 0.42, pfbm( uv, 7.0, 6, 31.0 ) ); c = mix( c, vec3( 0.25, 0.255, 0.18 ), li * 0.45 ); c *= mix( 0.5, 1.0, cr );`,
  },
  sand: {
    bump: 1.5,
    r: [0.96, 0.84],
    src: /* glsl */ `
    float wv = pfbm( uv, 3.0, 4, 2.0 ); float rip = 0.5 + 0.5 * sin( ( uv.y * 13.0 + wv * 1.7 ) * 6.2831853 + 2.2 * pn( uv, 5.0, 7.0 ) ); rip = pow( rip, 1.6 );
    float g = pn( uv, 180.0, 3.0 ) * 0.5 + pn( uv, 90.0, 5.0 ) * 0.5; float n = pfbm( uv, 6.0, 5, 6.0 );
    h = 0.35 + 0.33 * rip * ( 0.6 + 0.5 * wv ) + 0.1 * g + 0.22 * n;
    c = mix( vec3( 0.43, 0.335, 0.215 ), vec3( 0.63, 0.525, 0.37 ), clamp( 0.45 + 0.25 * rip + 0.5 * n + 0.22 * g, 0.0, 1.0 ) );
    vec3 w = pw( uv, 60.0, 8.0, 1.0 ); float sh = step( 0.965, w.z ) * smoothstep( 0.3, 0.15, w.x ); c = mix( c, vec3( 0.75, 0.70, 0.62 ), sh ); h += sh * 0.15;`,
  },
  gravel: {
    bump: 4.2,
    r: [0.9, 0.72],
    src: /* glsl */ `
    vec3 w = pw( uv, 24.0, 2.0, 0.95 ), w2 = pw( uv, 52.0, 4.0, 1.0 ); float n = pfbm( uv, 9.0, 5, 3.0 );
    float s1 = smoothstep( 0.62, 0.12, w.x ) * smoothstep( 0.02, 0.18, w.y - w.x ), s2 = smoothstep( 0.6, 0.1, w2.x ) * smoothstep( 0.02, 0.2, w2.y - w2.x );
    float big = step( 0.45, w.z ); h = max( big * s1 * ( 0.65 + 0.35 * w.z ), s2 * 0.62 ) + 0.06 * n;
    float t = big * s1 > s2 * 0.62 ? w.z : w2.z; vec3 a = mix( vec3( 0.22, 0.205, 0.185 ), vec3( 0.47, 0.44, 0.395 ), fract( t * 13.7 ) ); a = mix( a, a * vec3( 1.12, 0.95, 0.78 ), fract( t * 5.1 ) );
    c = a * ( 0.35 + 0.8 * h ) * ( 0.9 + 0.4 * n );`,
  },
  litter: {
    bump: 3.0,
    r: [0.95, 0.7],
    src: /* glsl */ `
    vec3 best = vec3( 0.0 ); float hh = 0.0; vec3 col = vec3( 0.07, 0.05, 0.032 );
    for ( int k = 0; k < 3; k ++ ) { float per = 15.0 + float( k ) * 4.0; vec2 p = uv * per, i = floor( p ), f = fract( p );
      for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) { vec2 g = vec2( x, y ), cc = mod( i + g, per ) + float( k ) * 41.0; vec3 r = h23( cc ); float a = r.z * 6.283; vec2 q = f - g - r.xy; q = mat2( cos( a ), -sin( a ), sin( a ), cos( a ) ) * q;
        float L = 0.55 + 0.2 * r.x; float tt = q.x / L; float ww = 0.26 * ( 1.0 - tt * tt ) * ( 0.8 + 0.4 * tt ) * ( 1.0 + 0.18 * sin( tt * 22.0 ) ); float m = smoothstep( ww, ww - 0.05, abs( q.y ) ) * step( abs( tt ), 1.0 );
        float vein = 1.0 - 0.35 * smoothstep( 0.03, 0.0, abs( q.y ) ); float z = m * ( 0.4 + 0.6 * h21( cc + 5.0 ) ) * ( 1.0 - 0.5 * abs( q.y ) / 0.26 );
        if ( z > hh ) { hh = z; float t = h21( cc + 2.0 ); col = ( t < 0.35 ? vec3( 0.27, 0.13, 0.045 ) : t < 0.6 ? vec3( 0.36, 0.23, 0.08 ) : t < 0.88 ? vec3( 0.17, 0.10, 0.05 ) : vec3( 0.23, 0.06, 0.03 ) ) * ( 0.65 + 0.7 * r.y ) * vein; } } }
    float n = pfbm( uv, 6.0, 5, 3.0 ); h = hh * 0.8 + 0.1 + 0.1 * n; c = col * ( 0.75 + 0.35 * hh );`,
  },
  snow: {
    bump: 1.6,
    r: [0.72, 0.5],
    src: /* glsl */ `
    float n = pfbm( uv, 3.0, 6, 2.0 ), g = pn( uv, 120.0, 4.0 ); h = 0.5 + 0.42 * n + 0.05 * g; c = mix( vec3( 0.70, 0.755, 0.83 ), vec3( 0.88, 0.90, 0.925 ), clamp( h, 0.0, 1.0 ) );`,
  },
  // ---- 路面与建筑 ----
  asphalt: {
    bump: 2.0,
    r: [0.93, 0.8],
    src: /* glsl */ `
    vec3 w = pw( uv, 92.0, 2.0, 1.0 ), w2 = pw( uv, 150.0, 5.0, 1.0 ); float n = pfbm( uv, 4.0, 6, 3.0 );
    float s = smoothstep( 0.6, 0.15, w.x ), s2 = smoothstep( 0.55, 0.15, w2.x ); h = max( s * ( 0.45 + 0.55 * w.z ), s2 * 0.55 * ( 0.5 + 0.5 * w2.z ) ) * 0.85 + 0.08 * n;
    float t = fract( w.z * 11.3 ); vec3 st = mix( vec3( 0.075, 0.077, 0.082 ), vec3( 0.21, 0.205, 0.195 ), t * t ); c = mix( vec3( 0.034, 0.035, 0.038 ), st, smoothstep( 0.2, 0.62, h ) ); c *= 0.92 + 0.35 * n;`,
  },
  cobble: {
    bump: 6.0,
    r: [0.9, 0.55],
    src: /* glsl */ `
    vec2 p = uv * vec2( 14.0, 14.0 ); float row = floor( p.y ); p.x += 0.5 * mod( row, 2.0 ); vec2 id = vec2( mod( floor( p.x ), 14.0 ), mod( row, 14.0 ) ); vec2 f = fract( p ) - 0.5; vec3 r = h23( id + 3.0 );
    f *= mat2( cos( r.z * 0.16 - 0.08 ), -sin( r.z * 0.16 - 0.08 ), sin( r.z * 0.16 - 0.08 ), cos( r.z * 0.16 - 0.08 ) ); vec2 a = abs( f ) / vec2( 0.455 - 0.03 * r.x, 0.445 - 0.03 * r.y ); float e = pow( pow( a.x, 5.0 ) + pow( a.y, 5.0 ), 0.2 );
    float n = pfbm( uv, 18.0, 5, 6.0 ); float m = smoothstep( 1.03, 0.86, e ); h = m * ( 0.72 + 0.2 * r.z - 0.28 * e * e ) + 0.12 * n; c = mix( vec3( 0.085, 0.075, 0.06 ), mix( vec3( 0.20, 0.19, 0.18 ), vec3( 0.36, 0.33, 0.30 ), r.x ), m ) * ( 0.88 + 0.5 * n );`,
  },
  bark: {
    bump: 6.0,
    r: [0.96, 0.82],
    src: /* glsl */ `
    vec2 q = uv; q.x += 0.025 * pn( uv, 4.0, 2.0 ); float a = pridge( vec2( q.x, q.y ) * vec2( 1.0, 0.25 ) + 0.02 * pn( uv, 8.0, 3.0 ), 16.0, 4, 1.0 ); float b = pn( vec2( q.x, q.y * 0.5 ), 30.0, 5.0 );
    vec3 w = pw( vec2( q.x + 0.02 * b, q.y * 0.5 ), 12.0, 3.0, 1.0 ); float cr = smoothstep( 0.0, 0.25, w.y - w.x ); h = clamp( cr * 0.6 + 0.4 * a + 0.12 * b, 0.0, 1.0 ); c = mix( vec3( 0.045, 0.032, 0.022 ), vec3( 0.235, 0.185, 0.14 ), h ); c *= 0.8 + 0.4 * w.z;`,
  },
  wall: {
    bump: 0.9,
    r: [0.95, 0.88],
    src: /* glsl */ `
    float n = pfbm( uv, 6.0, 7, 2.0 ), m = pfbm( uv, 2.0, 4, 8.0 ); h = 0.5 + 0.4 * n; c = vec3( 0.80, 0.775, 0.72 ) * ( 0.92 + 0.16 * m + 0.08 * n ); float st = smoothstep( 0.15, 0.6, pn( uv * vec2( 1.0, 0.2 ), 20.0, 3.0 ) ) * smoothstep( 0.35, 0.0, uv.y ); c *= 1.0 - 0.25 * st;`,
  },
  roof: {
    bump: 5.0,
    r: [0.88, 0.68],
    src: /* glsl */ `
    vec2 p = uv * vec2( 16.0, 11.0 ); vec2 id = mod( floor( p ), vec2( 16.0, 11.0 ) ), f = fract( p ); float r = h21( id + 2.0 ); float cx = f.x - 0.5; float arch = sqrt( max( 0.0, 1.0 - 4.0 * cx * cx ) );
    h = arch * 0.62 * ( 0.55 + 0.45 * f.y ) + 0.2 * f.y; float n = pfbm( uv, 12.0, 5, 4.0 ); h *= smoothstep( 0.0, 0.08, f.y ) * 0.3 + 0.7; c = mix( vec3( 0.33, 0.115, 0.055 ), vec3( 0.56, 0.255, 0.13 ), r ) * ( 0.55 + 0.5 * arch + 0.3 * n ) * ( 0.55 + 0.45 * smoothstep( 0.0, 0.15, f.y ) );`,
  },
  wood: {
    bump: 2.2,
    r: [0.85, 0.62],
    src: /* glsl */ `
    float pl = floor( uv.y * 6.0 ), f = fract( uv.y * 6.0 ); float r = h21( vec2( pl, 3.0 ) ); vec2 q = vec2( uv.x + r, uv.y ); float g = pn( q * vec2( 0.25, 1.0 ), 48.0, 2.0 ) * 0.6 + pn( q * vec2( 0.125, 1.0 ) + 0.03 * pn( uv, 4.0, 5.0 ), 96.0, 6.0 ) * 0.4;
    float gap = smoothstep( 0.0, 0.04, f ) * smoothstep( 1.0, 0.96, f ); h = ( 0.6 + 0.3 * g ) * gap; c = mix( vec3( 0.20, 0.125, 0.07 ), vec3( 0.42, 0.30, 0.185 ), 0.5 + 0.5 * g ) * ( 0.75 + 0.45 * r ) * mix( 0.25, 1.0, gap );`,
  },
  stone: {
    bump: 5.5,
    r: [0.92, 0.75],
    src: /* glsl */ `
    vec2 p = uv * vec2( 6.0, 10.0 ); float row = floor( p.y ); p.x += 0.37 * mod( row, 3.0 ) + 0.1 * sin( row * 2.0 ); vec2 id = vec2( mod( floor( p.x ), 6.0 ), mod( row, 10.0 ) ), f = fract( p ); float r = h21( id + 11.0 ); vec2 e2 = min( f, 1.0 - f ) * vec2( 1.7, 1.0 ); float e = min( e2.x, e2.y ) + 0.05 * pn( uv, 22.0, 5.0 );
    float m = smoothstep( 0.03, 0.14, e ); float n = pfbm( uv, 14.0, 6, 3.0 ); h = m * ( 0.62 + 0.3 * r ) + 0.24 * n; c = mix( vec3( 0.13, 0.12, 0.105 ), mix( vec3( 0.29, 0.27, 0.235 ), vec3( 0.46, 0.42, 0.36 ), r ), m ) * ( 0.85 + 0.5 * n );`,
  },
};

const albFS = (r) =>
  `${LIB}\nvoid main() { vec2 uv = vUv; vec3 c = vec3( 0.5 ); float h = 0.5;\n${r.src}\n gl_FragColor = vec4( sqrt( clamp( c, 0.0, 1.0 ) ), clamp( h, 0.0, 1.0 ) ); }`;
const NRM_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tH; uniform float uPx, uBump; uniform vec2 uR;
float H( vec2 o ) { return texture2D( tH, fract( vUv + o * uPx ) ).a; }
void main() {
  float a = H( vec2( -1, -1 ) ), b = H( vec2( 0, -1 ) ), c = H( vec2( 1, -1 ) ), d = H( vec2( -1, 0 ) ), f = H( vec2( 1, 0 ) ), g = H( vec2( -1, 1 ) ), h = H( vec2( 0, 1 ) ), i = H( vec2( 1, 1 ) ), e = H( vec2( 0 ) );
  vec2 n = vec2( ( a + 2.0 * d + g ) - ( c + 2.0 * f + i ), ( a + 2.0 * b + c ) - ( g + 2.0 * h + i ) ) * uBump * 0.125 / uPx / 256.0;
  float bl = 0.0; for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) bl += H( vec2( x, y ) * 5.0 ); bl /= 9.0;
  float ao = clamp( 1.0 - max( bl - e, 0.0 ) * 1.9, 0.25, 1.0 );
  vec3 nn = normalize( vec3( n, 1.0 ) ); gl_FragColor = vec4( nn.xy * 0.5 + 0.5, mix( uR.x, uR.y, e ), ao );
}`;
const COPY_FS = `varying vec2 vUv; uniform sampler2D tH; void main() { gl_FragColor = texture2D( tH, vUv ); }`;

export class TexGen {
  constructor(renderer, q) {
    this.r = renderer;
    this.q = q;
    this.aniso = Math.min(q.aniso || 4, renderer.capabilities.getMaxAnisotropy());
    this.cache = new Map();
    this.all = [];
    this.nrm = fsMaterial(NRM_FS, {
      tH: { value: null },
      uPx: { value: 1 },
      uBump: { value: 1 },
      uR: { value: new THREE.Vector2() },
    });
    this.copy = fsMaterial(COPY_FS, { tH: { value: null } });
    this.tmp = null;
  }
  /** 换画质时整体释放 */
  dispose() {
    this.all.forEach((t) => t.dispose());
    this.all = [];
    this.cache.clear();
    this.tmp?.dispose();
    this.tmp = null;
    this.nrm.dispose();
    this.copy.dispose();
  }
  _tmp(size) {
    if (!this.tmp || this.tmp.width !== size) {
      this.tmp?.dispose();
      this.tmp = new THREE.WebGLRenderTarget(size, size, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
      });
    }
    return this.tmp;
  }
  _opt(t) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = this.aniso;
  }
  _bake(name, size, aT, nT, layer) {
    const rc = RECIPES[name],
      tmp = this._tmp(size),
      m = fsMaterial(albFS(rc));
    fsRender(this.r, m, tmp);
    m.dispose();
    this.copy.uniforms.tH.value = tmp.texture;
    fsRender(this.r, this.copy, aT, layer);
    const u = this.nrm.uniforms;
    u.tH.value = tmp.texture;
    u.uPx.value = 1 / size;
    u.uBump.value = rc.bump;
    u.uR.value.set(rc.r[0], rc.r[1]);
    fsRender(this.r, this.nrm, nT, layer);
  }
  /** 单张贴图：{ map(albedo 开方编码 + 高度), nrm(法线xy, 粗糙度, AO) } */
  get(name, size = 512) {
    const k = name + size;
    if (this.cache.has(k)) return this.cache.get(k);
    const mk = () => {
      const t = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
      this._opt(t.texture);
      this.all.push(t);
      return t;
    };
    const a = mk(),
      n = mk();
    this._bake(name, size, a, n, 0);
    const o = {
      map: a.texture,
      nrm: n.texture,
      dispose() {
        a.dispose();
        n.dispose();
      },
    };
    this.cache.set(k, o);
    return o;
  }
  /** 多层地表打包成纹理数组 */
  array(names, size) {
    const k = names.join() + size;
    if (this.cache.has(k)) return this.cache.get(k);
    const mk = () => {
      const t = new THREE.WebGLArrayRenderTarget(size, size, names.length, { depthBuffer: false });
      this._opt(t.texture);
      this.all.push(t);
      return t;
    };
    const a = mk(),
      n = mk();
    names.forEach((nm, i) => this._bake(nm, size, a, n, i));
    const o = {
      map: a.texture,
      nrm: n.texture,
      dispose() {
        a.dispose();
        n.dispose();
      },
    };
    this.cache.set(k, o);
    return o;
  }
  /** 全局噪声贴图（风、云影、宏观变化） */
  noise(size = 256) {
    if (this.cache.has('noise')) return this.cache.get('noise');
    const t = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
    this._opt(t.texture);
    t.texture.anisotropy = 1;
    const m = fsMaterial(
      `${LIB}\nvoid main() { vec2 uv = vUv; gl_FragColor = vec4( clamp( 0.5 + 0.62 * pfbm( uv, 4.0, 6, 1.0 ), 0.0, 1.0 ), clamp( 0.5 + 0.62 * pfbm( uv, 6.0, 6, 11.0 ), 0.0, 1.0 ), clamp( 0.5 + 0.62 * pfbm( uv, 16.0, 4, 21.0 ), 0.0, 1.0 ), pw( uv, 16.0, 5.0, 1.0 ).x ); }`,
    );
    fsRender(this.r, m, t);
    m.dispose();
    this.all.push(t);
    this.cache.set('noise', t.texture);
    return t.texture;
  }
  /** 水面法线：叠加多方向的波纹 */
  water(size = 512) {
    if (this.cache.has('water')) return this.cache.get('water');
    const tmp = this._tmp(size),
      t = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
    this._opt(t.texture);
    const m = fsMaterial(
      `${LIB}\nvoid main() { vec2 uv = vUv; float n = 0.0; n += 0.42 * ( 1.0 - abs( pn( uv + 0.03 * pn( uv, 5.0, 2.0 ), 6.0, 1.0 ) ) ); n += 0.26 * ( 1.0 - abs( pn( uv + 0.02 * pn( uv, 9.0, 4.0 ), 13.0, 3.0 ) ) ); n += 0.16 * pn( uv, 27.0, 6.0 ) + 0.09 * pn( uv, 55.0, 7.0 ) + 0.05 * pn( uv, 110.0, 8.0 ); gl_FragColor = vec4( vec3( 0.0 ), n ); }`,
    );
    fsRender(this.r, m, tmp);
    m.dispose();
    const u = this.nrm.uniforms;
    u.tH.value = tmp.texture;
    u.uPx.value = 1 / size;
    u.uBump.value = 3.6;
    u.uR.value.set(0, 1);
    fsRender(this.r, this.nrm, t);
    this.all.push(t);
    this.cache.set('water', t.texture);
    return t.texture;
  }
}
