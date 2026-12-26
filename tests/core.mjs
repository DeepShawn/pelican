// 骑行物理、赛道生成、分享码
import { load, loadSim, ok, done } from './lib.mjs';

const M = await loadSim();
const { Sim, Track, TRACKS, BIOMES, defaultDef, encodeTrack, decodeTrack, strokeToPoints, randomTrack, CLEAR } = M;
const DT = 1 / 120;
const kmh = (v) => v * 3.6;
const run = (sim, sec, inp, each) => {
  for (let t = 0; t < sec; t += DT) {
    sim.step(DT, inp);
    if (each && each(t) === false) return t;
  }
  return sec;
};

console.log('骑行物理');
{
  // 一条压平的直路，排除坡度影响
  const w = await M.world(
    defaultDef({
      biome: 'spring',
      pts: [
        [-700, 0],
        [0, 4],
        [700, 0],
      ],
      closed: false,
      ramps: false,
      width: 9,
    }),
  );
  const T = w.track;
  w.terrain.H.fill(3);
  for (let i = 0; i < T.n; i++) Object.assign(T, (T.y[i] = 3.4), (T.grade[i] = T.bridge[i] = T.bank[i] = 0));
  const s = new Sim(w, {});
  s.place(20, 0, 0);
  const t30 = run(s, 20, { throttle: 1 }, () => kmh(s.v) < 30);
  ok(t30 > 4 && t30 < 8, '起步到 30 km/h', `${t30.toFixed(1)} 秒`);
  run(s, 14, { throttle: 1 });
  const cruise = kmh(s.v);
  ok(cruise > 36 && cruise < 43, '平路巡航', `${cruise.toFixed(1)} km/h`);
  run(s, 6, { throttle: 1, sprint: true });
  ok(
    kmh(s.v) > cruise + 8 && s.stamina < 40,
    '冲刺更快，但消耗体力',
    `${kmh(s.v).toFixed(1)} km/h，体力剩 ${s.stamina.toFixed(0)}`,
  );
  const x0 = s.x;
  run(s, 10, { brake: 1 }, () => s.v > 0.3);
  ok(Math.abs(s.x - x0) < 35, '刹停距离合理', `${Math.abs(s.x - x0).toFixed(1)} m`);

  const motor = (bike, v = 0) => {
    const m = new Sim(w, { bike });
    m.place(250, 0, v);
    return m;
  };
  const gas = { throttle: 1 },
    push = { ...gas, sprint: true };
  const moto = motor('moto'),
    ev = motor('electric'),
    turbo = motor('turbo'),
    nitro = motor('nitro');
  for (const m of [moto, ev, turbo, nitro]) run(m, 2, gas);
  ok(ev.v > moto.v && moto.v > turbo.v && moto.v > 8, '电动车起步快，涡轮摩托车需要先起压');
  const turboStart = turbo.pressure;
  run(moto, 9, gas);
  run(turbo, 9, gas);
  ok(turboStart < 0.6 && turbo.pressure > 0.98 && turbo.v > moto.v + 5, '持续给油建立涡压，直道能超过普通摩托车');
  const coast = turbo.v;
  run(turbo, 1, {});
  ok(turbo.pressure < 0.02 && turbo.v < coast && turbo.v > coast * 0.8, '收油泄压，松油后仍有惯性');
  const normalSpeed = moto.v;
  run(moto, 3, push);
  ok(
    moto.v > normalSpeed + 2 && moto.sprinting && !moto.cadence && moto.stamina === 100,
    '摩托车降挡提速，脚踏固定且不耗扑翼体力',
  );
  run(moto, 7, { ...push, brake: 1 });
  ok(moto.v < 0.2 && !moto.sprinting, '刹车优先于给油和加速，摩托车可以完全刹停');
  run(ev, 2, push);
  const prev = ev.charge;
  run(ev, 0.5, { brake: 1 });
  ok(Math.abs(prev - 0.6) < 0.01 && ev.charge > prev + 0.09 && ev.stamina === 100, '电动车加速消耗电量，行驶时刹车回充');
  run(nitro, 3.3, push);
  ok(nitro.v > 29 && nitro.charge === 0 && !nitro.sprinting && nitro.depleted, '氮气喷射约 3.2 秒，用尽后停止加速');
  run(nitro, 3.4, gas);
  const refill = nitro.charge;
  nitro.place(300, 0, 24);
  run(nitro, 0.2, push);
  ok(refill > 0.2 && refill < 0.3 && nitro.sprinting && nitro.charge < refill, '松开可补气再喷射，回到赛道不刷满氮气');
  nitro.step(DT, { ...push, jump: true });
  const airborneCharge = nitro.charge;
  run(nitro, 0.2, push);
  ok(nitro.air && !nitro.sprinting && nitro.charge === airborneCharge, '空中停止喷射，不扣除氮气');
  ok(M.medalTimes(T, 1, false, 'moto')[0] < M.medalTimes(T, 1, false, 'road')[0], '机车和自行车采用各自的计时标准');
  const straight = ['moto', 'electric', 'turbo', 'nitro'].map((bike) => {
    const m = motor(bike);
    run(m, 17, gas);
    run(m, m.bike.duration || 8, push);
    return kmh(m.v);
  });
  const [street, electric, charged, burst] = straight;
  ok(
    electric > 80 && electric < street && street < charged && charged < burst,
    '平路巡航后加速，氮气冲刺的峰值高于涡轮持续加速',
    straight.map((n) => Math.round(n)).join(' / ') + ' km/h',
  );
  const { store } = await load(`export {store} from './src/ui/store.js';`);
  for (const mode of ['trial', 'downhill']) {
    const key = (bike) => store.key(w.def, 1, mode, bike);
    const old = store.key(w.def, 1) + (mode === 'downhill' ? '-dh' : '');
    const keys = ['road', 'moto', 'electric', 'turbo', 'nitro'].map(key);
    ok(
      ['road', 'gravel', 'retro'].every((b) => key(b) === old) && new Set(keys).size === 5,
      (mode === 'trial' ? '计时' : '速降') + '保留原自行车纪录，四种动力车型各有独立幽灵',
    );
  }

  s.place(300, 0, 8);
  const y0 = s.yaw;
  run(s, 1, { throttle: 0.6, steer: 1 });
  ok(s.yaw < y0 && s.lean > 0.3 && s.lean < 1.05, '向右打把：右转且向右压弯', `侧倾 ${(s.lean * 57.3).toFixed(0)}°`);

  const air = (hold, flaps) => {
    s.place(300, 0, 12);
    s.stamina = 100;
    s.step(DT, { throttle: 1, jump: true });
    let t = 0;
    let n = 0;
    for (; s.air && t < 9; t += DT) {
      const jump = n < flaps && s.airT > 0.25 * (n + 1);
      if (jump) n++;
      s.step(DT, { throttle: 1, hold, jump });
    }
    return t;
  };
  const hop = air(false, 0);
  const glide = air(true, 4);
  ok(hop > 0.4 && hop < 0.9, '普通起跳滞空', `${hop.toFixed(2)} 秒`);
  ok(glide > hop * 2.5, '扑翼加滑翔明显飞得更久', `${glide.toFixed(2)} 秒`);
  s.place(300, 0, 8);
  s.stamina = 100;
  s.step(DT, { jump: true });
  for (let i = 0; i < 220; i++) s.step(DT, { jump: i % 24 === 0 && i < 192 });
  ok(s.air && s.flaps === 8 && s.stamina === 44, '起跳后立即连按八次，冷却期间的输入会排队');
  s.place(300, 0, 8);
  s.stamina = 56;
  s.step(DT, { jump: true, hold: true });
  run(s, 0.18, { hold: true });
  const gliding = !s.flaps && s.open > 0;
  s.step(DT, { jump: true, hold: true });
  run(s, 2.1, { hold: true });
  ok(gliding && s.air && s.flaps === 8 && s.stamina < 7, '起跳长按仅滑翔，空中再按住自动连拍到体力用完');
  ok(Math.abs(s.v - Math.hypot(s.vx, s.vy, s.vz)) < 1e-8, '空中车速包含垂直分量');
  s.place(300, 0, 5);
  s.step(DT, { jump: true });
  run(s, 0.15, {});
  ok(s.flaps === 0 && !s.repeatFlap, '重置位置清空扑翼队列');

  const marker = T.pos(301.56);
  w.props.hit = (x, z, r) =>
    Math.hypot(x - marker.px, z - marker.pz) < 0.71 + r ? { x: marker.px, z: marker.pz, R: 0.71 } : null;
  s.place(300, 0, 4);
  run(s, 0.1, {}, () => !s.events.some((e) => e.type === 'bonk'));
  ok(s.v < 2 && Math.abs(s.v - Math.hypot(s.vx, s.vz)) < 1e-6 && Math.abs(s.s - 300.05) < 0.02, '前轮碰撞当步更新速度与里程坐标');
  s.place(300, 0, 4);
  s.y += 1.8;
  s.air = true;
  run(s, 0.1, {});
  ok(s.v < 2 && s.s < 300.06, '腾空后仍能撞到高于车轮的障碍物');
  w.props.hit = () => null;

  console.log('撞树就地起身');
  for (const free of [true, false]) {
    const bike = new Sim(w);
    const tree = T.pos(304, free ? -18 : 18);
    const trunk = { x: tree.px, z: tree.pz, y: 3, tree: true, R: 0.45 };
    w.veg.hit = (x, z, r) => (Math.hypot(x - trunk.x, z - trunk.z) < trunk.R + r ? trunk : null);
    bike.place(300, free ? -18 : 18, 12);
    bike.free = free;
    bike.safeS = 280;
    bike.prog = 300;
    run(bike, 1, {}, () => !bike.crash);
    const x = bike.x,
      z = bike.z,
      prog = bike.prog;
    const hit = bike.crashKind === 'tree';
    run(bike, 2, {});
    const target = bike.returnTarget();
    ok(
      hit &&
        !bike.onRoad &&
        !bike.crash &&
        Math.hypot(bike.x - x, bike.z - z) < 1 &&
        bike.safeS === 280 &&
        Math.abs(bike.prog - prog) < 1 &&
        bike.returning &&
        bike.events.some((e) => e.type === 'standUp') &&
        !bike.events.some((e) => e.type === 'respawn'),
      (free ? '休闲' : '比赛') + '撞树后就地起身，保留里程和安全点',
    );
    ok(
      target && Math.abs(T.locate(target.x, target.z).lat) < 0.01 && (target.z - bike.z) * (free ? 1 : -1) > 0,
      '回程指向相应一侧的路面',
    );
    if (free) {
      run(bike, 4, { throttle: 1 }, () => !bike.onRoad);
      ok(
        bike.onRoad && bike.v > 3 && !bike.returning && !bike.returnTarget() && bike.stats.crash === 1,
        '踩踏能脱离树干，回到路面后指引消失',
      );
    } else {
      run(bike, 10, {});
      bike.respawn();
      ok(
        bike.onRoad && !bike.returning && Math.abs(bike.s - 280) < 0.1 && Math.abs(bike.prog - 280) < 0.1,
        '仍可手动返回安全点并校正里程',
      );
    }
    w.veg.hit = () => null;
  }

  console.log('大世界与落水');
  const away = (x, z, y, yaw, v) => {
    s.place(250);
    Object.assign(s, { x, y, z, yaw, vx: -Math.sin(yaw) * v, vz: -Math.cos(yaw) * v, v, free: true });
    w.ground(x, z, y + 0.35, s.gi);
  };
  w.terrain.F.fill(3);
  for (const sign of [-1, 1]) {
    away(sign * 998, 90, 3, (-sign * Math.PI) / 2, 10);
    run(s, 4, { throttle: 1 });
    ok(sign * s.x > 1030 && s.v > 8 && s.y === 3, `越过 x = ${sign * 1000} 仍能前进`);
    away(90, sign * 998, 3, sign > 0 ? Math.PI : 0, 10);
    run(s, 4, { throttle: 1 });
    ok(sign * s.z > 1030 && s.v > 8 && s.y === 3, `越过 z = ${sign * 1000} 仍能前进`);
  }
  w.terrain.F.fill(13);
  ok(Math.abs(w.terrain.heightAt(954, 0) - 8) < 0.001 && w.terrain.heightAt(-8500, 0) === 13, '远近高度图平滑衔接并向外延伸');
  w.terrain.H.fill(-14);
  away(0, 90, 0, -Math.PI / 2, 0);
  run(s, 3, { throttle: 1 });
  const float = s.afloat && s.x > 8 && s.y > -0.3 && s.stats.crash === 0;
  run(s, 0.6, { throttle: 1, steer: 1 });
  ok(float && s.yaw < -1.75, '休闲落水后能从静止踩踏、漂浮和转向');
  const size = Math.sqrt(w.terrain.H.length);
  for (let i = 0; i < w.terrain.H.length; i++) w.terrain.H[i] = ((i % size) * 2 - size) * 0.08;
  away(-5, 90, -0.16, -Math.PI / 2, 4);
  run(s, 3, { throttle: 1 });
  ok(!s.afloat && s.x > 3 && s.y > 0, '能从缓坡骑回岸上');

  w.terrain.H.fill(-14);
  T.bridge.fill(1);
  away(0, 90, 0, -Math.PI / 2, 4);
  s.free = false;
  s.ghostT = s.shield = 3;
  run(s, 0.2, { throttle: 1 });
  const wet = s.crashKind === 'water' && s.crash > 0;
  run(s, 2.5, { throttle: 1 });
  ok(wet && s.onRoad && !s.afloat && !s.crash && s.v > 4, '比赛落水后即使处于保护期也会自动回到路上');

  console.log('护栏脱困');
  for (const side of [-1, 1]) {
    s.place(300, side * T.hw);
    s.yaw -= (side * Math.PI) / 2;
    s.vx = -Math.sin(s.yaw) * 2;
    s.vz = -Math.cos(s.yaw) * 2;
    run(s, 3, { throttle: 1 });
    ok(s.s > 308 && s.v > 4 && Math.abs(s.lat) < T.hw && !s.crash, `低速正撞${side < 0 ? '左' : '右'}护栏后能继续踩踏`);
  }
  s.place(300, T.hw);
  s.ghostT = s.shield = 0;
  s.yaw -= Math.PI / 2;
  s.vx = -Math.sin(s.yaw) * 9;
  s.vz = -Math.cos(s.yaw) * 9;
  s.step(DT, { throttle: 1 });
  ok(s.lat + 0.8 < T.hw + 0.24, '迎面碰撞时为前轮留出护栏净空');
  run(s, 0.1, { throttle: 1 });
  const rail = s.crashKind === 'rail' && s.crash > 0;
  run(s, 3, { throttle: 1 });
  ok(rail && s.onRoad && !s.crash && s.s > 304 && s.v > 4, '高速撞栏自动回正且不会反复摔车');
}

console.log('护栏');
{
  const def = TRACKS.find((t) => t.id === 'pelican').def;
  const w = await M.world(def);
  const T = w.track;
  let i = 0;
  while (i < T.n && !(T.bridge[i] && T.bridge[T.i(i + 12)])) i++;
  ok(i < T.n, '路线上有桥');
  const s = new Sim(w, {});
  let out = 0;
  for (const sd of [-1, 1]) {
    s.place(i * T.ds, 0, 9);
    run(s, 2.2, { throttle: 0.5, steer: sd }, () => {
      if (s.crash <= 0) out = Math.max(out, Math.abs(s.lat) - T.hw);
    });
  }
  ok(out < 1, '在桥上撞护栏不会掉下去', `最多越过路缘 ${out.toFixed(2)} m`);
}

for (const id of ['coast-2', 'lagoon-1']) {
  const w = await M.world({ ...TRACKS.find((e) => e.id === id).def, tunnel: true });
  const t = w.track,
    s = new Sim(w);
  const bridge = id === 'coast-2';
  const i = bridge ? t.crossings[0].lo : (t.tube.first + t.tube.last) / 2;
  s.place(t.ds * i);
  const base = s.y;
  let high = 0,
    inside = true;
  for (let k = 0; k < 260; k++) {
    s.step(DT, { jump: k === 0 || k === 9, hold: true });
    high = Math.max(high, s.y - base);
    inside &&= s.onRoad && (bridge ? !t.over[s.gi.i] : s.gi.tunnel);
  }
  const clearance = bridge ? t.y[t.crossings[0].hi] - base - 1.05 : t.tube.wall + t.tube.arch;
  ok(inside && s.flaps >= 9 && high > 1 && high + 2.1 < clearance, `${bridge ? '立交桥下' : '水下隧道'}连拍不穿顶、不换层`);
}

console.log('内置路线');
for (const { def } of TRACKS) {
  const T = new Track(def, BIOMES[def.biome].make(def.seed));
  let grade = 0;
  let k = 0;
  for (let i = 0; i < T.n; i++) {
    grade = Math.max(grade, Math.abs(T.grade[i]));
    k = Math.max(k, Math.abs(T.k[i]));
  }
  const gap = Math.min(99, ...T.crossings.map((c) => Math.abs(T.y[c.a] - T.y[c.b])));
  const near = Math.min(999, ...T.crossings.map((c) => Math.hypot(c.x - T.x[0], c.z - T.z[0])));
  ok(
    T.len > 1500 && T.len < 4500 && grade < 0.17 && 1 / k > 7 && gap > CLEAR - 0.8 && near > 30,
    def.name,
    `${(T.len / 1000).toFixed(2)} km，最陡 ${(grade * 100).toFixed(0)}%，最急弯 R${(1 / k).toFixed(0)}${T.crossings.length ? `，立交净空 ${gap.toFixed(1)} m` : ''}`,
  );
}

console.log('玩家手绘');
{
  // 手抖的一圈：应当识别为闭环，并抽稀成少量控制点
  const raw = [];
  for (let a = 0; a < 6.1; a += 0.02)
    raw.push([Math.cos(a) * 260 + Math.sin(a * 37) * 1.5, Math.sin(a) * 170 + Math.cos(a * 41) * 1.5]);
  const r = strokeToPoints(raw);
  ok(
    r.closed && r.pts.length > 6 && r.pts.length < 40,
    '随手画的一圈自动首尾相接',
    `${raw.length} 个采样点 → ${r.pts.length} 个控制点`,
  );
  // 从正中央起笔的 8 字：起点会落在交叉口，应当自动挪开并架桥
  const eight = [];
  for (let a = 0; a < 6.28; a += 0.03) eight.push([Math.sin(a) * 260, Math.sin(2 * a) * 150]);
  const e = strokeToPoints(eight);
  const T = new Track(defaultDef({ pts: e.pts, closed: e.closed, biome: 'spring' }), BIOMES.spring.make(7));
  const c = T.crossings[0];
  ok(
    T.crossings.length === 1 && Math.abs(T.y[c.a] - T.y[c.b]) > CLEAR - 0.8,
    '路线自己交叉时自动架立交',
    `高差 ${Math.abs(T.y[c.a] - T.y[c.b]).toFixed(1)} m`,
  );
  ok(
    Math.hypot(c.x - T.x[0], c.z - T.z[0]) > 30,
    '起点自动让开交叉口',
    `相距 ${Math.hypot(c.x - T.x[0], c.z - T.z[0]).toFixed(0)} m`,
  );
  // 各种刁难人的画法：都要变成能骑的路，而且不能卡死
  const loop = (turns, wob) => {
    const o = [];
    for (let a = 0; a < 6.28 * turns; a += 0.05)
      o.push([Math.cos(a) * (220 + wob * Math.sin(a * 0.7 + 1)), Math.sin(a) * (150 + wob * Math.cos(a * 0.6))]);
    return strokeToPoints(o);
  };
  const star = Array.from({ length: 10 }, (_, i) => [
    Math.cos((i * Math.PI) / 5) * (i % 2 ? 60 : 200),
    Math.sin((i * Math.PI) / 5) * (i % 2 ? 60 : 200),
  ]);
  const mess = Array.from({ length: 24 }, (_, i) => [Math.cos(i * 2.4) * (30 + i * 8), Math.sin(i * 2.4) * (24 + i * 6.4)]);
  const nasty = {
    折返的尖角: {
      pts: [
        [-200, 0],
        [0, 0],
        [-190, 14],
        [10, 60],
        [-200, 90],
      ],
      closed: false,
    },
    锯齿: { pts: Array.from({ length: 14 }, (_, i) => [i * 22 - 150, i % 2 ? 60 : -60]), closed: false },
    五角星: { pts: star, closed: true },
    原路来回三趟: {
      pts: [
        [-200, 0],
        [200, 2],
        [-200, 4],
        [200, 6],
      ],
      closed: false,
    },
    同一圈描两遍: loop(2, 8),
    乱涂一气: { pts: mess, closed: true },
  };
  // 交叉的引桥曾互相叠加，整圈路会飘到数百万米高。
  const dense = Array.from({ length: 39 }, (_, i) => [
    Math.cos(i * 2.4) * (30 + (i * 8 * 24) / 39),
    Math.sin(i * 2.4) * (24 + (i * 6.4 * 24) / 39),
  ]);
  const def = decodeTrack(encodeTrack(defaultDef({ pts: dense, biome: 'spring', seed: 7 })));
  const net = await M.world(def),
    track = net.track;
  const joins = track.junctions;
  ok(
    joins.length > 100 && track.maxY < 100 && Math.max(...Array.from(track.grade, Math.abs)) < 0.17,
    '密集手绘交叉不会反复抬高引桥',
    `${joins.length} 处平交，最高 ${track.maxY.toFixed(1)} 米`,
  );
  ok(
    joins.every(
      ({ a, b }) =>
        Math.abs(track.y[a] - track.y[b]) < 0.02 &&
        [a, b].every((i) => {
          const g = net.ground(track.x[i], track.z[i], track.y[i] + 0.35, { fi: i });
          return g.on && !g.rail && g.junction && !g.bank && !g.ramp;
        }),
    ),
    '两侧平交路面等高且无横穿路口的护栏和跳台',
  );
  for (const drop of [0, 30, 100000]) {
    const track = new Track(defaultDef({ pts: mess, closed: false, drop, biome: 'spring', seed: 7 }), BIOMES.spring.make(7));
    const start = track.pos(track.startS).altitude,
      finish = track.pos(track.finishS).altitude;
    ok(
      Math.abs(start - finish - drop) < 1e-6 &&
        track.junctions.every((c) => Math.abs(track.y[c.a] - track.y[c.b]) < 0.02) &&
        track.crossings.every((c) => track.y[c.hi] - track.y[c.lo] >= CLEAR - 0.45) &&
        Math.max(...Array.from(track.grade, Math.abs)) < 0.43,
      `密集交叉保持 ${drop} 米落差，计时门附近不产生错层`,
    );
  }
  const pen = strokeToPoints([...dense, dense[0]]);
  const drawn = new Track(defaultDef({ ...pen, biome: 'spring', seed: 7 }), BIOMES.spring.make(7));
  ok(
    drawn.junctions.length > 0 && drawn.maxY < 100 && drawn.crossings.every((c) => drawn.y[c.hi] - drawn.y[c.lo] >= CLEAR - 0.45),
    '手绘抽稀后保留的跨线桥仍有净空',
  );
  for (const [name, d] of Object.entries(nasty)) {
    const t0 = performance.now();
    const N = new Track(defaultDef({ pts: d.pts, closed: d.closed, biome: 'spring' }), BIOMES.spring.make(7));
    const ms = performance.now() - t0;
    const R = 1 / Math.max(...Array.from(N.k, Math.abs));
    const g = Math.max(...Array.from(N.grade, Math.abs));
    ok(
      R > 4 && g < 0.17 && ms < 4000,
      `${name}：能骑`,
      `${(N.len / 1000).toFixed(2)} km，最急弯 R${R.toFixed(0)}，最陡 ${(g * 100).toFixed(0)}%，${ms.toFixed(0)} 毫秒`,
    );
  }
}

console.log('随机路线');
for (const biome of Object.keys(BIOMES)) {
  let fine = 0;
  const N = 12;
  for (let seed = 1; seed <= N; seed++) {
    const T = new Track(defaultDef({ biome, seed, pts: randomTrack(seed * 31) }), BIOMES[biome].make(seed));
    let good = T.len > 600 && T.len < 9000;
    for (let i = 0; i < T.n; i++) if (!isFinite(T.x[i] + T.y[i] + T.z[i] + T.k[i]) || Math.abs(T.grade[i]) > 0.2) good = false;
    for (const c of T.crossings) if (Math.abs(T.y[c.a] - T.y[c.b]) < CLEAR - 1.2) good = false;
    if (good) fine++;
  }
  ok(fine === N, `${BIOMES[biome].name}：${N} 条随机路线都能骑`, `${fine}/${N}`);
}

console.log('分享码');
{
  const lagoon = TRACKS.find((e) => e.id === 'lagoon-1').def;
  const off = new Track(lagoon, BIOMES.lagoon.make(lagoon.seed));
  const shared = decodeTrack(encodeTrack({ ...lagoon, tunnel: true }));
  const under = new Track(shared, BIOMES.lagoon.make(shared.seed));
  ok(
    off.minY > 0 &&
      !off.tunnel &&
      shared.tunnel &&
      under.minY < -8 &&
      under.tube.length > 310 &&
      Math.max(...under.grade.map(Math.abs)) < 0.14,
    '默认走桥，开启水下隧道后分享码保留下潜路线与可骑坡度',
  );
  const tube = under.tube;
  ok(
    Number.isInteger(tube.spans) &&
      Math.abs(tube.length / tube.spans - 12) < 0.25 &&
      Math.abs(tube.length * tube.spanScale - tube.spans * 12) < 1e-6,
    '拱架和灯光沿整段隧道均匀对齐，间隔接近 12 米',
  );
  const dry = TRACKS.find((e) => e.id === 'meadow-1').def;
  const t = new Track({ ...dry, tunnel: true }, BIOMES.meadow.make(dry.seed));
  ok(!t.tunnel && t.minY > 0, '未跨水的路线不会生成隧道');
  let same = 0;
  for (const { def } of TRACKS) {
    const d = decodeTrack(encodeTrack(def));
    if (
      d.name === def.name &&
      d.biome === def.biome &&
      d.seed === def.seed &&
      d.closed === def.closed &&
      d.surface === def.surface &&
      d.tod === def.tod &&
      d.weather === def.weather &&
      d.pts.length === def.pts.length &&
      d.pts.every((p, i) => Math.hypot(p[0] - def.pts[i][0], p[1] - def.pts[i][1]) < 0.5)
    )
      same++;
  }
  ok(same === TRACKS.length, '所有内置路线编码再解码后不变', `${same}/${TRACKS.length}`);
  const mine = defaultDef({
    name: '海边🚲第一圈',
    pts: [
      [0, 0],
      [120.5, -40],
      [60, 200],
    ],
    elev: [0, 12, -8, 30],
    width: 8.5,
    laps: 5,
    seed: 4000000123,
  });
  const code = encodeTrack(mine);
  const back = decodeTrack(`https://example.com/#t=${code}`);
  ok(
    back.name === mine.name &&
      back.elev.join() === mine.elev.join() &&
      back.width === 8.5 &&
      back.laps === 5 &&
      back.seed === mine.seed,
    '名字、海拔、宽度、圈数、种子都保留，整条链接也能识别',
    `${code.length} 个字符`,
  );
  const broken = [
    code.slice(0, -4),
    code.slice(0, 12) + (code[12] === 'A' ? 'B' : 'A') + code.slice(13),
    '你好',
    '',
    'AAAAAAAAAAAAAAAAAAAAAAAA',
  ];
  const refused = broken.filter((c) => {
    try {
      decodeTrack(c);
      return false;
    } catch (e) {
      return /分享码/.test(e.message);
    }
  }).length;
  ok(refused === broken.length, '残缺或被改动的分享码会给出提示而不是崩溃', `${refused}/${broken.length}`);
}
console.log('单程里程和起终点落差');
{
  const { mountainRoute } = M;
  const fn = BIOMES.coast.make(77);
  const make = (distance, drop) => defaultDef({ ...mountainRoute(distance), drop, seed: 77, ramps: false });
  const long = make(20000, 1890.625);
  const code = encodeTrack(long);
  const shared = decodeTrack(code);
  const t = new Track(shared, fn);
  ok(
    t.finishS - t.startS === 20000 &&
      t.startS > 20 &&
      t.len - t.finishS > 20 &&
      Math.abs(t.pos(t.startS).py - t.pos(t.finishS).py - long.drop) < 1e-6 &&
      t.splits.length === 2 &&
      t.splits.every((s, i) => Math.abs(s - t.startS - (20000 * (i + 1)) / 3) < 1e-6),
    '20 公里净赛程和小数落差都落实在计时门上',
  );
  ok(
    code.length < 4000 &&
      encodeTrack(shared) === code &&
      shared.drop === long.drop &&
      shared.distance === 20000 &&
      t.crossings.length === 0 &&
      t.x.every((x, i) => Math.abs(x) <= 820 && Math.abs(t.z[i]) <= 820),
    '分享及联机保留完整路线，折返弯都在可编辑区内',
    code.length + ' 个字符',
  );
  const flat = make(220, 0);
  const short = new Track(decodeTrack(encodeTrack(flat)), fn);
  ok(
    short.drop === 0 && short.finishS - short.startS === 220 && short.minY === short.maxY && !short.splits.length,
    '零落差与随地形可区分，最短生成路线里程准确',
  );
  const gentle = new Track({ ...make(3456, 23.5), elev: [0, 12, -8, 0] }, fn);
  const relief = M.trackStats(gentle);
  ok(relief.climb > 0 && Math.abs(relief.descent - relief.climb - relief.drop) < 1e-6, '净落差等于累计下降减去累计爬升');
  const natural = new Track(
    TRACKS.find((e) => e.id === 'meadow-1').def,
    BIOMES.meadow.make(TRACKS.find((e) => e.id === 'meadow-1').def.seed),
  );
  ok(Math.abs(natural.descent - natural.ascent - natural.drop) < 1e-6, '自然速降只累计起终点之间的高度变化');
  ok(
    gentle.splits.length === 2 && Math.abs(gentle.pos(gentle.startS).py - gentle.pos(gentle.finishS).py - 23.5) < 1e-6,
    '局部拖高路面不改变净落差，短落差也有两个计时点',
  );
  const huge = new Track(decodeTrack(encodeTrack(make(1400, 1e100))), fn);
  ok(
    huge.drop === 1e100 &&
      huge.pos(huge.startS).altitude - huge.pos(huge.finishS).altitude === huge.drop &&
      huge.y.every(Number.isFinite) &&
      huge.grade.every((g) => Number.isFinite(g) && Math.abs(g) < 0.42),
    '极大落差在分享码和海拔中保留，场景高度平稳',
  );
  const steepWorld = await M.world(make(1000, 1200));
  const steep = steepWorld.track,
    st = M.trackStats(steep),
    rider = new Sim(steepWorld);
  const flatStats = M.trackStats(short),
    wetStats = M.trackStats(new Track({ ...flat, weather: 'rain', surface: 'gravel' }, fn));
  ok(
    st.grade > 1.2 && st.rideLength > 1562 && st.level === 5 && st.scaled && st.reasons.includes('坡'),
    '最高坡度、里程和难度按真实海拔剖面计算',
  );
  ok(
    wetStats.level > flatStats.level && wetStats.reasons.includes('雨天') && wetStats.advice.length > 0,
    '天气和路面影响难度与骑行建议',
  );
  rider.place(350, 0, 10);
  const x = rider.x,
    z = rider.z,
    y = rider.gi.altitude;
  for (let i = 0; i < 120; i++) rider.step(DT, {});
  const distance = Math.hypot(rider.x - x, rider.z - z, rider.gi.altitude - y);
  ok(
    Math.abs(distance - rider.stats.dist) < 0.01 && rider.v > 17 && rider.v < 18 && rider.v === rider.stats.top,
    '压缩场景的坡道上，速度和里程符合米制三维位移',
    `${distance.toFixed(3)} m / ${rider.stats.dist.toFixed(3)} m`,
  );
  run(rider, 12, { brake: 1 });
  ok(rider.v < 0.1, '超陡坡可以刹停');
  const sky = await M.world(make(20000, 100000));
  const peak = sky.track;
  const free = new Sim(sky);
  free.place(peak.startS);
  const g = 9.81 * (6371000 / (6371000 + free.altitude)) ** 2;
  const slope = -free.gi.roadGrade;
  const expected = (g * slope) / Math.hypot(1, slope);
  const samples = [];
  for (let i = 1; i <= 600; i++) {
    free.step(DT, {});
    if (i % 120 === 0) samples.push(free.v);
  }
  ok(
    Math.abs(peak.startY - peak.finishY - 100000) < 1e-7 &&
      slope > 4.9 &&
      samples.every((v, i) => Math.abs(v - expected * (i + 1)) < 0.08) &&
      Math.abs(free.speedRate - expected) < 0.02,
    '10 万米落差从计时门静止松手，每秒增速符合高空重力在坡面的分量',
    samples.map((v) => kmh(v).toFixed(1)).join(' → ') + ' km/h',
  );
  const fast = free.v;
  free.step(DT, { jump: true });
  ok(free.air && free.v > fast - 4 && free.vy < 0, '陡坡起跳保留向下的速度分量');
  free.place(peak.startS);
  free.y += 20;
  const initialAltitude = free.altitude;
  free.air = true;
  for (let i = 0; i < 120; i++) free.step(DT, {});
  ok(
    free.air &&
      Math.abs(free.v - g) < 0.01 &&
      Math.abs(free.speedRate - g) < 0.01 &&
      Math.abs(initialAltitude - free.altitude - g / 2) < 0.05,
    '高空自由下落一秒，速度、加速度和下降高度相符',
    `${free.v.toFixed(3)} m/s`,
  );
  free.place(peak.startS);
  run(free, 1, { brake: 1 });
  const stopped = free.v;
  run(free, 1, {});
  ok(stopped === 0 && free.v > 9, '起点按住刹车能停稳，松刹车不踩踏也会加速');
  const road = await M.world(make(20000, 4500));
  const route = road.track;
  let minGap = Infinity;
  for (let i = 0; i < route.n - 1; i += 0.5) {
    for (const lat of [0, route.hw - 0.1, -route.hw + 0.1, route.hw * 0.7, -route.hw * 0.7]) {
      const p = route.pos(i * route.ds, lat);
      minGap = Math.min(minGap, p.py - road.terrain.heightAt(p.px, p.pz));
    }
  }
  ok(minGap > 0.03, '陡坡、路沿和桥头地形保持在路面下方', `最小间隙 ${minGap.toFixed(2)} m`);
  const invalid = [
    () => mountainRoute(20001),
    () => mountainRoute(219),
    () => encodeTrack({ ...long, drop: -2 }),
    () => encodeTrack({ ...long, drop: Infinity }),
    () => encodeTrack({ ...long, closed: true }),
    () => decodeTrack(encodeTrack({ ...long, distance: 1537 })),
    () => new Track({ ...long, distance: null, pts: [...long.pts, [0, 800]] }, fn),
  ];
  ok(
    invalid.every((f) => {
      try {
        f();
        return false;
      } catch {
        return true;
      }
    }),
    '拒绝非法落差、超长手绘路线、超限及伪造里程',
  );
  const old = { ...TRACKS[0].def };
  ok(
    atob(encodeTrack(old).replace(/-/g, '+').replace(/_/g, '/')).charCodeAt(0) === 1 &&
      decodeTrack(encodeTrack(old)).drop === null,
    '普通路线继续使用旧版分享码',
  );
}
done();
