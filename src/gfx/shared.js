// 全局共享 uniform，以及对 three.js 内置着色器片段的统一改造：
//  - 太阳光：两级级联阴影 + 地形远影 + 云影
//  - 雾：带高度衰减的大气透视，颜色直接取自天空 LUT，远景能和天空无缝衔接
import * as THREE from 'three';

const whiteTex = new THREE.DataTexture(new Uint8Array([255, 0, 255, 0]), 1, 1);
whiteTex.needsUpdate = true;
const greyTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1);
greyTex.needsUpdate = true;
const blackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
blackTex.needsUpdate = true;

export const DEFAULT_TEX = { white: whiteTex, grey: greyTex, black: blackTex };

export const G = {
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector4(0.8, 0.6, 1, 0) }, // xy 风向，z 强度，w 相位
  uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2) },
  uSunCol: { value: new THREE.Vector3(1, 1, 1) },
  uSkyTex: { value: blackTex }, // 天空 LUT（经纬展开）
  uFogA: { value: new THREE.Vector4(0.0004, 0.006, 0, 1) }, // 密度 / 高度衰减 / 基准高度 / 上限
  uFogB: { value: new THREE.Vector4(1, 1, 1, 0.5) }, // 染色 / 太阳散射强度
  uShadeTex: { value: whiteTex }, // R 地形日照 G 树冠阴影 B 天空可见度
  uShadeXf: { value: new THREE.Vector4(1 / 2048, 0.5, 90, 0) }, // 1/世界边长, 偏移, 级联外距离
  uNoiseTex: { value: greyTex },
  uCausticAtlas: { value: blackTex },
  uCloudSh: { value: new THREE.Vector4(0, 0.5, 0, 0) }, // 云影强度 / 覆盖 / 偏移 xy
  uWet: { value: 0 },
  uNight: { value: 0 },
  uHeadP: { value: new THREE.Vector4(0, -99, 0, 0) }, // 玩家车灯：位置 / 强度
  uHeadD: { value: new THREE.Vector4(0, 0, -1, 0.9) }, // 朝向 / 光锥余弦
};

THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vFogRay;
#endif
`;
THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogRay = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif
`;

export const SKY_UV_GLSL = /* glsl */ `
vec2 skyUV( vec3 d ) {
  float el = asin( clamp( d.y, -1.0, 1.0 ) ) * 0.63661977;
  float v = 0.5 + 0.5 * sign( el ) * sqrt( abs( el ) );
  return vec2( atan( d.z, d.x ) * 0.15915494 + 0.5, v );
}
`;

const DECL_GLSL = /* glsl */ `
uniform float uTime;
uniform vec4 uWind;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform sampler2D uSkyTex;
uniform vec4 uFogA;
uniform vec4 uFogB;
uniform sampler2D uShadeTex;
uniform vec4 uShadeXf;
uniform sampler2D uNoiseTex;
uniform vec4 uCloudSh;
uniform float uWet;
uniform float uNight;
uniform vec4 uHeadP;
uniform vec4 uHeadD;
`;

const FOG_GLSL = /* glsl */ `
float fogAmount( vec3 ro, vec3 rd, float t ) {
  float b = uFogA.y;
  float k = clamp( rd.y * b * t, -30.0, 30.0 );
  float f = abs( k ) > 1e-3 ? ( 1.0 - exp( -k ) ) / k : 1.0 - 0.5 * k;
  float od = uFogA.x * exp( -clamp( ( ro.y - uFogA.z ) * b, -3.0, 30.0 ) ) * t * f;
  return ( 1.0 - exp( -od ) ) * uFogA.w;
}
vec3 fogColorDir( vec3 rd ) {
  vec3 d = normalize( vec3( rd.x, max( rd.y, 0.0 ) * 0.6 + 0.035, rd.z ) );
  vec3 c = texture2D( uSkyTex, skyUV( d ) ).rgb * uFogB.rgb;
  float mu = max( dot( rd, uSunDir ), 0.0 );
  float m2 = mu * mu; float m8 = m2 * m2 * m2 * m2;
  return c + uSunCol * uFogB.w * ( 0.012 * m2 + 0.05 * m8 * m8 );
}
vec3 applyFog( vec3 col, vec3 ray, vec3 ro ) {
  float t = length( ray ); vec3 rd = ray / max( t, 1e-4 );
  return mix( col, fogColorDir( rd ), fogAmount( ro, rd, t ) );
}
`;

// 着色器里常用的小函数
const GLSL = {
  hash: /* glsl */ `
  float h11( float p ) { p = fract( p * 0.1031 ); p *= p + 33.33; p *= p + p; return fract( p ); }
  float h21( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
  vec2 h22( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.xx + p3.yz ) * p3.zy ); }
  float h31( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
  `,
  noise2: /* glsl */ `
  float vn2( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y ); }
  float fbm2( vec2 p ) { float s = 0.0, a = 0.5; for ( int i = 0; i < 4; i ++ ) { s += a * vn2( p ); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
  `,
};
THREE.ShaderChunk.common += DECL_GLSL + GLSL.hash + GLSL.noise2 + SKY_UV_GLSL + FOG_GLSL;

THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  varying vec3 vFogRay;
  // 地形自遮挡（远影）+ 树冠 + 云影
  float staticSunVis( vec3 wp, float dist ) {
    vec3 s = texture2D( uShadeTex, wp.xz * uShadeXf.x + uShadeXf.y ).rgb;
    float v = s.r;
    #ifndef NO_CANOPY
      v *= 1.0 - 0.72 * s.g * smoothstep( uShadeXf.z * 0.7, uShadeXf.z, dist );
    #endif
    if ( uCloudSh.x > 0.0 ) {
      float n = texture2D( uNoiseTex, wp.xz * 0.00042 + uCloudSh.zw ).r * 0.7 + texture2D( uNoiseTex, wp.xz * 0.0013 + uCloudSh.zw * 2.3 ).g * 0.3;
      v *= 1.0 - uCloudSh.x * smoothstep( uCloudSh.y - 0.09, uCloudSh.y + 0.09, n );
    }
    return v;
  }
#endif
`;
THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  gl_FragColor.rgb = applyFog( gl_FragColor.rgb, vFogRay, cameraPosition );
#endif
`;

// ---- 级联阴影 ----
const PCF_GLSL = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0 && defined( SHADOWMAP_TYPE_PCF )
  // 5x5 PCF（The Witness 的 9 次采样优化），边缘平滑且没有噪点
  float pcf5( sampler2DShadow sm, vec2 size, vec3 c ) {
    vec2 uv = c.xy * size;
    vec2 base = floor( uv + 0.5 );
    float s = uv.x + 0.5 - base.x, t = uv.y + 0.5 - base.y;
    base = ( base - 0.5 ) / size;
    vec3 uw = vec3( 4.0 - 3.0 * s, 7.0, 1.0 + 3.0 * s );
    vec3 u = vec3( ( 3.0 - 2.0 * s ) / uw.x - 2.0, ( 3.0 + s ) / uw.y, s / uw.z + 2.0 ) / size.x;
    vec3 vw = vec3( 4.0 - 3.0 * t, 7.0, 1.0 + 3.0 * t );
    vec3 v = vec3( ( 3.0 - 2.0 * t ) / vw.x - 2.0, ( 3.0 + t ) / vw.y, t / vw.z + 2.0 ) / size.y;
    float r = 0.0;
    r += uw.x * vw.x * texture( sm, vec3( base + vec2( u.x, v.x ), c.z ) );
    r += uw.y * vw.x * texture( sm, vec3( base + vec2( u.y, v.x ), c.z ) );
    r += uw.z * vw.x * texture( sm, vec3( base + vec2( u.z, v.x ), c.z ) );
    r += uw.x * vw.y * texture( sm, vec3( base + vec2( u.x, v.y ), c.z ) );
    r += uw.y * vw.y * texture( sm, vec3( base + vec2( u.y, v.y ), c.z ) );
    r += uw.z * vw.y * texture( sm, vec3( base + vec2( u.z, v.y ), c.z ) );
    r += uw.x * vw.z * texture( sm, vec3( base + vec2( u.x, v.z ), c.z ) );
    r += uw.y * vw.z * texture( sm, vec3( base + vec2( u.y, v.z ), c.z ) );
    r += uw.z * vw.z * texture( sm, vec3( base + vec2( u.z, v.z ), c.z ) );
    return r / 144.0;
  }
  float sunShadow() {
    vec3 c0 = vDirectionalShadowCoord[ 0 ].xyz;
    vec2 d0 = abs( c0.xy - 0.5 );
    float w0 = 1.0 - smoothstep( 0.42, 0.485, max( d0.x, d0.y ) );
    float s1 = 1.0;
    #if NUM_DIR_LIGHT_SHADOWS > 1
      if ( w0 < 1.0 ) {
        vec3 c1 = vDirectionalShadowCoord[ 1 ].xyz;
        vec2 d1 = abs( c1.xy - 0.5 );
        float w1 = 1.0 - smoothstep( 0.42, 0.495, max( d1.x, d1.y ) );
        if ( w1 > 0.0 && c1.z < 1.0 ) s1 = mix( 1.0, pcf5( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, vec3( c1.xy, c1.z + directionalLightShadows[ 1 ].shadowBias ) ), w1 );
      }
    #endif
    float s0 = s1;
    if ( w0 > 0.0 && c0.z < 1.0 ) s0 = pcf5( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, vec3( c0.xy, c0.z + directionalLightShadows[ 0 ].shadowBias ) );
    return mix( s1, s0, w0 );
  }
#endif
`;
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment + PCF_GLSL;

{
  const src = THREE.ShaderChunk.lights_fragment_begin;
  const a = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  const b = src.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  if (a < 0 || b < 0) throw new Error('three.js 着色器结构变化，需要更新 shared.js');
  THREE.ShaderChunk.lights_fragment_begin =
    src.slice(0, a) +
    /* glsl */ `
float gSunVis = 1.0;
vec3 gSolarDirect = vec3(0.);
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  DirectionalLight directionalLight = directionalLights[ 0 ];
  getDirectionalLightInfo( directionalLight, directLight );
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0 && defined( SHADOWMAP_TYPE_PCF )
    if ( receiveShadow ) gSunVis = sunShadow();
  #endif
  #ifdef USE_FOG
    gSunVis *= staticSunVis( cameraPosition + vFogRay, length( vFogRay ) );
  #endif
  directLight.color *= gSunVis;
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  // 保留方向光在材质上的贡献，水体消光和折射不作用在后续车灯上。
  gSolarDirect = reflectedLight.directDiffuse + reflectedLight.directSpecular;
  #ifdef USE_FOG
    if ( uNight > 0.01 ) { // 夜间：路灯光池（烘焙在远影贴图 A 通道）+ 玩家车灯
      vec3 sunSave = directLight.color, dirSave = directLight.direction, nwp = cameraPosition + vFogRay;
      float lp = texture2D( uShadeTex, nwp.xz * uShadeXf.x + uShadeXf.y ).a;
      if ( lp > 0.004 ) { directLight.color = vec3( 1.0, 0.62, 0.28 ) * lp * lp * 1.5 * uNight; directLight.direction = normalize( ( viewMatrix * vec4( 0.12, 1.0, 0.08, 0.0 ) ).xyz ); RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); }
      if ( uHeadP.w > 0.0 ) { vec3 hl = uHeadP.xyz - nwp; float hd = length( hl ); hl /= max( hd, 1e-3 ); float cone = smoothstep( uHeadD.w, uHeadD.w + 0.09, dot( -hl, uHeadD.xyz ) ); cone *= cone; if ( cone > 0.0 && hd > 0.15 ) { directLight.color = vec3( 1.0, 0.94, 0.84 ) * uHeadP.w * cone / ( 1.0 + 0.045 * hd * hd ); directLight.direction = normalize( ( viewMatrix * vec4( hl, 0.0 ) ).xyz ); RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); } }
      directLight.color = sunSave; directLight.direction = dirSave;
    }
  #endif
#endif

` +
    src.slice(b);
}

// 所有内置材质默认都带上共享 uniform
THREE.Material.prototype.onBeforeCompile = function (shader) {
  Object.assign(shader.uniforms, G);
};

/**
 * 给内置材质打补丁。
 * opts: { uniforms, defines, vHead, vBegin(修改 transformed), vNormal(修改 objectNormal), vEnd,
 *         fHead, fColor(修改 diffuseColor), fRough, fNormal, fEmissive, fEnd, key }
 */
export function patch(mat, o) {
  if (o.defines) mat.defines = Object.assign(mat.defines || {}, o.defines);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, G, o.uniforms || {});
    let v = sh.vertexShader,
      f = sh.fragmentShader;
    if (o.vHead) v = v.replace('#include <common>', '#include <common>\n' + o.vHead);
    if (o.vNormal) v = v.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + o.vNormal);
    if (o.vBegin) v = v.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + o.vBegin);
    if (o.vSkin) v = v.replace('#include <skinning_vertex>', '#include <skinning_vertex>\n' + o.vSkin);
    if (o.vEnd) v = v.replace(/#include <fog_vertex>/, '#include <fog_vertex>\n' + o.vEnd);
    if (o.fHead) f = f.replace('#include <common>', '#include <common>\n' + o.fHead);
    if (o.fColor) f = f.replace('#include <color_fragment>', '#include <color_fragment>\n' + o.fColor);
    if (o.fRough) f = f.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + o.fRough);
    if (o.fNormal) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + o.fNormal);
    if (o.fEmissive) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + o.fEmissive);
    if (o.fMaterial) f = f.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n' + o.fMaterial);
    if (o.fLight) f = f.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + o.fLight);
    if (o.fEnd) f = f.replace('#include <opaque_fragment>', o.fEnd + '\n#include <opaque_fragment>');
    if (o.raw) [v, f] = o.raw(v, f);
    sh.vertexShader = v;
    sh.fragmentShader = f;
    mat.userData.shader = sh;
  };
  const key =
    o.key || JSON.stringify(o, (k, val) => (k === 'uniforms' ? undefined : typeof val === 'function' ? val.toString() : val));
  mat.customProgramCacheKey = () => key;
  return mat;
}
