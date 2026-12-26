import * as THREE from 'three';
import { DEFAULT_TEX, G } from '../gfx/shared.js';

// 周期波的波数为整数，让同一块海面可以无缝平铺。距离以米计。
export const causticSize = 18;
export const swell = /* glsl */ `
  vec2 waveSlope(vec2 p, vec2 k, float steepness, float phase) {
    float w = length(k);
    float angle = dot(p,k) - uTime * sqrt(9.81 * w * (6.2831853 / ${causticSize}.)) + phase;
    return (k / w) * (steepness * cos(angle));
  }
  vec2 swellSlope(vec2 xz) {
    vec2 p = xz * (6.2831853 / ${causticSize}.);
    return waveSlope(p,vec2( 2.,-3.),0.071,0.1) + waveSlope(p,vec2( 4., 2.),0.047,1.7)
         + waveSlope(p,vec2(-3.,-6.),0.044,2.8) + waveSlope(p,vec2( 5.,-7.),0.045,5.2)
         + waveSlope(p,vec2( 8., 3.),0.031,0.6) + waveSlope(p,vec2(-8.,-5.),0.030,1.1)
         + waveSlope(p,vec2( 3.,-12.),0.023,3.6) + waveSlope(p,vec2(11.,-8.),0.018,1.9);
  }
`;

// 将海面的网格沿折射方向投到水下。光束收拢时单位面积收到的光更多，
// 多个面片投到同一位置时累加。道路、钢梁和海底共用这一张小纹理。
export function createCaustics(road, bounds) {
  const low = road.app.q.key === 'low';
  const pixels = low ? 256 : 384;
  const target = new THREE.WebGLRenderTarget(pixels, pixels, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
  });
  target.texture.name = 'refracted-sun';
  target.addEventListener('dispose', () => {
    if (G.uCausticAtlas.value === target.texture) G.uCausticAtlas.value = DEFAULT_TEX.black;
  });
  // 留出两侧的折射偏移量，贴图边缘也能收到来自相邻周期的光线。
  const segments = low ? 120 : 168;
  const plane = new THREE.PlaneGeometry(1.5, 1.5, segments, segments);
  const mat = new THREE.ShaderMaterial({
    uniforms: G,
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    vertexShader: /* glsl */ `#include <common>
      ${swell}
      varying vec2 vSource;
      void main() {
        vSource = position.xy;
        vec2 slope = swellSlope(vSource * ${causticSize}.);
        vec3 N = normalize(vec3(-slope.x,1.,-slope.y));
        vec3 flatRay = refract(-uSunDir,vec3(0.,1.,0.),0.75);
        vec3 ray = refract(-uSunDir,N,0.75);
        vec2 shift = ray.xz / max(-ray.y,0.4) - flatRay.xz / -flatRay.y;
        gl_Position = vec4(2. * (vSource + shift * ${(road.tr.tube.depth / causticSize).toFixed(5)}),0.,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vSource;
      void main() {
        vec2 dx = dFdx(vSource) * ${pixels}.;
        vec2 dy = dFdy(vSource) * ${pixels}.;
        float density = abs(dx.x * dy.y - dx.y * dy.x);
        gl_FragColor = vec4(vec3(min(density * 0.16,1.)),1.);
      }`,
  });
  const mesh = new THREE.Mesh(plane, mat);
  mesh.frustumCulled = false;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const clear = new THREE.Color();
  const light = new THREE.Vector3();
  let last = -Infinity;
  road.disposables.push(plane, mat, target);
  road.updateCaustics = (renderer, cam) => {
    const now = G.uTime.value;
    if (G.uNight.value > 0.99 || G.uWet.value > 0.99 || cam.position.y > 5 || !bounds.containsPoint(cam.position)) return false;
    if (now === last && light.equals(G.uSunDir.value)) return false;
    const old = renderer.getRenderTarget(),
      alpha = renderer.getClearAlpha();
    renderer.getClearColor(clear);
    try {
      renderer.setRenderTarget(target);
      renderer.setClearColor(0, 0);
      renderer.render(mesh, camera);
      G.uCausticAtlas.value = target.texture;
      last = now;
      light.copy(G.uSunDir.value);
      return true;
    } finally {
      renderer.setClearColor(clear, alpha);
      renderer.setRenderTarget(old);
    }
  };
}
