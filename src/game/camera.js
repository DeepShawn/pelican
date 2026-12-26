// 镜头：追尾、近景、第一人称（喙上视角）、侧拍、正面、航拍；另有菜单巡游与环绕检视。
import * as THREE from 'three';
import { clamp, lerp, damp, sat, smooth, wrapAngle, dampAngle, DEG, TAU } from '../core/math.js';

export const VIEWS = [
  { key: 'chase', name: '追尾' },
  { key: 'close', name: '近景' },
  { key: 'bill', name: '喙上视角' },
  { key: 'side', name: '侧拍' },
  { key: 'front', name: '正面' },
  { key: 'drone', name: '航拍' },
];
const V = () => new THREE.Vector3();
const _h = V(),
  _d = V(),
  _l = V(),
  _f = V();

export class Rig {
  constructor(cam) {
    this.cam = cam;
    this.view = 0;
    this.yaw = 0;
    this.pos = V();
    this.look = V();
    this.fov = 60;
    this.shake = 0;
    this.t = 0;
    this.roll = 0;
    this.init = true;
    this.yOff = 0;
    this.orbit = null;
    this.free = null;
    this.shakeK = 1;
    this.vy = 0;
    this.back = 0;
    this.freeYaw = 0;
    this.freeP = 0;
    this.cine = { i: 0, t: 0 };
    this.push = 0;
  }
  next() {
    this.view = (this.view + 1) % VIEWS.length;
    this.init = true;
    return VIEWS[this.view];
  }
  kick(k) {
    this.shake = Math.min(1.4, this.shake + k);
  }
  reset() {
    this.init = true;
  }

  /** r：Rider；ground(x,z) 返回地面高度 */
  update(dt, r, ground, o = {}) {
    dt = Math.min(dt, 0.06);
    this.t += dt;
    const s = r.sim,
      v = s.v,
      key = o.view || VIEWS[this.view].key;
    const P = r.pos;
    let fov = 60,
      roll = 0,
      near = 0.15;
    const lerpK = this.init ? 1e3 : 1;
    // 平滑后的朝向：速度方向与车头混合
    const vyaw = v > 1.5 && !(s.crash > 0) ? Math.atan2(-s.vx, -s.vz) : r.yaw;
    if (this.init) this.yaw = r.yaw;
    this.yaw = dampAngle(this.yaw, r.yaw + wrapAngle(vyaw - r.yaw) * 0.35, lerp(4.2, 7.0, sat(v / 14)) * lerpK, dt);
    this.back = damp(this.back, o.lookBack ? 1 : 0, 14, dt);
    const yw = this.yaw + this.back * Math.PI + (this.freeYaw || 0);
    const fx = -Math.sin(yw),
      fz = -Math.cos(yw),
      rx = -fz,
      rz = fx;
    const sk = smooth(6, 18, v);
    this.push = damp(this.push, (s.boost > 0 ? 1 : 0) + (s.sprinting ? 0.35 : 0), 5, dt);
    if (key === 'chase' || key === 'close') {
      const cl = key === 'close',
        D = cl ? 2.35 : lerp(3.5, 3.95, sk) + this.push * 0.35,
        H = cl ? 1.42 : 1.74 + 0.64 * smooth(0.025, 0.125, -s.pitch) * (1 - this.back),
        sd = cl ? 0.34 : 0;
      const lat = clamp((s.yr || 0) * 0.42, -0.5, 0.5);
      _d.set(P.x - fx * D + rx * (sd + lat), P.y + H + (this.freeP || 0) * 1.6, P.z - fz * D + rz * (sd + lat));
      const gy = ground(_d.x, _d.z) + 0.55;
      if (_d.y < gy) _d.y = gy;
      _l.set(
        P.x + fx * 4.2 - rx * lat * 0.5,
        P.y + 1.1 + (this.freeP ? -this.freeP * 0.6 : 0) + clamp(s.pitch, -0.3, 0.3) * 2.6,
        P.z + fz * 4.2 - rz * lat * 0.5,
      );
      fov = (cl ? 58 : 60) + sk * 11 + this.push * 7;
      roll = -s.lean * 0.2;
      if (this.init) {
        this.pos.copy(_d);
        this.look.copy(_l);
        this.vy = _d.y;
      }
      const k = 16;
      this.pos.x = damp(this.pos.x, _d.x, k * 2, dt);
      this.pos.z = damp(this.pos.z, _d.z, k * 2, dt);
      this.vy = damp(this.vy, _d.y, 8.5, dt);
      this.pos.y = this.vy;
      this.look.x = damp(this.look.x, _l.x, 24, dt);
      this.look.z = damp(this.look.z, _l.z, 24, dt);
      this.look.y = damp(this.look.y, _l.y, 9, dt);
    } else if (key === 'bill') {
      r.head(_h);
      const q = r.birdG.quaternion;
      _f.set(0, 0, -1).applyQuaternion(q);
      _d.set(0, 1, 0).applyQuaternion(q);
      const y2 = r.yaw + this.back * Math.PI + (this.freeYaw || 0) + r.look * 0.25;
      if (s.crash > 0) {
        this.pos.set(P.x - fx * 3, P.y + 1.5, P.z - fz * 3);
        this.look.set(P.x, P.y + 0.8, P.z);
      } else {
        this.pos.set(_h.x + _f.x * 0.105 + _d.x * 0.098, _h.y + _d.y * 0.098 + _f.y * 0.105, _h.z + _f.z * 0.105 + _d.z * 0.098);
        this.look.set(
          this.pos.x - Math.sin(y2) * 6,
          this.pos.y - 0.92 + s.pitch * 5 + (this.freeP || 0) * -4,
          this.pos.z - Math.cos(y2) * 6,
        );
      }
      fov = 76 + sk * 8 + this.push * 6;
      roll = -s.lean * 0.55;
      near = 0.02;
    } else if (key === 'side' || key === 'front') {
      const a = key === 'side' ? r.yaw - Math.PI / 2 - 0.3 : r.yaw - 0.42;
      const D = key === 'side' ? 3.5 : 2.75;
      if (this.init) this.sa = a;
      this.sa = dampAngle(this.sa, a, 4, dt);
      const ax = -Math.sin(this.sa + (this.freeYaw || 0)),
        az = -Math.cos(this.sa + (this.freeYaw || 0));
      this.pos.set(P.x + ax * D, 0, P.z + az * D);
      this.pos.y = Math.max(P.y + (key === 'side' ? 0.85 : 1.02) + (this.freeP || 0), ground(this.pos.x, this.pos.z) + 0.35);
      this.look.set(P.x + (key === 'side' ? fx * 0.35 : 0), P.y + 0.92, P.z + (key === 'side' ? fz * 0.35 : 0));
      fov = 46;
    } else {
      const D = 15;
      _d.set(P.x - fx * D, P.y + 13 + (this.freeP || 0) * 8, P.z - fz * D);
      if (this.init) {
        this.pos.copy(_d);
      }
      this.pos.lerp(_d, 1 - Math.exp(-3 * dt));
      this.pos.y = Math.max(this.pos.y, ground(this.pos.x, this.pos.z) + 3);
      this.look.set(P.x + fx * 5, P.y + 0.6, P.z + fz * 5);
      fov = 50;
    }
    this._apply(dt, fov, roll, near, s.bump * sat(v / 9) * 0.6 + (this.push > 0.5 ? 0.06 : 0));
    this.init = false;
  }
  _apply(dt, fov, roll, near, buzz, raw) {
    const c = this.cam;
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const a = (this.shake * this.shake * 0.1 + buzz * 0.1) * this.shakeK,
      t = this.t * 31;
    c.position.copy(this.pos);
    c.position.x += Math.sin(t * 1.3) * a;
    c.position.y += Math.sin(t * 1.7 + 1) * a;
    c.position.z += Math.sin(t * 1.1 + 2) * a;
    if (this.tunnel) {
      // 航拍和侧拍也留在玻璃拱顶内。
      this.corridor(this.tunnel, c.position, this.look.y);
      const deck = this.tunnel.deckY(this._co);
      c.position.y = clamp(c.position.y, deck + 0.35, deck + 4.1);
    }
    c.up.set(0, 1, 0);
    c.lookAt(this.look.x + Math.sin(t * 1.9) * a, this.look.y + Math.sin(t * 2.3) * a, this.look.z);
    this.roll = damp(this.roll, roll, 9, dt);
    c.rotateZ(this.roll);
    this.fov = this.init ? fov : damp(this.fov, fov, 5, dt);
    const pf = c.aspect < 1 && !raw ? lerp(this.fov, 84, sat((1 - c.aspect) * 1.1)) : this.fov;
    if (Math.abs(c.fov - pf) > 0.01 || c.near !== near) {
      c.fov = pf;
      c.near = near;
      c.updateProjectionMatrix();
    }
    c.updateMatrixWorld();
  }
  /** 环绕检视（车库 / 拍照）：o = { yaw, pitch, dist, fov, tx, ty, tz } */
  orbitView(dt, o, ground) {
    this.t += dt;
    const cp = Math.cos(o.pitch);
    let x = o.tx + Math.sin(o.yaw) * cp * o.dist,
      z = o.tz + Math.cos(o.yaw) * cp * o.dist,
      y = o.ty + Math.sin(o.pitch) * o.dist,
      fv = o.fov || 34;
    if (o.track && (y < o.ty + 2.4 || o.keep === 1)) {
      _d.set(x, y, z);
      this.corridor(o.track, _d, o.ty - 0.9, o.keep ?? 1);
      x = _d.x;
      z = _d.z;
      const d = Math.max(1.2, Math.hypot(x - o.tx, y - o.ty, z - o.tz));
      fv = Math.min(74, (2 * Math.atan((Math.tan((fv * DEG) / 2) * o.dist) / d)) / DEG);
    }
    y = Math.max(y, ground(x, z) + 0.12);
    const f = this.init || o.hard ? 1 : 1 - Math.exp(-12 * dt);
    _d.set(x, y, z);
    _l.set(o.tx, o.ty, o.tz);
    this._ride(_l);
    this.pos.lerp(_d, f);
    this.look.lerp(_l, f);
    const p = this.pos.clone(),
      l = this.look.clone();
    if (o.bias) this._turn(o.bias, fv);
    if (o.lift) this.look.y -= Math.tan((o.lift * fv * DEG) / 2) * this.pos.distanceTo(this.look);
    if (o.track || o.raw) this.fov = fv;
    this._apply(dt, fv, o.roll || 0, 0.06, 0, o.raw);
    this.pos.copy(p);
    this.look.copy(l);
    this.init = false;
  }
  /** 跟着主体一起平移，平滑只作用在相对位置上：车再快，主体也不会跑出画面 */
  _ride(t, still = false) {
    const q = this._rp || (this._rp = t.clone()),
      dx = t.x - q.x,
      dy = t.y - q.y,
      dz = t.z - q.z;
    q.copy(t);
    if (this.init || dx * dx + dy * dy + dz * dz > 9) return;
    if (!still) {
      this.pos.x += dx;
      this.pos.y += dy;
      this.pos.z += dz;
    }
    this.look.x += dx;
    this.look.y += dy;
    this.look.z += dz;
  }
  /** 原地转动镜头，让主体落在画面横向 bias 处（-1 左缘，1 右缘） */
  _turn(bias, f) {
    const a = bias * Math.atan(Math.tan((f * DEG) / 2) * this.cam.aspect),
      dx = this.look.x - this.pos.x,
      dz = this.look.z - this.pos.z,
      cs = Math.cos(a),
      sn = Math.sin(a);
    this.look.x = this.pos.x + dx * cs + dz * sn;
    this.look.z = this.pos.z - dx * sn + dz * cs;
  }
  /** 把机位收进路面走廊：低机位一旦越过路肩，就会被护栏、观众和树挡住 */
  corridor(track, p, y, k = 1) {
    const o = track.locate(p.x, p.z, -1, this._co || (this._co = {}), y),
      lim = track.hw - 0.35,
      c = clamp(o.lat, -lim, lim),
      d = (c - o.lat) * k;
    if (d) {
      p.x += -o.tz * d;
      p.z += o.tx * d;
      o.lat += d;
    }
    return p;
  }
  /** 菜单巡游：机位全部用赛道坐标描述（前后 ds、横向 lat、离地 h），画面始终通透 */
  cinematic(dt, r, ground, track, bias = 0, lift = 0) {
    const C = this.cine,
      P = r.pos,
      T = track,
      o = this._o || (this._o = {});
    C.t -= dt;
    const me = T.locate(P.x, P.z, this._hint ?? -1, this._m || (this._m = {}), P.y);
    this._hint = me.fi;
    const lim = T.hw - 0.4,
      S = (d) => (T.closed ? T.wrapS(me.s + d) : clamp(me.s + d, 0.5, T.len - 0.5));
    if (C.t <= 0) {
      C.i = C.n === undefined ? 0 : (C.i + 1) % 7;
      C.n = (C.n || 0) + 1;
      C.t = C.d = [9, 7, 7.5, 7, 8, 7, 8][C.i];
      C.a = 0;
      this.init = true;
      C.sd = me.lat > 0 ? -1 : 1;
      if (C.i === 1 || C.i === 4) {
        C.s = S(C.i === 1 ? 30 : 34);
        C.lat = C.sd * lim;
        C.h = C.i === 1 ? 0.42 : 2.3;
      }
    }
    C.a += dt;
    const u = C.a / C.d,
      e = u * u * (3 - 2 * u);
    let ds,
      lat,
      h,
      f,
      ly = 0.92,
      fix = false,
      size = 0;
    if (C.i === 0) {
      ds = lerp(4.1, 3.3, e);
      lat = me.lat + C.sd * lerp(1.7, 2.5, e);
      h = lerp(0.85, 1.05, e);
      size = 2.75;
    } else if (C.i === 1 || C.i === 4) {
      fix = true;
      h = C.h;
    } else if (C.i === 2) {
      ds = lerp(-0.7, 0.8, e);
      lat = me.lat + C.sd * 3.1;
      h = 0.5;
      size = 2.7;
      ly = 0.9;
      const dl = clamp(lat, -lim, lim) - me.lat;
      ds += Math.sqrt(Math.max(0, 9 - dl * dl)); /* 骑手靠到同侧时退到斜前方，始终留出 3 m */
    } else if (C.i === 3) {
      ds = lerp(-5.4, -4.4, e);
      lat = me.lat + C.sd * 1.1;
      h = lerp(2.3, 1.5, e);
      f = 50;
      ly = 1.05;
    } else if (C.i === 5) {
      ds = lerp(3.2, 2.3, e);
      lat = me.lat + (bias > 0 ? 1 : C.sd) * 1.5;
      h = 1.5;
      size = 1.7;
      ly = 1.32;
    } else {
      ds = lerp(-7, -13, e);
      lat = 0;
      h = lerp(3.4, 9, e);
      f = 46;
      ly = 0.9;
    }
    T.pos(fix ? C.s : S(ds), fix ? C.lat : clamp(lat, -lim, lim), o);
    _d.set(o.px, Math.max(o.py, ground(o.px, o.pz)) + h, o.pz);
    _l.set(P.x, P.y + ly, P.z);
    this._ride(P, fix);
    if (this.init) {
      this.pos.copy(_d);
      this.look.copy(_l);
    } else {
      const k = 1 - Math.exp(-(fix ? 40 : 9) * dt);
      this.pos.lerp(_d, k);
      this.look.lerp(_l, 1 - Math.exp(-14 * dt));
    }
    const nar = this.cam.aspect < 1 ? clamp(0.82 / this.cam.aspect, 1, 1.8) : 1;
    if (size) size *= nar;
    else if (!fix) f = Math.min(70, f * lerp(1, nar, 0.5));
    if (size) f = clamp((2 * Math.atan(size / 2 / this.pos.distanceTo(this.look))) / DEG, 12, 64);
    if (fix) {
      const d = this.pos.distanceTo(P);
      f = clamp((2 * Math.atan((2.0 * nar) / d)) / DEG, 11, 60);
      if ((T.closed ? wrapAngle(((C.s - me.s) / T.len) * TAU) : C.s - me.s) < (-9 / T.len) * (T.closed ? TAU : T.len)) C.t = 0;
    }
    // 菜单占据画面左侧时，把骑手推到右侧三分之一处
    this.fov = f;
    const keep = this.look.clone();
    if (bias) this._turn(bias, f);
    if (lift) this.look.y -= Math.tan((lift * f * DEG) / 2) * this.pos.distanceTo(this.look);
    this._apply(dt, f, 0, 0.15, 0.003, true);
    this.look.copy(keep);
    this.init = false;
  }
}
