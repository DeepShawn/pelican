// 电脑对手：各档都能顺利跑完，快慢拉得开；大乱斗里碰撞与跟骑正常
import { loadSim, ok, done } from './lib.mjs';

const { Sim, interact, Brain, LEVELS, TRACKS, world, defaultDef, randomTrack, mountainRoute, medalTimes } = await loadSim();
const DT = 1 / 120;

function race(w, riders, maxT = 420) {
  const L = w.track.len;
  riders.forEach((s, k) => {
    s.place(L - 6 - k * 2.6, k % 2 ? 1.3 : -1.3, 0);
    s.prog = -6 - k * 2.6;
    s.fin = 0;
    s.draftT = 0;
  });
  for (let t = 0; t < maxT && riders.some((s) => !s.fin); t += DT) {
    for (const s of riders) {
      s.step(DT, s.brain.think(DT, riders, 0));
      if (s.draft > 0.3) s.draftT += DT;
      if (!s.fin && s.prog >= L) s.fin = t;
    }
    interact(riders, DT);
  }
}
const make = (w, level, k = 0, bike = 'road') => {
  const s = new Sim(w, { bike });
  s.brain = new Brain(s, { level, seed: 5 + k });
  return s;
};

console.log('档位快慢');
for (const id of ['coast-1', 'spring-2']) {
  const { def } = TRACKS.find((t) => t.id === id);
  const w = await world(def);
  const list = LEVELS.map((lv) => {
    const s = make(w, lv);
    race(w, [s]);
    return s;
  });
  const T = list.map((s) => s.fin);
  if (id === 'coast-1') {
    for (const bike of ['moto', 'electric', 'turbo', 'nitro']) {
      const s = make(w, LEVELS[1], 0, bike);
      race(w, [s]);
      ok(
        s.fin > 0 && s.fin < T[1] && s.stats.crash === 0,
        `${s.bike.name}电脑骑手能安全完赛且快过同档自行车`,
        `${s.fin.toFixed(1)} 秒，摔倒 ${s.stats.crash} 次`,
      );
    }
  }
  ok(
    T.every(Boolean) && T.every((t, i) => !i || t < T[i - 1] - 3),
    `${def.name}：档位越高越快`,
    LEVELS.map((l, i) => `${l.name} ${T[i].toFixed(0)} 秒`).join('，'),
  );
}

console.log('速降与水下隧道');
for (const id of ['meadow-1', 'fjord-1', 'lagoon-1', 'pelican']) {
  const { def } = TRACKS.find((e) => e.id === id);
  const w = await world({ ...def, tunnel: true }),
    t = w.track;
  const s = make(w, LEVELS[1]);
  if (t.closed) {
    const i = t.tube.first + Math.round(70 / t.ds);
    const a = w.ground(t.x[i], t.z[i], 0.19, { water: true });
    ok(a.water && !a.tunnel, `${def.name}从水面穿过隧道上方不会被带入车道`);
  } else {
    ok(t.drop > 130 && t.ascent === 0 && t.splits.length === 2, `${def.name}全程下坡，有两个计时点`);
  }
  s.place(t.wrapS(t.startS - 5));
  s.prog = -5;
  let inside = 0;
  for (let i = 0; i < 360 / DT && s.prog < t.finishS - t.startS; i++) {
    s.step(DT, s.brain.think(DT, [s]));
    if (s.gi.tunnel) inside += DT;
    if (s.afloat || !s.onRoad || s.stats.crash) break;
  }
  ok(
    s.prog >= t.finishS - t.startS && (t.closed ? inside > 10 : s.stats.top > 20),
    `${def.name}全程没有摔车或冲出路面`,
    t.closed ? `水下 ${inside.toFixed(1)} 秒` : `最高 ${Math.round(s.stats.top * 3.6)} km/h`,
  );
}

for (const drop of [180, 4500]) {
  const w = await world(defaultDef({ ...mountainRoute(20000), biome: 'meadow', drop, ramps: false }));
  const t = w.track,
    s = make(w, LEVELS[1]);
  s.place(t.startS - 5);
  s.prog = -5;
  let time = 0;
  for (; time < 2000 && s.prog < t.finishS - t.startS; time += DT) {
    s.step(DT, s.brain.think(DT, [s]));
    if (!s.onRoad || s.stats.crash || s.events.some((e) => e.type === 'respawn')) break;
    s.events.length = 0;
  }
  ok(s.prog >= 20000, `落差 ${drop} 米的 20 公里速降全程没有摔车、离开路面或重生`, Math.round(time) + ' 秒');
  const [gold, silver, bronze] = medalTimes(t, 1, true);
  ok(
    gold < silver && silver < bronze && time <= bronze && time > gold * 0.9,
    '奖牌目标与标准骑手实测时间相符',
    `${Math.round(gold)}–${Math.round(bronze)} 秒`,
  );
}

console.log('八人混战');
{
  const { def } = TRACKS.find((t) => t.id === 'coast-2');
  const w = await world(def);
  const list = Array.from({ length: 8 }, (_, k) => make(w, LEVELS[2], k));
  race(w, list);
  const crashes = list.reduce((a, s) => a + s.stats.crash, 0);
  ok(
    list.every((s) => s.fin),
    '全员完赛',
    `${Math.min(...list.map((s) => s.fin)).toFixed(0)}–${Math.max(...list.map((s) => s.fin)).toFixed(0)} 秒`,
  );
  ok(crashes < 10, '不会一路连环撞车', `共摔 ${crashes} 次`);
  ok(
    list.some((s) => s.draftT > 5),
    '会利用跟骑减小风阻',
    `最长跟骑 ${Math.max(...list.map((s) => s.draftT)).toFixed(0)} 秒`,
  );
}

console.log('陌生路线');
for (const [biome, seed] of [
  ['alpine', 11],
  ['desert', 12],
]) {
  const w = await world(defaultDef({ biome, seed, pts: randomTrack(seed) }));
  const s = make(w, LEVELS[3]);
  race(w, [s]);
  ok(
    s.fin > 0 && s.stats.crash < 4,
    `${w.biome.name}随机路线：电脑能自己跑完`,
    `${(w.track.len / 1000).toFixed(1)} km，${s.fin.toFixed(0)} 秒，摔 ${s.stats.crash} 次`,
  );
}
done();
