import { platform } from '../core/platform.js';
// 房间逻辑：房主权威的大厅（名单、路线、规则），以及比赛期间的消息分发。
import { WsTransport, P2PTransport, TabTransport, RoomTransport, artifactRoom } from './transport.js';
import { NAMES } from '../game/ai.js';
import { isMotor, validBike } from '../game/motors.js';
import { clamp } from '../core/math.js';

export const KINDS = {
  ws: { name: '本机服务器', tip: '同一局域网内直接加入，延迟最低', T: WsTransport },
  p2p: { name: '互联网直连', tip: '浏览器点对点，凭房间码加入', T: P2PTransport },
  room: { name: '页面在线房间', tip: '和打开同一页面的人一起骑', T: RoomTransport },
  tab: { name: '同机双开', tip: '同一浏览器开两个标签页试玩', T: TabTransport },
};
export const MAX = 8;
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from({ length: 5 }, () => ABC[Math.floor(Math.random() * ABC.length)]).join('');
export const cleanCode = (s) =>
  String(s || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
/** 可用通道，按优先级排列 */
export async function available() {
  const L = [];
  // 房间能力在个别环境里要等很久才答复，最多等 8 秒
  const inArtifact = !!globalThis.claude?.use;
  const [ws, room] = await Promise.all([
    inArtifact ? null : WsTransport.probe(),
    inArtifact ? Promise.race([artifactRoom(), new Promise((r) => setTimeout(r, 8000, null))]) : null,
  ]);
  if (ws && !platform) L.push('ws');
  if (room) L.push('room');
  if (!inArtifact && globalThis.RTCPeerConnection) L.push('p2p');
  if (ws && platform) L.push('ws');
  if (!platform && globalThis.BroadcastChannel) L.push('tab');
  return L;
}

const int = (v, a, b, d = a) => (Number.isFinite(+v) ? clamp(Math.round(+v), a, b) : d);
/** 对端数据不可信：只取认识的字段并夹到合法范围 */
export function cleanCfg(c = {}) {
  return {
    species: int(c.species, 0, 5),
    bike: validBike(c.bike),
    paint: int(c.paint, 0, 7),
    hat: int(c.hat, 0, 3),
    hatColor: int(c.hatColor, 0, 7),
    scarf: int(c.scarf, 0, 8),
  };
}
export const cleanName = (n) =>
  String(n ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
    .slice(0, 12) || '无名鹈鹕';

export class Net {
  constructor() {
    this.h = {};
    this.lobby = null;
    this.start = null;
    this.rtt = 0.08;
    this.rate = 18;
    this.onLobby = this.onStart = this.onGo = this.onEnd = this.onNote = () => {};
  }
  get me() {
    return this.t.id;
  }
  get host() {
    return this.t.host;
  }

  async open(kind, code, create, me, settings) {
    this.kind = kind;
    this.code = code;
    const t = (this.t = new KINDS[kind].T());
    this.mine = { name: cleanName(me.name), cfg: cleanCfg(me.cfg), ready: false };
    t.onData = (f, d) => {
      if (Array.isArray(d) && typeof d[0] === 'string') this._in(f, d[0], d[1]);
    };
    t.onJoin = (id) => {
      if (!t.host && !this.lobby) this.tx('hi', this.mine, id);
    };
    t.onLeave = (id) => this._left(id);
    t.onClose = (why) => this.onEnd(why);
    t.onHost = (h) => {
      if (h) this._takeover();
    };
    await t.open(code, create);
    if (kind === 'room') this.rate = 14;
    if (create) {
      this.lobby = {
        players: [{ id: t.id, ...this.mine, ready: true }],
        ai: 0,
        level: 1,
        laps: 2,
        items: true,
        code: '',
        track: '',
        phase: 'lobby',
        ...settings,
      };
      this._push();
    } else {
      this.tx('hi', this.mine);
      await new Promise((res, rej) => {
        const t0 = Date.now();
        const k = setInterval(() => {
          if (this.lobby) {
            clearInterval(k);
            res();
          } else if (Date.now() - t0 > 9000) {
            clearInterval(k);
            t.close();
            rej(new Error('房主没有响应'));
          } else if ((Date.now() - t0) % 2000 < 120) this.tx('hi', this.mine);
        }, 100);
      });
    }
    this.pk = setInterval(() => {
      if (!this.host && this.lobby) this.tx('ping', performance.now());
    }, 2500);
    return this;
  }
  tx(type, d, to, fast) {
    this.t?.send([type, d], to, fast);
  }

  // ---------- 大厅 ----------
  _push() {
    this.onLobby(this.lobby);
    if (this.host) this.tx('lobby', this.lobby);
  }
  set(patch) {
    if (!this.host) return;
    Object.assign(this.lobby, patch);
    for (const p of this.lobby.players) if (patch.track !== undefined && p.id !== this.me) p.ready = false;
    this._push();
  }
  setMe(patch) {
    if (patch.name !== undefined) this.mine.name = cleanName(patch.name);
    if (patch.cfg) this.mine.cfg = cleanCfg(patch.cfg);
    if (patch.ready !== undefined) this.mine.ready = !!patch.ready;
    if (this.host) {
      const p = this.lobby.players.find((x) => x.id === this.me);
      if (p) Object.assign(p, this.mine, { ready: true });
      this._push();
    } else this.tx('me', this.mine);
  }
  kick(id) {
    if (this.host) {
      this.tx('kick', id);
      this._left(id);
    }
  }
  _in(f, type, d) {
    const L = this.lobby;
    if (this.host) {
      if (type === 'hi' || type === 'me') {
        if (!L) return;
        let p = L.players.find((x) => x.id === f);
        if (!p) {
          if (L.players.length >= MAX) {
            this.tx('full', 1, f);
            return;
          }
          p = { id: f };
          L.players.push(p);
          this.onNote(`${cleanName(d?.name)} 加入了房间`);
        }
        Object.assign(p, { name: cleanName(d?.name), cfg: cleanCfg(d?.cfg), ready: !!d?.ready });
        this._push();
        return;
      }
      if (type === 'loaded') {
        this.loaded?.add(f);
        this._tryGo();
        return;
      }
      if (type === 'ping') {
        this.tx('pong', d, f);
        return;
      }
    } else {
      const fromHost = !this.hostId || f === this.hostId;
      if (type === 'lobby') {
        if (!d || !Array.isArray(d.players)) return;
        this.hostId = f;
        this.lobby = {
          ...d,
          players: d.players
            .slice(0, MAX)
            .map((p) => ({ id: String(p.id), name: cleanName(p.name), cfg: cleanCfg(p.cfg), ready: !!p.ready })),
          ai: int(d.ai, 0, 7),
          level: int(d.level, 0, 3),
          laps: int(d.laps, 1, 9),
          items: !!d.items,
          track: String(d.track || '').slice(0, 4000),
        };
        this.onLobby(this.lobby);
        return;
      }
      if (type === 'start' && fromHost) {
        if (!d || !Array.isArray(d.players)) return;
        this.start = {
          ...d,
          track: String(d.track || '').slice(0, 4000),
          laps: int(d.laps, 1, 9),
          items: !!d.items,
          players: d.players
            .slice(0, MAX)
            .map((p) => ({
              id: String(p.id),
              name: cleanName(p.name),
              cfg: cleanCfg(p.cfg),
              ai: !!p.ai,
              level: int(p.level, 0, 3),
            })),
        };
        this.h = {};
        this.onStart(this.start);
        return;
      }
      if (type === 'go' && fromHost) {
        this.onGo(this.rtt / 2);
        return;
      }
      if (type === 'pong') {
        const r = (performance.now() - Number(d)) / 1000;
        if (r >= 0 && r < 3) this.rtt = this.rtt * 0.6 + r * 0.4;
        return;
      }
      if (type === 'kick' && fromHost && d === this.me) {
        this.t.close();
        this.onEnd('你已被移出房间');
        return;
      }
      if (type === 'full') {
        this.t.close();
        this.onEnd('房间已满（最多 8 人）');
        return;
      }
    }
    if (type === 'emo') {
      this.onEmote?.(f, int(d, 0, 9));
      return;
    }
    const fn = this.h[type];
    if (fn)
      try {
        fn(d, f);
      } catch (e) {
        if (__DEBUG__) console.warn('net', type, e);
      }
  }
  _left(id) {
    const L = this.lobby;
    const p = L?.players.find((x) => x.id === id);
    if (this.start) {
      this.h.left?.(id);
      if (id === (this.hostId || '')) for (const q of this.start.players) if (q.ai) this.h.left?.(q.id);
    }
    if (p) {
      L.players = L.players.filter((x) => x.id !== id);
      this.onNote(`${p.name} 离开了房间`);
      if (this.host) this._push();
      else this.onLobby(L);
    }
    if (this.host && this.loaded) this._tryGo();
  }
  _takeover() {
    this.hostId = this.me;
    if (this.lobby) {
      const p = this.lobby.players.find((x) => x.id === this.me);
      if (p) p.ready = true;
      this.lobby.phase = 'lobby';
      this.onNote('原房主离开，你接任房主');
      this._push();
    }
  }

  // ---------- 开赛 ----------
  begin() {
    if (!this.host) return;
    const L = this.lobby,
      P = L.players.map((p) => ({ id: p.id, name: p.name, cfg: p.cfg }));
    const used = new Set(P.map((p) => p.cfg.species));
    const nm = NAMES.slice().sort(() => Math.random() - 0.5);
    for (let i = 0; i < L.ai && P.length < MAX; i++) {
      let s = 0;
      while (s < 5 && used.has(s)) s++;
      used.add(s);
      P.push({
        id: `ai${i}`,
        ai: 1,
        level: L.level,
        name: nm[i],
        cfg: cleanCfg({
          species: s,
          bike: isMotor(this.mine.cfg.bike) ? this.mine.cfg.bike : ['road', 'gravel', 'retro'][i % 3],
          paint: (i * 3 + 1) % 8,
          hat: 1 + (i % 3),
          hatColor: (i * 5 + 2) % 8,
          scarf: i % 2 ? i + 1 : 0,
        }),
      });
    }
    P.sort(() => Math.random() - 0.5);
    this.start = { track: L.track, laps: L.laps, items: L.items, players: P };
    this.h = {};
    this.loaded = new Set();
    L.phase = 'race';
    this.tx('start', this.start);
    this._push();
    this.waitUntil = Date.now() + 45000;
    this.onStart(this.start);
  }
  /** 本机世界加载完毕 */
  ready() {
    if (this.host) {
      this.loaded.add(this.me);
      this._tryGo();
      clearInterval(this.gk);
      this.gk = setInterval(() => this._tryGo(), 1000);
    } else this.tx('loaded', 1);
  }
  _tryGo() {
    if (!this.loaded || !this.loaded.has(this.me)) return;
    const need = this.start.players.filter((p) => !p.ai && (p.id === this.me || this.t.peers.has(p.id)));
    if (need.every((p) => this.loaded.has(p.id)) || Date.now() > this.waitUntil) {
      clearInterval(this.gk);
      this.loaded = null;
      this.tx('go', 1);
      this.onGo(0);
    }
  }
  backToLobby() {
    this.start = null;
    this.h = {};
    this.mine.ready = false;
    if (this.host) {
      this.lobby.phase = 'lobby';
      this._push();
    } else this.setMe({ ready: false });
  }

  // ---------- 供 Session 使用 ----------
  /** f 能否代表骑手 id 发消息：只能是本人；电脑骑手由房主代管 */
  owns(f, id) {
    return f === id || (/^ai\d$/.test(id) && !this.host && f === this.hostId);
  }
  roster() {
    return this.start.players;
  }
  on(type, fn) {
    this.h[type] = fn;
  }
  off() {
    this.h = {};
  }
  send(type, d, fast) {
    this.tx(type, d, undefined, fast);
  }
  close() {
    clearInterval(this.pk);
    clearInterval(this.gk);
    this.t?.close();
    this.lobby = this.start = null;
  }
}
