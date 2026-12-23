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
done();
