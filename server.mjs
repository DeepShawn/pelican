// 零依赖服务器：静态页面 + WebSocket 房间中继。用法：node server.mjs [端口]
import { createServer } from 'http';
import { createHash, randomBytes } from 'crypto';
import { readFile } from 'fs/promises';
import { networkInterfaces } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const dir = dirname(fileURLToPath(import.meta.url));
const port = +(process.argv[2] || process.env.PORT || 8080);
const MAX_PEERS = 8,
  MAX_ROOMS = 500,
  MAX_FRAME = 64 * 1024;

const http = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/api/pelican') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  if (path !== '/' && path !== '/index.html') {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('没有这个页面');
    return;
  }
  try {
    const html = await readFile(join(dir, 'index.html'));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
    res.end(html);
  } catch {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('缺少 index.html，请先运行 npm install && npm run build');
  }
});

// ---------- WebSocket（RFC 6455）最小实现 ----------
const rooms = new Map(); // 房间码 → Map<id, client>（插入顺序即加入顺序，第一位是房主）
function frame(op, data) {
  const n = data.length;
  const h =
    n < 126
      ? Buffer.from([0x80 | op, n])
      : n < 65536
        ? Buffer.from([0x80 | op, 126, n >> 8, n & 255])
        : (() => {
            const b = Buffer.alloc(10);
            b[0] = 0x80 | op;
            b[1] = 127;
            b.writeBigUInt64BE(BigInt(n), 2);
            return b;
          })();
  return Buffer.concat([h, data]);
}
const text = (o) => frame(1, Buffer.from(JSON.stringify(o)));

http.on('upgrade', (req, sock) => {
  const url = new URL(req.url, 'http://x'),
    key = req.headers['sec-websocket-key'];
  if (url.pathname !== '/ws' || !key) {
    sock.destroy();
    return;
  }
  // 只接受同源页面发起的连接
  const origin = req.headers.origin;
  if (origin) {
    let h = '';
    try {
      h = new URL(origin).host;
    } catch {
      /* 无效来源 */
    }
    if (h !== req.headers.host) {
      sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
  }
  sock.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`,
  );
  sock.setNoDelay(true);
  sock.on('error', () => sock.destroy());
  const code = (url.searchParams.get('room') || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8),
    create = url.searchParams.has('create');
  const deny = (why) => {
    sock.write(text({ k: 'no', why }));
    sock.end(frame(8, Buffer.alloc(0)));
  };
  let room = rooms.get(code);
  if (!code) return deny('房间码不能为空');
  if (create && room) return deny('房间码被占用，请重试');
  if (!create && !room) return deny('没有找到这个房间，请核对房间码');
  if (room && room.size >= MAX_PEERS) return deny('房间已满（最多 8 人）');
  if (!room) {
    if (rooms.size >= MAX_ROOMS) return deny('服务器房间已满');
    rooms.set(code, (room = new Map()));
  }

  const id = randomBytes(5).toString('hex'),
    me = { id, sock, alive: true, n: 0, t: Date.now() };
  const hostId = () => room.keys().next().value;
  const cast = (o, except) => {
    const b = text(o);
    for (const c of room.values()) if (c !== except && c.sock.writableLength < 1 << 20) c.sock.write(b);
  };
  const peers = [...room.keys()];
  room.set(id, me);
  sock.write(text({ k: 'hi', id, host: hostId(), peers }));
  cast({ k: 'join', id }, me);
  let gone = false;
  const leave = () => {
    if (gone) return;
    gone = true;
    clearInterval(ping);
    room.delete(id);
    if (room.size) cast({ k: 'leave', id, host: hostId() });
    else rooms.delete(code);
  };
  const ping = setInterval(() => {
    if (!me.alive) {
      sock.destroy();
      return;
    }
    me.alive = false;
    sock.write(frame(9, Buffer.alloc(0)));
  }, 15000);
  sock.on('close', leave);
  sock.on('end', () => sock.end());

  let buf = Buffer.alloc(0),
    parts = [],
    size = 0;
  sock.on('data', (d) => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80,
        op = buf[0] & 15,
        masked = buf[1] & 0x80;
      let n = buf[1] & 127,
        o = 2;
      if (n === 126) {
        if (buf.length < 4) return;
        n = buf.readUInt16BE(2);
        o = 4;
      } else if (n === 127) {
        if (buf.length < 10) return;
        n = Number(buf.readBigUInt64BE(2));
        o = 10;
      }
      if (!masked || n > MAX_FRAME) {
        sock.destroy();
        return;
      }
      if (buf.length < o + 4 + n) return;
      const m = buf.subarray(o, o + 4),
        p = Buffer.from(buf.subarray(o + 4, o + 4 + n));
      for (let i = 0; i < n; i++) p[i] ^= m[i & 3];
      buf = buf.subarray(o + 4 + n);
      if (op === 8) {
        sock.end(frame(8, Buffer.alloc(0)));
        return;
      }
      if (op === 9) {
        sock.write(frame(10, p));
        continue;
      }
      if (op === 10) {
        me.alive = true;
        continue;
      }
      size += n;
      if (size > MAX_FRAME) {
        sock.destroy();
        return;
      }
      parts.push(p);
      if (!fin) continue;
      const s = Buffer.concat(parts).toString();
      parts = [];
      size = 0;
      me.alive = true;
      // 限速：每秒最多 200 条
      const now = Date.now();
      if (now - me.t > 1000) {
        me.t = now;
        me.n = 0;
      }
      if (++me.n > 200) continue;
      let msg;
      try {
        msg = JSON.parse(s);
      } catch {
        continue;
      }
      if (!msg || msg.k !== 'm') continue;
      const out = { k: 'm', f: id, d: msg.d };
      if (msg.to) {
        const c = room.get(String(msg.to));
        if (c) c.sock.write(text(out));
      } else cast(out, me);
    }
  });
});

http.listen(port, () => {
  console.log('\n  环鹕赛服务器已启动\n');
  console.log(`    本机      http://localhost:${port}`);
  for (const list of Object.values(networkInterfaces()))
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`    局域网    http://${a.address}:${port}`);
  console.log('\n  同一局域网的朋友打开上面的地址即可联机，Ctrl+C 退出。\n');
});
http.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `端口 ${port} 已被占用，换一个：node server.mjs 8081` : e.message);
  process.exit(1);
});
