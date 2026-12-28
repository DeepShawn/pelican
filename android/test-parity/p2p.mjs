// Signal only within the test, with no public room or external ICE requests.
// The browser, PeerJS, RTCDataChannel, lobby and game protocol are real.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strict as assert } from 'node:assert';

const signals = new Map();
export async function mockSignals(p) {
  await p.route('https://0.peerjs.com/**', (r) =>
    r.fulfill({ body: 'test-rider-74', headers: { 'access-control-allow-origin': '*' } }),
  );
  await p.routeWebSocket('wss://0.peerjs.com/**', (ws) => {
    const id = new URL(ws.url()).searchParams.get('id');
    console.log('test peer registered', id);
    signals.set(id, ws);
    ws.onMessage((raw) => {
      const msg = JSON.parse(raw);
      if (msg.dst) console.log('local signaling', msg.type, msg.dst, signals.has(msg.dst));
      if (msg.dst) signals.get(msg.dst)?.send(JSON.stringify({ ...msg, src: id }));
    });
    ws.onClose(() => signals.delete(id));
    ws.send('{"type":"OPEN"}');
  });
}
export async function pair(browser, android) {
  const web = await browser.newPage({ viewport: { width: 650, height: 365 } });
  web.setDefaultTimeout(185000);
  await mockSignals(web);
  const site = 'https://deepshawn.github.io/pelican/';
  await web.route(site, (r) =>
    r.fulfill({ body: readFileSync(join(import.meta.dirname, '../../index.html')), contentType: 'text/html; charset=utf-8' }),
  );
  await web.route('https://deepshawn.github.io/api/pelican', (r) => r.fulfill({ body: '{}', contentType: 'application/json' }));
  await web.goto(site, { waitUntil: 'commit' });
  await web.waitForFunction(() => globalThis.__app?.state === 'home');
  console.log('P2P clients ready');
  for (const p of [android, web]) {
    await p.evaluate(async () => {
      __app._tick = () => {};
      // Suppress external STUN/TURN in this LAN test.
      globalThis.RTCPeerConnection = class extends RTCPeerConnection {
        constructor(opts) {
          super({ ...opts, iceServers: [] });
        }
      };
      await __app.go('online');
    });
    await p.locator('.way button').filter({ hasText: '互联网直连' }).click();
    await p.getByLabel('名字', { exact: true }).fill(p === web ? '网页骑手' : '安卓骑手');
  }
  const expectLobby = async (p) => {
    await p.waitForFunction(
      () => document.querySelector('.codebox b') || document.querySelector('.online .err')?.innerText,
      null,
      { timeout: 32000 },
    );
    const error = await p.locator('.online .err').allTextContents();
    assert.ok(!error.join(''), error.join(''));
  };
  await android.getByText('新建房间', { exact: true }).click();
  await expectLobby(android);
  const code = await android.locator('.codebox b').textContent();
  await web.locator('input.code').fill(code);
  await web.locator('.cr .btn').click();
  await expectLobby(web);
  await android.waitForFunction(() => __app.net.lobby.players.length === 2);
  await android.getByText('邀请链接', { exact: true }).click();
  assert.equal(await android.evaluate(() => window.copied), site + '#join=' + code + '.p2p');
  assert.equal(await web.evaluate(() => __app.net.lobby.players[0].cfg.bike), 'nitro');
  await android.evaluate(() =>
    __app.net.set({ track: __app.codec.encodeTrack({ ...__app.tracks[1].def, tunnel: true }), items: true, ai: 1, laps: 1 }),
  );
  await web.waitForFunction(() => __app.codec.decodeTrack(__app.net.lobby.track).tunnel === true);
  await web.getByText('准备好了', { exact: true }).click();
  await android.waitForFunction(() => __app.net.lobby.players[1].ready);
  assert.equal(await web.evaluate(() => __app.net.t.up.peerConnection.connectionState), 'connected');
  console.log('PASS Android game bundle <-> web build over WebRTC, invitation, vehicle, tunnel, ready');
  await web.close();
}
