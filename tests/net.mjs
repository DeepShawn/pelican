// 服务器与房间：真的启动 server.mjs，用三个客户端走一遍联机流程
import { spawn } from 'child_process';
import { join } from 'path';
import { load, root, ok, done } from './lib.mjs';

const port = 18000 + Math.floor(Math.random() * 2000);
const srv = spawn(process.execPath, [join(root, 'server.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const base = `http://localhost:${port}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await wait(20)) if (f()) return true;
  return false;
};
const fails = async (p) => {
  try {
    await p;
    return '';
  } catch (e) {
    return e.message;
  }
};

try {
  console.log('静态页面');
  const page = await fetch(base + '/');
  ok(
    page.status === 200 && /text\/html/.test(page.headers.get('content-type')) && /<canvas|鹈鹕/.test(await page.text()),
    '首页可以打开',
  );
  const leaks = await Promise.all(
    ['/package.json', '/..%2f..%2fetc%2fpasswd', '/%2e%2e/package.json', '/server.mjs'].map((u) =>
      fetch(base + u).then((r) => r.text()),
    ),
  );
  ok(!leaks.some((t) => /"devDependencies"|root:x:|createServer/.test(t)), '不会把服务器上的其他文件送出去');

  // 让客户端代码以为自己运行在这个网页里
  globalThis.location = { protocol: 'http:', host: `localhost:${port}` };
  const f0 = fetch;
  globalThis.fetch = (u, o) => f0(String(u).startsWith('/') ? base + u : u, o);
  const { Net, available, newCode, cleanCfg } = await load(
    `export { Net, available, newCode, cleanCfg } from './src/net/net.js';`,
  );
  ok(
    ['road', 'gravel', 'retro', 'moto', 'turbo', 'electric', 'nitro'].every((bike) => cleanCfg({ bike }).bike === bike) &&
      ['__proto__', 'x', 42, ['moto']].every((bike) => cleanCfg({ bike }).bike === 'road'),
    '联机支持七款载具，非法车型回退到公路车',
  );

  console.log('进房');
  const ways = await available();
  ok(JSON.stringify(ways).includes('ws'), '页面能自动发现本机服务器');
  const code = newCode();
  const [A, B, C, D] = [new Net(), new Net(), new Net(), new Net()];
  const cfg = { species: 2, bike: 'turbo', paint: 99, hat: -4, hatColor: 'x', scarf: 1 };
  await A.open('ws', code, true, { name: '甲\u202e', cfg }, { track: 'abc' });
  await B.open('ws', code, false, { name: '乙', cfg: { ...cfg, bike: 'nitro' } });
  await C.open('ws', code, false, { name: '丙'.repeat(40), cfg });
  ok(await until(() => [A, B, C].every((n) => n.lobby.players.length === 3)), '三人进房，名单一致');
  const [p, , q] = A.lobby.players;
  ok(
    p.cfg.paint === 7 && p.cfg.hat === 0 && p.cfg.hatColor === 0 && p.name === '甲' && q.name.length <= 12,
    '非法外观和过长的名字会被修正',
  );
  ok(/没有找到/.test(await fails(D.open('ws', 'ZZZZZ', false, { name: 'x' }))), '房间码不对时有明确提示');
  ok(/占用/.test(await fails(new Net().open('ws', code, true, { name: 'x' }))), '不能重复创建同一个房间');

  console.log('开赛');
  A.set({ ai: 2, laps: 3 });
  ok(await until(() => B.lobby.ai === 2 && C.lobby.laps === 3), '房主改规则，所有人同步');
  let started = 0;
  let gone = 0;
  for (const n of [A, B, C]) {
    n.onStart = () => {
      started++;
      setTimeout(() => n.ready(), 50);
    };
    n.onGo = () => gone++;
  }
  B.begin();
  await wait(80);
  ok(started === 0, '只有房主能开赛');
  A.begin();
  ok(await until(() => started === 3 && gone === 3), '全员加载完才一起发车');
  const ids = (n) =>
    n
      .roster()
      .map((r) => r.id)
      .join();
  ok(ids(A) === ids(B) && ids(B) === ids(C) && A.roster().length === 5, '发车顺序一致，含 2 名电脑');
  ok(
    [A, B, C].every((n) => n.roster().every((p) => p.cfg.bike === (p.id === B.me ? 'nitro' : 'turbo'))),
    '联机保留玩家选车，电脑使用房主的涡轮摩托车',
  );
  let got = null;
  B.on('st', (d, f) => (got = [d, f]));
  A.send('st', [[A.me, [1, 2]]], true);
  ok(await until(() => got), '骑行状态能送达');
  ok(
    B.owns(got[1], A.me) && !B.owns(got[1], C.me) && B.owns(A.me, 'ai0') && !B.owns(C.me, 'ai0'),
    '不能冒充别人或电脑骑手发消息',
  );

  console.log('掉线');
  const left = [];
  B.on('left', (id) => left.push(id));
  A.close();
  ok(await until(() => B.host || C.host), '房主离开后，自动由别人接任');
  ok(await until(() => left.length === 3), '房主和他代管的电脑骑手一起离场');
  B.close();
  C.close();
} finally {
  srv.kill();
}
done();
setTimeout(() => process.exit(), 100);
