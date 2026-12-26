// 真实浏览器测试（需要 Playwright）。node tests/browser.mjs race|editor|online
// 渲染改为按需进行，由测试推进比赛时间，这样没有显卡也能很快跑完。
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { join } from 'path';
import { pathToFileURL } from 'url';
import { root, ok, done } from './lib.mjs';

let pw;
for (const from of [join(root, 'package.json'), '/usr/lib/node_modules/x.js', '/usr/local/lib/node_modules/x.js'])
  try {
    pw ??= createRequire(from)('playwright');
  } catch {}
if (!pw) {
  console.log('没有安装 Playwright，跳过浏览器测试（npm i -D playwright && npx playwright install chromium）');
  process.exit(0);
}
const FILE = pathToFileURL(join(root, 'index.html')).href;
const browser = await pw.chromium.launch({
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
});
const errors = [];
async function open(url = FILE, hash = '') {
  const c = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const p = await c.newPage();
  // 两个软件渲染的 WebGL 页面可能还在排空首帧的绘制队列，点击与启动共用等待时限。
  p.setDefaultTimeout(90000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  await p.goto(`${url}?q=low${hash}`, { waitUntil: 'commit' });
  return p;
}
const screen = (p, s) =>
  p.waitForFunction((k) => window.__app && !__app.busy && (__app.state === k || document.body.dataset.screen === k), s, {
    timeout: 90000,
  });
// 手动推进时同时停掉自动帧末的 input.flush()，避免浏览器在按下和物理步之间清除输入。
const freeze = (p) => p.evaluate(() => (__app._tick = () => {}));
const loaded = async (p, mode) => {
  await p.waitForFunction((m) => __app.session?.mode === m && !__app.busy, mode, { timeout: 90000 });
};
/** 不渲染，只推进比赛 */
const run = (p, sec) =>
  p.evaluate(
    (n) => {
      for (let i = 0; i < n && __app.session; i++) {
        __app.session.update(1 / 30);
        __app.hud.update(1 / 30);
        __app.input.flush();
      }
    },
    Math.round(sec * 30),
  );
const S = (p, f) => p.evaluate(`(() => { const S = __app.session, me = S?.me, s = me?.sim; return ${f}; })()`);
const until = async (p, f, max = 200, step = 6) => {
  for (let t = 0; t < max; t += step) {
    await run(p, step);
    if (await S(p, f)) return true;
  }
  return false;
};
const loop = (o) => ({
  v: 1,
  name: '测试短圈',
  pts: [
    [-150, -190],
    [-40, -160],
    [-20, -60],
    [-120, -10],
    [-240, -40],
    [-260, -130],
  ],
  elev: null,
  closed: true,
  biome: 'coast',
  seed: 297,
  width: 7,
  surface: 'asphalt',
  tod: 'noon',
  weather: 'clear',
  laps: 1,
  ramps: true,
  ...o,
});

async function race() {
  const p = await open();
  await screen(p, 'home');
  ok(true, '打开后直接进入首页');
  await freeze(p);
  await p.click('text=车库');
  await screen(p, 'garage');
  const garage = p.locator('.garage .bikes button');
  ok((await garage.count()) === 7, '车库同时保留三款自行车和四款动力车');
  for (const [name, bike] of [
    ['摩托车', 'moto'],
    ['电动车', 'electric'],
    ['涡轮摩托车', 'turbo'],
    ['氮气加速摩托车', 'nitro'],
  ]) {
    await garage.filter({ has: p.getByText(name, { exact: true }) }).click();
    ok(
      await S(p, `s.bikeKey === '${bike}' && me.rider.bike.type === s.bikeKey && s.bike.motor && !me.rider.bike.crank`),
      `${name}预览与动力模型同步`,
    );
  }
  await p.evaluate(() => __app.go('setup', { mode: 'free' }));
  const vehicle = p.getByLabel('载具', { exact: true });
  ok((await vehicle.inputValue()) === 'nitro', '选路线页沿用车库选中的氮气加速摩托车');
  await p.evaluate(() => __app.ride({ mode: 'free', def: __app.world.def }));
  await loaded(p, 'free');
  await p.keyboard.down('KeyW');
  await p.keyboard.down('ShiftLeft');
  await run(p, 1);
  await p.keyboard.up('ShiftLeft');
  await p.keyboard.up('KeyW');
  ok(
    (await S(p, 's.sprinting && s.charge < .75 && s.stamina === 100 && me.rider.bike.plumes.visible')) &&
      (await p.textContent('.power')).includes('氮气喷射'),
    'Shift 喷射，喷焰和氮气表同步',
  );
  await run(p, 0.2);
  ok(await S(p, '!s.sprinting && !me.rider.bike.plumes.visible'), '松手时关闭喷焰');
  await p.evaluate(() => {
    __app.input.touch.active = true;
    __app.input.touch.thr = 1;
    __app.hud.show();
  });
  const bolt = p.locator('.tb.spr');
  await bolt.hover();
  await p.mouse.down();
  await run(p, 0.2);
  await p.mouse.up();
  ok(
    (await S(p, 's.sprinting && s.charge < .65')) && (await bolt.getAttribute('aria-label')) === '氮气喷射',
    '触屏闪电键也能启动喷射',
  );
  await p.evaluate(() => {
    __app.input.touch.active = false;
    return __app.go('setup', { mode: 'free' });
  });
  await vehicle.selectOption('road');
  ok(await S(p, "s.bikeKey === 'road' && !!me.rider.bike.crank"), '出发前可换回自行车');
  await p.evaluate(() => __app.go('home'));
  await p.click('text=竞速');
  await screen(p, 'setup');
  ok((await p.locator('.setup canvas').count()) >= 3, '选路线页列出内置路线');
  const hint = p.locator('.ai-guide');
  const previousHint = await hint.textContent();
  await p.getByRole('radio', { name: '传奇' }).click();
  ok((await hint.textContent()) !== previousHint, '对手水平说明随档位更新');
  await p.getByRole('radio', { name: '标准' }).click();
  await p.evaluate((d) => __app.ride({ mode: 'race', def: d, laps: 1, ai: 4, level: 1, items: true }), loop());
  await loaded(p, 'race');
  await run(p, 9);
  ok(await S(p, "S.phase === 'race' && s.v < 1"), '倒计时后发车，不踩就不走');
  await p.keyboard.down('KeyW');
  await run(p, 4);
  await p.keyboard.up('KeyW');
  ok((await S(p, 's.v')) > 5, '按住 W 骑起来', `${((await S(p, 's.v')) * 3.6).toFixed(0)} km/h`);
  await p.evaluate(() => (__app.session.auto = true));
  ok(await until(p, "S.phase === 'done' || __app.state === 'results'"), '跑完全程');
  await run(p, 7);
  await p.waitForSelector('.results .res li', { timeout: 10000 });
  ok((await p.locator('.results .res li').count()) === 5, '结算列出 5 名骑手', await p.textContent('.results h2'));

  await p.evaluate((d) => __app.ride({ mode: 'trial', def: d, laps: 1 }), loop());
  await loaded(p, 'trial');
  await p.evaluate(() => (__app.session.auto = true));
  ok(await until(p, "__app.state === 'results'"), '计时赛跑完', await p.textContent('.results h2'));
  await p.click('text=再来一局');
  await loaded(p, 'trial');
  ok(await S(p, '!!S.ghost'), '第二次有自己的幽灵陪跑');

  const tree = await p.evaluate(() => {
    const { session: S, hud } = __app,
      s = S.me.sim,
      w = S.w,
      t = w.track;
    hud.show();
    const cyan = () => {
      hud._mini();
      const c = hud.e.mini,
        pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i] < 95 && pixels[i + 1] > 240 && pixels[i + 2] > 215 && pixels[i + 3] > 170) return true;
      return false;
    };
    // 从路边朝实际生成的树干骑行。等待时间要超过比赛的离路自动复位阈值。
    for (const h of w.veg.trees) {
      if (h.sp >= w.veg.rockSp || h.y < 2 || w.hit(h.x, h.z, 0.1, h.y) !== h || !h.tree) continue;
      const a = t.locate(h.x, h.z);
      if (a.bridge || Math.abs(a.lat) < 12 || Math.abs(a.lat) > 24) continue;
      const d = Math.hypot(h.x - a.x, h.z - a.z),
        dx = (h.x - a.x) / d,
        dz = (h.z - a.z) / d;
      const x = h.x - 3 * dx,
        z = h.z - 3 * dz,
        y = w.terrain.heightAt(x, z);
      if (Math.abs(y - h.y) > 0.6 || w.hit(x, z, 1, y)) continue;
      s.place(a.s);
      Object.assign(s, { x, y, z, v: 12, vx: 12 * dx, vz: 12 * dz, yaw: Math.atan2(-dx, -dz), ghostT: 0, prog: a.s });
      w.ground(x, z, y + 0.3, s.gi);
      for (let i = 0; i < 60 && !s.crash; i++) s.step(1 / 120, {});
      if (s.crashKind !== 'tree') continue;
      const fall = [s.x, s.z];
      for (let i = 0; i < 1440; i++) {
        s.step(1 / 120, { brake: 1 });
        if (i % 4 === 3) S._rules(1 / 30, 1 / 30);
      }
      const result = { here: !s.crash && !s.onRoad && Math.hypot(s.x - fall[0], s.z - fall[1]) < 1, arrow: cyan() };
      S.respawnMe();
      result.back = s.onRoad && !cyan();
      return result;
    }
    return {};
  });
  ok(tree.here, '计时赛撞到树干后停留 12 秒仍在原处');
  ok(tree.arrow && tree.back, '离路时小地图有青色方向箭头，手动回到赛道后消失');

  await p.evaluate((d) => __app.ride({ mode: 'free', def: d }), loop({ tod: 'dusk' }));
  await loaded(p, 'free');
  await run(p, 2);
  await p.keyboard.press('KeyZ');
  await run(p, 25);
  ok((await S(p, 's.prog')) > 100, '休闲模式可以自动骑行', `${(await S(p, 's.prog')).toFixed(0)} m`);
  await p.keyboard.press('KeyT');
  await p.keyboard.press('Escape');
  await p.waitForSelector('text=继续', { timeout: 5000 });
  ok(await p.evaluate(() => __app.session.paused), 'Esc 暂停');
  await p.getByRole('button', { name: '设置', exact: true }).click();
  await p.getByRole('switch', { name: '明信片弹窗' }).click();
  await p.getByRole('button', { name: '返回', exact: true }).click();
  const silent = await p.evaluate(() => {
    const a = __app,
      S = a.session,
      s = S.me.sim,
      c = S.cards[0];
    c.got = false;
    s.place(c.s, 0, 4);
    const before = S.score.cards;
    S._freeRules();
    a._card(a.cardQ, S);
    a.cardQ = null;
    return (
      !JSON.parse(localStorage.getItem('tour-de-pelican:settings')).postcardPopup &&
      !document.querySelector('.pc') &&
      !a.flash &&
      S.score.cards > before &&
      JSON.parse(localStorage.getItem('tour-de-pelican:cards'))[0].title === c.title
    );
  });
  ok(silent, '关闭明信片弹窗后保留设置、计数和照片，不弹窗也不闪光');

  // 假装插上一个标准手柄：0 是 A，6 是 LT，7 是 RT
  await p.click('text=继续');
  await p.keyboard.press('KeyZ');
  await p.evaluate(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    window.pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
    navigator.getGamepads = () => [window.pad];
  });
  const btn = (i, v) => p.evaluate(([i, v]) => (window.pad.buttons[i] = { pressed: v > 0.5, value: v }), [i, v]);
  await btn(6, 1);
  await run(p, 6);
  const slow = await S(p, 's.v');
  await btn(6, 0);
  await btn(7, 1);
  await run(p, 4);
  const fast = await S(p, 's.v');
  await p.evaluate(() => (window.pad.axes[0] = 0.7));
  await run(p, 0.5);
  const lean = await S(p, 's.lean');
  await p.evaluate(() => (window.pad.axes[0] = 0));
  await run(p, 0.8);
  await btn(0, 1);
  await run(p, 0.15);
  const air = await S(p, 's.air');
  ok(
    slow < 1.5 && fast > 4 && lean > 0.03 && air,
    '手柄能刹车、踩踏、转向、起跳',
    `${(slow * 3.6).toFixed(0)} → ${(fast * 3.6).toFixed(0)} km/h，右倾 ${((lean * 180) / Math.PI).toFixed(0)}°`,
  );
  await btn(0, 0);
  await run(p, 0.05);
  await btn(0, 1);
  await run(p, 1.45);
  ok(await S(p, 's.air && s.flaps >= 6'), '手柄在空中再按住 A 能连续扑翼');
  await p.evaluate(() => {
    navigator.getGamepads = () => [];
    return __app.go('setup', { mode: 'race' });
  });
  await p.getByRole('radio', { name: '速降专项赛' }).click();
  ok((await p.locator('.downhill .card').count()) === 2, '初始专项赛列出两条内置速降路线');
  await p.locator('.card').filter({ hasText: '雪线坠海' }).click();
  await p.getByRole('button', { name: '出发' }).click();
  await loaded(p, 'downhill');
  await run(p, 9);
  ok(
    (await S(p, 's.thr === 0 && s.v > 1 && s.speedRate > 0.9')) && (await p.locator('.hud .gr').textContent()).includes('m/s²'),
    '倒计时结束后无动力滑行加速，仪表显示加速度',
  );
  await p.evaluate(() => (__app.session.auto = true));
  const done = await until(p, "__app.state === 'results'", 260);
  ok(
    done &&
      (await S(p, 'S.splits.length === 2 && S.splits[0] < S.splits[1] && S.splits[1] < me.fin')) &&
      (await p.locator('.results').textContent()).includes('计时点 2'),
    '速降完赛，结算显示两个计时点',
  );
  await p.click('text=再来一局');
  await loaded(p, 'downhill');
  ok(await S(p, '!!S.ghost'), '速降重赛会加载自己的幽灵');
  await p.evaluate(() => __app.go('setup', { mode: 'free' }));
  await p.locator('.card').filter({ hasText: '双岛回廊' }).click();
  const tube = p.getByRole('switch', { name: '水下隧道' });
  ok((await tube.getAttribute('aria-checked')) === 'false', '双岛回廊默认走桥');
  await tube.click();
  await p.getByRole('button', { name: '出发' }).click();
  await loaded(p, 'free');
  await p.evaluate(() => {
    const S = __app.session,
      t = S.w.track;
    S.me.sim.place(((t.tube.first + t.tube.last) * t.ds) / 2, 0, 8);
    S.rig.reset();
    S.auto = true;
  });
  await run(p, 2);
  await p.evaluate(() => __app.draw(__app.session.cam, 1 / 30));
  ok(await S(p, 's.gi.tunnel && !s.afloat && s.v > 2 && s.y < -7 && S.cam.position.y < 0'), '隧道内镜头在水下，骑手可正常骑行');
  const reef = await p.evaluate(() => {
    const { w, cam } = __app.session,
      t = w.track;
    const find = (name) => w.road.group.getObjectByName(name);
    const glass = find('tunnel-glass'),
      fish = find('shoal');
    const result = {
      layers:
        glass.material.transparent &&
        !glass.material.depthWrite &&
        fish.material.depthWrite &&
        glass.renderOrder > w.water.mesh.renderOrder &&
        find('limestone').count > 0,
      count: 0,
      outside: true,
      moving: false,
    };
    // 固定镜头采样完整的游动周期，圆弧上的鱼群应留在玻璃外。
    const initial = fish.instanceMatrix.array.slice(12, 15);
    for (let time = 0; time <= 56; time += 2) {
      w.road.updateReef(time, cam);
      for (const mesh of [fish, find('manta')]) {
        const data = mesh.instanceMatrix.array;
        for (let i = 0; i < mesh.count; i++) {
          const k = 16 * i + 12,
            y = data[k + 1];
          const pos = t.locate(data[k], data[k + 2]);
          result.count++;
          result.outside &&= y < 0 && (Math.abs(pos.lat) > t.tube.radius + 0.5 || y > pos.y + t.tube.wall + t.tube.arch + 0.35);
        }
      }
      if (fish.count && Math.hypot(fish.instanceMatrix.array[12] - initial[0], fish.instanceMatrix.array[14] - initial[2]) > 0.1)
        result.moving = true;
    }
    w.road.updateReef(w.time, cam);
    return result;
  });
  ok(reef.layers, '水面、礁石和鱼先渲染，透明玻璃保留背后的实景');
  ok(reef.count > 0 && reef.moving && reef.outside, '鱼群游动时保持在水面下和玻璃外', reef.count + ' 次采样');
  const light = await p.evaluate(() => {
    const { renderer, session } = __app;
    const { cam, w, me } = session;
    const { road } = w;
    const uniforms = road.mat.userData.shader.uniforms;
    const atlas = uniforms.uCausticAtlas.value;
    const target = atlas.renderTarget;
    const read = () => {
      const data = new Uint8Array(4 * target.width * target.height);
      renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, data);
      return data;
    };
    // 读取实际渲染结果，空贴图、静态噪声和整片过曝光都会使断言失败。
    const start = uniforms.uTime.value;
    const old = renderer.getRenderTarget();
    const first = read();
    const reused = !road.updateCaustics(renderer, cam);
    uniforms.uTime.value += 0.25;
    road.updateCaustics(renderer, cam);
    const second = read();
    let bright = 0,
      dark = 0,
      changed = 0;
    for (let i = 0; i < first.length; i += 4) {
      if (first[i] > 100) bright++;
      if (first[i] < 48) dark++;
      if (Math.abs(first[i] - second[i]) > 15) changed++;
    }
    const inactive = [uniforms.uNight, uniforms.uWet].every((u) => {
      uniforms.uTime.value += 1;
      const before = u.value;
      u.value = 1;
      const skipped = !road.updateCaustics(renderer, cam);
      u.value = before;
      return skipped;
    });
    uniforms.uTime.value = start;
    road.updateCaustics(renderer, cam);
    const ribs = road.group.getObjectByName('tunnel-ribs');
    const rider = me.rider.bird.mat.userData.shader.uniforms;
    const n = target.width * target.height;
    return {
      dynamic: bright > n * 0.01 && dark > n * 0.3 && changed > n * 0.1,
      shared:
        ribs.material.userData.shader.uniforms.uCausticAtlas.value === atlas &&
        rider.uCausticAtlas.value === atlas &&
        rider.uTubeOrigin.value.w === 1,
      valid: renderer.getRenderTarget() === old && renderer.getContext().getError() === 0,
      reused,
      inactive,
      changed,
    };
  });
  ok(light.dynamic && light.shared && light.valid, '路面、拱架、骑手共用随波面变化的折射光', light.changed + ' 个像素变化');
  ok(light.reused && light.inactive, '同一帧只投光一次，雨天和月夜跳过水纹计算');
  const pier = await p.evaluate(() => {
    const w = __app.world,
      t = w.track;
    return w.road.piers.some(([i, top, base]) => {
      const x = t.x[i],
        z = t.z[i];
      return !!w.props.hit(x, z, 0.3, (top + base) / 2) && !w.props.hit(x, z, 0.3, t.y[i]);
    });
  });
  ok(pier, '桥墩下方有实体碰撞，桥面不被桥墩挡住');
  // 两次按下之间没有物理步，自动骑行仍接收起跳和扑翼。
  await p.keyboard.press('Space');
  await p.evaluate(() => {
    __app.session.acc = 0;
    __app.session.update(1 / 480);
    __app.input.flush();
  });
  await p.keyboard.down('Space');
  await run(p, 1.45);
  await p.keyboard.up('Space');
  const flight = await S(p, '({ air: s.air, flaps: s.flaps, tunnel: s.gi.tunnel, headroom: S.w.ceiling(s.x,s.z,s.gi) - s.y })');
  ok(
    flight.air && flight.flaps >= 6 && flight.tunnel && flight.headroom >= 0,
    '高刷新率下自动骑行可连拍，隧道拱顶限制高度',
    `${flight.flaps} 拍，剩余净空 ${flight.headroom.toFixed(2)} m`,
  );
  await p.evaluate(() => {
    const s = __app.session.me.sim;
    s.place(s.s, 0, 7);
    s.stamina = 100;
    __app.hud.enableTouch();
  });
  const wings = p.getByRole('button', { name: '跳跃与扑翼' });
  await wings.click();
  await run(p, 0.1);
  await wings.click();
  await wings.click();
  await run(p, 0.4);
  ok(await S(p, 's.air && s.flaps === 2'), '触屏翅膀按钮能保留同一画面帧内的两次按下');
}

async function editor() {
  const p = await open();
  await screen(p, 'home');
  await freeze(p);
  await p.evaluate(() => __app.go('editor'));
  await p.waitForSelector('.emap');
  await p.waitForTimeout(400);
  const b = await p.locator('.emap').boundingBox();
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const P = Array.from({ length: 80 }, (_, i) => {
    const a = (i / 79) * 6.2;
    const r = 110 + 30 * Math.sin(a * 3);
    return [cx + Math.cos(a) * r * 1.3, cy + Math.sin(a) * r];
  });
  await p.mouse.move(...P[0]);
  await p.mouse.down();
  for (const q of P) await p.mouse.move(...q);
  await p.mouse.up();
  await p.waitForTimeout(300);
  const info = () =>
    p.evaluate(() => ({
      n: __app.editor.def.pts.length,
      closed: __app.editor.def.closed,
      len: __app.editor.track?.len || 0,
      bad: __app.editor.bad,
      elev: __app.editor.def.elev,
    }));
  const a = await info();
  ok(
    a.closed && a.n > 6 && a.len > 500 && !a.bad,
    '用鼠标画一圈，立刻生成闭合路线',
    `${a.n} 个控制点，${(a.len / 1000).toFixed(2)} km`,
  );
  await p.locator('.epf').scrollIntoViewIfNeeded();
  const e = await p.locator('.epf').boundingBox();
  await p.mouse.move(e.x + e.width * 0.4, e.y + e.height * 0.6);
  await p.mouse.down();
  await p.mouse.move(e.x + e.width * 0.4, e.y + 14, { steps: 5 });
  await p.mouse.up();
  await p.waitForTimeout(200);
  ok(
    (await info()).elev?.some((v) => v > 3),
    '在海拔图上拖一下就能堆出山坡',
  );
  await p.keyboard.press('Control+z');
  await p.waitForTimeout(150);
  ok(!(await info()).elev?.some((v) => v > 3), 'Ctrl+Z 撤销');
  await p.keyboard.press('Control+y');
  await p.getByLabel('路线名字').fill('测试弯道');
  await p.getByRole('button', { name: '保存', exact: true }).click();
  await p.waitForTimeout(200);
  ok(
    (await p.evaluate(() => localStorage.getItem('tour-de-pelican:routes') || '')).includes('测试弯道') ||
      (await p.evaluate(() => JSON.parse(localStorage.getItem('tour-de-pelican:routes') || '[]').length)) === 1,
    '路线存进"我的路线"',
  );
  await p.click('text=试骑');
  await loaded(p, 'free');
  await p.evaluate(() => (__app.session.auto = true));
  await run(p, 14);
  ok(
    (await S(p, 's.prog')) > 40 && (await S(p, 's.onRoad')),
    '自己画的路马上能骑',
    `骑了 ${(await S(p, 's.prog')).toFixed(0)} m`,
  );
  // 分享链接：换一个全新的浏览器打开
  const code = await p.evaluate(() => __app.codec.encodeTrack(__app.lastRide.def));
  const q = await open(FILE, `#t=${code}`);
  await q.waitForFunction(() => window.__app && !__app.busy && document.body.innerText.includes('测试弯道'), null, {
    timeout: 90000,
  });
  ok(true, '朋友打开分享链接能看到同一条路线', `${code.length} 个字符`);
  await freeze(q);
  await q.evaluate(() => __app.go('editor', { def: __app.tracks.find((e) => e.id === 'lagoon-1').def }));
  await q.getByRole('switch', { name: '水下隧道' }).click();
  await q.waitForFunction(() => __app.editor.track?.tunnel);
  ok(
    (await q.locator('.bio button').count()) === 8 && (await q.evaluate(() => __app.editor.track.minY)) < -8,
    '八种地貌可选，编辑器里能开启水下隧道',
  );
  await q.keyboard.press('Control+z');
  await q.waitForFunction(() => __app.editor.track && !__app.editor.track.tunnel);
  ok((await q.getByRole('switch', { name: '水下隧道' }).getAttribute('aria-checked')) === 'false', '撤销后恢复原桥面');
  const drop = q.getByLabel('自定义落差（米）'),
    km = q.getByLabel('生成里程（公里）');
  await drop.fill('1234.5');
  await q.waitForFunction(() => __app.editor.track?.drop === 1234.5 && !__app.editor.track.closed);
  await km.fill('20.001');
  const generate = q.getByRole('button', { name: '生成', exact: true });
  await generate.click();
  ok(await q.evaluate(() => !__app.editor.def.distance && !__app.editor.kmInput.checkValidity()), '超过 20 公里不会覆盖原路线');
  await km.fill('20');
  await generate.click();
  await q.waitForFunction(() => __app.editor.track?.finishS - __app.editor.track?.startS === 20000);
  ok((await q.locator('.route-guide').textContent()).includes('长距离'), '编辑器实时说明难度依据');
  await q.keyboard.press('Control+z');
  await q.waitForFunction(() => !__app.editor.def.distance && __app.editor.track?.drop === 1234.5);
  await q.keyboard.press('Control+y');
  await q.waitForFunction(() => __app.editor.def.distance === 20000);
  ok((await drop.inputValue()) === '1234.5' && (await km.inputValue()) === '20', '生成长路线能撤销和重做，保留自定义落差');
  await q.getByLabel('路线名字').fill('二十公里测试');
  await q.getByRole('button', { name: '保存并进入速降专项赛' }).click();
  await q.waitForSelector('.downhill .card[aria-pressed="true"]');
  const stats = await q.locator('.detail .stats').textContent();
  await q.locator('.detail .route-guide summary').click();
  const guide = await q.locator('.detail .route-guide').innerText();
  ok(
    guide.includes('1236.6 m → 2.1 m') && guide.includes('20040 m') && guide.includes('平均坡度 -6.2%'),
    '赛前说明列明起终海拔、平均坡度与沿坡里程',
  );
  await q.getByRole('radio', { name: '细雨' }).click();
  ok((await q.locator('.detail .route-guide').innerText()).includes('雨天湿滑'), '切换细雨后更新路线难度说明');
  ok(
    (await q.locator('.downhill .card[aria-pressed="true"]').textContent()).includes('二十公里测试') &&
      stats.includes('20.0 km') &&
      stats.includes('1234.5 m'),
    '已保存的路线能直接参赛，赛前里程和落差正确',
  );
  await q.getByRole('button', { name: '自定义速降' }).click();
  await q.waitForFunction(() => __app.editor?.track?.drop === 1234.5);
  await drop.fill('');
  await q.waitForFunction(
    () => __app.editor.def.drop === null && __app.editor.track?.drop !== 1234.5 && !__app.editor.track?.altitude,
  );
  ok(await q.getByRole('button', { name: '保存并进入速降专项赛' }).isHidden(), '清空落差即可恢复自然地形');
}

async function online() {
  const port = 20000 + Math.floor(Math.random() * 2000);
  const srv = spawn(process.execPath, [join(root, 'server.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise((r) => srv.stdout.once('data', r));
    const url = `http://localhost:${port}/`;
    const [A, B] = await Promise.all([open(url), open(url)]);
    await Promise.all([screen(A, 'home'), screen(B, 'home')]);
    await Promise.all([freeze(A), freeze(B)]);
    for (const [p, name] of [
      [A, '阿鹈'],
      [B, '小鹕'],
    ]) {
      await p.click('text=联机对抗');
      await p.fill('input[aria-label="名字"]', name);
      await p.click('.way button:has-text("本机服务器")');
    }
    await A.click('text=新建房间');
    const code = await A.textContent('.codebox b');
    await B.fill('.code', code);
    await B.click('.cr .btn');
    await B.waitForSelector('.codebox b', { timeout: 15000 });
    ok((await A.evaluate(() => __app.net.lobby.players.length)) === 2, '凭房间码进房', code);
    await A.evaluate((d) => __app.net.set({ track: __app.codec.encodeTrack(d), laps: 1, ai: 1 }), loop());
    await A.waitForTimeout(300);
    await B.click('text=准备好了');
    await A.waitForTimeout(300);
    await A.click('text=开赛');
    await Promise.all([loaded(A, 'online'), loaded(B, 'online')]);
    await Promise.all([A, B].map((p) => p.waitForFunction(() => __app.session.phase !== 'wait', null, { timeout: 60000 })));
    ok(true, '两边都加载完才一起发车');
    // 比赛时间推进得比真实时间快得多，所以每一轮都要等对方收到最新状态，否则看上去会落后好几秒
    const heard = (p, t) =>
      p.evaluate(async (t) => {
        const late = () => __app.session?.R.some((e) => e.remote && !(e.sim.buf.at(-1)?.t >= t));
        for (let i = 0; i < 100 && late(); i++) await new Promise((r) => setTimeout(r, 5));
      }, t);
    const both = async (sec) => {
      for (let t = 0; t < sec; t += 0.5) {
        await Promise.all([run(A, 0.5), run(B, 0.5)]);
        const [ta, tb] = await Promise.all([A, B].map((p) => S(p, 'S?.t ?? 0')));
        await Promise.all([heard(A, tb - 0.11), heard(B, ta - 0.11)]);
      }
    };
    await both(6);
    await Promise.all([A, B].map((p) => p.evaluate(() => (__app.session.auto = true))));
    await both(9);
    await Promise.all([run(A, 0.034), run(B, 0.034)]);
    const at = (p) => S(p, 'S.R.map((e) => [e.name, e.sim.prog])').then(Object.fromEntries);
    const [a, b] = [await at(A), await at(B)];
    const names = Object.keys(a);
    ok(
      names.length === 3 && names.every((n) => Math.abs(a[n] - b[n]) < 4) && a['阿鹈'] > 25,
      '两块屏幕上每个人的位置一致',
      names.map((n) => `${n} ${a[n].toFixed(1)}/${b[n].toFixed(1)} m`).join('，'),
    );
    await A.evaluate(() => {
      const e = __app.session.me;
      e.sim.item = 'ink';
      __app.session.useItem(e);
    });
    await both(1.5);
    ok((await S(B, 's.ink')) > 0 || (await S(B, 's.prog')) < (await S(A, 's.prog')), '道具能打到对方');
    let fin = false;
    for (let i = 0; i < 30 && !fin; i++) {
      await both(5);
      fin = (await Promise.all([A, B].map((p) => p.evaluate(() => __app.state === 'results')))).every(Boolean);
    }
    ok(fin, '双方都看到结算');
    const order = (p) => S(p, 'S.result().list.map((r) => r.name).join()');
    ok((await order(A)) === (await order(B)), '两边名次一致', await order(A));
    await B.click('text=回到房间');
    await A.click('text=回到房间');
    await Promise.all([screen(A, 'lobby'), screen(B, 'lobby')]);
    ok(true, '可以回到房间再来一局');
    await A.evaluate(() => __app.leaveNet());
    await B.waitForFunction(() => __app.net?.host, null, { timeout: 10000 });
    ok(true, '房主离开后对方接任房主');
  } finally {
    srv.kill();
  }
}

const part = process.argv[2] || 'race';
console.log({ race: '竞速、计时与休闲', editor: '画路线与分享', online: '两人联机' }[part]);
try {
  await { race, editor, online }[part]();
} catch (e) {
  ok(false, '流程中断', e.stack.slice(0, 700));
}
ok(!errors.length, '全程没有报错', errors.slice(0, 3).join(' | '));
await browser.close();
done();
