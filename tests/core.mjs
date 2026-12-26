// 骑行物理、赛道生成、分享码
import { loadSim, ok, done } from './lib.mjs';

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
    '极大落差在分享码和海拔中保留，骑行坡度可控',
  );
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
