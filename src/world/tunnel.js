// 玻璃管、承重拱和防撞台共用赛道的横断面。拱顶轮廓与海面开口、飞行净空一致。
import * as THREE from 'three';
import { G, patch } from '../gfx/shared.js';
import { tunnelLight } from './underwater.js';
import { buildReef } from './reef.js';
import { createCaustics } from './caustics.js';

function profile({ radius, wall, arch }, offset = 0) {
  const r = radius + offset;
  const points = [
    [r, -0.46],
    [r, wall - 0.2],
  ];
  for (let j = 0; j <= 28; j++) {
    const a = (Math.PI * j) / 28;
    points.push([r * Math.cos(a), wall + (arch + offset) * Math.sin(a)]);
  }
  return [...points, [-r, wall - 0.2], [-r, -0.46]];
}

// 对齐相邻断面上的点，既用于纵向铺设面板，也用于挤出有厚度的门框。
function strip(rows, cols, point) {
  const pos = [],
    uv = [],
    indices = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const [x, y, z, s, h] = point(i, j);
      pos.push(x, y, z);
      uv.push(s, h);
      const a = i * cols + j;
      if (i + 1 < rows && j + 1 < cols) indices.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function along(t, points, side = 0) {
  const { first, last, spanScale } = t.tube;
  return strip(last - first + 1, points.length, (i, j) => {
    const k = i + first,
      [x, h] = points[j];
    const w = side ? side * (t.hw + x) : x;
    const bank = side ? -t.hw * (side * Math.tan(t.bank[k]) + 0.012) : 0;
    return [t.x[k] - t.tz[k] * w, t.y[k] + bank + h, t.z[k] + t.tx[k] * w, i * t.ds * spanScale, h];
  });
}

function glass(road) {
  const t = road.tr;
  const mat = new THREE.ShaderMaterial({
    uniforms: G,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    vertexShader: /* glsl */ `
      varying vec3 vP, vN;
      varying vec2 vUv;
      void main() {
        vP = position;
        vN = normal;
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `#include <common>
      ${tunnelLight}
      varying vec3 vP, vN;
      varying vec2 vUv;
      void main() {
        vec3 ray = vP - cameraPosition;
        vec3 D = normalize(ray), N = normalize(vN);
        float rim = pow(1. - clamp(abs(dot(D,N)),0.,1.), 4.);
        float s = vUv.x, h = vUv.y;
        vec2 p = vP.xz;
        float wave = 0.09 * sin(dot(p,vec2(0.7,-0.3)) - uTime * 2.) +
                     0.18 * (texture2D(uNoiseTex,p * 0.14 + uTime * 0.023).g - 0.5);
        float y = vP.y - wave;
        float wet = 1. - smoothstep(-0.13,0.08,y);
        float sun = daylight();
        // 迎光一侧的水柱沿折射光线投射，在不同深度分两层取样。
        vec2 q = seaUV(vP + D * 1.6);
        vec2 t = vec2(uTime*0.014,0.);
        float rays = texture2D(uNoiseTex,q * 0.057 + t).g;
        rays += texture2D(uNoiseTex,seaUV(vP + D * 5.) * 0.038 - t).r * 0.65;
        float shaft = smoothstep(0.74,1.26,rays) * (1. - 0.65 * uWet);
        vec3 tint = mix(vec3(0.003,0.088,0.17),vec3(0.018,0.61,0.76),smoothstep(-9.,0.,y));
        tint += vec3(0.19,0.83,0.85) * shaft;
        vec3 R = reflect(D,N);
        vec3 c = mix(vec3(0.24,0.43,0.52), tint, wet) * sun;
        c += 0.28 * (1. - wet) * texture2D(uSkyTex, skyUV(R)).rgb;
        float alpha = 0.065 + wet * (0.035 + 0.13 * shaft) + rim * 0.27;
        // 层压玻璃的压缝、湿边和内侧灯具的反射。
        float seam = abs(mod(s + 2.,4.)-2.);
        float aa = max(0.003, fwidth(s));
        float joint = (1. - smoothstep(0.012,0.022+aa,seam)) * min(1.,0.055/aa);
        float line = 1. - smoothstep(0.012,0.065 + fwidth(y),abs(y));
        // 斜视玻璃时可见对面灯槽的虚像。沿反射线和对侧壁求交，随视角滑动。
        float reach = 2. * ${t.tube.radius.toFixed(4)} / max(0.12,abs(dot(R,N)));
        float reflectedH = h + reach * R.y;
        float ledDist = abs(reflectedH-0.63);
        float fuzz = clamp(fwidth(reflectedH),0.03,0.32);
        float reflection = (1.-smoothstep(0.,0.10+fuzz,ledDist)) * 0.055 / fuzz;
        reflection *= (1.-smoothstep(4.,5.,h)) * (1.-smoothstep(18.,42.,reach));
        float glow = exp(-2.1*length(vec2(ribDistance(s),h-4.39)));
        c += sun * vec3(0.4,0.95,1.) * (line + 0.20 * exp(-abs(y)*5.));
        c += lampColour() * (reflection*0.82 + glow*2.6 + 0.24*exp(-abs(h-0.63)*3.));
        alpha += glow * 0.17;
        c = mix(c,vec3(0.008,0.053,0.08) * sun, joint * 0.91);
        alpha = clamp(alpha + 0.48*joint + 0.35*line,0.,0.78);
        gl_FragColor = vec4(applyFog(c,ray,cameraPosition),alpha);
      }`,
  });
  const mesh = road._add(new THREE.Mesh(along(t, profile(t.tube)), mat), false, false);
  mesh.name = 'tunnel-glass';
  mesh.renderOrder = 501; // 水面和鱼群完成深度测试后再叠加玻璃
}

// 承重拱由压条、橡胶密封垫和倒角钢梁组成。两端加宽为混凝土门洞。
function frames(road, merge) {
  const t = road.tr,
    { first, last, radius, wall, arch } = t.tube;
  const gates = [],
    ribs = [];
  const count = t.tube.spans;
  for (let i = 0; i <= count; i++) {
    const p = t.at(first + ((last - first) * i) / count);
    (i === 0 || i === count ? gates : ribs).push([p.x, p.y, p.z, Math.atan2(-p.tx, -p.tz), 1]);
  }
  const steel = [0.66, 0.32, 0],
    trim = [0.4, 0.46, 0],
    lamp = [0, 0.24, 9];
  const frameMat = patch(
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1, metalness: 1 }),
    {
      key: 'tunnel-frames',
      vHead: 'attribute vec3 aMat; varying vec3 vMatP,vFrame;',
      vBegin: 'vMatP = aMat; vFrame = position;',
      fHead: `varying vec3 vMatP,vFrame; ${tunnelLight}`,
      fRough: 'metalnessFactor = vMatP.x; roughnessFactor = vMatP.y;',
      fEnd: `
      vec3 p = cameraPosition + vFogRay;
      float grain = texture2D(uNoiseTex,(p.xz + p.y * 0.72)*1.3).b;
      float edge = ${radius.toFixed(4)} - abs(vFrame.x);
      float d = length(vec3(edge-0.24, vFrame.y-4.39, vFrame.z));
      float metal = vMatP.x;
      vec3 body = filteredSun(p,outgoingLight,gSolarDirect);
      float fresnel = pow(1. - clamp(dot(normal,geometryViewDir),0.,1.),3.);
      body += vec3(0.12,0.33,0.38) * metal * (0.27+0.81*fresnel) * daylight();
      body += lampColour() * (diffuseColor.rgb + 0.13*metal) * (3.0*exp(-1.34*d) + 0.71*exp(-abs(vFrame.y-0.67)*2.3));
      outgoingLight = body * (0.90+0.16*grain) + diffuseColor.rgb*vMatP.z*mix(1.,0.22,uNight);
    `,
    },
  );
  for (const portal of [false, true]) {
    const parts = [];
    function band(inner, outer, d, c, m, bevel = 0.02) {
      const a = inner,
        b = outer,
        l = d / 2,
        f = bevel;
      const sections = [
        [a, -l + f],
        [a + f, -l],
        [b - f, -l],
        [b, -l + f],
        [b, l - f],
        [b - f, l],
        [a + f, l],
        [a, l - f],
        [a, -l + f],
      ];
      const paths = sections.map(([offset]) => profile(t.tube, offset));
      const g = strip(paths.length, paths[0].length, (i, j) => [...paths[i][j], sections[i][1], 0, 0]);
      parts.push({ g, c, m });
    }
    function box(x, y, z, w, h, d, c, m, angle = 0) {
      parts.push({ g: new THREE.BoxGeometry(w, h, d).rotateZ(angle).translate(x, y, z), c, m });
    }
    if (portal) {
      band(-0.06, 1.04, 2.6, 0xc1c4bd, [0.05, 0.84, 0], 0.085);
      band(-0.09, 0.24, 2.74, 0x34444d, steel);
      band(0.32, 0.41, 2.69, 0x8d9799, trim);
      for (const side of [-1, 1]) {
        const x = side * (radius + 0.43);
        box(x, 1.17, 0, 1.39, 3.95, 3, 0x7d898b, trim);
        for (const dz of [-1, 1]) {
          box(x, 1.45, dz * 1.53, 0.65, 2.35, 0.09, 0x1a272d, trim);
          for (let i = 0; i < 5; i++)
            box(x, 0.61 + i * 0.41, dz * 1.59, 0.57, 0.16, 0.05, 0xffbd42, [0.1, 0.4, 0.34], -side * 0.42);
        }
      }
      // 双向可见的车道通行信号
      for (const x of [-t.hw * 0.48, t.hw * 0.48]) {
        const y = wall + arch * 0.76;
        box(x, y + 0.38, 0, 0.12, 0.62, 0.14, 0x20282c, trim);
        box(x, y, 0, 0.96, 0.68, 0.64, 0x111c22, trim);
        box(x, y + 0.06, 0, 0.085, 0.32, 0.67, 0x35ffa1, lamp);
        for (const side of [-1, 1]) box(x + side * 0.108, y - 0.077, 0, 0.33, 0.085, 0.67, 0x35ffa1, lamp, side * 0.76);
      }
    } else {
      band(-0.035, 0.06, 0.46, 0x11232c, trim);
      band(-0.138, 0.18, 0.29, 0x718791, steel);
      band(-0.15, -0.124, 0.15, 0x293c47, trim, 0.006);
      for (const side of [-1, 1]) {
        const x = side * (radius - 0.112);
        box(x, 0.74, 0, 0.26, 1.4, 0.6, 0x40535e, steel);
        box(x, 1.17, 0, 0.275, 0.085, 0.615, 0xffad46, [0.1, 0.32, 0.94]);
        // 斜向下照射的磨砂灯罩嵌入钢槽，两端压边，避免侧视时只看到发光的薄片。
        const tilt = side * 0.31,
          y = wall - 0.11;
        box(x, y, 0, 0.22, 0.72, 0.48, 0x263d45, trim);
        box(x - side * 0.15, y, 0, 0.16, 0.62, 0.45, 0x58646b, steel, tilt);
        box(x - side * 0.24, y - 0.029, 0, 0.075, 0.49, 0.36, 0xffe6be, lamp, tilt);
        for (const end of [-1, 1]) box(x - side * 0.22, y - 0.024, end * 0.19, 0.08, 0.53, 0.035, 0x334348, trim, tilt);
      }
    }
    const obj = road._inst(merge(parts), frameMat, portal ? gates : ribs);
    obj.name = portal ? 'tunnel-portals' : 'tunnel-ribs';
  }
}

// 混凝土防撞台随路拱起伏，预留排水槽与嵌入式照明。
function sill(road) {
  const t = road.tr;
  const section = [
    [-0.017, -0.04],
    [-0.017, 0.29],
    [0.1, 0.43],
    [0.1, 0.68],
    [0.055, 0.7],
    [0.055, 0.8],
    [0.095, 0.84],
    [0.49, 0.84],
    [0.57, 0.72],
    [0.57, -0.54],
  ];
  const mat = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), {
    key: 'tunnel-sill',
    vHead: 'varying vec2 vPanel;',
    vBegin: 'vPanel=uv;',
    fHead: `varying vec2 vPanel; ${tunnelLight}`,
    fColor: `
      float h=vPanel.y, s=vPanel.x;
      vec3 p = cameraPosition+vFogRay;
      float grain=texture2D(uNoiseTex,vPanel*0.31).b + 0.4*texture2D(uNoiseTex,vPanel*1.4).r;
      float gap=abs(mod(s+2.,4.)-2.);
      float joint = (1. - smoothstep(0.01,0.025+fwidth(s),gap)) * min(1.,0.08/max(0.001,fwidth(s)));
      vec3 base = h > 0.67 || h < 0.31 ? vec3(0.065,0.097,0.113) : vec3(0.32,0.35,0.35);
      float slot = step(h,0.22) * step(0.08,h) * step(0.9,fract(s*0.5));
      diffuseColor.rgb = base * (0.62+0.56*grain) * (1.-joint*0.74) * (1.-slot*0.84);
    `,
    fEnd: `
      outgoingLight = filteredSun(p,outgoingLight,gSolarDirect);
      outgoingLight += tunnelLamps(diffuseColor.rgb,s,0.,h)*0.62;
      outgoingLight *= 0.68 + 0.32*smoothstep(-0.08,0.42,h);
      float led = abs(h-0.631);
      float mask = smoothstep(0.11,0.16,gap);
      float pixel = max(fwidth(h),0.001);
      float core = (1. - smoothstep(0.014,0.028+pixel*0.62,led))*min(1.,0.052/pixel);
      outgoingLight += lampColour() * mask * (3.65*core + 0.66*exp(-led*14.));
    `,
  });
  for (const side of [-1, 1]) road._add(new THREE.Mesh(along(t, section, side), mat), true).name = 'tunnel-sill';
}

export function buildTunnel(road, merge) {
  frames(road, merge);
  sill(road);
  glass(road);
  const bounds = buildReef(road);
  createCaustics(road, bounds);
}

// 每位骑手按自己的路段和高度受光。旁观、联机和拍照时不依赖当前相机的位置。
export function lightRider(root, track) {
  const tube = track.tube;
  const origin = new THREE.Vector4(),
    direction = new THREE.Vector4();
  const scale = tube.spanScale;
  const materials = new Set();
  root.traverse((obj) => {
    if (obj.material?.isMeshStandardMaterial) materials.add(obj.material);
  });
  for (const mat of materials) {
    const compile = mat.onBeforeCompile,
      key = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => key + '-tube';
    mat.onBeforeCompile = (shader, renderer) => {
      compile.call(mat, shader, renderer);
      shader.uniforms.uTubeOrigin = { value: origin };
      shader.uniforms.uTubeAxis = { value: direction };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + tunnelLight + '\nuniform vec4 uTubeOrigin, uTubeAxis;')
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
          if (uTubeOrigin.w > 0.) {
            vec3 wp = cameraPosition+vFogRay;
            vec3 delta = wp-uTubeOrigin.xyz;
            float section = uTubeAxis.z + dot(delta.xz,uTubeAxis.xy);
            vec2 lateral = normalize(vec2(-uTubeAxis.y,uTubeAxis.x));
            float edge = uTubeAxis.w - abs(dot(delta.xz,lateral));
            vec3 sun = filteredSun(wp,outgoingLight,gSolarDirect);
            vec3 lamps = tunnelLamps(diffuseColor.rgb,section,edge,delta.y);
            outgoingLight = mix(outgoingLight,sun+lamps,uTubeOrigin.w);
          }
          #include <opaque_fragment>
        `,
        );
    };
  }
  return (g, y) => {
    if (!g.tunnel || Math.abs(g.lat) > tube.radius || y - g.y > tube.wall + tube.arch) {
      origin.w = 0;
      return;
    }
    const along = (g.fi - tube.first) * track.ds;
    origin.set(g.x, g.y, g.z, Math.min(1, Math.max(0, Math.min(along, tube.length - along) / 3)));
    direction.set(g.tx * scale, g.tz * scale, along * scale, track.hw);
  };
}
