// Headless checks on the exact HTML extracted from the signed APK. Mock the
// Android UI bridge only. The release code, GL renderer and editor are real.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { readFileSync, mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const dir = join(import.meta.dirname, '..');
mkdirSync(join(dir, 'build/test'), { recursive: true });
const html = execFileSync('unzip', ['-p', join(dir, 'build/Tour-de-Pelican-2.0.0.apk'), 'assets/index.html'], { maxBuffer: 8e6 });
assert.deepEqual(html, readFileSync(join(dir, 'build/assets/index.html')));
const browser = await chromium.launch({
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    // The isolated test host has no multicast DNS. Use local ICE candidates in this browser only.
    '--disable-features=WebRtcHideLocalIpsWithMdns',
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 854, height: 480 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Phone Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36',
  });
  const url = 'https://appassets.androidplatform.net/game/';
  const errors = [];
  page.on('pageerror', (e) => {
    console.log('error', e.message.slice(0, 150));
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text());
      console.log('error', m.text().slice(0, 130));
    }
  });
  page.setDefaultTimeout(180000);
  await page.route('**/*', (r) =>
    r.request().url() === url
      ? r.fulfill({
          body: html,
          contentType: 'text/html; charset=utf-8',
          headers: {
            'content-security-policy':
              "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src blob: data:; worker-src blob:; connect-src https://0.peerjs.com wss://0.peerjs.com; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'none'",
          },
        })
      : r.abort(),
  );
  await page.addInitScript(() => {
    // Simulate supported WebViews that predate these methods.
    delete Object.hasOwn;
    delete Array.prototype.at;
    globalThis.PelicanAndroid = {
      previous: () =>
        JSON.stringify({
          me: { bike: 'nitro', paint: 5, species: 0 },
          options: { track: 'lagoon-1', tunnel: true },
          last: { track: 'lagoon-1', sub: 'race', level: 1, items: true, ai: 3, laps: 1 },
          settings: { postcardPopup: false },
        }),
      ready: (quality) => {
        window.menu = quality;
      },
      read: (k) => localStorage.getItem(k),
      save: (k, v) => {
        localStorage.setItem(k, v);
        return true;
      },
      remove: (k) => localStorage.removeItem(k),
      graphicsError: () => {
        if (!globalThis.FinalizationRegistry) window.compatPrompt = true;
        else throw Error('WebGL 2 missing');
      },
      copy: (s) => (window.copied = s),
      archive: () => (window.archived = true),
      exportPhoto: (name, data) => {
        window.saved = name;
        setTimeout(() => window.pelicanPhoto(true), 1);
      },
    };
  });
  const pairing = process.argv.includes('--p2p') ? await import('./p2p.mjs') : null;
  if (pairing) await pairing.mockSignals(page);
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.menu);
  await page.waitForTimeout(850);
  const snap = async (name) => page.screenshot({ path: join(dir, 'build/test/' + name + '.jpg'), quality: 91, type: 'jpeg' });
  await snap('home');
  assert.equal(await page.evaluate(() => __app.session.me.rider.bike.type), 'nitro');
  await page.evaluate(() => {
    __app._tick = () => {};
  });
  assert.equal(await page.evaluate(() => __app.renderer.getContext().getError()), 0);
  console.log('PASS mobile 3D home, v1.0 vehicle');
  await page.getByText('休闲骑行', { exact: true }).first().tap();
  await page.waitForSelector('.setup');
  assert.equal(await page.getByRole('switch', { name: '水下隧道' }).getAttribute('aria-checked'), 'true');
  await page.evaluate(() => window.pelicanBack());
  await page.waitForSelector('.home');
  await page.locator('[aria-label="设置"]').first().tap();
  await page.waitForSelector('.settings');
  for (const q of ['精致', '极致', '流畅', '均衡'])
    assert.ok(await page.locator('.settings').getByText(q, { exact: true }).count());
  await snap('quality');
  await page.evaluate(() => window.pelicanBack());
  await page.waitForSelector('.home');
  await page.getByText('绘制路线', { exact: true }).tap();
  await page.waitForSelector('.emap');
  await page.waitForTimeout(450);
  const box = await page.locator('.emap').boundingBox();
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2,
    r = Math.min(box.height, box.width) * 0.31;
  await page.mouse.move(cx + r, cy);
  await page.mouse.down();
  for (let i = 1; i <= 50; i++) await page.mouse.move(cx + r * Math.cos(i * 0.124), cy + r * 0.82 * Math.sin(i * 0.124));
  await page.mouse.up();
  await page.waitForFunction(() => __app.editor.track?.n > 10);
  await page.getByLabel('自定义落差（米）').fill('100000');
  await page.getByLabel('生成里程（公里）').fill('20');
  await page.getByRole('button', { name: '生成', exact: true }).tap();
  await page.waitForFunction(
    () => __app.editor.track?.drop === 100000 && __app.editor.track.finishS - __app.editor.track.startS === 20000,
  );
  await page.getByLabel('路线名字').fill('冲向海面');
  await page.getByRole('button', { name: '保存', exact: true }).tap();
  await page.waitForFunction(() => localStorage.routes);
  await snap('editor');
  await page.locator('[title="复制分享码"]').tap();
  await page.waitForFunction(() => window.copied);
  assert.ok(
    await page.evaluate(
      () =>
        window.copied.startsWith('https://deepshawn.github.io/pelican/#t=') &&
        __app.codec.decodeTrack(window.copied).drop === 100000,
    ),
  );
  console.log('PASS touch interface, original quality options, hand drawing, 20 km, 100000 m, save and share');
  await page.evaluate(() => __app.go('online'));
  await page.waitForSelector('.way button');
  assert.ok(await page.locator('.way button').filter({ hasText: '互联网直连' }).count());
  await page.locator('.way button').filter({ hasText: '本机服务器' }).tap();
  await page.getByLabel('局域网服务器地址').fill('192.168.0.1:8080');
  await snap('online');
  await page.evaluate(() => __app.go('album'));
  await page.getByText('1.0 骑行档案').tap();
  assert.ok(await page.evaluate(() => window.archived));
  assert.ok(await page.evaluate(() => __app.download('data:image/jpeg;base64,/9j/2Q==', 'test.jpg')));
  console.log('PASS LAN and P2P controls, legacy archive, export');
  if (pairing) await pairing.pair(browser, page);
  await page.addInitScript(() => {
    delete globalThis.FinalizationRegistry;
  });
  await page.reload({ waitUntil: 'load' });
  assert.ok(await page.evaluate(() => window.compatPrompt && !window.__app));
  console.log('PASS unsupported WebView receives native recovery prompt');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
