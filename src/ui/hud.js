// 骑行界面：转播式排名、小地图、海拔条、速度与体力、道具、提示、触屏操作。
import * as THREE from 'three';
import { h, icon, itemIcon, clear } from './dom.js';
import { fit, profile, gradeColor } from './map.js';
import { ITEMS } from '../game/items.js';
import { slopeAt } from '../game/physics.js';
import { routeDrop } from './route.js';
import { clamp, damp, fmtTime, fmtMeters, fmtGrade } from '../core/math.js';

const TXT = { cannon: '水炮', jelly: '海蜇', ink: '墨汁', gust: '强风' };
export class Hud {
  constructor(app, root) {
    this.app = app;
    const E = (this.e = {});
    this.el = h(
      'div.hud',
      { hidden: true },
      h(
        'div.tl',
        (E.pos = h('div.pos', (E.pn = h('b', '1')), (E.pt = h('i', '/6')))),
        h('div.lapbox', (E.lap = h('span.lap')), (E.time = h('time', '0:00.0')), (E.gap = h('span.gap'))),
        (E.tower = h('ol.tower')),
      ),
      h(
        'div.tr',
        (E.mini = h('canvas.mini')),
        (E.btns = h(
          'div.hbtn',
          h(
            'button',
            { type: 'button', title: '切换视角 C', 'aria-label': '切换视角', onclick: () => app.key('KeyC') },
            icon('eye', 22),
          ),
          h(
            'button',
            { type: 'button', title: '拍照 F', 'aria-label': '拍照模式', onclick: () => app.key('KeyF') },
            icon('camera', 22),
          ),
          h(
            'button',
            { type: 'button', title: '暂停 Esc', 'aria-label': '暂停', onclick: () => app.key('Escape') },
            icon('pause', 22),
          ),
        )),
      ),
      (E.item = h('div.item', (E.iic = h('div.iic')), h('div.itx', (E.inm = h('b')), (E.itp = h('span'))))),
      (E.elev = h('canvas.elev')),
      h(
        'div.br',
        h('div.spd', (E.sp = h('b', '0')), h('span', 'km/h')),
        h('div.sta', (E.st = h('i'))),
        (E.power = h('div.power', { hidden: true }, (E.action = h('b')), h('span', (E.level = h('i'))), (E.amount = h('b')))),
        (E.gr = h('div.gr')),
      ),
      (E.msg = h('div.msg', { 'aria-live': 'polite' })),
      (E.feed = h('div.feed', { 'aria-live': 'polite' })),
      (E.lab = h('div.labels')),
      (E.ink = h('div.inkfx', h('i'), h('i'), h('i'), h('i'), h('i'))),
    );
    this.touch = this._touch();
    root.append(this.el, this.touch);
    this.v = new THREE.Vector3();
    this.labs = new Map();
    this.t = 0;
  }
  bind(S) {
    this.S = S;
    const T = S.w.track,
      E = this.e;
    const { bike } = S.me.sim;
    E.power.hidden = !bike.motor;
    this.tb.spr.setAttribute('aria-label', bike.action || '冲刺');
    if (bike.motor) this.tb.spr.dataset.action = bike.action;
    else delete this.tb.spr.dataset.action;
    this.t = 9;
    this.pts = [];
    for (let i = 0; i < T.n; i += 3) this.pts.push([T.x[i], T.z[i]]);
    this.prof = profile(T, 220);
    clear(E.tower);
    clear(E.feed);
    clear(E.lab);
    clear(E.msg);
    this.labs.clear();
    this.rows = null;
    const race = S.mode === 'race' || S.mode === 'online';
    this.race = race;
    E.pos.hidden = !race;
    E.tower.hidden = !race;
    E.item.hidden = !S.items;
    E.lap.hidden = false;
    this.el.dataset.mode = S.mode;
    E.ink.className = 'inkfx';
    this.setItem(null);
    this.base = null;
    this._size();
  }
  show(on = true) {
    this.on = on;
    this.el.hidden = !on;
    this.touch.hidden = !(on && this.app.input.touch.active);
    if (on) this._size();
  }
  _size() {
    for (const c of [this.e.mini, this.e.elev]) {
      const r = c.getBoundingClientRect(),
        d = Math.min(2, devicePixelRatio || 1);
      if (r.width) {
        c.width = Math.round(r.width * d);
        c.height = Math.round(r.height * d);
        c.d = d;
      }
    }
    this.base = null;
  }
  resize() {
    if (this.on) this._size();
  }

  update(dt) {
    const S = this.S,
      E = this.e;
    if (!S || !this.on) return;
    const me = S.me,
      s = me.sim;
    this.t += dt;
    const kmh = Math.round(s.v * 3.6);
    this._tx(E.sp, kmh);
    this.sv = damp(this.sv ?? 100, s.stamina, 14, dt);
    E.st.style.transform = `scaleX(${(this.sv / 100).toFixed(3)})`;
    E.st.parentNode.classList.toggle('tired', !!s.tired);
    E.st.parentNode.classList.toggle('boost', s.boost > 0);
    this._labels(dt);
    if (S.items && s.item !== this.it && !me.rollT) this.setItem(s.item);
    if (me.rollT > 0) this._roll();
    E.ink.classList.toggle('on', s.ink > 0);
    if (this.t < 0.06) return;
    this.t = 0;
    const gr = slopeAt(s.gi, -Math.sin(s.yaw), -Math.cos(s.yaw));
    const terrain = s.air
      ? s.vy < 0
        ? '下落'
        : '腾空'
      : s.afloat
        ? '水上骑行'
        : s.draft > 0.25
          ? '跟风中'
          : Math.abs(gr) >= 0.0005
            ? `坡度 ${gr > 0 ? '+' : ''}${fmtGrade(gr)}`
            : '平路';
    const rate = !s.crash && (S.mode === 'downhill' || S.w.track.def.drop > 0) ? +s.speedRate.toFixed(1) : null;
    this._tx(E.gr, rate == null ? terrain : `${terrain} · ${rate > 0 ? '+' : ''}${rate} m/s²`);
    E.gr.classList.toggle('dr', s.draft > 0.25);
    if (s.bike.motor) {
      const electric = s.bikeKey === 'electric',
        turbo = s.bikeKey === 'turbo',
        gas = s.bikeKey === 'moto';
      const level = turbo ? s.pressure : gas ? s.thr || 0 : s.charge;
      const label = gas ? '油门' : turbo ? '涡压' : electric ? '电量' : '氮气';
      const regen = electric && s.braking > 0.1 && !s.air && !s.afloat && s.v > 0.5 && level < 1;
      this._tx(E.action, s.sprinting ? s.bike.action : regen ? '回充' : s.depleted ? (electric ? '充电中' : '补气中') : label);
      this._tx(E.amount, s.bikeKey === 'nitro' ? (level * s.bike.duration).toFixed(1) + ' s' : Math.round(level * 100) + '%');
      E.level.style.transform = `scaleX(${level.toFixed(3)})`;
      E.power.classList.toggle('active', s.sprinting);
      E.power.classList.toggle('empty', s.depleted);
    }
    if (S.mode === 'free') {
      const q = S.score;
      this._tx(E.lap, `小鱼 ${q.fish}`);
      this._tx(E.time, `明信片 ${q.cards}/${S.cards?.length || 0}`);
      this._tx(E.gap, `${(s.stats.dist / 1000).toFixed(2)} km${S.auto ? '，自动骑行' : ''}`);
    } else {
      this._tx(
        E.lap,
        S.laps > 1
          ? `第 ${Math.min(me.lap + 1, S.laps)}/${S.laps} 圈`
          : `剩余 ${(Math.max(0, S.total - s.prog) / 1000).toFixed(2)} km`,
      );
      this._tx(E.time, fmtTime(me.fin || S.race, 1));
      if (S.gap !== undefined && S.ghost) {
        this._tx(E.gap, `${S.gap >= 0 ? '+' : '−'}${Math.abs(S.gap).toFixed(1)} 秒`);
        E.gap.classList.toggle('up', S.gap < 0);
      } else if (S.mode === 'downhill') {
        this._tx(E.gap, `海拔 ${fmtMeters(+s.altitude.toFixed(1))}`);
      } else if (S.timed) this._tx(E.gap, S.medals ? `金牌 ${fmtTime(S.medals[0], 1)}` : '');
      else this._tx(E.gap, '');
    }
    if (this.race) {
      this._tx(E.pn, me.pos);
      this._tx(E.pt, `/${S.R.length}`);
      this._tower();
    }
    this._mini();
    this._elev();
  }
  _tx(e, t) {
    t = String(t);
    if (e._t !== t) {
      e._t = t;
      e.textContent = t;
    }
  }
  _tower() {
    const S = this.S,
      O = S.ord;
    if (!O.length) return;
    if (!this.rows || this.rows.length !== O.length) {
      clear(this.e.tower);
      this.rows = O.map(() => {
        const r = { a: h('b'), n: h('span'), g: h('i') };
        r.el = h('li', r.a, r.n, r.g);
        this.e.tower.append(r.el);
        return r;
      });
    }
    const L = O[0];
    O.forEach((e, i) => {
      const r = this.rows[i];
      this._tx(r.a, i + 1);
      this._tx(r.n, e.name);
      r.el.classList.toggle('me', e.me);
      let g = '';
      if (e.fin) g = i ? `+${(e.fin - L.fin).toFixed(1)}` : '完赛';
      else if (i) g = `${Math.max(0, L.sim.prog - e.sim.prog).toFixed(0)} m`;
      else g = '领先';
      this._tx(r.g, g);
    });
  }

  _mini() {
    const c = this.e.mini,
      g = c.getContext('2d'),
      S = this.S,
      w = c.width,
      H = c.height;
    if (!w) return;
    if (!this.base) {
      const b = (this.base = document.createElement('canvas'));
      b.width = w;
      b.height = H;
      const q = b.getContext('2d'),
        f = (this.f = fit(this.pts, w, H, w * 0.12, 120));
      q.lineJoin = q.lineCap = 'round';
      const P = () => {
        q.beginPath();
        this.pts.forEach((p, i) => (i ? q.lineTo(f.X(p[0]), f.Y(p[1])) : q.moveTo(f.X(p[0]), f.Y(p[1]))));
        if (S.w.track.closed) q.closePath();
      };
      P();
      q.strokeStyle = 'rgba(10,24,31,.72)';
      q.lineWidth = w * 0.066;
      q.stroke();
      P();
      q.strokeStyle = '#f5f2e9';
      q.lineWidth = w * 0.03;
      q.stroke();
      const a = this.pts[0],
        b2 = this.pts[1],
        dx = b2[0] - a[0],
        dz = b2[1] - a[1],
        l = Math.hypot(dx, dz) || 1;
      q.strokeStyle = '#e2532d';
      q.lineWidth = w * 0.022;
      q.beginPath();
      q.moveTo(f.X(a[0]) - (dz / l) * w * 0.045, f.Y(a[1]) + (dx / l) * w * 0.045);
      q.lineTo(f.X(a[0]) + (dz / l) * w * 0.045, f.Y(a[1]) - (dx / l) * w * 0.045);
      q.stroke();
    }
    g.clearRect(0, 0, w, H);
    g.drawImage(this.base, 0, 0);
    const f = this.f,
      R = w * 0.03;
    const dot = (x, z, col, r) => {
      g.beginPath();
      g.arc(f.X(x), f.Y(z), r, 0, 7);
      g.fillStyle = col;
      g.fill();
      g.lineWidth = r * 0.5;
      g.strokeStyle = '#10242c';
      g.stroke();
    };
    if (S.mode === 'free' && S.cards) for (const k of S.cards) dot(k.x, k.z, k.got ? '#7c8b90' : '#e2532d', R * 0.85);
    if (S.ghost && !S.ghost.sim.hidden) dot(S.ghost.sim.x, S.ghost.sim.z, '#9fe8ff', R * 0.8);
    for (const e of S.R) if (!e.me && !e.sim.hidden) dot(e.sim.x, e.sim.z, '#6fc3cc', R * 0.9);
    const s = S.me.sim;
    g.save();
    // 离开路线范围时把车头留在小地图边缘，仍能看出回程方向。
    const dx = f.X(s.x) - w / 2,
      dz = f.Y(s.z) - H / 2;
    const scale = Math.max(1, Math.abs(dx) / (w / 2 - R * 2), Math.abs(dz) / (H / 2 - R * 2));
    const x = w / 2 + dx / scale,
      y = H / 2 + dz / scale;
    const target = s.returnTarget?.();
    if (target) {
      // 用真实世界方向画青色回程箭头。即使车头贴在图边或车道只有几像素远也能看清。
      const a = Math.atan2(target.z - s.z, target.x - s.x);
      const tx = f.X(target.x),
        ty = f.Y(target.z);
      const d = Math.hypot(tx - x, ty - y);
      g.save();
      g.lineCap = g.lineJoin = 'round';
      const outline = (width) => {
        g.lineWidth = width + R * 0.65;
        g.strokeStyle = '#10242c';
        g.stroke();
        g.lineWidth = width;
        g.strokeStyle = '#47ffec';
        g.stroke();
      };
      if (d > R * 5) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(tx, ty);
        g.setLineDash([R * 0.9, R * 1.25]);
        outline(R * 0.44);
        g.setLineDash([]);
        dot(target.x, target.z, '#47ffec', R * 0.85);
      }
      g.translate(x, y);
      g.rotate(a);
      g.beginPath();
      g.moveTo(2.3 * R, -1.28 * R);
      g.lineTo(3.65 * R, 0);
      g.lineTo(2.3 * R, 1.28 * R);
      outline(R * 0.88);
      g.restore();
    }
    g.translate(x, y);
    g.rotate(-s.yaw);
    g.beginPath();
    g.moveTo(0, -R * 2);
    g.lineTo(R * 1.4, R * 1.4);
    g.lineTo(0, R * 0.7);
    g.lineTo(-R * 1.4, R * 1.4);
    g.closePath();
    g.fillStyle = '#ffb21a';
    g.fill();
    g.lineWidth = R * 0.5;
    g.strokeStyle = '#10242c';
    g.stroke();
    g.restore();
  }
  _elev() {
    const c = this.e.elev,
      g = c.getContext('2d'),
      S = this.S,
      w = c.width,
      H = c.height,
      d = c.d || 1,
      T = S.w.track;
    if (!w) return;
    const p = this.prof,
      top = H * 0.3,
      bot = H * 0.92,
      Y = (v) => bot - p.y(v) * (bot - top - 4 * d) - 4 * d;
    if (!this.eb || this.eb.width !== w || this.eb.T !== T) {
      const b = (this.eb = document.createElement('canvas'));
      b.width = w;
      b.height = H;
      b.T = T;
      const q = b.getContext('2d'),
        n = Math.floor(w / d);
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1),
          k = Math.min(T.n - 1, Math.floor(u * (T.n - 1)));
        q.fillStyle = gradeColor(T.roadGrade[k]);
        const y = Y(p.at(u));
        q.fillRect(i * d, y, d + 0.6, bot - y);
      }
      q.strokeStyle = '#f5f2e9';
      q.lineWidth = 1.6 * d;
      q.beginPath();
      for (let i = 0; i < n; i++) {
        const y = Y(p.at(i / (n - 1)));
        if (i) q.lineTo(i * d, y);
        else q.moveTo(i * d, y);
      }
      q.stroke();
    }
    g.clearRect(0, 0, w, H);
    g.globalAlpha = 0.95;
    g.drawImage(this.eb, 0, 0);
    g.globalAlpha = 1;
    const X = (s) => clamp(s / T.len, 0, 1) * w;
    const at = (m) => (m.prog < 0 && T.closed ? 0 : m.s),
      me = S.me.sim,
      ms = at(me),
      x = X(ms);
    g.fillStyle = 'rgba(16,36,44,.52)';
    if (S.mode !== 'free' && x > 1) g.fillRect(0, top - 8 * d, x, bot - top + 8 * d);
    const mark = (s, col, r) => {
      const mx = X(s),
        y = Y(p.at(s / T.len));
      g.beginPath();
      g.arc(mx, y - r, r, 0, 7);
      g.fillStyle = col;
      g.fill();
      g.lineWidth = 1.2 * d;
      g.strokeStyle = '#10242c';
      g.stroke();
    };
    if (S.mode === 'free' && S.cards) for (const k of S.cards) if (!k.got) mark(k.s, '#e2532d', 3.4 * d);
    if (S.mode === 'downhill') T.splits.forEach((s, i) => mark(s, S.splits[i] ? '#80dfb1' : '#fff', 3.4 * d));
    for (const e of S.R) if (!e.me) mark(at(e.sim), '#6fc3cc', 3.6 * d);
    const y = Y(p.at(ms / T.len));
    g.fillStyle = '#ffb21a';
    g.strokeStyle = '#10242c';
    g.lineWidth = 1.4 * d;
    g.beginPath();
    g.moveTo(x, y - 2 * d);
    g.lineTo(x - 6 * d, y - 13 * d);
    g.lineTo(x + 6 * d, y - 13 * d);
    g.closePath();
    g.fill();
    g.stroke();
  }
  // 头顶名牌
  _labels(dt) {
    const S = this.S,
      W = innerWidth,
      H = innerHeight,
      cam = S.cam;
    // 近的优先；会压住排名表或别的名牌的先隐去
    if (!((this.towT -= dt) > 0)) {
      this.towT = 0.5;
      const r = this.race ? this.e.tower.getBoundingClientRect() : null;
      this.tow = r?.height ? [0, 0, r.right + 6, r.bottom + 6] : null;
    }
    const boxes = this.tow ? [this.tow] : [];
    const near = S.R.filter((e) => !e.me).sort((a, b) => a.rider.dist - b.rider.dist);
    for (const e of near) {
      let L = this.labs.get(e.id);
      if (!L) {
        L = { el: h('div.lab', h('b', e.name)), t: 0 };
        this.labs.set(e.id, L);
        this.e.lab.append(L.el);
      }
      const d = e.rider.dist,
        v = this.v.copy(e.rider.pos);
      v.y += 2.05;
      v.project(cam);
      const ok =
        !this.hideLab &&
        !S.timed &&
        S.phase !== 'grid' &&
        !e.sim.hidden &&
        d < 60 &&
        d > 1.5 &&
        v.z < 1 &&
        Math.abs(v.x) < 1.05 &&
        Math.abs(v.y) < 1.05;
      if (L.on !== ok) {
        L.on = ok;
        L.el.hidden = !ok;
      }
      if (L.say > 0) {
        L.say -= dt;
        if (L.say <= 0) L.b.remove();
      }
      if (!ok) continue;
      const k = clamp(1.15 - d / 90, 0.6, 1),
        x = (v.x * 0.5 + 0.5) * W,
        y = (-v.y * 0.5 + 0.5) * H,
        w = (e.name.length * 7 + 9) * k,
        box = [x - w, y - 24 * k, x + w, y];
      const free = L.say > 0 || !boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
      if (free) boxes.push(box);
      if (L.free !== free) {
        L.free = free;
        L.el.style.opacity = free ? 1 : 0;
      }
      L.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%) scale(${k.toFixed(2)})`;
    }
    for (const [id, L] of this.labs)
      if (!S.R.some((e) => e.id === id)) {
        L.el.remove();
        this.labs.delete(id);
      }
  }
  bubble(id, text) {
    const L = this.labs.get(id);
    if (!L) {
      this.note(text);
      return;
    }
    L.b?.remove();
    L.b = h('em', text);
    L.el.prepend(L.b);
    L.say = 2.4;
  }

  setItem(k) {
    this.it = k;
    const E = this.e;
    clear(E.iic);
    E.item.classList.toggle('has', !!k);
    E.item.classList.remove('roll');
    if (k) {
      E.iic.append(itemIcon(k, 52));
      this._tx(E.inm, ITEMS[k].name);
      this._tx(E.itp, `${ITEMS[k].tip}`);
    } else {
      this._tx(E.inm, '');
      this._tx(E.itp, '');
    }
    const b = this.tb?.use;
    if (b) {
      clear(b);
      b.append(k ? itemIcon(k, 40) : icon('fish', 26));
      b.classList.toggle('has', !!k);
    }
  }
  _roll() {
    const n = Math.floor(performance.now() / 70);
    if (n === this.rn) return;
    this.rn = n;
    const K = Object.keys(ITEMS),
      k = K[n % K.length];
    clear(this.e.iic).append(itemIcon(k, 52));
    this.e.item.classList.add('has', 'roll');
    this._tx(this.e.inm, '');
    this._tx(this.e.itp, '');
    this.it = undefined;
  }
  note(t) {
    const n = h('p', t);
    this.e.feed.append(n);
    while (this.e.feed.children.length > 4) this.e.feed.firstChild.remove();
    setTimeout(() => n.classList.add('out'), 2600);
    setTimeout(() => n.remove(), 3100);
  }
  big(t, sub, cls = '', ms = 1700) {
    const E = this.e.msg;
    clear(E);
    const n = h(`div.big${cls ? `.${cls}` : ''}`, h('b', t), sub ? h('span', sub) : null);
    E.append(n);
    clearTimeout(this.mt);
    this.mt = setTimeout(() => {
      n.classList.add('out');
      setTimeout(() => n.remove(), 300);
    }, ms);
  }
  msg(k, d) {
    if (k === 'count') this.big(d, '', 'count', 950);
    else if (k === 'go') this.big('出发！', this.S.mode === 'downhill' ? `速降 ${routeDrop(this.S.w.track)}` : '', 'go', 900);
    else if (k === 'split') this.note(`计时点 ${d.n} · ${fmtTime(d.t, 2)} · ${Math.round(d.v * 3.6)} km/h`);
    else if (k === 'note' || k === 'air') this.note(k === 'air' ? `滞空 ${d.toFixed(1)} 秒` : d);
    else if (k === 'big') this.big(d, '', '', 2600);
    else if (k === 'lap') this.big(d.last ? '最后一圈' : `第 ${d.n} 圈`, `上一圈 ${fmtTime(d.t, 2)}`);
    else if (k === 'wrong') this.big('方向反了', '掉头继续', 'warn', 1500);
    else if (k === 'hitby') this.big(d.name ? `${d.name} 的${TXT[d.k]}` : `踩到${TXT[d.k]}了`, '', 'warn', 1300);
    else if (k === 'pos') {
      const e = this.e.pos;
      e.classList.remove('up', 'down');
      void e.offsetWidth;
      e.classList.add(d.up ? 'up' : 'down');
    } else if (k === 'finish')
      this.big(
        this.S.timed ? fmtTime(d.t, 2) : `第 ${d.p} 名`,
        this.S.mode === 'downhill' ? '速降完赛' : this.S.timed ? '完成计时' : fmtTime(d.t, 2),
        'fin',
        4200,
      );
  }

  // ---------- 触屏 ----------
  _touch() {
    const t = this.app.input.touch,
      B = (this.tb = {});
    const pad = h('div.pad', (B.k = h('i')), h('span', '左右滑动转向'));
    const mv = (e) => {
      const r = pad.getBoundingClientRect(),
        x = clamp((e.clientX - r.left - r.width / 2) / (r.width * 0.36), -1, 1);
      t.steer = Math.sign(x) * Math.pow(Math.abs(x), 1.35);
      B.k.style.transform = `translateX(${x * r.width * 0.33}px)`;
      pad.classList.add('used');
    };
    let id = null;
    pad.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      pad.setPointerCapture(id);
      mv(e);
      e.preventDefault();
    });
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId === id) mv(e);
    });
    const up = (e) => {
      if (e.pointerId === id) {
        id = null;
        t.steer = 0;
        B.k.style.transform = '';
      }
    };
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    const btn = (c, ic, name, dn, u) => {
      const b = h(`button.tb.${c}`, { type: 'button', 'aria-label': name }, ic);
      b.addEventListener('pointerdown', (e) => {
        b.setPointerCapture(e.pointerId);
        b.classList.add('dn');
        dn();
        e.preventDefault();
      });
      const f = () => {
        b.classList.remove('dn');
        u?.();
      };
      b.addEventListener('pointerup', f);
      b.addEventListener('pointercancel', f);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      return b;
    };
    return h(
      'div.touch',
      { hidden: true },
      pad,
      h(
        'div.tbs',
        (B.use = btn('use', icon('fish', 26), '使用道具', () => {
          t.use = 1;
        })),
        btn(
          'brk',
          icon('brake', 28),
          '刹车',
          () => {
            t.brk = 1;
            t.thr = 0;
          },
          () => {
            t.brk = 0;
            t.thr = 1;
          },
        ),
        (B.spr = btn(
          'spr',
          icon('sprint', 28),
          '冲刺',
          () => {
            t.sprint = 1;
          },
          () => {
            t.sprint = 0;
          },
        )),
        btn(
          'jmp',
          icon('wing', 36),
          '跳跃与扑翼',
          () => {
            t.jump++;
            t.hold = 1;
          },
          () => {
            t.hold = 0;
          },
        ),
      ),
    );
  }
  enableTouch() {
    const t = this.app.input.touch;
    if (t.active) return;
    t.active = true;
    t.thr = 1;
    document.body.classList.add('is-touch');
    if (this.on) {
      this.touch.hidden = false;
    }
  }
}
