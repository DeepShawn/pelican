// 联机：本地骑手状态打包，以及远端骑手的插值外推。字段与 Sim 保持一致，渲染与碰撞无需区分。
import { clamp, lerp, damp, wrapAngle } from '../core/math.js';
import { BIKES } from '../entities/bike.js';
import { validBike } from './motors.js';
import { ITEM_KEYS } from './items.js';

const F = {
  air: 1,
  crash: 2,
  sprint: 4,
  shield: 8,
  ink: 16,
  boost: 32,
  hold: 64,
  water: 128,
  ghost: 256,
  win: 512,
  blown: 1024,
  flap: 2048,
};
const r = Math.round;
export function pack(s, t) {
  let f = 0;
  if (s.air) f |= F.air;
  if (s.crash > 0) f |= F.crash;
  if (s.sprinting) f |= F.sprint;
  if (s.shield > 0) f |= F.shield;
  if (s.ink > 0) f |= F.ink;
  if (s.boost > 0) f |= F.boost;
  if (s.open > 0.5) f |= F.hold;
  if (s.crashKind === 'water') f |= F.water;
  if (s.ghostT > 0) f |= F.ghost;
  if (s.win) f |= F.win;
  if (s.blown > 0) f |= F.blown;
  if (s.flapT > 0) f |= F.flap;
  return [
    r(t * 1000),
    r(s.x * 100),
    r(s.y * 100),
    r(s.z * 100),
    r(s.yaw * 1000),
    r(s.vx * 50),
    r(s.vz * 50),
    r(s.vy * 50),
    r(s.lean * 100),
    r(s.steerVis * 100),
    r(s.pitch * 100),
    r(s.cadence * 20),
    f,
    r(s.prog * 10),
    s.item ? ITEM_KEYS.indexOf(s.item) + 1 : 0,
    r(s.tuck * 9),
    s.finT ? r(s.finT * 1000) : 0,
    r(s.v * 50),
  ];
}

export class RemoteSim {
  constructor(world, id, bike = 'road') {
    this.world = world;
    this.id = id;
    this.remote = true;
    this.bikeKey = validBike(bike);
    this.bike = BIKES[this.bikeKey];
    this.buf = [];
    this.off = null;
    this.seen = 0;
    Object.assign(this, {
      x: 0,
      y: -50,
      z: 0,
      ox: 0,
      oy: -50,
      oz: 0,
      yaw: 0,
      oyaw: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      u: 0,
      w: 0,
      v: 0,
      lean: 0,
      st: 0,
      steerVis: 0,
      pitch: 0,
      crank: Math.random() * 6,
      cadence: 0,
      wheel: 0,
      stamina: 100,
      air: false,
      airT: 0,
      flapT: 0,
      open: 0,
      sprinting: false,
      braking: 0,
      tuck: 0,
      slip: 0,
      bump: 0,
      draft: 0,
      onRoad: true,
      surf: 'asphalt',
      s: 0,
      lat: 0,
      prog: -10,
      crash: 0,
      crashT0: 1.9,
      crashV: 0,
      crashDir: 1,
      crashKind: '',
      ghostT: 0,
      boost: 0,
      shield: 0,
      ink: 0,
      spin: 0,
      blown: 0,
      accel: 0,
      latA: 0,
      yr: 0,
      effort: 0,
      item: null,
      finT: 0,
      events: [],
      gi: {},
      hidden: true,
      stats: { dist: 0, top: 0, air: 0 },
    });
  }
  emit() {}
  push(a, now) {
    const t = a[0] / 1000;
    if (this.buf.length && t <= this.buf[this.buf.length - 1].t) {
      if (t < this.buf[this.buf.length - 1].t - 5) this.buf.length = 0;
      else return;
    }
    const d = now - t;
    this.off = this.off === null || d < this.off ? d : this.off + Math.min(0.0015, (d - this.off) * 0.02);
    this.buf.push({ t, a });
    if (this.buf.length > 24) this.buf.shift();
    this.seen = now;
    this.hidden = false;
  }
  step(dt, now, delay = 0.12) {
    const b = this.buf;
    if (!b.length) return;
    const t = now - this.off - delay;
    let i = b.length - 1;
    while (i > 0 && b[i].t > t) i--;
    const A = b[i],
      B = b[i + 1];
    const V = (q) => ({
      x: q[1] / 100,
      y: q[2] / 100,
      z: q[3] / 100,
      yaw: q[4] / 1000,
      vx: q[5] / 50,
      vz: q[6] / 50,
      vy: q[7] / 50,
    });
    const p = V(A.a);
    let x,
      y,
      z,
      yaw,
      vx,
      vz,
      k = 0;
    this.ox = this.x;
    this.oy = this.y;
    this.oz = this.z;
    this.oyaw = this.yaw;
    if (B) {
      const n = V(B.a),
        h = Math.max(1e-3, B.t - A.t);
      k = clamp((t - A.t) / h, 0, 1);
      const k2 = k * k,
        k3 = k2 * k,
        h00 = 2 * k3 - 3 * k2 + 1,
        h10 = k3 - 2 * k2 + k,
        h01 = -2 * k3 + 3 * k2,
        h11 = k3 - k2;
      if (Math.hypot(n.x - p.x, n.z - p.z) > 9) {
        const q = k > 0.5 ? n : p;
        x = q.x;
        y = q.y;
        z = q.z;
      } else {
        x = h00 * p.x + h10 * h * p.vx + h01 * n.x + h11 * h * n.vx;
        z = h00 * p.z + h10 * h * p.vz + h01 * n.z + h11 * h * n.vz;
        y = lerp(p.y, n.y, k);
      }
      yaw = p.yaw + wrapAngle(n.yaw - p.yaw) * k;
      vx = lerp(p.vx, n.vx, k);
      vz = lerp(p.vz, n.vz, k);
    } else {
      const e = clamp(t - A.t, 0, 0.35);
      x = p.x + p.vx * e;
      z = p.z + p.vz * e;
      y = p.y;
      yaw = p.yaw;
      vx = p.vx;
      vz = p.vz;
    }
    const a = B ? B.a : A.a,
      L = (q, s) => lerp(A.a[q], a[q], k) / s;
    const yr = wrapAngle(yaw - this.yaw) / Math.max(dt, 1e-3);
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = yaw;
    this.yr = damp(this.yr, clamp(yr, -3, 3), 10, dt);
    this.vx = vx;
    this.vz = vz;
    const v0 = this.v;
    this.vy = L(7, 50);
    this.v = Number.isFinite(A.a[17]) && Number.isFinite(a[17]) ? L(17, 50) : Math.hypot(vx, this.vy, vz);
    this.u = this.v;
    this.accel = damp(this.accel, (this.v - v0) / Math.max(dt, 1e-3), 4, dt);
    this.lean = L(8, 100);
    this.steerVis = L(9, 100);
    this.pitch = L(10, 100);
    this.cadence = L(11, 20);
    this.crank += this.cadence * dt;
    this.wheel += (this.v * dt) / 0.3;
    this.stats.dist += this.v * dt;
    const f = a[12];
    this.air = !!(f & F.air);
    this.flapT = f & F.flap ? 1 : 0;
    if (f & F.crash) {
      if (!(this.crash > 0)) {
        this.crash = this.crashT0 = 1.9;
        this.crashV = Math.max(this.v, v0, 6);
        this.crashKind = f & F.water ? 'water' : 'hit';
      } else this.crash = Math.max(0.02, this.crash - dt);
    } else this.crash = 0;
    this.sprinting = !!(f & F.sprint);
    this.shield = f & F.shield ? 1 : 0;
    this.ink = f & F.ink ? 1 : 0;
    this.boost = f & F.boost ? 1 : 0;
    this.open = damp(this.open, f & F.hold ? 1 : 0, 9, dt);
    this.ghostT = f & F.ghost ? 1 : 0;
    this.win = !!(f & F.win);
    this.blown = f & F.blown ? 1 : 0;
    this.prog = L(13, 10);
    this.item = a[14] ? ITEM_KEYS[a[14] - 1] : null;
    this.tuck = L(15, 9);
    if (a[16]) this.finT = a[16] / 1000;
    this.effort = this.sprinting ? 1 : this.cadence > 1 ? 0.5 : 0;
    const tr = this.world.track;
    tr.locate(this.x, this.z, this.gi.fi ?? -1, this.gi, this.y + 0.3);
    this.s = this.gi.s;
    this.lat = this.gi.lat;
    this.onRoad = Math.abs(this.lat) < tr.hw + 0.6;
    this.airT = this.air ? this.airT + dt : 0;
  }
}
