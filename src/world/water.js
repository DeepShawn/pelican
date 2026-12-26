// 水面：跟随相机的同心圆网格，深度取自地形高度图（浅水透亮、岸线泡沫），反射取自天空 LUT 与云层全景。
import * as THREE from 'three';
import { seaLight, seaCeiling } from './underwater.js';
import { swell } from './caustics.js';
import { G } from '../gfx/shared.js';
import { HALF } from './biomes.js';
import { heightGLSL } from './terrain.js';

export class Water {
  constructor(app, terrain, sky, tex) {
    const w = terrain.biome.water,
      q = app.q;
    const g = new THREE.BufferGeometry(),
      pos = [],
      idx = [];
    const RS = q.waterRings,
      SEG = q.waterSegs;
    const A = 6,
      B = Math.log(9500 / A + 1);
    pos.push(0, 0, 0);
    for (let i = 1; i <= RS; i++) {
      const r = A * (Math.exp((B * i) / RS) - 1);
      for (let j = 0; j < SEG; j++) {
        const a = ((j + (i & 1) * 0.5) / SEG) * Math.PI * 2;
        pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      }
    }
    for (let j = 0; j < SEG; j++) {
      idx.push(0, 1 + ((j + 1) % SEG), 1 + j);
      for (let i = 0; i < RS - 1; i++) {
        const a = 1 + i * SEG + j,
          b = 1 + i * SEG + ((j + 1) % SEG),
          c = a + SEG,
          d = b + SEG;
        idx.push(a, b, c, b, d, c);
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const v = (a) => new THREE.Vector3(...a);
    this.uni = {
      ...G,
      uH: { value: terrain.hTex },
      uHF: { value: terrain.fTex },
      uCtl: { value: terrain.ctlTex },
      uWN: { value: tex },
      uCloudTex: sky.domeU.uCloudTex,
      uCloudRot: sky.domeU.uCloudRot,
      uShal: { value: v(w.shallow) },
      uDeep: { value: v(w.deep) },
      uW: { value: new THREE.Vector4(w.clarity, w.wave, w.foam, 0) },
      uWake: { value: new THREE.Vector4(0, 0, 0, 0) },
      uAmb: { value: new THREE.Vector3(0.3, 0.4, 0.5) },
      tRefl: { value: null },
      uRefl: { value: 0 },
      uReflM: { value: new THREE.Matrix4() },
      uShadowMap: { value: null },
    };
    const common = /* glsl */ `
      ${heightGLSL}
      uniform vec4 uW;
      vec3 gerst( vec2 p, vec2 d, float L, float A, float sp, inout vec3 n ) { float k = 6.2831853 / L, ph = k * dot( d, p ) - sqrt( 9.8 * k ) * uTime * sp; float c = cos( ph ), s = sin( ph ); n.xz -= d * k * A * c; n.y -= 0.0; return vec3( d.x * A * 0.7 * -s, A * s, d.y * A * 0.7 * -s ); }`;
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uni,
      side: terrain.hasTunnel ? THREE.DoubleSide : THREE.FrontSide,
      forceSinglePass: true,
      transparent: true,
      depthWrite: true,
      vertexShader: `#include <common>\n${common}\nvarying vec3 vWP; varying vec3 vN; varying float vFade;
        void main() { vec3 p = ( modelMatrix * vec4( position, 1.0 ) ).xyz; float d = length( p.xz - cameraPosition.xz ); float dep = -terrainH( p.xz ); float amp = uW.y * smoothstep( 0.2, 5.0, dep ) * ( 1.0 - smoothstep( 160.0, 420.0, d ) ); vec3 n = vec3( 0.0, 1.0, 0.0 ), o = vec3( 0.0 );
          if ( amp > 0.001 ) { o += gerst( p.xz, normalize( vec2( 0.3, -1.0 ) ), 31.0, 0.26 * amp, 1.0, n ); o += gerst( p.xz, normalize( vec2( 0.85, -0.7 ) ), 17.0, 0.13 * amp, 1.0, n ); o += gerst( p.xz, normalize( vec2( -0.5, -1.0 ) ), 9.3, 0.07 * amp, 1.0, n ); o += gerst( p.xz, normalize( vec2( 1.0, 0.25 ) ), 5.1, 0.035 * amp, 1.0, n ); }
          p += o; vWP = p; vN = n; vFade = amp; gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 ); }`,
      fragmentShader: `#include <common>\n${common}\nvarying vec3 vWP; varying vec3 vN; varying float vFade; uniform sampler2D uWN, uCloudTex, tRefl; uniform float uCloudRot, uRefl; uniform mat4 uReflM; uniform vec3 uShal, uDeep, uAmb;
        uniform sampler2D uCtl;
        uniform vec4 uWake;
        ${terrain.hasTunnel ? seaLight + swell : ''}
        vec3 wn( vec2 uv ) { vec2 a = texture2D( uWN, uv ).xy * 2.0 - 1.0; return vec3( a.x, 0.0, a.y ); }
        vec3 skyRefl( vec3 d, float blur ) { d.y = abs( d.y ) + 0.004; d = normalize( d ); vec3 c = texture2D( uSkyTex, skyUV( d ) ).rgb; float el = asin( clamp( d.y, 0.0, 1.0 ) ) * 0.63661977; vec4 cl = texture2D( uCloudTex, vec2( atan( d.z, d.x ) * 0.15915494 + 0.5 + uCloudRot, sqrt( el ) ) ); return c * cl.a + cl.rgb; }
        void main() {
          if (textureLod(uCtl, (vWP.xz + ${HALF + 1}.0) / ${HALF * 2}.0, 0.0).a < 0.5) discard;
          vec3 ray = vWP - cameraPosition; float dist = length( ray ); vec3 V = -ray / dist; float dep = max( vWP.y - terrainH( vWP.xz ), 0.0 );
          vec2 wd = normalize( uWind.xy ); float t = uTime; float calm = mix( 0.55, 1.0, uW.y );
          vec3 n = wn( vWP.xz / 23.0 + wd * t * 0.020 ) * 0.42 + wn( vWP.zx / 9.1 - wd.yx * t * 0.045 ) * 0.40 + wn( vWP.xz / 3.4 + wd * t * 0.09 + 0.3 ) * 0.34 * ( 1.0 - smoothstep( 40.0, 160.0, dist ) ) + wn( vWP.zx / 1.15 + t * 0.12 ) * 0.22 * ( 1.0 - smoothstep( 8.0, 40.0, dist ) );
          n += wn( vWP.xz / 131.0 + wd * t * 0.004 ) * 0.35; float flatK = 1.0 / ( 1.0 + dist * 0.0035 ); float str = ( 0.10 + 0.17 * uW.y ) * calm * ( 0.75 + 0.35 * uWind.z );
          float gust = texture2D( uNoiseTex, vWP.xz * 0.0021 + wd * t * 0.004 ).r; str *= 0.55 + 0.9 * gust;
          vec3 N = normalize( vec3( vN.x, 1.0, vN.z ) + n * str * mix( 0.32, 1.0, flatK ) );
          ${terrain.hasTunnel ? seaCeiling : ''}
          float nv = max( dot( N, V ), 0.0 ); float F = 0.02 + 0.98 * pow( 1.0 - nv, 5.0 ); F = mix( F, 0.02 + 0.55 * pow( 1.0 - nv, 3.6 ), 1.0 - flatK ); 
          vec3 R = reflect( -V, normalize( mix( N, vec3( 0.0, 1.0, 0.0 ), 0.12 ) ) ); vec3 refl = skyRefl( R, 0.0 );
          if ( uRefl > 0.0 ) { vec4 rc = uReflM * vec4( vWP + vec3( N.x, 0.0, N.z ) * min( dist * 0.10, 7.0 ) , 1.0 ); vec2 ru = rc.xy / rc.w; vec4 rt = texture2D( tRefl, ru ); refl = mix( refl, rt.rgb, rt.a * uRefl ); }
          float sv = texture2D( uShadeTex, vWP.xz * uShadeXf.x + uShadeXf.y ).r; vec2 ab = abs( vWP.xz ); sv = max( ab.x, ab.y ) > ${HALF - 4}.0 ? 1.0 : sv;
          // 太阳闪光：远处加大粗糙度，形成宽阔的光带
          vec3 H = normalize( V + uSunDir ); float nh = max( dot( N, H ), 0.0 ), rg = mix( 0.045, 0.16, 1.0 - flatK ) + 0.02 * uW.y; float a2 = rg * rg; a2 *= a2; a2 = max( a2, 2e-5 ); float dn = nh * nh * ( a2 - 1.0 ) + 1.0; float D = a2 / ( 3.14159 * dn * dn ); float nl = max( dot( N, uSunDir ), 0.0 ); float fh = 0.02 + 0.98 * pow( 1.0 - max( dot( V, H ), 0.0 ), 5.0 );
          vec3 spec = uSunCol * sv * min( D * fh * 0.25 * nl / max( nv * nl + 0.05, 0.05 ), 60.0 );
          // 水体颜色
          float path = dep / max( nv * 0.75 + 0.25, 0.25 ); vec3 ext = vec3( 1.0, 0.36, 0.30 ) * uW.x * 1.25; vec3 tr = exp( -ext * path ); float dk = 1.0 - exp( -uW.x * 0.55 * dep );
          vec3 sunIr = uSunCol * max( uSunDir.y, 0.0 ) * 0.32 * mix( 0.35, 1.0, sv ) + uAmb; vec3 body = mix( uShal, uDeep, dk ) * sunIr * 0.62;
          float sss = pow( max( dot( V, -uSunDir ), 0.0 ), 3.0 ) * max( vWP.y, 0.0 ) * uW.y; body += uShal * uSunCol * sss * 0.35;
          float al = 1.0 - dot( tr, vec3( 0.33 ) ); al = clamp( al, 0.0, 1.0 );
          // 岸线泡沫与浪花
          float fo = 0.0; float nz = texture2D( uNoiseTex, vWP.xz * 0.11 + t * 0.012 ).a, nz2 = texture2D( uNoiseTex, vWP.xz * 0.037 - t * 0.006 ).r; float sw = sin( dep * 2.6 + t * 0.95 + nz2 * 7.0 ) * 0.5 + 0.5; fo = smoothstep( 1.25, 0.0, dep ) * smoothstep( 0.30, 0.85, sw * 0.75 + nz * 0.5 ) + smoothstep( 0.22, 0.0, dep ) * 0.8; fo *= uW.z * smoothstep( 0.0, 0.05, dep );
          float cap = smoothstep( 0.62, 0.9, texture2D( uNoiseTex, vWP.xz * 0.013 + wd * t * 0.008 ).b * 0.6 + gust * 0.5 ) * smoothstep( 0.30, 0.12, nz ) * uW.z * smoothstep( 1.1, 1.5, uWind.z ) * 0.7; fo = clamp( fo + cap, 0.0, 1.0 );
          // 车轮在水面留下向两侧散开的尾浪，离岸和停下时自然消散。
          float speed = length(uWake.zw);
          if (speed > 0.1) {
            vec2 dir = uWake.zw / speed, rel = uWake.xy - vWP.xz;
            float back = dot(dir, rel) + 0.7, side = abs(dot(vec2(-dir.y,dir.x), rel));
            back = max(0.0, back);
            float crest = abs(side - back * 0.28 + 0.14 * n.x);
            float wake = (1.0 - smoothstep(0.03, 0.16 + back * 0.045, crest)) * (0.4 + nz);
            wake *= smoothstep(0.0,0.45,back) * (1.0 - smoothstep(0.4,5.2,back)) * smoothstep(0.2,4.0,speed);
            fo = clamp(fo + wake, 0., 1.);
          }
          vec3 col = mix( body, refl, F ); float A = clamp( max( al, F ), 0.0, 1.0 ); A = mix( A, 1.0, smoothstep( 60.0, 400.0, dist ) * smoothstep( 0.3, 1.5, dep ) );
          col = mix( col, vec3( 0.80, 0.86, 0.88 ) * ( sunIr * 0.95 ), fo ); A = max( A, fo * 0.92 ); col += spec * ( 1.0 - fo ); 
          A *= smoothstep( 0.0, 0.06, dep );
          col = applyFog( col, ray, cameraPosition ); gl_FragColor = vec4( col, A );
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 500;
    this.mesh.name = 'water';
  }
  update(cam) {
    this.mesh.position.set(Math.round(cam.x / 4) * 4, 0, Math.round(cam.z / 4) * 4);
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
