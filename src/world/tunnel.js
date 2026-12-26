// 沿真实路面断面铺设透明拱廊。入口上方能看到天空，潜入海中后逐渐显出水色和波纹。
import * as THREE from 'three';
import { RNG, TAU } from '../core/math.js';
import { G, patch } from '../gfx/shared.js';

const shellOrder = 501; // 水面之后

export function buildTunnel(road) {
  const t = road.tr,
    { first, last, radius, wall, arch: rise } = t.tube;
  const V = (x, y) => new THREE.Vector3(x, y, 0);
  const profile = [V(radius, -0.55)];
  for (let j = 0; j <= 20; j++) {
    const a = (Math.PI * j) / 20;
    profile.push(V(radius * Math.cos(a), wall + rise * Math.sin(a)));
  }
  profile.push(V(-radius, -0.55));

  const pos = [],
    uv = [],
    indices = [],
    ribs = [],
    portals = [],
    n = profile.length;
  for (let i = first; i <= last; i++) {
    const p = t.pos(i * t.ds);
    const frame = [p.x, p.y, p.z, Math.atan2(-p.tx, -p.tz), 1];
    if (i === first || i === last) portals.push(frame);
    else if ((i - first) % 5 === 0 && last - i > 1) ribs.push(frame);
    profile.forEach(({ x, y }, j) => {
      const a = pos.length / 3;
      pos.push(p.x - x * p.tz, p.y + y, p.z + x * p.tx);
      uv.push((i - first) * t.ds, y);
      if (i < last && j + 1 < n) indices.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  const glass = new THREE.ShaderMaterial({
    uniforms: G,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    vertexShader: `
      varying vec3 vP, vN;
      varying vec2 vUv;
      void main() {
        vP = position;
        vN = normal;
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `#include <common>
      varying vec3 vP, vN;
      varying vec2 vUv;
      void main() {
        vec3 ray = vP - cameraPosition;
        float rim = pow(1. - clamp(abs(dot(normalize(ray), normalize(vN))), 0., 1.), 3.);
        float h = vUv.y, s = vUv.x;
        vec2 p = vP.xz * 0.065 + vec2(vP.y * 0.064, uTime * 0.025);
        vec2 noise = texture2D(uNoiseTex, p).rg;
        float line = abs(noise.x - texture2D(uNoiseTex, p.yx * 1.35 + uTime * 0.018).g);
        float shaft = s * 0.032 + h * 0.011 + noise.y * 0.013;
        float beams = smoothstep(0.33, 0.82, texture2D(uNoiseTex, vec2(shaft, uTime * 0.009)).r);
        beams *= texture2D(uNoiseTex, vec2(shaft * 3.8 - uTime * 0.012, 0.4)).b + 0.35;
        float water = 1. - smoothstep(-0.6, 0.1, vP.y + (noise.y - 0.5) * 0.36);
        float sun = (1. - uNight * 0.86) * (0.5 + 0.5 * max(0., uSunDir.y));
        vec3 c = mix(vec3(0.004,0.13,0.31), vec3(0.04,1.28,1.62), smoothstep(-9.,0.,vP.y));
        c += vec3(0.23,0.92,0.97) * (0.67 * beams + 0.25 * (1. - smoothstep(0.,0.09,line)));
        c *= sun;
        c = mix(vec3(0.28,0.54,0.64) * sun, c, water);
        float alpha = mix(0.10 + rim * 0.2, 0.995, water);
        // 连续腰灯、琥珀色方向灯和细窗缝
        float strip = min(abs(h - 1.24), abs(h - 4.36));
        float bar = 1. - smoothstep(0.04, 0.052 + fwidth(h), strip);
        float seam = 1. - smoothstep(0.006,0.012 + fwidth(s) * 0.16, abs(fract(s / 5.0) - 0.5));
        float guide = step(0.78, fract((s + abs(h - 1.24)) / 5.)) * step(h,2.);
        vec3 light = mix(vec3(0.16,1.32,1.6), vec3(2.2,0.78,0.1), guide);
        c = mix(c, vec3(0.05,0.14,0.17), seam * 0.62);
        c += light * (bar + 0.23 * exp(-strip * 9.));
        gl_FragColor = vec4(applyFog(c, ray, cameraPosition), max(bar,alpha));
      }`,
  });
  const shell = road._add(new THREE.Mesh(g, glass), false, false);
  shell.name = 'tunnel-glass';
  shell.renderOrder = shellOrder;
  const arch = new THREE.CatmullRomCurve3(profile);
  const frame = (size, list, color, glow) => {
    const mat = new THREE.MeshStandardMaterial({ color, emissive: glow, metalness: 0.58, roughness: 0.31 });
    road._inst(new THREE.TubeGeometry(arch, 44, size, 8), mat, list);
  };
  frame(0.115, ribs, 0x88a8b5, 0x0b2733);
  frame(0.35, portals, 0xffaf45, 0x823511);
  school(road);
}

// 共享一份鱼体网格，沿道路外侧分群游动。尾鳍摆幅从头到尾逐渐增大。
function school(road) {
  const t = road.tr,
    { first, last } = t.tube,
    r = new RNG(t.def.seed + 51);
  const P = [],
    C = [],
    I = [];
  const vertex = (x, y, z, color) => {
    P.push(x, y, z);
    C.push(...color);
  };
  const rings = [
    [-0.36, 0.026],
    [-0.23, 0.08],
    [0, 0.155],
    [0.18, 0.128],
    [0.32, 0.047],
    [0.37, 0],
  ];
  const gold = [0.91, 0.44, 0.055];
  rings.forEach(([x, radius], i) => {
    for (let j = 0; j < 8; j++) {
      const a = (j * TAU) / 8,
        k = i * 8 + j,
        next = i * 8 + ((j + 1) % 8);
      vertex(
        x,
        radius * Math.sin(a),
        radius * Math.cos(a) * 0.54,
        j === 0 || j === 4 ? gold : j < 4 ? [0.035, 0.16, 0.23] : [0.63, 0.88, 0.92],
      );
      if (i) I.push(k - 8, k, next, next, next - 8, k - 8);
    }
  });
  for (const dir of [-1, 1]) {
    const k = P.length / 3;
    vertex(-0.31, 0, 0, gold);
    vertex(-0.52, dir * 0.15, 0, gold);
    vertex(-0.45, 0, 0, [0.85, 0.29, 0.02]);
    I.push(k, k + 1, k + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  const mat = patch(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.4,
      transparent: true,
      forceSinglePass: true,
    }),
    {
      key: 'reef-fish',
      vBegin:
        'transformed.z += sin(8.0*uTime + 4.0*position.x + float(gl_InstanceID)) * 0.14 * smoothstep(0.1,0.85,0.35-position.x);',
      fEnd: `outgoingLight *= vec3(0.64,0.89,0.96);
           diffuseColor.a = 0.87 * (1. - smoothstep(9.,44.,length(vViewPosition)));`,
    },
  );
  const fish = [];
  for (let i = first + 1; i < last; i += 9) {
    if (t.y[i] > -5.5) continue;
    const side = r.sign(),
      dir = r.sign();
    for (let j = 0; j < 6; j++)
      fish.push({
        s: i * t.ds + r.range(-3, 3),
        lat: side * (t.hw + r.range(1.6, 4.5)),
        phase: r.range(0, TAU),
        scale: r.range(0.65, 1.45),
        h: r.range(2, 3.95),
        dir,
      });
  }
  const mesh = road._add(new THREE.InstancedMesh(g, mat, fish.length), false, false);
  mesh.renderOrder = shellOrder + 1;
  mesh.frustumCulled = false;
  const m = new THREE.Matrix4(),
    p = {},
    scale = new THREE.Vector3();
  road.updateFish = (time, cam) => {
    mesh.count = 0;
    for (const f of fish) {
      const a = time * 0.23 + f.phase * 0.12;
      t.pos(f.s + 5 * Math.sin(a) * f.dir, f.lat + Math.cos(a) * 0.74, p);
      if (Math.hypot(cam.x - p.px, cam.z - p.pz) > 90) continue;
      const yaw = Math.atan2(-p.tx, -p.tz) + Math.atan2(f.dir * 5 * Math.cos(a), -0.74 * Math.sin(a));
      m.makeRotationY(yaw).scale(scale.setScalar(f.scale));
      m.setPosition(p.px, p.y + f.h + 0.24 * Math.sin(time + f.phase), p.pz);
      mesh.setMatrixAt(mesh.count++, m);
    }
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = mesh.visible;
  };
}
