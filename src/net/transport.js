import { platform } from '../core/platform.js';
// 联机通道。四种实现对外接口一致：
//   id            本机在房间里的编号
//   host          是否房主（建房者；房主离开后由最早加入者接任，P2P 除外）
//   peers         当前其他成员的编号集合
//   send(d, to)   发给所有人（或指定成员）
//   onData(from, d) / onJoin(id) / onLeave(id) / onClose(reason) / onHost(isHost)
//   close()
const rid = () => Math.random().toString(36).slice(2, 10);
const P2P_PREFIX = 'tour-de-pelican-v1-';
// 国内外都可用的 STUN；末尾是 PeerJS 公共 TURN 兜底
const ICE = {
  iceServers: [
    { urls: ['stun:stun.miwifi.com:3478', 'stun:stun.qq.com:3478', 'stun:stun.chat.bilibili.com:3478'] },
    { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
  ],
  sdpSemantics: 'unified-plan',
};

/** 默认用 PeerJS 公共信令；网址带 ?peer=https://主机:端口/路径 时改用自建的 PeerServer */
function signal() {
  try {
    const v = new URLSearchParams(location.search).get('peer');
    if (!v) return {};
    const u = new URL(v);
    return {
      host: u.hostname,
      port: +u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname,
      secure: u.protocol === 'https:',
    };
  } catch {
    return {};
  }
}

class Base {
  constructor() {
    this.id = '';
    this.host = false;
    this.peers = new Set();
    this.closed = false;
    this.onData = this.onJoin = this.onLeave = this.onClose = this.onHost = () => {};
  }
  _join(id) {
    if (id === this.id || this.peers.has(id)) return;
    this.peers.add(id);
    this.onJoin(id);
  }
  _leave(id) {
    if (this.peers.delete(id)) this.onLeave(id);
  }
  _host(h) {
    if (h !== this.host) {
      this.host = h;
      this.onHost(h);
    }
  }
  _end(why) {
    if (this.closed) return;
    this.closed = true;
    this.onClose(why);
  }
}
const timeout = (p, ms, msg) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error(msg)), ms))]);

// ---------- 自带服务器（node server.mjs）的 WebSocket 中继 ----------
export class WsTransport extends Base {
  static url() {
    if (!/^https?:$/.test(location.protocol)) return null;
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  }
  /** 当前页面是否由自带服务器提供 */
  static async probe() {
    if (platform) return platform.lan;
    const u = WsTransport.url();
    if (!u) return false;
    try {
      const r = await timeout(fetch('/api/pelican', { cache: 'no-store' }), 1500, 'x');
      return r.ok && (await r.json()).ok === true;
    } catch {
      return false;
    }
  }
  open(code, create) {
    return timeout(
      new Promise((res, rej) => {
        const ws = (this.ws = platform
          ? platform.socket(code, create)
          : new WebSocket(`${WsTransport.url()}?room=${encodeURIComponent(code)}${create ? '&create=1' : ''}`));
        let ok = false;
        ws.onmessage = (e) => {
          let m;
          try {
            m = JSON.parse(e.data);
          } catch {
            return;
          }
          if (m.k === 'hi') {
            this.id = m.id;
            this.host = m.host === m.id;
            ok = true;
            res();
            m.peers.forEach((p) => this._join(p));
          } else if (m.k === 'no') rej(new Error(m.why));
          else if (m.k === 'join') this._join(m.id);
          else if (m.k === 'leave') {
            this._leave(m.id);
            this._host(m.host === this.id);
          } else if (m.k === 'm') this.onData(m.f, m.d);
        };
        ws.onclose = () => (ok ? this._end('与服务器断开连接') : rej(new Error('连不上服务器')));
        ws.onerror = () => {
          if (!ok) rej(new Error('连不上服务器'));
        };
      }),
      8000,
      '连接服务器超时',
    );
  }
  send(d, to) {
    if (this.ws?.readyState === 1) {
      if (this.ws.bufferedAmount > 262144) return;
      this.ws.send(JSON.stringify(to ? { k: 'm', to, d } : { k: 'm', d }));
    }
  }
  close() {
    this.closed = true;
    this.ws?.close();
  }
}

// ---------- WebRTC 点对点（PeerJS 公共信令）。星形拓扑，房主转发 ----------
export class P2PTransport extends Base {
  async open(code, create) {
    const { Peer } = await import('peerjs');
    this.conns = new Map();
    const pid = P2P_PREFIX + code.toLowerCase();
    const o = { config: ICE, debug: 0, ...signal() },
      peer = (this.peer = create ? new Peer(pid, o) : new Peer(o));
    await timeout(
      new Promise((res, rej) => {
        peer.on('open', (id) => {
          this.id = id;
          res();
        });
        peer.on('error', (e) => rej(new Error(this._why(e))));
      }),
      14000,
      '信令服务器没有响应，请检查网络',
    );
    peer.on('disconnected', () => {
      if (!this.closed)
        try {
          peer.reconnect();
        } catch {
          /* 已销毁 */
        }
    });
    peer.on('error', () => {});
    if (create) {
      this.host = true;
      peer.on('connection', (c) => {
        c.on('open', () => {
          if (this.conns.size >= 7) {
            c.send({ k: 'no', why: '房间已满（最多 8 人）' });
            setTimeout(() => c.close(), 400);
            return;
          }
          const others = [...this.conns.keys()];
          this.conns.set(c.peer, c);
          c.send({ k: 'hi', peers: [this.id, ...others] });
          others.forEach((o) => this.conns.get(o).send({ k: 'join', id: c.peer }));
          this._join(c.peer);
        });
        c.on('data', (m) => {
          if (!m || m.k !== 'm') return;
          if (!m.to || m.to === this.id) this.onData(c.peer, m.d);
          if (m.to !== this.id)
            for (const [id, o] of this.conns)
              if (id !== c.peer && (!m.to || m.to === id)) this._tx(o, { k: 'm', f: c.peer, d: m.d });
        });
        const bye = () => {
          if (this.conns.get(c.peer) === c) {
            this.conns.delete(c.peer);
            for (const o of this.conns.values()) this._tx(o, { k: 'leave', id: c.peer });
            this._leave(c.peer);
          }
        };
        c.on('close', bye);
        c.on('error', bye);
        c.on('iceStateChanged', (s) => {
          if (s === 'failed' || s === 'closed') bye();
        });
      });
      return;
    }
    const c = (this.up = peer.connect(pid, { reliable: true, serialization: 'json' }));
    await timeout(
      new Promise((res, rej) => {
        c.on('data', (m) => {
          if (!m) return;
          if (m.k === 'hi') {
            res();
            m.peers.forEach((p) => this._join(p));
          } else if (m.k === 'no') rej(new Error(m.why));
          else if (m.k === 'join') this._join(m.id);
          else if (m.k === 'leave') this._leave(m.id);
          else if (m.k === 'm') this.onData(m.f || pid, m.d);
        });
        c.on('error', () => rej(new Error('连接房主失败')));
        peer.on('error', (e) => rej(new Error(this._why(e))));
      }),
      20000,
      '连接房主超时：双方网络可能无法直连，可改用局域网服务器',
    );
    const end = () => this._end('房主已离开');
    c.on('close', end);
    c.on('iceStateChanged', (s) => {
      if (s === 'failed' || s === 'closed') end();
    });
  }
  _why(e) {
    return (
      {
        'peer-unavailable': '没有找到这个房间，请核对房间码',
        'unavailable-id': '房间码被占用，请重试',
        network: '连不上信令服务器，请检查网络',
        'browser-incompatible': '当前浏览器不支持 WebRTC',
      }[e?.type] || `连接失败（${e?.type || '未知原因'}）`
    );
  }
  _tx(c, m) {
    if (c.open && !((c.dataChannel?.bufferedAmount || 0) > 262144)) c.send(m);
  }
  send(d, to) {
    if (this.host) {
      for (const [id, c] of this.conns) if (!to || to === id) this._tx(c, { k: 'm', f: this.id, d });
    } else if (this.up) this._tx(this.up, { k: 'm', to, d });
  }
  close() {
    this.closed = true;
    try {
      this.peer?.destroy();
    } catch {
      /* 忽略 */
    }
  }
}

// ---------- 同一浏览器的多个标签页 ----------
export class TabTransport extends Base {
  open(code, create) {
    this.id = rid();
    this.t0 = Date.now() + Math.random();
    this.born = new Map([[this.id, this.t0]]);
    const ch = (this.ch = new BroadcastChannel(`${P2P_PREFIX}${code.toLowerCase()}`));
    this.last = new Map();
    this.host = !!create;
    return new Promise((res, rej) => {
      let found = false;
      ch.onmessage = ({ data: m }) => {
        if (this.closed) return;
        if (m.f) this.last.set(m.f, Date.now());
        if (m.k === 'join') {
          if (this.peers.size >= 7) return;
          ch.postMessage({ k: 'here', f: this.id, t: this.t0, to: m.f, host: this.host });
          this.born.set(m.f, m.t);
          this._join(m.f);
        } else if (m.k === 'here' && m.to === this.id) {
          found = true;
          this.born.set(m.f, m.t);
          if (m.host && create) {
            rej(new Error('房间码被占用，请重试'));
            return;
          }
          this._join(m.f);
        } else if (m.k === 'leave') this._gone(m.f);
        else if (m.k === 'm' && (!m.to || m.to === this.id)) this.onData(m.f, m.d);
      };
      ch.postMessage({ k: 'join', f: this.id, t: this.t0 });
      this.bye = () => ch.postMessage({ k: 'leave', f: this.id });
      addEventListener('pagehide', this.bye);
      this.beat = setInterval(() => {
        ch.postMessage({ k: 'beat', f: this.id });
        for (const p of [...this.peers]) if (Date.now() - (this.last.get(p) || Date.now()) > 9000) this._gone(p);
      }, 1500);
      setTimeout(() => {
        if (create || found) res();
        else {
          this.close();
          rej(new Error('没有找到这个房间，请核对房间码'));
        }
      }, 450);
    });
  }
  _gone(id) {
    this.born.delete(id);
    this._leave(id);
    const first = [...this.born].sort((a, b) => a[1] - b[1])[0];
    this._host(first?.[0] === this.id);
  }
  send(d, to) {
    if (!this.closed) this.ch.postMessage({ k: 'm', f: this.id, to, d });
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.bye?.();
    removeEventListener('pagehide', this.bye);
    clearInterval(this.beat);
    setTimeout(() => this.ch.close(), 60);
  }
}

// ---------- claude.ai Artifact 的 room 能力 ----------
// 只用 presence（人人可发）：q 是带序号的最近事件环，s 是最新的骑行状态。
let roomNs;
export const artifactRoom = () =>
  (roomNs ||= (async () => {
    try {
      return globalThis.claude?.use ? await globalThis.claude.use('room') : null;
    } catch {
      return null;
    }
  })());
export class RoomTransport extends Base {
  async open(code, create) {
    const ns = await artifactRoom();
    if (!ns) throw new Error('当前页面无法使用在线房间');
    const r = (this.room = await ns.join(`pelican-${code.toLowerCase()}`));
    this.seq = 0;
    this.q = [];
    this.seen = new Map();
    this.map = new Map();
    this.t0 = Date.now();
    this.id = rid();
    await r.presence({ g: 1, id: this.id, t: this.t0, h: create ? 1 : 0, q: [], s: null });
    const read = (p) => {
      const d = p.presence;
      if (!d || d.g !== 1 || typeof d.id !== 'string' || !/^[a-z0-9]{1,12}$/.test(d.id)) return;
      if (p.sameTab) return;
      if (this.map.get(p.peer) !== d.id) {
        // 编号已经有主就不理会，免得有人冒充别人
        if (d.id === this.id || [...this.map.values()].includes(d.id)) return;
        const old = this.map.get(p.peer);
        if (old) this._gone(old);
        if (this.map.size >= 7) return;
        this.map.set(p.peer, d.id);
        this.born.set(d.id, [Number(d.t) || 0, !!d.h]);
        this.seen.set(d.id, { q: Array.isArray(d.q) && d.q.length ? d.q[0][0] - 1 : 0, s: -1 });
        this._join(d.id);
      }
      const z = this.seen.get(d.id);
      if (Array.isArray(d.q))
        for (const [n, to, m] of d.q)
          if (n > z.q) {
            z.q = n;
            if (!to || to === this.id) this.onData(d.id, m);
          }
      if (Array.isArray(d.s) && d.s[0] !== z.s) {
        z.s = d.s[0];
        this.onData(d.id, d.s[1]);
      }
    };
    this.born = new Map([[this.id, [this.t0, !!create]]]);
    this.off = r.onPeers(
      (c) => {
        if (this.closed) return;
        [...c.joined, ...c.updated].forEach(read);
        c.left.forEach((p) => {
          const id = this.map.get(p.peer);
          if (id) {
            this.map.delete(p.peer);
            this._gone(id);
          }
        });
      },
      () => this._end('在线房间已断开'),
    );
    await new Promise((x) => setTimeout(x, create ? 900 : 2600));
    const hostHere = [...this.born].some(([id, v]) => id !== this.id && v[1]);
    if (create && hostHere) {
      this.close();
      throw new Error('房间码被占用，请重试');
    }
    if (!create && !this.peers.size) {
      this.close();
      throw new Error('没有找到这个房间，请核对房间码');
    }
    this.host = !!create;
  }
  _gone(id) {
    this.born.delete(id);
    this._leave(id);
    const L = [...this.born];
    if (!L.some(([, v]) => v[1])) {
      const f = L.sort((a, b) => a[1][0] - b[1][0])[0];
      if (f?.[0] === this.id) {
        this.born.set(this.id, [this.t0, true]);
        this.room.presence({ h: 1 }).catch(() => {});
        this._host(true);
      }
    }
  }
  send(d, to, fast) {
    if (this.closed) return;
    if (fast) {
      this.room.presence({ s: [++this.seq, d] }).catch(() => {});
      return;
    }
    this.q.push([++this.seq, to || 0, d]);
    let n = JSON.stringify(this.q).length;
    while (this.q.length > 1 && (n > 2700 || this.q.length > 14)) {
      this.q.shift();
      n = JSON.stringify(this.q).length;
    }
    this.room.presence({ q: this.q.slice() }).catch(() => {});
  }
  close() {
    this.closed = true;
    this.off?.();
    this.room?.leave?.().catch(() => {});
  }
}
