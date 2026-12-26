// 骑行物理：功率 - 阻力模型 + 侧倾转向 + 摩擦圆。纯数据，不依赖渲染，玩家 / AI / 幽灵共用。
// 约定：yaw 正为左转；k、lat、steer 正为右；lean 正为向右倾。
import { clamp, lerp, damp, sat, smooth, wrapAngle, TAU } from '../core/math.js';
import { BIKES } from '../entities/bike.js';

export const G9 = 9.81;
const MASS = 84;
export const TUNE = {
  power: 372,
  sprint: 990,
  cda: 0.335,
  tuckCda: 0.245,
  brake: 0.64,
  hop: 3.15,
  stamina: 100,
  sprintCost: 12.5,
  regen: 8.5,
  flapCost: 7,
  flap: 2.5,
};

export class Sim {
  constructor(world, o = {}) {
    this.world = world;
    this.bike = BIKES[o.bike || 'road'];
    this.bikeKey = o.bike || 'road';
    this.id = o.id ?? 0;
    this.skill = o.power || 1;
    this.gi = {};
    Object.assign(this, {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      u: 0,
      w: 0,
      v: 0,
      lean: 0,
      leanV: 0,
      st: 0,
      steerVis: 0,
      pitch: 0,
      crank: Math.random() * 6,
      cadence: 0,
      wheel: 0,
      stamina: 100,
      tired: false,
      air: false,
      airT: 0,
      flaps: 0,
      flapT: 0,
      open: 0,
      sprinting: false,
      braking: 0,
      tuck: 0,
      slip: 0,
      bump: 0,
      draft: 0,
      onRoad: true,
      afloat: false,
      surf: 'asphalt',
      s: 0,
      lat: 0,
      prog: 0,
      lastS: 0,
      crash: 0,
      crashDir: 1,
      crashKind: '',
      safeS: 0,
      offT: 0,
      ghostT: 0,
      boost: 0,
      boostF: 0,
      shield: 0,
      ink: 0,
      spin: 0,
      blown: 0,
      accel: 0,
      latA: 0,
      thr: 0,
      wrong: 0,
      events: [],
      rampT: 0,
      hopT: 0,
      ox: 0,
      oy: 0,
      oz: 0,
      oyaw: 0,
      yr: 0,
      effort: 0,
      kMax: 0.3,
      crashT0: 1.9,
      crashV: 0,
      stats: { top: 0, air: 0, crash: 0, dist: 0, fish: 0, hits: 0 },
    });
  }
  emit(type, d) {
    if (this.events.length < 40) this.events.push({ type, ...d });
  }
  /** 放到赛道 s 处 */
  place(s, lat = 0, v = 0) {
    const t = this.world.track,
      o = t.pos(t.wrapS(s), lat, {});
    this.x = o.px;
    this.z = o.pz;
    this.y = o.py;
    this.yaw = Math.atan2(-o.tx, -o.tz);
    this.vx = o.tx * v;
    this.vz = o.tz * v;
    this.vy = 0;
    this.u = v;
    this.w = 0;
    this.v = v;
    this.lean = this.leanV = this.st = this.yr = this.steerVis = 0;
    this.slip = this.wrong = this.cut = this.open = this.rampT = this.flapT = this.hopT = 0;
    this.air = false;
    this.airT = 0;
    this.crash = 0;
    this.crashKind = '';
    this.spin = 0;
    this.gi.fi = o.fi;
    this.gi.water = false;
    this.world.ground(this.x, this.z, this.y + 0.3, this.gi);
    this.y = this.gi.gy;
    this.onRoad = this.gi.on;
    this.afloat = this.gi.water;
    this.surf = this.gi.surfKey;
    this.s = this.gi.s;
    this.lat = lat;
    this.lastS = this.s;
    this.pitch = Math.atan(this.gi.gx * o.tx + this.gi.gz * o.tz);
    this.safeS = this.s;
    this.offT = 0;
  }
  respawn() {
    const s = this.safeS,
      t = this.world.track;
    // 回到安全点时一并回退偏离路面后积累的进度，避免提前冲线。
    let offset = this.lastS - s;
    if (t.closed) offset -= Math.round(offset / t.len) * t.len;
    const p = this.prog - offset;
    this.place(s, 0, 4);
    this.prog = p;
    this.ox = this.x;
    this.oy = this.y;
    this.oz = this.z;
    this.oyaw = this.yaw;
    this.ghostT = 2.2;
    this.emit('respawn');
  }
  doCrash(kind, dir = 1) {
    if (this.crash > 0 || (this.ghostT > 0 && kind !== 'water')) return;
    if (this.shield > 0 && kind !== 'water') {
      this.shield = 0;
      this.emit('shieldBreak');
      this.vx *= 0.8;
      this.vz *= 0.8;
      return;
    }
    this.crashT0 = this.crash = kind === 'water' ? 1.7 : 1.9;
    this.crashV = this.v;
    this.crashKind = kind;
    this.crashDir = dir;
    this.stats.crash++;
    this.boost = 0;
    this.emit('crash', { kind, v: this.v });
  }

  step(dt, inp) {
    const W = this.world,
      B = this.bike,
      gi = this.gi,
      T = TUNE;
    const dec = (k) => {
      if (this[k] > 0) this[k] = Math.max(0, this[k] - dt);
    };
    ['boost', 'shield', 'ink', 'ghostT', 'blown', 'flapT', 'rampT', 'hopT'].forEach(dec);
    this.ox = this.x;
    this.oy = this.y;
    this.oz = this.z;
    this.oyaw = this.yaw;
    if (this.crash > 0) return this._crashStep(dt);
    const fx = -Math.sin(this.yaw),
      fz = -Math.cos(this.yaw),
      rx = -fz,
      rz = fx;
    let u = this.vx * fx + this.vz * fz,
      w = this.vx * rx + this.vz * rz;
    const v = Math.hypot(u, w);
    const S = gi.surface || W.surf.asphalt;
    const wet = gi.tunnel ? 0 : W.wet;
    // ---------- 纵向 ----------
    const grade = gi.gx !== undefined && !this.air ? gi.gx * fx + gi.gz * fz : 0;
    let thr = clamp(inp.throttle || 0, 0, 1);
    const brk = clamp(inp.brake || 0, 0, 1);
    this.thr = thr;
    if (this.stamina <= 0.5) this.tired = true;
    if (this.stamina > 28) this.tired = false;
    const spr = !!inp.sprint && !this.tired && thr > 0.1 && !this.air && this.stamina > 0;
    this.sprinting = spr;
    // 跟在别人身后省力，体力恢复更快
    const rest = T.regen * (1 + 0.8 * this.draft);
    this.stamina = clamp(
      this.stamina + dt * (spr ? -T.sprintCost : thr > 0 ? rest * (1 - 0.5 * sat(grade * 9)) : rest * 1.7),
      0,
      100,
    );
    this.tuck = damp(this.tuck, (inp.tuck || (thr === 0 && v > 9 && !brk)) && !spr ? 1 : 0, 4, dt);
    const P =
      (spr ? T.sprint : T.power * (1 + 0.2 * sat(grade * 10) + 1.25 * (1 - smooth(3.5, 9.5, v)))) *
      thr *
      this.skill *
      (this.blown > 0 ? 0.45 : 1);
    let F = 0;
    if (!this.air) F = Math.min(P / Math.max(v, 2.3), 300 * thr * (spr ? 1.35 : 1));
    if (this.boost > 0) F += 330 * sat(this.boost * 3);
    const cda = lerp(T.cda, T.tuckCda, this.tuck) * B.cda * (1 - 0.4 * this.draft) + this.open * 0.16;
    F -= 0.6 * cda * u * Math.abs(u);
    if (this.afloat) F -= 3.2 * u * Math.abs(u);
    const roll = this.air ? 0 : S.off ? lerp(S.roll, 0.012, 0.0) * B.off : S.roll * B.roll;
    F -= MASS * G9 * roll * Math.sign(u) * sat(Math.abs(u) * 2);
    if (!this.air) F -= (MASS * G9 * grade) / Math.sqrt(1 + grade * grade);
    const mu = S.mu * B.mu * (1 - 0.2 * wet) * (this.boost > 0 ? 1.06 : 1);
    let aL = F / MASS;
    let brA = 0;
    if (!this.air && brk > 0) brA = brk * T.brake * mu * G9;
    const du = aL * dt,
      u0 = u;
    u += du;
    if (brA > 0) u -= Math.sign(u) * Math.min(Math.abs(u), brA * dt);
    if (brk > 0 && Math.abs(u0) < 0.3 && inp.reverse) u = damp(u, -1.4, 3, dt);
    this.braking = damp(this.braking, brk, 10, dt);
    // ---------- 转向与侧倾 ----------
    const vA = Math.max(Math.abs(u), 0.05);
    this.st = damp(
      this.st,
      clamp(inp.steer || 0, -1, 1),
      Math.abs(inp.steer || 0) < Math.abs(this.st) ? 11 : lerp(8.5, 6, sat(v / 16)),
      dt,
    );
    const kLow = 0.3 * B.turn,
      kGrip = ((0.94 * Math.min(mu, 1.02) * G9 + 0.6) / (vA * vA + 0.4)) * (1 - 0.1 * brk);
    const kM = Math.min(kLow, kGrip);
    this.kMax = kM;
    const kT = this.st * kM;
    const lt = Math.atan((vA * vA * kT) / G9);
    const wn = lerp(10.5, 8.5, sat(v / 18));
    this.leanV += ((lt - this.lean) * wn * wn - this.leanV * 2 * wn * 0.86) * dt;
    this.lean += this.leanV * dt;
    this.lean = clamp(this.lean, -1.05, 1.05);
    const mx = smooth(2.2, 4.2, vA);
    const k = lerp(kT, (Math.tan(this.lean) * G9) / (vA * vA), mx);
    const yr = this.air ? this.yr * (1 - dt * 0.6) + this.st * -0.5 * dt : -u * k;
    this.yr = yr;
    if (this.spin) this.spin = Math.abs(this.spin) < 0.05 ? 0 : damp(this.spin, 0, 2.5, dt);
    const dy = (yr + this.spin) * dt;
    this.yaw = wrapAngle(this.yaw + dy);
    this.steerVis = damp(this.steerVis, clamp(-Math.atan(0.9 * k) + this.leanV * 0.035 * mx, -0.6, 0.6), 18, dt);
    // 重新分解速度，用摩擦圆限制侧向力
    const cs = Math.cos(dy),
      sn = Math.sin(dy);
    {
      const uu = u * cs - w * sn;
      w = w * cs + u * sn;
      u = uu;
    }
    const ax = brA;
    const lm = this.air ? 0 : Math.sqrt(Math.max(0.05, mu * mu * G9 * G9 - ax * ax));
    const nd = clamp(-w, -lm * dt, lm * dt);
    w += nd;
    this.latA = nd / dt;
    const sl = Math.abs(w) / (Math.abs(u) + 1.2);
    this.slip = damp(this.slip, sl, 14, dt);
    if (sl > 0.04 && !this.air) {
      const f = 1 - Math.min(0.5, sl) * 1.6 * dt;
      u *= f;
    }
    if (!this.air && sl > 0.75 && v > 7.5) this.doCrash('slide', Math.sign(w) || 1);
    const nfx = -Math.sin(this.yaw),
      nfz = -Math.cos(this.yaw);
    this.vx = nfx * u - nfz * w;
    this.vz = nfz * u + nfx * w;
    this.accel = damp(this.accel, (u - u0) / dt, 8, dt);
    this.u = u;
    this.w = w;
    this.v = Math.hypot(u, w);
    // ---------- 位移与地面 ----------
    const px = this.x,
      pz = this.z,
      py = this.y;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    W.ground(this.x, this.z, this.y + 0.35, gi);
    let gy = gi.gy;
    const step = gy - py;
    const gv = gi.gx * this.vx + gi.gz * this.vz;
    if (!this.air) {
      if (gi.wall && step > 0.42) {
        this._bounce(px, pz);
      } else {
        const fall = py + this.vy * dt - 0.5 * G9 * dt * dt;
        if (inp.jump && this.hopT <= 0 && this.v > 0.5) {
          this.air = true;
          this.airT = 0;
          this.flaps = 0;
          this.vy = Math.max(0, gv) + T.hop;
          this.y = py + this.vy * dt;
          this.hopT = 0.35;
          this.emit('hop');
        } else if (fall > gy + 0.035 && this.v > 4.5 && (gi.drop || this.vy - gv > 0.9)) {
          this.air = true;
          this.airT = 0;
          this.flaps = 0;
          this.y = fall;
          this.emit('takeoff', { v: this.v, ramp: this.rampT > 0 });
        } else {
          const dv = gv - this.vy;
          this.bumpA = dv;
          this.vy = damp(this.vy, gv, 40, dt);
          this.y = gy;
          if (gi.ramp) this.rampT = 0.25;
        }
      }
    } else {
      this.airT += dt;
      this.stats.air = Math.max(this.stats.air, this.airT);
      if (inp.jump && this.airT > 0.12 && this.flaps < 4 && this.stamina > T.flapCost) {
        this.flaps++;
        this.stamina -= T.flapCost;
        this.vy = Math.max(this.vy, -1.5) + T.flap * (1 - this.flaps * 0.14);
        this.flapT = 0.42;
        this.emit('flap');
      }
      const hold = inp.hold && this.airT > 0.1;
      const lift = hold ? Math.min(0.055 * this.v * this.v, G9 * (this.vy < 0 ? 0.7 : 0.3)) : 0;
      this.open = damp(this.open, hold || this.flapT > 0 ? 1 : 0, 9, dt);
      this.vy += (lift - G9) * dt;
      this.y += this.vy * dt;
      if (this.y <= gy) {
        const im = this.vy - gv;
        if (gi.wall && gy - py > 0.6) {
          this._bounce(px, pz);
          this.y = Math.max(this.y, py - 0.2);
        } else {
          this.y = gy;
          this.air = false;
          this.vy = gv;
          this.emit('land', { im: -im, t: this.airT });
          const k2 = 1 - clamp((-im - 4) * 0.02, 0, 0.2);
          this.vx *= k2;
          this.vz *= k2;
          if (-im > 11.5 && !gi.water) this.doCrash('land', 1);
          if (this.airT > 0.7 && this.crash <= 0) this.stamina = Math.min(100, this.stamina + this.airT * 6);
        }
      }
    }
    if (!this.air) this.open = damp(this.open, 0, 7, dt);
    // ---------- 护栏 / 障碍 / 水 ----------
    if (gi.rail && Math.abs(gi.lat) > gi.rail) this._rail(px, pz);
    if (gi.tunnel && this.air) {
      // 留出车身、头部与扑翼的净空。
      const ceiling = gi.gy + 2.8;
      if (this.y > ceiling) {
        this.y = ceiling;
        this.vy = Math.min(0, this.vy);
      }
    }
    if (!this.air || this.y - gy < 1.2) {
      const h = W.hit(this.x, this.z, 0.24, this.y);
      if (h) {
        let nx = this.x - h.x,
          nz = this.z - h.z;
        const l = Math.hypot(nx, nz) || 1;
        nx /= l;
        nz /= l;
        const nv = -(this.vx * nx + this.vz * nz);
        const R = h.R + 0.24;
        this.x = h.x + nx * R;
        this.z = h.z + nz * R;
        if (nv > 0) {
          if (nv > 5.2) this.doCrash('hit', 1);
          this.vx += nx * nv * 1.35;
          this.vz += nz * nv * 1.35;
          this.emit('bonk', { nv });
        }
      }
    }
    this.s = gi.s;
    this.lat = gi.lat;
    this.onRoad = gi.on;
    this.surf = gi.surfKey;
    const floating = gi.water && !this.air;
    if (floating && !this.afloat && this.free) this.emit('splash');
    this.afloat = floating;
    if (floating && !this.free) this.doCrash('water');
    // ---------- 姿态、踏频、颠簸 ----------
    const g2 = gi.gx * nfx + gi.gz * nfz;
    this.pitch = this.air
      ? damp(this.pitch, clamp(Math.atan2(this.vy, Math.max(this.v, 3)) * 0.8, -0.5, 0.6), 4, dt)
      : damp(this.pitch, Math.atan(g2), 16, dt);
    const dev = clamp(this.v / 1.5, 2.1, 9.8),
      cad = thr > 0.05 && !this.air ? Math.min(this.v / dev + (spr ? 0.45 : 0), 2.3) * TAU : 0;
    this.cadence = damp(this.cadence, cad, thr > 0.05 ? 7 : 5, dt);
    this.crank += this.cadence * dt;
    this.wheel += (u * dt) / 0.3;
    const rb = this.air ? 0 : S.bump * (S.off ? B.off : 1) * sat(this.v / 9);
    this.bump = damp(this.bump, rb, 10, dt);
    this.effort = spr ? 1 : thr * lerp(0.35, 0.75, sat(grade * 9));
    // ---------- 里程 ----------
    this.stats.dist += this.v * dt;
    this.stats.top = Math.max(this.stats.top, this.v);
    const L = W.track.len;
    let ds = this.s - this.lastS;
    if (W.track.closed) {
      if (ds > L / 2) ds -= L;
      if (ds < -L / 2) ds += L;
    }
    const near = Math.abs(this.lat) < W.track.hw + 26;
    const valid = this.free || (near && Math.abs(ds) < 45);
    if (valid) {
      this.prog += ds;
      this.lastS = this.s;
      this.cut = 0;
    } else this.cut = (this.cut || 0) + dt;
    if (gi.on && !this.air) {
      if (valid) this.safeS = this.s;
      this.offT = 0;
    } else if (!gi.on) this.offT += dt;
    const dir = nfx * gi.tx + nfz * gi.tz;
    this.wrong = dir < -0.35 && this.v > 2.5 && near ? this.wrong + dt : 0;
  }
  _rail(px, pz) {
    const g = this.gi,
      sd = Math.sign(g.lat);
    // 用上一步所在的一侧来解穿透。路外靠近护栏时，不能被吸回道路内侧。
    const rx = -g.tz * sd,
      rz = g.tx * sd;
    const prev = (px - g.x) * rx + (pz - g.z) * rz;
    const side = prev > g.rail + 0.24 ? -1 : 1;
    const depth = side > 0 ? Math.abs(g.lat) - g.rail : g.rail + 0.48 - Math.abs(g.lat);
    if (depth <= 0) return;
    const nx = rx * side,
      nz = rz * side;
    this.x -= nx * (depth + 0.025);
    this.z -= nz * (depth + 0.025);
    const nv = this.vx * nx + this.vz * nz;
    if (nv > 0) {
      if (nv > 5.6) this.doCrash('rail', sd);
      const loss = 1 - Math.min(nv * 0.035, 0.2);
      this.vx = (this.vx - nx * nv * 1.12) * loss;
      this.vz = (this.vz - nz * nv * 1.12) * loss;
      this.emit('scrape', { sd, nv });
      // 正撞时车速会降到零，原有的依靠车速转向会把车头锁死。沿原行进方向回正并稍微离栏。
      const fx = -Math.sin(this.yaw),
        fz = -Math.cos(this.yaw);
      if (fx * nx + fz * nz > 0) {
        const dir = fx * g.tx + fz * g.tz < -0.08 ? -1 : 1;
        this.yaw = Math.atan2(-dir * g.tx + nx * 0.12, -dir * g.tz + nz * 0.12);
        this.st = this.leanV = this.yr = 0;
        this.lean *= 0.35;
      }
      this.v = Math.hypot(this.vx, this.vz);
    }
    this.world.ground(this.x, this.z, this.y + 0.35, g);
    if (!this.air) this.y = g.gy;
  }
  _bounce(px, pz) {
    const v = this.v;
    this.x = px - this.vx * 0.004;
    this.z = pz - this.vz * 0.004;
    if (v > 6.5) this.doCrash('hit', 1);
    this.vx *= -0.25;
    this.vz *= -0.25;
    this.world.ground(this.x, this.z, this.y + 0.35, this.gi);
    this.emit('bonk', { nv: v });
  }
  _crashStep(dt) {
    this.crash -= dt;
    const W = this.world;
    const f = Math.exp(-(this.crashKind === 'water' ? 3.5 : 1.9) * dt);
    this.vx *= f;
    this.vz *= f;
    const nx = this.x + this.vx * dt,
      nz = this.z + this.vz * dt;
    const gi = this.gi;
    W.ground(nx, nz, this.y + 0.35, gi);
    if (!(gi.rail && Math.abs(gi.lat) > gi.rail && Math.abs(gi.lat) < gi.rail + 0.95) && gi.gy - this.y < 0.5) {
      this.x = nx;
      this.z = nz;
    } else W.ground(this.x, this.z, this.y + 0.35, gi);
    const floor = W.hasWater && !gi.on ? Math.max(gi.gy, -0.25) : gi.gy;
    this.vy -= G9 * dt;
    this.y += this.vy * dt;
    if (this.y < floor) {
      this.y = floor;
      this.vy = Math.max(0, -this.vy * 0.2);
    }
    this.air = false;
    this.v = Math.hypot(this.vx, this.vz);
    this.u = this.v;
    this.w = 0;
    this.cadence = damp(this.cadence, 0, 3, dt);
    this.wheel += this.v * dt * 2;
    this.lean = damp(this.lean, 0, 3, dt);
    this.sprinting = false;
    this.accel = 0;
    this.latA = 0;
    this.open = damp(this.open, 1, 6, dt);
    this.braking = 0;
    this.stamina = Math.min(100, this.stamina + 10 * dt);
    if (this.crash <= 0) {
      this.crash = 0;
      this.respawn();
    }
  }
}

/** 骑手之间的软碰撞与跟骑尾流 */
export function interact(list, dt) {
  for (const a of list) {
    let best = 0;
    if (a.crash <= 0)
      for (const b of list) {
        if (a === b || b.crash > 0) continue;
        const dx = b.x - a.x,
          dz = b.z - a.z,
          d2 = dx * dx + dz * dz;
        if (d2 > 90 || Math.abs(a.y - b.y) > 2) continue;
        const fx = -Math.sin(a.yaw),
          fz = -Math.cos(a.yaw),
          al = dx * fx + dz * fz,
          si = dx * -fz + dz * fx;
        if (al > 0.9 && al < 8.5 && Math.abs(si) < 1.15 && b.v > 4 && Math.abs(wrapAngle(a.yaw - b.yaw)) < 0.6)
          best = Math.max(best, (1 - smooth(3.0, 8.5, al)) * (1 - smooth(0.45, 1.15, Math.abs(si))));
      }
    a.draft = damp(a.draft, best, best > a.draft ? 2.5 : 4, dt);
  }
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i],
        b = list[j];
      if (a.crash > 0 || b.crash > 0 || a.ghostT > 0 || b.ghostT > 0 || Math.abs(a.y - b.y) > 1.1) continue;
      const dx = b.x - a.x,
        dz = b.z - a.z;
      if (dx * dx + dz * dz > 5) continue;
      const fx = -Math.sin(a.yaw),
        fz = -Math.cos(a.yaw),
        al = dx * fx + dz * fz,
        si = dx * -fz + dz * fx;
      const ex = Math.abs(al) / 1.55,
        ey = Math.abs(si) / 0.62;
      if (ex >= 1 || ey >= 1) continue;
      const pen = Math.min(0.62 - Math.abs(si), 0.62) * 0.5,
        sg = Math.sign(si) || 1;
      const nx = -fz * sg,
        nz = fx * sg;
      const ma = a.remote ? 0 : b.remote ? 1 : 0.5,
        mb = b.remote ? 0 : a.remote ? 1 : 0.5;
      const push = Math.min(pen, 3.5 * dt);
      a.x -= nx * push * ma * 2;
      a.z -= nz * push * ma * 2;
      b.x += nx * push * mb * 2;
      b.z += nz * push * mb * 2;
      const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (rv < 0) {
        const im = -rv * 0.75;
        if (ma) {
          a.vx += nx * rv * 0.75 * ma;
          a.vz += nz * rv * 0.75 * ma;
        }
        if (mb) {
          b.vx -= nx * rv * 0.75 * mb;
          b.vz -= nz * rv * 0.75 * mb;
        }
        if (im > 0.35) {
          a.emit('bump', { im });
          b.emit('bump', { im });
        }
      }
    }
}
