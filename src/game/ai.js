// 电脑骑手 / 自动骑行：沿赛车线做纯追踪转向，按弯道限速控制油门刹车，会超车、避让、用冲刺与道具。
import { clamp, lerp, damp, sat, RNG } from '../core/math.js';

export const LEVELS = [
  {
    key: 'easy',
    name: '轻松',
    hint: '过弯较慢，很少冲刺，适合练习跟车。',
    power: 0.66,
    corner: 0.82,
    sprint: 0.12,
    band: 0.1,
    item: 0.25,
  },
  {
    key: 'normal',
    name: '标准',
    hint: '在直道和上坡适时冲刺，入弯会提前减速。',
    power: 0.86,
    corner: 0.91,
    sprint: 0.5,
    band: 0.07,
    item: 0.55,
  },
  {
    key: 'hard',
    name: '困难',
    hint: '弯中速度更快，常用冲刺和道具抢位。',
    power: 1.03,
    corner: 0.98,
    sprint: 0.95,
    band: 0.04,
    item: 0.85,
  },
  {
    key: 'pro',
    name: '传奇',
    hint: '全力过弯和冲刺，领先后也不会放慢速度等你。',
    power: 1.17,
    corner: 1.02,
    sprint: 1.0,
    band: 0.0,
    item: 1.0,
  },
];
export const NAMES = [
  '大嘴阿强',
  '蓝喉囊',
  '滩涂飞侠',
  '卷毛老白',
  '沙丁鱼杀手',
  '风里来',
  '咕咕陈',
  '铁蹼',
  '老渔夫',
  '白帆',
  '浪里翻',
  '橘子蹼',
  '海盐',
  '北岸小灰',
  '大鹏同风',
  '捞鱼王',
];

export class Brain {
  constructor(sim, o = {}) {
    this.sim = sim;
    this.lv = o.level || LEVELS[1];
    const r = (this.r = new RNG(o.seed || 1));
    this.bias = r.gauss() * 0.35;
    this.off = 0;
    this.offT = 0;
    this.t = 0;
    this.stuck = 0;
    this.sprintOn = false;
    this.itemT = r.range(1, 3);
    this.wob = r.range(0, 9);
    this.relax = o.relax || 0;
    this.assist = !!o.assist;
    this.skill = lerp(0.965, 1.035, r.next());
    this.hopT = 0;
    this.inp = { throttle: 0, brake: 0, steer: 0, sprint: false, jump: false, hold: false };
  }
  /** others：其他骑手；lead：相对玩家的领先米数，用于橡皮筋 */
  think(dt, others, lead = 0, boxes = null) {
    const s = this.sim,
      W = s.world,
      t = W.track,
      inp = this.inp;
    this.t += dt;
    const L = this.lv,
      v = Math.max(s.v, 1);
    inp.jump = false;
    inp.sprint = false;
    inp.hold = s.air && s.airT > 0.15;
    if (s.crash > 0) {
      inp.throttle = 0;
      inp.brake = 0;
      inp.steer = 0;
      return inp;
    }
    const fi = s.gi.fi ?? 0,
      ds = t.ds;
    const at = (d) => t.i(Math.round(fi + d / ds));
    // 目标横向位置：赛车线 + 个人偏好 + 超车偏移
    let want = 0;
    let block = null,
      bd = 1e9;
    const fx = -Math.sin(s.yaw),
      fz = -Math.cos(s.yaw);
    for (const o of others) {
      if (o === s || o.crash > 0) continue;
      const dx = o.x - s.x,
        dz = o.z - s.z,
        al = dx * fx + dz * fz;
      if (al < 0.4 || al > 4 + v * 0.9 || Math.abs(o.y - s.y) > 2) continue;
      const si = dx * -fz + dz * fx;
      if (Math.abs(si) < 1.05 && o.v < s.v + 0.6 && al < bd) {
        bd = al;
        block = o;
      }
    }
    if (block) {
      const side = block.lat > 0.2 * t.hw ? -1 : block.lat < -0.2 * t.hw ? 1 : this.bias > 0 ? 1 : -1;
      want = clamp(block.lat + side * 1.35, -t.hw + 0.7, t.hw - 0.7) - t.line[at(8)];
      this.offT = 0.9;
    } else if (this.offT > 0) {
      this.offT -= dt;
      want = this.off;
    } else want = this.bias + Math.sin(this.t * 0.35 + this.wob) * 0.25;
    if (boxes) {
      let b = null,
        m = 1e9;
      for (const q of boxes) {
        if (!q.on) continue;
        let d = q.s - s.s;
        if (t.closed && d < -t.len / 2) d += t.len;
        if (d > 5 && d < 34) {
          const c = Math.abs(q.lat - s.lat) + d * 0.02;
          if (c < m) {
            m = c;
            b = q;
          }
        }
      }
      if (b && !block) want = b.lat - t.line[at(b.s - s.s)];
    }
    for (const r of t.ramps) {
      let d = r.s - s.s;
      if (t.closed && d < -t.len / 2) d += t.len;
      // 机车从跳台高速起飞后往往越过整个入弯刹车区。提前选定较宽的一侧，直到后轮离开跳台。
      if (s.bike.motor) {
        if (d > -r.len - 1 && d < Math.max(26, v * 1.75)) {
          const side = r.lat ? -Math.sign(r.lat) : Math.sign(this.bias) || 1;
          const target = r.lat + side * (r.w * 0.5 + 1.1);
          want = target - t.line[at(d)];
        }
        continue;
      }
      if (d > -1 && d < 26 && Math.abs(r.lat - s.lat) < r.w * 0.5 + 0.9) {
        const go = this.lv.item > 0.5;
        if (go) want = r.lat - t.line[at(d)];
        else want = (r.lat > 0 ? r.lat - 2.4 : r.lat + 2.4) - t.line[at(d)];
      }
    }
    this.off = damp(this.off, want, 2.4, dt);
    const Ld = clamp(3.2 + v * 0.62, 5, s.bike.motor ? 26 : 17);
    const j = at(Ld),
      lat = clamp(t.line[j] + this.off, -t.hw + 0.55, t.hw - 0.55);
    const tx = t.x[j] - t.tz[j] * lat,
      tz = t.z[j] + t.tx[j] * lat;
    const dx = tx - s.x,
      dz = tz - s.z;
    const si = dx * -fz + dz * fx,
      al = dx * fx + dz * fz,
      d2 = dx * dx + dz * dz;
    let k = al > 0 ? (2 * si) / Math.max(d2, 4) : Math.sign(si) * 0.3;
    inp.steer = clamp(k / Math.max(s.kMax, 0.004), -1, 1);
    if (s.ink > 0) inp.steer = clamp(inp.steer + Math.sin(this.t * 4.3 + this.wob) * 0.42, -1, 1);
    // 速度控制
    const cs = L.corner * this.skill * (W.wet ? 0.88 : 1) * (1 - 0.18 * this.relax) * Math.sqrt(s.bike.mu);
    let vt = 99;
    const speeds = s.bike.motor ? t.motorVmax : t.vmax;
    for (let d = 0; d <= 6 + v * 1.2; d += 4) {
      const i = at(d + 1);
      const lim = speeds[i] * cs + (Math.abs(s.lat - t.line[i]) > 1.6 ? -0.8 : 0) + d * 0.05;
      vt = Math.min(vt, lim);
    }
    if (!s.onRoad) vt = Math.min(vt, 9);
    if (this.relax) vt = Math.min(vt, s.bike.motor && this.assist ? 18 : 8.6);
    if (s.ink > 0) vt = Math.min(vt * 0.86, 10);
    const e = vt - v;
    inp.throttle = e > 0.4 ? 1 : e > 0 ? 0.6 : 0;
    inp.brake = e < -0.6 ? sat(-e / 3.2) : 0;
    if (block && bd < 2.2 && s.v > block.v + 0.4) {
      inp.throttle = 0;
      inp.brake = Math.max(inp.brake, 0.25);
    }
    // 冲刺：直道、上坡、尾流里才舍得用
    const up = t.roadGrade[at(6)];
    if (!this.relax) {
      const reserve = s.bike.motor ? s.charge * 100 : s.stamina;
      if (this.sprintOn) {
        if (reserve < 12 || e < 1) this.sprintOn = false;
      } else if (
        reserve > lerp(96, 55, L.sprint) &&
        e > 2.4 &&
        (up > 0.02 || s.draft > 0.2 || this.r.chance(dt * 0.5 * L.sprint))
      )
        this.sprintOn = true;
      inp.sprint = this.sprintOn;
    }
    // 橡皮筋：落后玩家时略增功率，领先时略减
    s.skill = L.power * this.skill * (1 + L.band * clamp(-lead / 60, -1, 1)) * (this.relax ? 0.8 : 1);
    if (s.v < 0.8) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (!(this.assist && s.returning) && (this.stuck > 3.2 || s.offT > 6 || s.wrong > 3)) {
      this.stuck = 0;
      s.offT = 0;
      s.wrong = 0;
      s.respawn();
    }
    return inp;
  }
}
