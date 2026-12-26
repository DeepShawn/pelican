// 隧道外的礁群固定在真实海床上。植株、鱼体按种类共用网格，只提交镜头附近的实例。
import * as THREE from 'three';
import { RNG, TAU } from '../core/math.js';
import { G } from '../gfx/shared.js';
import { seaLight } from './underwater.js';

class Shape {
  pos = [];
  colors = [];
  indices = [];
  vertex(x, y, z, c, shade = 1) {
    this.pos.push(x, y, z);
    this.colors.push(c.r * shade, c.g * shade, c.b * shade);
    return this.pos.length / 3 - 1;
  }
  quad(a, b, c, d) {
    this.indices.push(a, b, c, a, c, d);
  }
  mesh() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

// 石灰岩边缘和顶部受侵蚀，扁平的台阶上留有藻斑。
function rock() {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position,
    colors = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const a = Math.sin(7 * x + z) * Math.sin(y * 6 + 2 * z) + 0.51 * Math.sin(z * 13 + y);
    const k = 0.96 + 0.14 * a + 0.06 * Math.sin(23 * y);
    p.setXYZ(i, x * k, Math.min(0.89, y + 0.1 * a), z * k);
    const tint = 0.32 + 0.25 * y + 0.095 * a;
    colors.push(tint * 0.68, tint * 0.82, tint * 0.64);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

// 海带叶片沿着各自的茎扭转，根部不动，叶尖随水流摆动。
function kelp(r) {
  const g = new Shape();
  for (let j = 0; j < 13; j++) {
    const c = new THREE.Color(r.pick([0x5b8950, 0x7e9d53, 0xa2ab51, 0x487d50]));
    const a = r.range(0, TAU),
      height = r.range(0.48, 1.0),
      width = r.range(0.035, 0.094),
      phase = r.range(0, TAU);
    for (let i = 0; i <= 10; i++) {
      const f = i / 10,
        y = f * height,
        b = a + 1.23 * Math.sin(f * 9 + phase);
      const w = width * (0.1 + Math.sin(Math.PI * f)) * (1 + 0.25 * Math.sin(f * 16 + phase));
      const reach = 0.08 + f * (1.16 - height) * 0.67;
      const x = reach * Math.cos(a) + 0.053 * Math.sin(13 * f + phase),
        z = reach * Math.sin(a) + 0.03 * Math.sin(f * 18 + a);
      for (const d of [-1, 1]) {
        const k = g.vertex(x + w * d * Math.cos(b), y, z + w * d * Math.sin(b), c, (0.15 + f) * (d > 0 ? 1.15 : 0.78));
        if (i && d > 0) g.quad(k - 3, k - 2, k, k - 1);
      }
    }
  }
  return g.mesh();
}

// 扇状珊瑚。沿分枝逐级收细，在末端给生长点留出浅色。
function fan(r) {
  const g = new Shape(),
    c = new THREE.Color(0xff7742);
  function branch(x, y, z, a, len, n) {
    const X = x + len * Math.sin(a),
      Y = y + len * Math.cos(a),
      Z = z + len * r.range(-0.42, 0.42);
    const w = len * 0.105;
    for (let j = 0; j <= 3; j++) {
      const b = (j * TAU) / 3;
      const dx = Math.cos(b) * w * Math.cos(a),
        dy = -Math.cos(b) * w * Math.sin(a),
        dz = w * Math.sin(b);
      g.vertex(x + dx, y + dy, z + dz, c, 0.42 + y);
      const k = g.vertex(X + dx * 0.61, Y + dy * 0.61, Z + dz * 0.61, c, n ? 0.48 + Y : 1.75);
      if (j) g.quad(k - 3, k - 2, k, k - 1);
    }
    if (!n) return;
    for (const side of [-1, 1]) branch(X, Y, Z, a * 0.83 + side * r.range(0.29, 0.88), len * r.range(0.57, 0.83), n - 1);
  }
  for (const a of [-1, 0, 1]) branch(0, 0, 0, a, 0.36, 4);
  return g.mesh();
}

const motions = {
  kelp: `p.xz += vec2(0.18,0.11) * position.y * (sin(1.37*uTime + p.z + p.y*1.5) + 0.32 * sin(uTime*2.3+p.y*6.));`,
  manta: `
    float a = abs(position.z);
    local.y += 0.103*a*a*sin(uTime*1.74 - a*0.85 + position.x*0.56);
    local.z *= 1.-0.06*sin(uTime*3.48 - a*1.7);
    local.z += 0.13*smoothstep(1.,3.,-position.x)*sin(2.*uTime+position.x*2.);
  `,
  shoal: `local.z += sin(7.2*uTime + position.x*5.8 + instanceColor.b*39.) * 0.18 * smoothstep(0.04,0.96,0.36-position.x);`,
};

function batch(road, name, geo, capacity) {
  const fish = name === 'shoal';
  const mat = new THREE.ShaderMaterial({
    uniforms: G,
    vertexColors: true,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `#include <common>
      varying vec3 vP,vN,vC;
      void main() {
        vec3 local=position;
        ${name === 'kelp' ? '' : motions[name] || ''}
        vec3 p = (instanceMatrix * vec4(local,1.)).xyz;
        ${name === 'kelp' ? motions.kelp : ''}
        vP=p;
        mat3 basis=mat3(instanceMatrix);
        vec3 scale2=vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
        vN=basis * (normal / scale2);
        vC=color * instanceColor;
        gl_Position=projectionMatrix * viewMatrix * vec4(p,1.);
      }`,
    fragmentShader: /* glsl */ `#include <common>
      ${seaLight}
      varying vec3 vP,vN,vC;
      void main() {
        vec3 N=normalize(vN);
        vec3 V=normalize(cameraPosition-vP);
        N*=dot(N,V)<0.?-1.:1.;
        vec3 L=normalize(uSunDir+vec3(0.,0.75,0.));
        float nl=clamp(dot(N,L),0.,1.);
        float h=clamp(1.+vP.y*0.094,0.,1.);
        vec3 base=vC * vec3(0.72,0.94,0.97);
        ${
          name === 'limestone'
            ? `
          vec2 uv=vP.xz + vec2(0.35,1.2)*vP.y;
          float blotch=texture2D(uNoiseTex,uv*0.24).b;
          base *= (0.17+0.74*blotch) * (0.39+texture2D(uNoiseTex,uv*1.65).r);
        `
            : ''
        }
        ${
          fish
            ? `
          base+=vec3(0.74,0.97,1.) * pow(max(0.,dot(N,normalize(V+L))),18.);
        `
            : ''
        }
        vec3 light=vec3(0.28,0.50,0.65) * (0.36+0.3*h+0.18*N.y);
        light += (0.18+0.82*nl)*(0.38+0.6*h+1.65*caustic(vP));
        base *= ${fish ? 'vec3(2.68,2.84,2.99)' : name === 'sea-fans' ? 'vec3(3.45,2.2,1.8)' : 'vec3(1.65,1.86,1.48)'};
        vec3 c = seaFog(base * light * daylight(),vP);
        ${
          fish
            ? `float overhead = smoothstep(0.18,0.44,-V.y) * smoothstep(-2.5,-1.5,vP.y);
        c *= 1. - 0.53*overhead*(1.-smoothstep(17.,42.,length(cameraPosition-vP)));`
            : ''
        }
        ${name === 'manta' ? `c *= mix(vec3(0.46,0.49,0.55),vec3(1.),smoothstep(20.,48.,length(cameraPosition-vP)));` : ''}
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const mesh = road._add(new THREE.InstancedMesh(geo, mat, capacity), false, false);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  return mesh;
}

function garden(road) {
  const t = road.tr,
    { first, last, radius } = t.tube,
    r = new RNG(t.def.seed + 517);
  const rocks = [],
    plants = [],
    coral = [];
  const add = (list, p, y, w, h, d, color = 0xffffff) => {
    const matrix = new THREE.Matrix4().makeRotationY(r.range(0, TAU));
    matrix.scale(new THREE.Vector3(w, h, d));
    matrix.setPosition(p.px, y, p.pz);
    list.push({ matrix, color: new THREE.Color(color) });
  };
  for (const side of [-1, 1]) {
    for (let s = first * t.ds + 5; s < last * t.ds; s += r.range(4.2, 8.3)) {
      if (t.pos(s).y > -1.65) continue;
      const offset = r.range(4.3, 9.8);
      const shelf = r.range(2.3, 7.3);
      for (let j = 0; j < 5; j++) {
        const d = Math.max(3.1, offset + r.range(-3.2, 3.2));
        const p = t.pos(s + r.range(-3, 3), side * (radius + d));
        const bed = road.terr.heightAt(p.px, p.pz);
        if (bed > -1.5) continue;
        const width = Math.min(r.range(0.95, 3.55), d * 0.61);
        const height = Math.min(-bed - 0.91, shelf * r.range(0.34, 1.25), width * 2.25);
        add(rocks, p, bed - 0.22, width, height, width * r.range(0.64, 1.14));
        const base = bed - 0.25 + height * 0.72;
        if (r.chance(0.59)) {
          const size = Math.min(r.range(0.82, 2.4), (-base - 0.36) / 1.28, d * 0.79);
          add(coral, p, base, size, size * r.range(0.62, 1), size, r.pick([0xfffbeb, 0xff9cab, 0xffd8b0, 0xff94dc]));
        } else {
          const h = Math.min(-base - 0.4, r.range(1.75, 5.4));
          add(plants, p, base, 1.7, h, 1.7);
        }
      }
      const p = t.pos(s, side * (radius + r.range(1.95, 4.35)));
      const bed = road.terr.heightAt(p.px, p.pz);
      if (bed < -2) add(plants, p, bed - 0.22, 1.9, Math.min(-bed - 0.35, r.range(3.6, 7.8)), 1.9);
    }
  }
  const sets = [
    ['limestone', rock(), rocks],
    ['kelp', kelp(r), plants],
    ['sea-fans', fan(r), coral],
  ].map(([name, geo, list]) => ({ mesh: batch(road, name, geo, list.length), list }));
  const bound = new THREE.Sphere();
  return (cam, frustum) => {
    for (const { mesh, list } of sets) {
      mesh.count = 0;
      for (const { matrix, color } of list) {
        const e = matrix.elements;
        bound.center.set(e[12], e[13], e[14]);
        if (bound.center.distanceToSquared(cam) > 50 * 50) continue;
        bound.radius = matrix.getMaxScaleOnAxis() * 1.35;
        if (!frustum.intersectsSphere(bound)) continue;
        mesh.setColorAt(mesh.count, color);
        mesh.setMatrixAt(mesh.count++, matrix);
      }
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceColor.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
    }
  };
}

// 银色腹部、深色背和金色侧线，鳍和分叉尾随躯干一起摆动。
function fishBody() {
  const g = new Shape();
  const back = new THREE.Color(0x13526b),
    silver = new THREE.Color(0xc7e6eb),
    gold = new THREE.Color(0xffba35),
    black = new THREE.Color(0x061928);
  const profile = [
    [-0.4, 0.026],
    [-0.24, 0.072],
    [0, 0.152],
    [0.2, 0.126],
    [0.32, 0.064],
    [0.38, 0.012],
  ];
  profile.forEach(([x, h], i) => {
    for (let j = 0; j < 10; j++) {
      const a = (j * TAU) / 10;
      const c = j === 0 || j === 5 ? gold : j < 5 ? back : silver;
      const k = g.vertex(x, h * Math.sin(a), h * 0.52 * Math.cos(a), c);
      const next = 10 * i + ((j + 1) % 10);
      if (i) g.quad(k - 10, k, next, next - 10);
    }
  });
  for (const d of [-1, 1]) {
    const k = g.vertex(-0.33, 0, 0, gold);
    g.vertex(-0.58, d * 0.153, 0, gold);
    g.vertex(-0.48, 0, 0, gold);
    g.indices.push(k, k + 1, k + 2);
    const eye = g.vertex(0.248, 0.031, d * 0.056, black);
    for (let j = 0; j < 7; j++) {
      const a = (j * TAU) / 6;
      const m = g.vertex(0.248 + 0.024 * Math.cos(a), 0.031 + 0.024 * Math.sin(a), d * 0.055, black);
      if (j) g.indices.push(eye, m - 1, m);
    }
    const fin = g.vertex(0.17, 0, d * 0.071, back);
    g.vertex(-0.056, -0.082, d * 0.19, gold);
    g.vertex(0.09, -0.056, d * 0.062, back);
    g.indices.push(fin, fin + 1, fin + 2);
  }
  const k = g.vertex(0.08, 0.112, 0, back);
  g.vertex(-0.106, 0.22, 0, back);
  g.vertex(-0.18, 0.082, 0, back);
  g.indices.push(k, k + 1, k + 2);
  return g.mesh();
}

// 蝠鲼两翼从头部后方向外展开，前缘厚、后缘薄。背面与腹面分色，末端连接鞭状尾。
function mantaBody() {
  const g = new Shape();
  const back = new THREE.Color(0x163145),
    belly = new THREE.Color(0xe4ece6);
  const sections = [
    // 半展长、前缘、后缘、厚度
    [0, 0.98, -1.07, 0.24],
    [0.16, 1.02, -0.96, 0.22],
    [0.36, 0.98, -0.76, 0.175],
    [0.53, 0.84, -0.53, 0.124],
    [0.73, 0.78, -0.44, 0.094],
    [1.06, 0.62, -0.39, 0.062],
    [1.58, 0.35, -0.37, 0.048],
    [2.03, 0.04, -0.37, 0.031],
    [2.44, -0.28, -0.34, 0.006],
  ];
  for (const wing of [-1, 1]) {
    for (const face of [-1, 1]) {
      sections.forEach(([z, nose, tail, height], j) => {
        for (let k = 0; k <= 12; k++) {
          const f = k / 12,
            x = nose * (1 - f) + tail * f;
          const c = face > 0 || z > 1.7 || k > 10 || k < 1 ? back : belly;
          const v = g.vertex(x, Math.sin(Math.PI * f) * height * face, z * wing, c);
          if (j && k) g.quad(v - 14, v - 13, v, v - 1);
        }
      });
    }
    const a = g.vertex(0.73, 0, 0.44 * wing, back);
    g.vertex(1.36, 0.06, 0.48 * wing, back);
    g.vertex(1.35, -0.1, 0.29 * wing, belly);
    g.vertex(0.6, -0.11, 0.25 * wing, belly);
    g.quad(a, a + 1, a + 2, a + 3);
    for (let i = 0; i < 5; i++) {
      const x = 0.65 - 0.12 * i;
      const v = g.vertex(x, -0.24, 0.11 * wing, back);
      g.vertex(x - 0.022, -0.24, 0.11 * wing, back);
      g.vertex(x - 0.08, -0.165, 0.36 * wing, back);
      g.vertex(x - 0.06, -0.164, 0.36 * wing, back);
      g.quad(v, v + 1, v + 2, v + 3);
    }
  }
  for (let i = 0; i <= 10; i++) {
    const f = i / 10;
    for (const side of [-1, 1]) {
      const v = g.vertex(-0.79 - 2.26 * f, 0.018, side * (0.058 - 0.05 * f), back);
      if (i && side > 0) g.quad(v - 3, v - 2, v, v - 1);
    }
  }
  return g.mesh();
}

function schools(road) {
  const t = road.tr,
    { first, last, radius } = t.tube,
    r = new RNG(t.def.seed + 51),
    fish = [];
  for (let i = first; i <= last; i += 5) {
    if (t.y[i] > -4.8) continue;
    const side = r.sign(),
      phi = r.range(0, TAU),
      speed = r.range(0.115, 0.21) * r.sign();
    const overhead = t.y[i] < -8.92 && r.chance(0.15);
    const h = overhead ? -1.04 : Math.min(-2.3, t.y[i] + r.range(2.32, 4.76));
    const hue = r.pick([0xfff2bb, 0xc4f3ff, 0xffaa65, 0xd1dfff]);
    const total = overhead ? 22 : r.int(9, 16);
    for (let j = 0; j < total; j++)
      fish.push({
        s: i * t.ds + r.range(-3.1, 3.1),
        phi: phi + r.range(-0.36, 0.36),
        speed,
        overhead,
        d: overhead ? r.range(-4, 4) : side * (radius + r.range(2.36, 3.92)),
        y: h + (overhead ? r.range(-0.32, 0.32) : r.range(-1.1, 1.1)),
        size: r.range(0.75, 1.4),
        color: new THREE.Color(hue).multiplyScalar(r.range(0.78, 1.35)),
      });
  }
  // 中央水域安排横穿拱顶的鱼群，窄视角下也能看到鱼身剪影。
  for (let i = first + 8; i < last - 8; i += 17) {
    if (t.y[i] > -8.93) continue;
    const phi = r.range(0, TAU),
      speed = r.sign() * 0.185;
    for (let j = 0; j < 16; j++)
      fish.push({
        s: i * t.ds + r.range(-3.5, 3.5),
        phi: phi + r.range(-0.27, 0.27),
        speed,
        overhead: true,
        d: r.range(-2, 2),
        y: r.range(-1.42, -0.83),
        size: r.range(0.88, 1.47),
        color: new THREE.Color(0xc2e3ed).multiplyScalar(r.range(0.46, 0.87)),
      });
  }
  // 仅在最深处布置蝠鲼，翼尖上下摆动时也要留在波面与拱顶之间。
  const rays = [];
  const mid = (first + last) * 0.5 * t.ds;
  for (let s = mid; s < last * t.ds && t.pos(s + 11).y < -8.93; s += 95) {
    for (const dist of s === mid ? [mid] : [s, 2 * mid - s]) {
      if (t.pos(dist - 11).y > -8.93) continue;
      rays.push({
        s: dist,
        speed: 0.16,
        phi: rays.length * 1.4,
        overhead: true,
        d: 0,
        y: -1.1,
        size: 1,
        color: new THREE.Color(0xffffff),
      });
    }
  }
  const schools = [
    [batch(road, 'shoal', fishBody(), fish.length), fish],
    [batch(road, 'manta', mantaBody(), rays.length), rays],
  ];
  const m = new THREE.Matrix4(),
    scale = new THREE.Vector3(),
    p = {},
    bound = new THREE.Sphere();
  return (time, cam, frustum) => {
    for (const [mesh, list] of schools) {
      mesh.count = 0;
      for (const f of list) {
        const a = time * f.speed + f.phi,
          lateral = f.overhead ? 5.3 : 1.48;
        const ds = 7 * Math.cos(a) * f.speed,
          dw = -lateral * Math.sin(a) * f.speed;
        t.pos(f.s + 7 * Math.sin(a), f.d + lateral * Math.cos(a), p);
        bound.center.set(p.px, f.y, p.pz);
        if (bound.center.distanceToSquared(cam) > 54 * 54) continue;
        bound.radius = mesh.name === 'manta' ? 3.2 : 1.4;
        if (!frustum.intersectsSphere(bound)) continue;
        const yaw = Math.atan2(-p.tz * ds - p.tx * dw, p.tx * ds - p.tz * dw);
        m.makeRotationY(yaw).scale(scale.setScalar(f.size));
        const y = mesh.name === 'manta' ? f.y : f.y + 0.18 * Math.sin(time + f.phi);
        m.setPosition(p.px, f.overhead ? Math.max(y, p.y + t.tube.wall + t.tube.arch + 0.5) : y, p.pz);
        mesh.setColorAt(mesh.count, f.color);
        mesh.setMatrixAt(mesh.count++, m);
      }
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceColor.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
    }
  };
}

// 海床裂隙附近的气泡和随流漂移的悬浮物。位置在玻璃外，前方礁石和钢梁会自然遮挡。
function plankton(road) {
  const t = road.tr,
    { first, last, radius } = t.tube;
  const r = new RNG(t.def.seed + 131),
    positions = [],
    phases = [];
  for (let i = first; i <= last; i++) {
    if (t.y[i] > -2) continue;
    const bubbles = r.chance(0.08),
      side = r.sign();
    for (let j = 0; j < (bubbles ? 24 : 14); j++) {
      const p = t.pos(
        i * t.ds + r.range(-1, 1) * (bubbles ? 0.18 : 1),
        side * (radius + (bubbles ? r.range(1.6, 2.1) : r.range(1, 12))),
      );
      const floor = road.terr.heightAt(p.px, p.pz);
      if (floor > -1) continue;
      positions.push(p.px, Math.max(-12, floor), p.pz);
      phases.push(
        r.next(),
        bubbles ? r.range(0.28, 0.45) : r.range(0.03, 0.12),
        bubbles ? r.range(0.046, 0.095) : r.range(0.013, 0.04),
      );
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: G,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `#include <common>
      attribute vec3 phase;
      varying float vAlpha,vBubble;
      void main(){
        vec3 p=position;
        float h=fract(phase.x + uTime * phase.y / (-p.y));
        p.y*=1.-h;
        p.xz+=vec2(sin(p.y*1.7+uTime),cos(uTime*0.43+p.y))*0.22;
        vec4 mv=viewMatrix*vec4(p,1.);
        float d=length(mv.xyz);
        gl_Position=projectionMatrix*mv;
        vBubble=step(0.2,phase.y);
        float size=phase.z*320.*projectionMatrix[1][1]/max(1.,d);
        gl_PointSize=clamp(size,1.,9.);
        vAlpha=min(1.,size*0.43)*(1.-smoothstep(13.,32.,d))*smoothstep(0.,0.08,min(h,1.-h));
      }`,
    fragmentShader: /* glsl */ `#include <common>
      varying float vAlpha,vBubble;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float d=length(p);
        float rim=(0.25+0.75*smoothstep(0.46,0.72,d))*(1.-0.57*p.y);
        float a=mix(0.54,rim,vBubble)*(1.-smoothstep(0.8,1.,d));
        gl_FragColor=vec4(vec3(0.50,1.09,1.19)*(1.-0.92*uNight),a*vAlpha);
      }`,
  });
  const points = road._add(new THREE.Points(g, mat), false, false);
  points.renderOrder = 499;
  points.name = 'tunnel-plankton';
  return points;
}

export function buildReef(road) {
  const particles = plankton(road);
  const vegetation = garden(road),
    fish = schools(road);
  const frustum = new THREE.Frustum(),
    view = new THREE.Matrix4();
  // 在远离海底段时跳过场景更新，只在离开时清空一次可见列表。
  const bounds = new THREE.Box3();
  const t = road.tr,
    point = new THREE.Vector3();
  for (let i = t.tube.first; i <= t.tube.last; i++) bounds.expandByPoint(point.set(t.x[i], t.y[i], t.z[i]));
  bounds.expandByScalar(72); // 覆盖最远一排礁石，及其 50 米可见范围
  let active = false;
  particles.visible = false;
  road.updateReef = (time, cam) => {
    particles.visible = bounds.containsPoint(cam.position);
    if (!active && !particles.visible) return;
    active = particles.visible;
    frustum.setFromProjectionMatrix(view.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    vegetation(cam.position, frustum);
    fish(time, cam.position, frustum);
  };
  return bounds;
}
