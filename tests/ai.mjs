// 电脑对手：各档都能顺利跑完，快慢拉得开；大乱斗里碰撞与跟骑正常
import { loadSim, ok, done } from './lib.mjs';

const { Sim, interact, Brain, LEVELS, TRACKS, world, defaultDef, randomTrack } = await loadSim();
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
const make = (w, level, k = 0) => {
  const s = new Sim(w, { bike: 'road' });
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
  ok(
    T.every(Boolean) && T.every((t, i) => !i || t < T[i - 1] - 3),
    `${def.name}：档位越高越快`,
    LEVELS.map((l, i) => `${l.name} ${T[i].toFixed(0)} 秒`).join('，'),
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
