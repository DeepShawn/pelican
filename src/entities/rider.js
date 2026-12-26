// 骑手：把物理状态（Sim 或联机插值状态）翻译成人车姿态，包括摔车、落水、护盾、道具挂载。
import * as THREE from 'three';
import { clamp, lerp, damp, sat, smooth, wrapAngle, TAU } from '../core/math.js';
import { G } from '../gfx/shared.js';
import { Bike, GEO } from './bike.js';
import { TUNE } from '../game/physics.js';
import { Pelican } from './pelican.js';
import { lightRider } from '../world/tunnel.js';

const _e = new THREE.Euler(0, 0, 0, 'YXZ'),
  _v = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  UP = new THREE.Vector3(0, 1, 0);
export const HAT_COL = [
  [0.72, 0.045, 0.035],
  [0.02, 0.12, 0.42],
  [0.86, 0.5, 0.03],
  [0.05, 0.36, 0.24],
  [0.8, 0.78, 0.74],
  [0.02, 0.02, 0.025],
  [0.8, 0.28, 0.4],
  [0.2, 0.08, 0.45],
];

let shGeo = null;
function shieldGeo() {
  if (shGeo) return shGeo;
  const g = new THREE.IcosahedronGeometry(1, 5),
    p = g.attributes.position;
  const cone = new THREE.ConeGeometry(0.028, 0.15, 6, 1, true);
  const P = [...p.array],
    S = new Array(p.count).fill(0);
  const n = 90,
    q = new THREE.Quaternion(),
    v = new THREE.Vector3(),
    c = new THREE.Vector3(),
    cp = cone.toNonIndexed().attributes.position;
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n,
      r = Math.sqrt(1 - y * y),
      a = i * 2.399963;
    v.set(Math.cos(a) * r, y, Math.sin(a) * r);
    q.setFromUnitVectors(UP, v);
    for (let k = 0; k < cp.count; k++) {
      c.fromBufferAttribute(cp, k);
      const s = c.y > 0 ? 1 : 0;
      c.y += 0.075;
      c.applyQuaternion(q).add(v);
      P.push(c.x, c.y, c.z);
      S.push(1 + s);
    }
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  o.setAttribute('aS', new THREE.Float32BufferAttribute(S, 1));
  return (shGeo = o);
}

export class Rider {
  constructor(app, sim, cfg = {}) {
    this.app = app;
    this.sim = sim;
    this.cfg = { species: 0, bike: 'road', paint: 0, hat: 1, hatColor: 0, scarf: 0, name: '', ...cfg };
    const c = this.cfg;
    const root = (this.root = new THREE.Group());
    this.bike = new Bike(c.bike, c.paint);
    this.bird = new Pelican(app.pel, c.species, app.q, {
      hat: c.hat,
      color: HAT_COL[c.hatColor] || HAT_COL[0],
      scarf: c.scarf ? HAT_COL[(c.scarf - 1) % HAT_COL.length] : null,
    });
    this.bikeG = this.bike.group;
    this.birdG = this.bird.group;
    root.add(this.bikeG, this.birdG);
    this.bikeG.rotation.order = this.birdG.rotation.order = 'YXZ';
    Object.assign(this, {
      t: Math.random() * 50,
      frontContact: {},
      rearContact: {},
      look: 0,
      lookY: 0,
      gy: 0,
      win: 0,
      frame: Math.floor(Math.random() * 4),
      bumpA: 0,
      sway: 0,
      headAt: null,
      pos: new THREE.Vector3(),
      yaw: 0,
      vis: 1,
      shieldK: 0,
      jawT: 0,
      fishT: 0,
    });
    this.st = {};
    app.world?.group.add(root);
  }
  attach(world) {
    world.group.add(this.root);
    if (world.track.tunnel) this.updateLight = lightRider(this.root, world.track);
    return this;
  }
  gulp() {
    this.jawT = 0.35;
    this.fishT = 1.2;
  }

  update(dt, alpha = 1, cam = null) {
    const s = this.sim,
      bike = this.bike,
      bird = this.bird,
      W = s.world;
    this.t += dt;
    const t = this.t;
    let x = lerp(s.ox, s.x, alpha),
      y = lerp(s.oy, s.y, alpha),
      z = lerp(s.oz, s.z, alpha),
      yaw = s.oyaw + wrapAngle(s.yaw - s.oyaw) * alpha;
    if (Math.hypot(x - s.x, z - s.z) > 3) {
      x = s.x;
      y = s.y;
      z = s.z;
      yaw = s.yaw;
    }
    const d = cam ? cam.position.distanceTo(this.pos) : 0;
    this.dist = d;
    // 用两个车轮接触点确定车架姿态。独立平滑车身高度会让上坡的轮胎滞后并陷进路面。
    let pit = s.pitch;
    if (!s.air && !s.afloat && s.crash <= 0 && d < 55) {
      const fx = -Math.sin(yaw),
        fz = -Math.cos(yaw);
      const front = -GEO.front.z * Math.cos(pit),
        rear = GEO.rear.z * Math.cos(pit);
      const a = this.frontContact,
        b = this.rearContact;
      a.fi = b.fi = s.gi.fi;
      a.water = b.water = false;
      W.ground(x + fx * front, z + fz * front, y + 0.35, a);
      W.ground(x - fx * rear, z - fz * rear, y + 0.35, b);
      if (!a.water && !b.water && Math.abs(a.gy - b.gy) < 1.3 && Math.abs(a.gy - y) < 0.8) {
        pit = Math.atan2(a.gy - b.gy, front + rear);
        // 为弯道处的三角网格插值误差保留约一厘米。
        y = Math.max(y, lerp(b.gy, a.gy, rear / (front + rear))) + 0.012;
      }
    }
    const sp = s.v;
    // 路面颠簸
    const wh = s.stats?.dist ?? t * sp;
    const bn = s.bump * (Math.sin(wh * 5.1) * 0.6 + Math.sin(wh * 11.7 + 1.3) * 0.4) + 0.0016 * Math.sin(wh * 3.3) * sat(sp / 10);
    this.bumpA = bn;
    this.pos.set(x, y + Math.max(0, bn), z);
    this.yaw = yaw;
    this.root.position.copy(this.pos);
    this.updateLight?.(s.gi, this.pos.y);
    const stand = !bike.motor && s.sprinting && !s.air ? 1 : 0;
    this.sway = damp(this.sway, stand ? Math.sin(s.crank) * 0.085 : 0, 12, dt);
    const spin = s.spinVis || 0;
    // 头部朝向：看向弯心；偶尔看向指定目标
    const k = s.yr ? -s.yr / Math.max(sp, 3) : 0;
    let lk = clamp(k * 5.5, -0.6, 0.6) * -1,
      lp = 0;
    if (this.headAt) {
      _v.copy(this.headAt).sub(this.pos);
      const a = wrapAngle(Math.atan2(-_v.x, -_v.z) - yaw);
      lk = clamp(a, -1.5, 1.5);
      lp = clamp(Math.atan2(_v.y - 1.45, Math.hypot(_v.x, _v.z)) * 0.7, -0.5, 0.5);
    }
    this.look = damp(this.look, lk, 6, dt);
    this.lookY = damp(this.lookY, lp, 6, dt);
    this.win = damp(this.win, s.win ? 1 : 0, 3, dt);
    this.jawT = Math.max(0, this.jawT - dt);
    this.fishT = Math.max(0, this.fishT - dt);
    const cr = s.crash > 0;
    bike.set({ steer: s.steerVis + (cr ? 0.5 * s.crashDir : 0), wheel: s.wheel, crank: s.crank });
    if (bike.plumes) {
      bike.plumes.visible = s.sprinting && !cr && !s.air;
      bike.plumes.scale.z = 0.37 + 0.052 * Math.sin(t * 47) + 0.047 * Math.cos(t * 77);
    }
    bike.uni.uLit.value = damp(bike.uni.uLit.value, G.uNight.value, 4, dt);
    bike.uni.uBrk.value = damp(bike.uni.uBrk.value, s.braking, 14, dt);
    const lean = s.lean + this.sway * 0.9;
    const st = this.st;
    Object.assign(st, {
      crank: bike.motor ? 0 : s.crank,
      lean: s.lean,
      pitch: pit,
      speed: sp,
      accel: s.accel || 0,
      latA: s.latA || 0,
      effort: s.effort || 0,
      tuck: bike.motor && s.sprinting ? 0.74 : s.tuck,
      stand,
      open: Math.max(s.open || 0, s.flapT > 0 ? 1 : 0),
      flap: s.flapT > 0 ? TAU / TUNE.flapPeriod : s.open > 0.3 && s.air ? 2.2 : 0,
      look: this.look,
      lookP: this.lookY,
      brake: s.braking,
      win: this.win,
      bump: bn * 60,
      pouch: Math.max(s.item ? 0.75 : 0, this.fishT > 0 ? 0.45 * sat(this.fishT) : 0),
      jaw: this.jawT > 0 ? 1 : 0,
      ink: s.ink > 0 ? 0.8 : 0,
      legs: 0,
      hurt: 0,
    });
    if (!cr) {
      _e.set(pit, yaw + spin, -lean);
      this.bikeG.rotation.copy(_e);
      this.birdG.rotation.copy(_e);
      this.bikeG.position.set(0, 0, 0);
      this.birdG.position.set(0, 0, 0);
      this.crT = 0;
    } else this._crash(dt, s, yaw, pit, lean, W);
    const blink = s.ghostT > 0 && Math.sin(t * 26) < -0.25;
    this.root.visible = !blink && !s.hidden;
    // 远处的骑手降低骨骼更新频率
    this.frame++;
    const skip = d > 130 ? 4 : d > 55 ? 2 : 1;
    if (this.frame % skip === 0) bird.update(dt * skip, bike, st);
    this._shield(dt, s);
  }
  _crash(dt, s, yaw, pit, lean, W) {
    const T = (s.crashT0 || 1.9) - s.crash,
      water = s.crashKind === 'water',
      dir = s.crashDir || 1,
      v0 = clamp(s.crashV || 6, 3, 14);
    const st = this.st;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    // 车：向一侧倒下并打滑；落水则下沉
    const fall = smooth(0, 0.42, T);
    _e.set(pit * (1 - fall), yaw + dir * fall * 0.9, -lean * (1 - fall) - dir * fall * 1.42);
    this.bikeG.rotation.copy(_e);
    this.bikeG.position.set(0, water ? -T * 0.75 : 0.05 * fall, 0);
    // 鸟：腾空翻滚 → 坐地 / 浮水
    const hop = water ? 1.0 : 1.35,
      tl = 0.92,
      u = sat(T / tl);
    const dist = v0 * 0.2 * (1 - Math.exp(-2.2 * T)) * (water ? 0.6 : 1),
      h = 4 * hop * u * (1 - u);
    const bx = fx * dist,
      bz = fz * dist;
    const gy = water ? -0.02 : W.terrain ? Math.max(W.terrain.heightAt(this.pos.x + bx, this.pos.z + bz), s.y - 0.4) : s.y;
    const rest = water ? -0.66 + 0.03 * Math.sin(this.t * 3) : -0.52,
      y0 = (gy - this.pos.y) * smooth(0, tl, T) + rest * smooth(0.1, tl, T) + h;
    const roll = v0 > 7 && !water ? -TAU * smooth(0.02, tl * 0.96, T) : -0.5 * Math.sin(u * Math.PI);
    this.birdG.rotation.set(0, yaw + dir * 0.5 * smooth(0, 1, T), 0);
    _q.setFromAxisAngle(_v.set(1, 0, 0), roll);
    this.birdG.quaternion.multiply(_q);
    const cy = 0.95;
    _v.set(0, cy, 0).applyQuaternion(this.birdG.quaternion);
    this.birdG.position.set(bx - _v.x, y0 + cy - _v.y, bz - _v.z);
    st.legs = 1;
    st.open = T < tl ? 1 : water ? 0.35 : lerp(1, 0.25, smooth(tl, tl + 0.4, T));
    st.flap = T < tl ? 17 : 3;
    st.hurt = T > 0.1 && T < 1.5 ? 1 : 0;
    st.jaw = T < tl ? 0.9 : 0.2;
    st.look = T > tl ? Math.sin((T - tl) * 13) * 0.7 * smooth(1.9, 1.2, T) : 0;
    st.effort = 0;
    st.crank = 0.6;
    st.lean = 0;
    st.pitch = 0;
    this.crT = T;
  }
  _shield(dt, s) {
    this.shieldK = damp(this.shieldK, s.shield > 0 ? 1 : 0, 9, dt);
    if (this.shieldK > 0.02 && !this.sh) {
      this.shU = { uK: { value: 0 }, ...G };
      this.sh = new THREE.Mesh(
        shieldGeo(),
        new THREE.ShaderMaterial({
          uniforms: this.shU,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          vertexShader:
            'attribute float aS; uniform float uK; varying vec3 vN, vW; varying float vS; void main() { vec3 n = normalize( position ); float w = 1.0 + 0.02 * sin( uTime * 6.0 + n.x * 9.0 + n.y * 7.0 ); vec3 p = position * w * ( 0.2 + 0.8 * uK ); vec4 m = modelMatrix * vec4( p, 1.0 ); vN = mat3( modelMatrix ) * n; vW = m.xyz; vS = aS; gl_Position = projectionMatrix * viewMatrix * m; }'.replace(
              'attribute',
              '#include <common>\nattribute',
            ),
          fragmentShader:
            '#include <common>\nuniform float uK; varying vec3 vN, vW; varying float vS; void main() { vec3 v = normalize( cameraPosition - vW ), n = normalize( vN ); float f = pow( 1.0 - abs( dot( n, v ) ), 2.2 ); vec3 c = mix( vec3( 1.0, 0.72, 0.25 ), vec3( 1.0, 0.95, 0.80 ), f ) * ( uSunCol * 0.10 + 0.5 ) * 2.4; float a = vS > 0.5 ? 0.75 : f * 0.62 + 0.05; gl_FragColor = vec4( c, a * uK ); }',
        }),
      );
      this.sh.scale.set(0.78, 1.0, 0.98);
      this.sh.renderOrder = 960;
      this.root.add(this.sh);
    }
    if (this.sh) {
      this.sh.visible = this.shieldK > 0.02;
      this.shU.uK.value = this.shieldK;
      this.sh.position.set(0, 0.86, 0);
      this.sh.rotation.set(0, this.yaw, 0);
    }
  }
  /** 世界坐标：喙尖、头部 */
  tip(o) {
    this.bird.billTip(o);
    return o.applyQuaternion(this.birdG.quaternion).add(this.birdG.position).add(this.root.position);
  }
  head(o) {
    this.bird.headPos(o);
    return o.applyQuaternion(this.birdG.quaternion).add(this.birdG.position).add(this.root.position);
  }
  dispose() {
    this.root.removeFromParent();
    this.bike.dispose();
    this.bird.dispose();
    this.sh?.material.dispose();
  }
}
