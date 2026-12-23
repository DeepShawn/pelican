// 拾取物：小鱼（得分 + 回体力）与玻璃浮球（道具）。以及赛道上的投射物：水炮、海蜇。
import * as THREE from 'three';
import { patch, G } from '../gfx/shared.js';
import { TAU, clamp, lerp, smooth, RNG } from '../core/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export function fishGeo() {
  const P = [],
    C = [],
    I = [],
    n = 18,
    m = 10;
  const w = (u) => 0.034 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.85) + 0.004,
    h = (u) => 0.062 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.66)), 0.8) + 0.006;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    for (let j = 0; j < m; j++) {
      const a = (j / m) * TAU,
        y = Math.sin(a);
      P.push(Math.cos(a) * w(u), y * h(u), -0.19 + u * 0.34);
      const k = smooth(-0.1, 0.55, y);
      const st = y > 0.15 && Math.sin(u * 40) > 0.6 ? 0.6 : 1;
      C.push(lerp(0.8, 0.03, k) * st, lerp(0.84, 0.2, k) * st, lerp(0.86, 0.32, k) * st);
    }
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const a = i * m + j,
        b = i * m + ((j + 1) % m);
      I.push(a, b, a + m, b, b + m, a + m);
    }
  const fin = (pts, c) => {
    const b = P.length / 3;
    pts.forEach((p) => {
      P.push(...p);
      C.push(...c);
    });
    for (let i = 1; i < pts.length - 1; i++) I.push(b, b + i, b + i + 1);
  };
  const fc = [0.24, 0.4, 0.46];
  fin(
    [
      [0, 0, 0.135],
      [0, 0.075, 0.225],
      [0, 0.02, 0.19],
      [0, -0.02, 0.19],
      [0, -0.075, 0.225],
    ],
    fc,
  );
  fin(
    [
      [0, 0.055, -0.03],
      [0, 0.1, 0.03],
      [0, 0.05, 0.05],
    ],
    fc,
  );
  fin(
    [
      [0, -0.045, 0.02],
      [0, -0.075, 0.07],
      [0, -0.03, 0.08],
    ],
    fc,
  );
  for (const s of [-1, 1]) {
    const b = P.length / 3;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      P.push(s * 0.0285, 0.012 + Math.sin(a) * 0.0085, -0.135 + Math.cos(a) * 0.0085);
      C.push(0.01, 0.01, 0.01);
    }
    for (let k = 1; k < 7; k++) I.push(b, b + k, b + k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

export class Pickups {
  constructor(app, world, o = {}) {
    this.app = app;
    this.w = world;
    const t = world.track;
    this.group = new THREE.Group();
    world.group.add(this.group);
    const M = (this.M = new THREE.Matrix4());
    this.Z = new THREE.Matrix4().makeScale(0, 0, 0);
    this.fish = t.fish.map((f) => {
      const p = t.pos(t.wrapS(f.s), f.lat, {});
      return { ...f, s: t.wrapS(f.s), x: p.px, y: p.py + f.h, z: p.pz, yaw: Math.atan2(-p.tx, -p.tz), on: true, t: 0 };
    });
    this.boxes = o.items
      ? t.boxes.map((f) => {
          const p = t.pos(f.s, f.lat, {});
          return { ...f, x: p.px, y: p.py + 0.78, z: p.pz, on: true, t: 0 };
        })
      : [];
    const fm = (this.fm = patch(
      new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.22,
        metalness: 0.55,
        side: THREE.DoubleSide,
        iridescence: 0.6,
        iridescenceIOR: 1.35,
      }),
      {
        key: 'fish',
        vBegin:
          '#ifdef USE_INSTANCING\n{ float id = float( gl_InstanceID ); float w = sin( uTime * 9.0 + id * 1.7 - position.z * 14.0 ) * 0.022 * ( 0.3 + smoothstep( -0.1, 0.2, position.z ) * 1.6 ); transformed.x += w; transformed *= 1.55; float a = 0.35 * sin( uTime * 1.6 + id * 0.6 ); transformed.xz = mat2( cos( a ), -sin( a ), sin( a ), cos( a ) ) * transformed.xz; float r = 0.30 + 0.20 * sin( uTime * 2.1 + id * 0.6 ); transformed.yz = mat2( cos( r ), sin( r ), -sin( r ), cos( r ) ) * transformed.yz; transformed.y += 0.10 * sin( uTime * 2.6 + id * 0.55 ); }\n#endif',
        fEmissive: 'totalEmissiveRadiance += diffuseColor.rgb * ( uSunCol * 0.05 + 0.05 );',
      },
    ));
    this.fg = fishGeo();
    this.disp = [fm, this.fg];
    this.im = new THREE.InstancedMesh(this.fg, fm, Math.max(1, this.fish.length));
    this.im.count = this.fish.length;
    this.im.castShadow = true;
    this.im.frustumCulled = false;
    this.group.add(this.im);
    this.fish.forEach((f, i) => this._set(this.im, i, f));
    if (this.boxes.length) {
      const sg = new THREE.SphereGeometry(0.31, 28, 20),
        n = this.boxes.length;
      const ph = 'attribute float dummyA; varying vec3 vLp;'.replace('attribute float dummyA; ', '');
      const bob =
        '#ifdef USE_INSTANCING\n{ float id = float( gl_InstanceID ); vLp = position; float a = uTime * 0.8 + id; transformed.xz = mat2( cos( a ), -sin( a ), sin( a ), cos( a ) ) * transformed.xz; transformed.y += 0.07 * sin( uTime * 2.0 + id * 1.3 ); }\n#endif';
      const bn =
        '#ifdef USE_INSTANCING\n{ float a = uTime * 0.8 + float( gl_InstanceID ); objectNormal.xz = mat2( cos( a ), -sin( a ), sin( a ), cos( a ) ) * objectNormal.xz; }\n#endif';
      const gm = patch(
        new THREE.MeshPhysicalMaterial({
          color: 0x3fb7a4,
          roughness: 0.03,
          metalness: 0,
          transparent: true,
          opacity: 0.55,
          clearcoat: 1,
          clearcoatRoughness: 0.02,
          depthWrite: false,
        }),
        {
          key: 'glass',
          vHead: ph,
          vNormal: bn,
          vBegin: bob,
          fHead: 'varying vec3 vLp;',
          fEnd: '{ float fr = pow( 1.0 - clamp( dot( normal, geometryViewDir ), 0.0, 1.0 ), 2.0 ); outgoingLight += vec3( 0.10, 0.62, 0.52 ) * ( 0.25 + 1.6 * fr ) * ( uSunCol * 0.10 + 0.10 ); diffuseColor.a = clamp( 0.22 + fr * 0.75 + dot( reflectedLight.directSpecular, vec3( 0.3 ) ), 0.0, 1.0 ); }',
        },
      );
      this.gl = new THREE.InstancedMesh(sg, gm, n);
      this.gl.renderOrder = 930;
      const ng = new THREE.SphereGeometry(0.322, 28, 20);
      const nm = patch(new THREE.MeshStandardMaterial({ color: 0xb58a4e, roughness: 0.95, side: THREE.DoubleSide }), {
        key: 'net',
        vHead: ph,
        vNormal: bn,
        vBegin: bob,
        fHead: 'varying vec3 vLp;',
        fColor:
          'vec3 n0 = normalize( vLp ); float la = atan( n0.z, n0.x ) / 6.2831853 * 14.0, lo = acos( n0.y ) / 3.1415926 * 9.0; vec2 q = vec2( la + lo, la - lo ); vec2 e = abs( fract( q ) - 0.5 ); float d = min( 0.5 - e.x, 0.5 - e.y ); float knot = length( fract( q + 0.5 ) - 0.5 ); if ( d > 0.055 && knot > 0.13 ) discard; diffuseColor.rgb *= 0.8 + 0.4 * sin( ( q.x + q.y ) * 40.0 );',
      });
      this.nt = new THREE.InstancedMesh(ng, nm, n);
      this.nt.castShadow = true;
      this.fi = new THREE.InstancedMesh(this.fg, fm, n);
      for (const m of [this.gl, this.nt, this.fi]) {
        m.frustumCulled = false;
        this.group.add(m);
      }
      this.boxes.forEach((b, i) => this._box(i, b));
      this.disp.push(sg, gm, ng, nm);
    }
    this.shots = [];
    this.jel = [];
    this.shotGeo = new THREE.SphereGeometry(0.24, 18, 14);
    this.shotMat = patch(
      new THREE.MeshPhysicalMaterial({
        color: 0x9fd4e8,
        roughness: 0.02,
        metalness: 0,
        transparent: true,
        opacity: 0.72,
        clearcoat: 1,
      }),
      {
        key: 'shot',
        vBegin:
          'transformed *= 1.0 + 0.10 * sin( uTime * 30.0 + position.y * 22.0 ) + 0.06 * sin( uTime * 23.0 + position.x * 30.0 );',
      },
    );
    const jp = [];
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      jp.push(new THREE.Vector2(0.34 * Math.sin(u * 1.75), 0.17 * Math.cos(u * 1.75) + 0.05));
    }
    this.jelGeo = new THREE.LatheGeometry(jp, 26);
    this.jelMat = patch(
      new THREE.MeshPhysicalMaterial({
        color: 0xd79ad0,
        roughness: 0.06,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        clearcoat: 1,
      }),
      {
        key: 'jel',
        vBegin:
          'transformed.xz *= 1.0 + 0.05 * sin( uTime * 5.0 + modelMatrix[ 3 ].x ); transformed.y *= 1.0 - 0.10 * sin( uTime * 5.0 + modelMatrix[ 3 ].x );',
        fEmissive: 'totalEmissiveRadiance += diffuseColor.rgb * 0.10;',
      },
    );
    this.disp.push(this.shotGeo, this.shotMat, this.jelGeo, this.jelMat);
    this.sid = 1;
  }
  _set(m, i, f, s = 1) {
    this.M.makeRotationY(f.yaw || 0);
    if (s !== 1) this.M.scale(V(s, s, s));
    this.M.setPosition(f.x, f.y, f.z);
    m.setMatrixAt(i, this.M);
    m.instanceMatrix.needsUpdate = true;
  }
  _hide(m, i) {
    m.setMatrixAt(i, this.Z);
    m.instanceMatrix.needsUpdate = true;
  }
  _box(i, b, s = 1) {
    this._set(this.gl, i, b, s);
    this._set(this.nt, i, b, s);
    this._set(this.fi, i, b, 0.55 * s);
  }
  takeBox(id) {
    const b = this.boxes[id];
    if (!b || !b.on) return;
    b.on = false;
    b.t = 4;
    for (const m of [this.gl, this.nt, this.fi]) this._hide(m, id);
  }
  takeFish(i, regrow) {
    const f = this.fish[i];
    f.on = false;
    f.t = regrow;
    this._hide(this.im, i);
  }

  update(dt) {
    this.fish.forEach((f, i) => {
      if (!f.on && f.t > 0) {
        f.t -= dt;
        if (f.t <= 0) {
          f.on = true;
          this._set(this.im, i, f);
        }
      }
    });
    this.boxes.forEach((b, i) => {
      if (!b.on) {
        b.t -= dt;
        if (b.t <= 0) {
          b.on = true;
          b.g = 0;
        }
      }
      if (b.on && b.g !== undefined && b.g < 1) {
        b.g = Math.min(1, b.g + dt * 3);
        this._box(i, b, b.g);
      }
    });
  }
  /** 检查骑手 r（Sim）能吃到什么；cb.fish(i) / cb.box(i) */
  collect(s, cb) {
    if (s.crash > 0) return;
    const t = this.w.track,
      L = t.len;
    const y = s.y + 0.8;
    const near = (q) => {
      let d = Math.abs(q.s - s.s);
      if (t.closed) d = Math.min(d, L - d);
      return d < 3;
    };
    for (let i = 0; i < this.fish.length; i++) {
      const f = this.fish[i];
      if (f.on && near(f)) {
        const dx = f.x - s.x,
          dz = f.z - s.z;
        if (dx * dx + dz * dz < 1.05 && Math.abs(f.y - y) < 1.05) cb.fish(i, f);
      }
    }
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (b.on && near(b)) {
        const dx = b.x - s.x,
          dz = b.z - s.z;
        if (dx * dx + dz * dz < 1.0 && Math.abs(b.y - y) < 1.2) cb.box(i, b);
      }
    }
  }

  // ---------- 投射物：以赛道坐标推进，弯道里会跟着路走 ----------
  shoot(owner, s, lat, v, id = this.sid++) {
    const m = new THREE.Mesh(this.shotGeo, this.shotMat);
    m.castShadow = true;
    this.group.add(m);
    this.shots.push({ owner, s, lat, v: Math.max(v, 4) + 17, t: 2.4, m, id, o: {} });
  }
  drop(owner, s, lat, id = this.sid++) {
    const m = new THREE.Mesh(this.jelGeo, this.jelMat);
    const o = this.w.track.pos(this.w.track.wrapS(s), lat, {});
    m.position.set(o.px, o.py + 0.02, o.pz);
    m.renderOrder = 925;
    m.castShadow = true;
    this.group.add(m);
    this.jel.push({ owner, x: o.px, y: o.py, z: o.pz, m, id, t: 45, arm: 0.5 });
    if (this.jel.length > 24) this._rm(this.jel.shift());
  }
  _rm(e) {
    e.m.removeFromParent();
  }
  /** targets：可被命中的本地骑手；返回命中列表 */
  stepShots(dt, targets, fx) {
    const t = this.w.track,
      hits = [];
    for (const p of this.shots) {
      p.t -= dt;
      p.s += p.v * dt;
      if (t.closed) p.s = t.wrapS(p.s);
      else if (p.s > t.len) p.t = 0;
      const o = t.pos(p.s, p.lat, p.o);
      const x = o.px,
        z = o.pz,
        y = o.py + 0.75;
      p.m.position.set(x, y, z);
      if (fx && Math.random() < 0.5) fx.spray(x, y - 0.3, z, 0, 0, 0.3);
      for (const r of targets) {
        if (r === p.owner || r.crash > 0 || r.ghostT > 0) continue;
        const dx = r.x - x,
          dz = r.z - z;
        if (dx * dx + dz * dz < 1.35 && Math.abs(r.y + 0.75 - y) < 1.5) {
          hits.push({ kind: 'cannon', r, by: p.owner, id: p.id });
          p.t = 0;
          break;
        }
      }
      if (p.t <= 0) {
        this._rm(p);
        p.dead = true;
        fx?.splash(x, y - 0.4, z, 0.45);
      }
    }
    this.shots = this.shots.filter((p) => !p.dead);
    for (const j of this.jel) {
      j.t -= dt;
      j.arm -= dt;
      if (j.t <= 0) {
        this._rm(j);
        j.dead = true;
        continue;
      }
      for (const r of targets) {
        if ((r === j.owner && j.arm > 0) || r.crash > 0 || r.air || r.ghostT > 0) continue;
        const dx = r.x - j.x,
          dz = r.z - j.z;
        if (dx * dx + dz * dz < 0.3 && Math.abs(r.y - j.y) < 0.8) {
          hits.push({ kind: 'jelly', r, by: j.owner, id: j.id });
          this._rm(j);
          j.dead = true;
          break;
        }
      }
    }
    this.jel = this.jel.filter((j) => !j.dead);
    return hits;
  }
  removeById(id) {
    for (const L of [this.shots, this.jel])
      for (const e of L)
        if (e.id === id && !e.dead) {
          this._rm(e);
          e.dead = true;
        }
    this.shots = this.shots.filter((p) => !p.dead);
    this.jel = this.jel.filter((p) => !p.dead);
  }
  dispose() {
    this.disp.forEach((d) => d.dispose());
    [this.im, this.gl, this.nt, this.fi].forEach((m) => m?.dispose());
    this.group.removeFromParent();
  }
}
