// 全屏三角形渲染工具
import * as THREE from 'three';

const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const mesh = new THREE.Mesh(geo);
mesh.frustumCulled = false;

export const FSQ_VS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }
`;

export function fsMaterial(fragmentShader, uniforms = {}, extra = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: FSQ_VS,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    ...extra,
  });
}

// 把材质画到 target（null 为屏幕）；layer 用于数组纹理 / 3D 纹理
export function fsRender(renderer, mat, target, layer = 0) {
  const old = renderer.getRenderTarget();
  mesh.material = mat;
  renderer.setRenderTarget(target, layer);
  renderer.render(mesh, cam);
  renderer.setRenderTarget(old);
}
