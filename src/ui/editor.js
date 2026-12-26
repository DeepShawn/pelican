// 路线编辑器：在晕渲地图上手绘或拖点，实时算出弯道、桥梁、立交与海拔，再生成 3D 世界。
import { h, add, clear, icon, seg, step, toggle, slider, row } from './dom.js';
import { relief, reliefWindow, strokeRoute, startMark, MAP_HALF, profile, gradeColor } from './map.js';
import { store } from './store.js';
import {
  Track,
  centerline,
  strokeToPoints,
  simplify,
  defaultDef,
  mountainRoute,
  MIN_DISTANCE,
  MAX_DISTANCE,
} from '../world/track.js';
import { trackStats, goodRandom } from '../world/tracks.js';
import { BIOMES, SURFACES, DRAW_HALF } from '../world/biomes.js';
import { TOD, WEATHER } from '../gfx/sky.js';
import { clamp, mod, fmtMeters } from '../core/math.js';

const cap = (o) => Object.entries(o).map(([k, v]) => [k, v.name]);
const SW = {
  coast: ['#e6d9b0', '#9fbf7c', '#3f93a8'],
  alpine: ['#f2f5f7', '#6f9f78', '#3b86a8'],
  autumn: ['#e8c07a', '#c9713c', '#5a8c9c'],
  desert: ['#ecc79a', '#c9764c', '#a4523a'],
  spring: ['#f3c6cf', '#a9cf94', '#7fb4c0'],
  fjord: ['#d6e1ec', '#486a55', '#29596b'],
  meadow: ['#ffe3a1', '#d5a344', '#719158'],
  lagoon: ['#fff4cd', '#65b391', '#1294a4'],
};

export class Editor {
  constructor(app, o = {}) {
    this.app = app;
    this.id = o.id || null;
    this.from = o.from || (() => app.go('home'));
    this.def = defaultDef({
      name: '',
      biome: 'coast',
      seed: 297,
      tod: 'noon',
      ...(o.def ? JSON.parse(JSON.stringify(o.def)) : {}),
    });
    if (!this.id && o.def) this.def.name = o.keep ? o.def.name : `${o.def.name} 改`.slice(0, 12);
    this.tool = this.def.distance ? 'pan' : this.def.pts.length ? 'edit' : 'draw';
    this.hist = [];
    this.fut = [];
    this.sel = -1;
    this.view = { x: 0, z: 0, s: 0.5 };
    this.ptr = new Map();
    this.raw = null;
    this._build();
    app.ui.show(this.el, () => this.leave(), 'editor');
    this._tool(this.tool);
    requestAnimationFrame(() => {
      this._size();
      if (this.def.pts.length > 1) this.fitView();
      else this.fitAll();
      this._terrain();
      this.changed();
    });
    this.ro = new ResizeObserver(() => {
      this._size();
      this.draw();
      this._prof();
    });
    this.ro.observe(this.cv);
    this.onk = (e) => this._keys(e);
    addEventListener('keydown', this.onk);
  }
  get fn() {
    const k = `${this.def.biome}${this.def.seed}`;
    if (this._fk !== k) {
      this._fk = k;
      this._fn = BIOMES[this.def.biome].make(this.def.seed);
    }
    return this._fn;
  }
  close() {
    this.ro.disconnect();
    removeEventListener('keydown', this.onk);
    clearTimeout(this.tm);
    clearTimeout(this.ct);
  }
  leave() {
    if (this.dirty && this.def.pts.length > 1)
      this.app.ui.dialog('路线还没有保存', h('p', '现在离开会丢掉这次的修改。'), [
        ['继续编辑', () => {}],
        [
          '不保存',
          () => {
            this.close();
            this.from();
          },
          'bad',
        ],
        [
          '保存并离开',
          () => {
            if (this.save()) {
              this.close();
              this.from();
            }
          },
          'pri',
        ],
      ]);
    else {
      this.close();
      this.from();
    }
  }

  _build() {
    const d = this.def,
      ui = this.app.ui,
      B = (this.b = {});
    const tb = (k, ic, t, f) => (B[k] = h('button.icb', { type: 'button', title: t, 'aria-label': t, onclick: f }, icon(ic)));
    this.cv = h('canvas.emap');
    this.hint = h('p.ehint');
    this.ctx = this.cv.getContext('2d');
    this.stats = h('dl.stats');
    this.warn = h('p.warn', { role: 'status' });
    this.pf = h('canvas.epf');
    const upd = (k, v, heavy) => {
      this.push();
      d[k] = v;
      if (heavy) this._terrain();
      this.changed();
    };
    const nm = h('input.tx', { type: 'text', maxLength: 12, placeholder: '给路线起个名字', 'aria-label': '路线名字' });
    nm.value = d.name;
    nm.addEventListener('input', () => {
      d.name = nm.value.trim();
      this.dirty = true;
    });
    this.nm = nm;
    const drop = (this.dropInput = h('input.tx', {
      type: 'number',
      min: 0,
      step: 'any',
      inputMode: 'decimal',
      placeholder: '随地形',
      value: d.drop ?? '',
      'aria-label': '自定义落差（米）',
    }));
    let typing = false;
    drop.addEventListener('input', () => {
      if (!drop.validity.valid) return;
      const value = drop.value === '' ? null : drop.valueAsNumber;
      if (value === d.drop) return;
      if (!typing) this.push();
      typing = true;
      if (d.closed && value != null) {
        d.closed = false;
        d.elev = null;
        d.laps = 1;
        this.sL.set(1);
      }
      d.drop = value;
      this.changed(true);
      this.soon();
    });
    drop.addEventListener('blur', () => {
      typing = false;
    });
    drop.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && drop.reportValidity()) drop.blur();
    });
    const km = (this.kmInput = h('input.tx', {
      type: 'number',
      required: true,
      min: MIN_DISTANCE / 1000,
      max: MAX_DISTANCE / 1000,
      step: 0.001,
      inputMode: 'decimal',
      value: (d.distance ?? MAX_DISTANCE) / 1000,
      'aria-label': '生成里程（公里）',
    }));
    const generate = () => {
      if (!km.reportValidity() || !drop.reportValidity()) return;
      this.push();
      Object.assign(d, mountainRoute(Math.round(km.valueAsNumber * 1000)));
      this.sL.set(1);
      this.sel = -1;
      this._tool('pan');
      this.fitView();
      this.changed();
    };
    km.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') generate();
    });
    this.downhill = h(
      'button.btn.ghost.w',
      {
        type: 'button',
        hidden: true,
        onclick: () => {
          if (!this.save()) return;
          store.last.sub = 'downhill';
          this.app.go('setup', { mode: 'race', id: this.id });
        },
      },
      icon('flag', 18),
      '保存并进入速降专项赛',
    );
    const bio = h('div.pick.bio');
    Object.entries(BIOMES).forEach(([k, b]) => {
      const e = h(
        'button',
        {
          type: 'button',
          'aria-pressed': k === d.biome,
          onclick: () => {
            [...bio.children].forEach((x) => x.setAttribute('aria-pressed', x === e));
            this.push();
            d.biome = k;
            d.tod = b.defaultTod;
            this.sTod.set(d.tod);
            this._terrain();
            this.changed();
          },
        },
        h('i', { style: `background:linear-gradient(135deg,${SW[k][0]} 0 34%,${SW[k][1]} 34% 67%,${SW[k][2]} 67%)` }),
        b.name,
      );
      bio.append(e);
    });
    this.bio = bio;
    this.sTod = seg(cap(TOD), d.tod, (v) => upd('tod', v), { label: '时段' });
    this.sW = seg(cap(WEATHER), d.weather, (v) => upd('weather', v), { label: '天气' });
    this.sSu = seg(
      Object.entries(SURFACES).map(([k, v]) => [k, v.name]),
      d.surface,
      (v) => upd('surface', v),
      { label: '路面' },
    );
    this.sWd = slider(
      d.width,
      (v) => {
        d.width = v;
        wv.textContent = `${v.toFixed(1)} m`;
        this.dirty = true;
        this.draw();
        this.soon();
      },
      { min: 5, max: 12, step: 0.5, label: '路宽' },
    );
    const wv = h('output', `${d.width.toFixed(1)} m`);
    this.wv = wv;
    this.sL = step(
      d.laps,
      1,
      9,
      (v) => {
        this.lapSet = true;
        upd('laps', v);
      },
      ' 圈',
    );
    this.sR = toggle(d.ramps, (v) => upd('ramps', v), '跳台');
    this.sTunnel = toggle(d.tunnel, (v) => upd('tunnel', v), '水下隧道');
    this.tunnelRow = row('水下隧道', this.sTunnel, '跨水直段需至少 310 米');
    this.el = h(
      'div.scr.editor',
      h(
        'div.emain',
        this.cv,
        h(
          'div.etop',
          h('button.icb', { type: 'button', 'aria-label': '返回', onclick: () => this.leave() }, icon('back')),
          h(
            'div.tools',
            tb('draw', 'pen', '手绘（B）', () => this._tool('draw')),
            tb('edit', 'node', '拖点微调（V）', () => this._tool('edit')),
            tb('pan', 'hand', '移动地图（空格）', () => this._tool('pan')),
          ),
          h(
            'div.tools',
            tb('undo', 'undo', '撤销（Ctrl+Z）', () => this.undo()),
            tb('redo', 'redo', '重做（Ctrl+Y）', () => this.redo()),
          ),
          h(
            'div.tools',
            tb('rand', 'dice', '随机来一条', () => this.random()),
            tb('loop', 'loop', '首尾闭合或断开', () => {
              if (d.pts.length < 3) return;
              this.push();
              d.closed = !d.closed;
              d.distance = null;
              if (d.closed) d.drop = null;
              d.elev = null;
              this.changed();
            }),
            tb('flip', 'flip', '反向骑行', () => {
              this.push();
              d.pts.reverse();
              if (d.closed) d.pts.unshift(d.pts.pop());
              if (d.elev) d.elev.reverse();
              this.changed();
            }),
            tb('del', 'trash', '清空路线', () => {
              if (!d.pts.length) return;
              this.push();
              d.pts = [];
              d.distance = null;
              d.elev = null;
              this._tool('draw');
              this.changed();
            }),
          ),
        ),
        this.hint,
      ),
      h(
        'aside.eside',
        h(
          'div.escroll',
          nm,
          h(
            'div.route-plan',
            h('label', '自定义落差（米）', drop),
            h('label', '生成里程 (km)', km),
            h('button.btn', { type: 'button', onclick: generate, title: '按里程重新生成单程路线，可撤销' }, '生成'),
          ),
          h('p.note', '落差不限，填写后改为单程，留空随地形。生成会替换路线，最长 20 公里，可撤销。'),
          this.downhill,
          h('h3', '地貌'),
          bio,
          h(
            'button.btn.ghost.w',
            {
              type: 'button',
              onclick: () => {
                this.push();
                d.seed = Math.floor(Math.random() * 65000) + 1;
                this._terrain();
                this.changed();
              },
            },
            icon('dice', 20),
            '换一片地形',
          ),
          this.stats,
          this.warn,
          h(
            'h3',
            '海拔',
            (this.lk = h(
              'button.lk',
              {
                type: 'button',
                hidden: true,
                onclick: () => {
                  this.push();
                  d.elev = null;
                  d.drop = null;
                  this.changed();
                },
              },
              '恢复自然起伏',
            )),
          ),
          this.pf,
          h('p.note', '拖动圆点抬高或压低路面，离地太高会自动架桥。'),
          h('h3', '环境'),
          row('时段', this.sTod),
          row('天气', this.sW),
          this.tunnelRow,
          h('h3', '路面'),
          row('材质', this.sSu),
          row('路宽', h('div.wsl', this.sWd, wv)),
          row('圈数', this.sL),
          row('跳台', this.sR, '平直路段自动摆放'),
        ),
        h(
          'div.acts',
          h(
            'button.btn.ghost',
            { type: 'button', title: '复制分享码', onclick: () => this.ok() && ui.share(this.named()) },
            icon('copy', 20),
            '分享',
          ),
          h('button.btn', { type: 'button', onclick: () => this.save() }, icon('save', 20), '保存'),
          h('button.btn.pri', { type: 'button', onclick: () => this.ride() }, icon('bike', 22), '试骑'),
        ),
      ),
    );
    this._map();
    this._elevUI();
  }
  named() {
    return { ...this.def, name: this.def.name || '我的路线' };
  }
  ok() {
    if (!this.dropInput.reportValidity()) return false;
    if (this.ct) this.changed();
    if (!this.track || this.bad) {
      this.app.ui.toast(this.bad || '先在地图上画一条路线', 1);
      return false;
    }
    return true;
  }
  save() {
    if (!this.ok()) return false;
    const d = this.named();
    this.def.name = this.nm.value = d.name;
    this.id = store.saveRoute(d, this.id);
    this.dirty = false;
    store.last.track = this.id;
    store.save('last');
    this.app.ui.toast(`已保存「${d.name}」`);
    return true;
  }
  ride() {
    if (!this.ok()) return;
    const d = this.named();
    this.close();
    this.app.ride({
      mode: 'free',
      def: d,
      edit: { def: { ...this.def }, id: this.id, from: this.from, keep: 1, dirty: this.dirty },
    });
  }

  // ---------- 历史 ----------
  snap() {
    const { pts, elev, closed, drop, distance, biome, seed, tod, weather, surface, width, laps, ramps, tunnel } = this.def;
    return JSON.stringify({ pts, elev, closed, drop, distance, biome, seed, tod, weather, surface, width, laps, ramps, tunnel });
  }
  push() {
    this.hist.push(this.snap());
    if (this.hist.length > 80) this.hist.shift();
    this.fut = [];
    this.dirty = true;
  }
  _restore(s) {
    const o = JSON.parse(s),
      refit = o.distance !== this.def.distance,
      re = o.biome !== this.def.biome || o.seed !== this.def.seed;
    Object.assign(this.def, o);
    if (refit) {
      if (o.pts.length > 1) this.fitView();
      else this.fitAll();
      this._tool(o.distance ? 'pan' : o.pts.length ? 'edit' : 'draw');
    }
    this.kmInput.value = (o.distance ?? MAX_DISTANCE) / 1000;
    this.sel = -1;
    if (re) this._terrain();
    this.sTod.set(o.tod);
    this.sW.set(o.weather);
    this.sSu.set(o.surface);
    this.sWd.set(o.width);
    this.wv.textContent = `${o.width.toFixed(1)} m`;
    this.sL.set(o.laps);
    this.sR.set(o.ramps);
    this.sTunnel.set(o.tunnel);
    [...this.bio.children].forEach((x, i) => x.setAttribute('aria-pressed', Object.keys(BIOMES)[i] === o.biome));
    this.changed();
  }
  undo() {
    if (!this.hist.length) return;
    this.fut.push(this.snap());
    this._restore(this.hist.pop());
  }
  redo() {
    if (!this.fut.length) return;
    this.hist.push(this.snap());
    this._restore(this.fut.pop());
  }
  _keys(e) {
    if (/INPUT|TEXTAREA/.test(e.target?.tagName || '') || this.app.ui.modal) return;
    const c = e.ctrlKey || e.metaKey;
    if (c && e.code === 'KeyZ') {
      if (e.shiftKey) this.redo();
      else this.undo();
      e.preventDefault();
    } else if (c && e.code === 'KeyY') {
      this.redo();
      e.preventDefault();
    } else if (c) return;
    else if (e.code === 'KeyB') this._tool('draw');
    else if (e.code === 'KeyV') this._tool('edit');
    else if (e.code === 'Space') this._tool('pan');
    else if ((e.code === 'Delete' || e.code === 'Backspace') && this.sel >= 0) this._delPoint(this.sel);
  }
  _tool(t) {
    this.tool = t;
    for (const k of ['draw', 'edit', 'pan']) {
      this.b[k].classList.toggle('on', k === t);
      this.b[k].setAttribute('aria-pressed', k === t);
    }
    this.cv.dataset.tool = t;
    this.sel = -1;
    this._hint();
    this.draw();
  }
  _hint() {
    const n = this.def.pts.length;
    this.hint.textContent =
      this.tool === 'draw'
        ? n
          ? this.def.closed
            ? '再画一笔会替换现有路线'
            : '从终点接着画可以延长，另起一笔会重画'
          : '按住并拖动，画出你想骑的路线；回到起点就是环线'
        : this.tool === 'edit'
          ? '拖动圆点调整弯道，点路线加点，双击圆点删除'
          : '拖动移动地图，滚轮或双指缩放';
  }

  // ---------- 地图 ----------
  _size() {
    const r = this.cv.getBoundingClientRect(),
      d = (this.d = Math.min(2, devicePixelRatio || 1));
    this.W = r.width;
    this.H = r.height;
    this.cv.width = Math.round(r.width * d);
    this.cv.height = Math.round(r.height * d);
  }
  fitAll() {
    this.view = { x: 0, z: 0, s: Math.min(this.W, this.H) / (DRAW_HALF * 2.06) };
  }
  fitView() {
    let a = 1e9,
      b = -1e9,
      c = 1e9,
      e = -1e9;
    for (const p of this.def.pts) {
      a = Math.min(a, p[0]);
      b = Math.max(b, p[0]);
      c = Math.min(c, p[1]);
      e = Math.max(e, p[1]);
    }
    this.view = {
      x: (a + b) / 2,
      z: (c + e) / 2,
      s: Math.max(0.08, Math.min((this.W - 70) / Math.max(240, b - a), (this.H - 136) / Math.max(240, e - c), 2)),
    };
  }
  X(x) {
    return (x - this.view.x) * this.view.s + this.W / 2;
  }
  Y(z) {
    return (z - this.view.z) * this.view.s + this.H / 2;
  }
  ix(x) {
    return (x - this.W / 2) / this.view.s + this.view.x;
  }
  iz(y) {
    return (y - this.H / 2) / this.view.s + this.view.z;
  }
  _terrain() {
    const d = this.def;
    this.map = relief(d.biome, d.seed, 220);
    this.draw();
    clearTimeout(this.tm);
    this.tm = setTimeout(() => {
      this.map = relief(d.biome, d.seed, 720);
      this.draw();
    }, 60);
  }
  zoom(k, x, y) {
    const wx = this.ix(x),
      wz = this.iz(y),
      v = this.view;
    v.s = clamp(v.s * k, Math.min(0.22, Math.max(0.08, (this.H - 136) / (2 * MAP_HALF))), 5);
    v.x = wx - (x - this.W / 2) / v.s;
    v.z = wz - (y - this.H / 2) / v.s;
    v.x = clamp(v.x, -MAP_HALF, MAP_HALF);
    v.z = clamp(v.z, -MAP_HALF, MAP_HALF);
    this.draw();
  }
  _map() {
    const c = this.cv,
      P = this.ptr;
    const at = (e) => {
      const r = c.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const lim = (v) => clamp(v, -DRAW_HALF, DRAW_HALF);
    let drag = null,
      last = 0,
      lx = 0,
      ly = 0;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const [x, y] = at(e);
      P.set(e.pointerId, [x, y]);
      if (P.size === 2) {
        if (this.raw) {
          this.raw = null;
        }
        if (drag?.k === 'pt') this.undo();
        const [a, b] = [...P.values()];
        drag = { k: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
        this.draw();
        return;
      }
      if (P.size > 2) return;
      if (this.tool === 'pan' || e.button === 1 || e.button === 2) {
        drag = { k: 'pan', x, y };
        return;
      }
      const wx = lim(this.ix(x)),
        wz = lim(this.iz(y));
      if (this.tool === 'draw') {
        const Q = this.def.pts,
          n = Q.length;
        this.ext = !this.def.closed && n > 1 && Math.hypot(this.X(Q[n - 1][0]) - x, this.Y(Q[n - 1][1]) - y) < 26;
        this.raw = [[wx, wz]];
        drag = { k: 'draw' };
        this.draw();
        return;
      }
      // 拖点：先找圆点，再找线段
      const near = this._near(x, y, e.pointerType === 'touch' ? 26 : 13),
        now = performance.now();
      if (near >= 0 && now - last < 330 && Math.hypot(x - lx, y - ly) < 14) {
        this._delPoint(near);
        drag = null;
        last = 0;
        return;
      }
      last = now;
      lx = x;
      ly = y;
      if (near >= 0) {
        this.push();
        this.sel = near;
        drag = { k: 'pt', i: near, x: wx, z: wz, from: this.def.pts.map((p) => p.slice()), solo: e.shiftKey };
      } else {
        const i = this._onLine(x, y);
        if (i >= 0) {
          if (this.def.pts.length >= 400) {
            this.app.ui.toast('控制点已满，请先删除一些点', 1);
            return;
          }
          this.push();
          this.def.distance = null;
          this.def.pts.splice(i, 0, [Math.round(wx * 2) / 2, Math.round(wz * 2) / 2]);
          this.sel = i;
          drag = { k: 'pt', i, x: wx, z: wz, from: this.def.pts.map((p) => p.slice()), solo: e.shiftKey };
          this.changed(true);
        } else {
          this.sel = -1;
          drag = { k: 'pan', x, y };
        }
      }
      this.draw();
    });
    c.addEventListener('pointermove', (e) => {
      const [x, y] = at(e);
      if (!P.has(e.pointerId)) {
        if (this.tool === 'edit') c.style.cursor = this._near(x, y, 13) >= 0 ? 'grab' : this._onLine(x, y) >= 0 ? 'copy' : '';
        return;
      }
      P.set(e.pointerId, [x, y]);
      if (!drag) return;
      if (drag.k === 'pinch' && P.size === 2) {
        const [a, b] = [...P.values()],
          d = Math.hypot(a[0] - b[0], a[1] - b[1]),
          mx = (a[0] + b[0]) / 2,
          my = (a[1] + b[1]) / 2;
        this.view.x -= (mx - drag.x) / this.view.s;
        this.view.z -= (my - drag.y) / this.view.s;
        this.zoom(d / drag.d, mx, my);
        drag.d = d;
        drag.x = mx;
        drag.y = my;
      } else if (drag.k === 'pan') {
        this.view.x -= (x - drag.x) / this.view.s;
        this.view.z -= (y - drag.y) / this.view.s;
        drag.x = x;
        drag.y = y;
        this.zoom(1, x, y);
      } else if (drag.k === 'draw' && this.raw) {
        for (const q of e.getCoalescedEvents?.() || [e]) {
          const [a, b] = at(q),
            w = [lim(this.ix(a)), lim(this.iz(b))],
            l = this.raw[this.raw.length - 1];
          if (Math.hypot(w[0] - l[0], w[1] - l[1]) > 2.5) this.raw.push(w);
        }
        this.draw();
      } else if (drag.k === 'pt') {
        // 附近的点跟着一起动，弯道保持圆顺
        const dx = this.ix(x) - drag.x,
          dz = this.iz(y) - drag.z,
          F = drag.from,
          n = F.length,
          R = 75;
        const mv = (i, k) => {
          this.def.pts[i] = [Math.round(lim(F[i][0] + dx * k) * 2) / 2, Math.round(lim(F[i][1] + dz * k) * 2) / 2];
        };
        this.def.distance = null;
        mv(drag.i, 1);
        if (!drag.solo)
          for (const s of [-1, 1]) {
            let L = 0;
            for (let k = 1; k < n / 2; k++) {
              const i = drag.i + s * k;
              if (!this.def.closed && (i < 0 || i >= n)) break;
              const a = F[mod(i, n)],
                b = F[mod(i - s, n)];
              L += Math.hypot(a[0] - b[0], a[1] - b[1]);
              if (L > R) break;
              mv(mod(i, n), 0.5 + 0.5 * Math.cos((Math.PI * L) / R));
            }
          }
        this.changed(true);
      }
    });
    const up = (e) => {
      if (!P.delete(e.pointerId)) return;
      const k = drag?.k;
      if (P.size) {
        drag = null;
        return;
      }
      drag = null;
      if (k === 'draw' && this.raw) this._finish();
      else if (k === 'pt') this.changed();
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', (e) => {
      this.raw = null;
      up(e);
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener(
      'wheel',
      (e) => {
        const [x, y] = at(e);
        this.zoom(Math.exp(-e.deltaY * 0.0015), x, y);
        e.preventDefault();
      },
      { passive: false },
    );
  }
  _near(x, y, r) {
    let b = -1,
      bd = r;
    this.def.pts.forEach((p, i) => {
      const d = Math.hypot(this.X(p[0]) - x, this.Y(p[1]) - y);
      if (d < bd) {
        bd = d;
        b = i;
      }
    });
    return b;
  }
  _onLine(x, y) {
    const Q = this.def.pts,
      n = Q.length;
    let b = -1,
      bd = 12;
    for (let i = 0; i < (this.def.closed ? n : n - 1); i++) {
      const a = Q[i],
        c = Q[(i + 1) % n],
        ax = this.X(a[0]),
        ay = this.Y(a[1]),
        dx = this.X(c[0]) - ax,
        dy = this.Y(c[1]) - ay,
        t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1),
        d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (d < bd) {
        bd = d;
        b = i + 1;
      }
    }
    return b;
  }
  _delPoint(i) {
    if (this.def.pts.length <= 3) {
      this.app.ui.toast('至少保留三个点', 1);
      return;
    }
    this.push();
    this.def.distance = null;
    this.def.pts.splice(i, 1);
    this.sel = -1;
    this.changed();
  }
  _finish() {
    const raw = this.raw;
    this.raw = null;
    let L = 0;
    for (let i = 1; i < raw.length; i++) L += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
    if (L < 30) {
      this.draw();
      return;
    }
    const ext = this.ext && this.def.pts.length > 1;
    const src = ext ? [...centerline(this.def.pts, false, 4).pts, ...raw] : raw;
    const r = strokeToPoints(src, 24 / this.view.s + 16);
    if (r.pts.length < 2) {
      this.draw();
      return;
    }
    for (let eps = 4.5; r.pts.length > 380; eps *= 1.25) r.pts = simplify(r.pts, eps);
    this.push();
    this.def.distance = null;
    this.def.pts = r.pts;
    this.def.closed = r.closed && this.def.drop == null;
    this.def.elev = null;
    this.changed();
    this._laps();
  }
  /** 按长度给一个大约四分钟的圈数；手动改过就不再动 */
  _laps() {
    if (this.lapSet || !this.st) return;
    const n = this.def.closed ? clamp(Math.round(230 / this.st.time), 1, 6) : 1;
    this.def.laps = n;
    this.sL.set(n);
  }
  random() {
    this.push();
    const b = BIOMES[this.def.biome];
    this.def.pts = goodRandom(this.fn, !!b.water);
    this.def.distance = null;
    this.def.closed = this.def.drop == null;
    this.def.elev = null;
    this.fitView();
    this.changed();
    this._laps();
  }

  // ---------- 计算 ----------
  changed(live) {
    this._hint();
    this.b.undo.disabled = !this.hist.length;
    this.b.redo.disabled = !this.fut.length;
    this.b.loop.classList.toggle('on', this.def.closed && this.def.pts.length > 2);
    this.lk.hidden = !this.def.elev && this.def.drop == null;
    if (document.activeElement !== this.dropInput) this.dropInput.value = this.def.drop ?? '';
    this.line = this.def.pts.length > 1 ? centerline(this.def.pts, this.def.closed, 5).pts : null;
    if (live && this.cost > 45) {
      this.draw();
      return;
    }
    if (live) {
      this.draw();
      this.soon();
    } else {
      clearTimeout(this.ct);
      this.ct = null;
      this._calc();
    }
  }
  soon() {
    if (this.ct) return;
    this.ct = setTimeout(() => {
      this.ct = null;
      this._calc();
    }, 90);
  }
  _calc() {
    const d = this.def;
    this.track = null;
    this.bad = d.pts.length < 2 ? '先在地图上画一条路线' : '';
    if (!this.bad) {
      const t0 = performance.now();
      try {
        this.track = new Track(d, this.fn);
      } catch (e) {
        this.bad = e instanceof RangeError ? e.message : '这条路线算不出来，换个画法试试';
      }
      this.cost = performance.now() - t0;
    }
    clear(this.stats);
    const t = this.track;
    let w = '';
    if (t) {
      const s = trackStats(t);
      this.st = s;
      const D = (a, b) => h('div', h('dt', a), h('dd', b));
      add(this.stats, [
        D(d.closed ? '每圈' : '全程', `${(s.distance / 1000).toFixed(2)} km`),
        d.drop != null || s.drop > s.climb
          ? D('落差', fmtMeters(d.drop ?? Math.round(s.drop)))
          : D('爬升', `${Math.round(s.climb)} m`),
        D('最陡', `${Math.round(s.grade * 100)}%`),
        D('弯道', `${s.turns} 个`),
        D(
          '难度',
          h(
            'span.lv',
            [1, 2, 3, 4, 5].map((i) => h(i <= s.level ? 'i.on' : 'i')),
          ),
        ),
      ]);
      if (s.len < MIN_DISTANCE) {
        this.bad = '太短了，至少画 220 米';
      }
      w =
        this.bad ||
        [
          s.scaled ? '坡度过陡，骑行场景按比例缩放高度，海拔图保留设定落差' : '',
          s.crossings ? `${s.crossings} 处交叉会自动建成立交` : '',
          s.bridge > 0.5 ? '一半以上的路段需要架桥' : '',
        ]
          .filter(Boolean)
          .join('；');
      this.prof = profile(t, 200);
    } else this.prof = null;
    this.downhill.hidden = !(d.drop > 0 && !this.bad);
    if (t?.lift) {
      clearTimeout(this.tm);
      this.tm = setTimeout(() => {
        const h = MAP_HALF;
        this.map = { canvas: reliefWindow(d.biome, d.seed, -h, -h, 2 * h, 2 * h, 420, 420, t.lift) };
        this.draw();
      }, 140);
      this.lifted = true;
    } else if (this.lifted) {
      this.lifted = false;
      this._terrain();
    }
    this.sTunnel.disabled = !t?.tube && !d.tunnel;
    this.tunnelRow.querySelector('small').textContent = t?.tube
      ? `跨水 ${Math.round(t.tube.length)} 米 · 最深 ${t.tube.depth} 米`
      : '需平缓、无交叉的跨水段 ≥ 310 米';
    if (t && d.tunnel && !t.tube && !w) w = '没有合适的跨水段，保留原路面';
    this.warn.textContent = w;
    this.warn.classList.toggle('bad', !!this.bad && d.pts.length > 1);
    this.draw();
    this._prof();
  }

  draw() {
    if (this.q) return;
    this.q = requestAnimationFrame(() => {
      this.q = 0;
      this._draw();
    });
  }
  _draw() {
    const g = this.ctx,
      d = this.d || 1,
      D = this.def,
      v = this.view;
    if (!this.W) return;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.fillStyle = '#22363f';
    g.fillRect(0, 0, this.W, this.H);
    g.imageSmoothingQuality = 'high';
    if (this.map) {
      const s = MAP_HALF * 2 * v.s;
      g.drawImage(this.map.canvas, this.X(-MAP_HALF), this.Y(-MAP_HALF), s, s);
    }
    const b0 = this.X(-DRAW_HALF),
      b1 = this.Y(-DRAW_HALF),
      bs = DRAW_HALF * 2 * v.s;
    g.strokeStyle = 'rgba(20,36,44,.55)';
    g.lineWidth = 1.5;
    g.setLineDash([7, 6]);
    g.strokeRect(b0, b1, bs, bs);
    g.setLineDash([]);
    const X = (x) => this.X(x),
      Y = (z) => this.Y(z);
    const P = this.line,
      t = this.track;
    const w = clamp(D.width * v.s, 5, 40);
    if (P) {
      g.globalAlpha = this.raw && !this.ext ? 0.35 : 1;
      strokeRoute(g, P, D.closed, X, Y, { width: w, edge: 4 });
      if (t && !this.raw) {
        // 桥梁段用白色虚线标出
        g.strokeStyle = 'rgba(255,255,255,.95)';
        g.lineWidth = Math.max(1.6, w * 0.28);
        g.setLineDash([5, 5]);
        g.beginPath();
        let on = false;
        for (let i = 0; i < t.n; i += 2) {
          if (t.bridge[i]) {
            const x = X(t.x[i]),
              y = Y(t.z[i]);
            if (on) g.lineTo(x, y);
            else g.moveTo(x, y);
            on = true;
          } else on = false;
        }
        g.stroke();
        g.setLineDash([]);
        for (const c of t.crossings) {
          g.beginPath();
          g.arc(X(c.x), Y(c.z), 9, 0, 7);
          g.fillStyle = '#fff';
          g.fill();
          g.strokeStyle = '#14242c';
          g.lineWidth = 2;
          g.stroke();
          g.beginPath();
          g.moveTo(X(c.x) - 4, Y(c.z) + 4);
          g.lineTo(X(c.x) + 4, Y(c.z) - 4);
          g.stroke();
        }
      }
      const gap = Math.max(8, Math.round(95 / v.s / 5));
      g.fillStyle = '#14242c';
      for (let i = Math.round(gap / 2); i < P.length - 1; i += gap) {
        const a = P[i],
          b = P[i + 1],
          an = Math.atan2(b[1] - a[1], b[0] - a[0]);
        g.save();
        g.translate(X(a[0]), Y(a[1]));
        g.rotate(an);
        g.beginPath();
        g.moveTo(5, 0);
        g.lineTo(-3.5, -4);
        g.lineTo(-3.5, 4);
        g.fill();
        g.restore();
      }
      const a = P[0],
        b = P[1];
      startMark(g, X(a[0]), Y(a[1]), b[0] - a[0], b[1] - a[1], Math.max(9, w * 0.55));
      if (!D.closed) {
        const e = P[P.length - 1];
        g.beginPath();
        g.arc(X(e[0]), Y(e[1]), 8, 0, 7);
        g.fillStyle = '#e2532d';
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = '#fff';
        g.stroke();
      }
      g.globalAlpha = 1;
    }
    if (this.tool === 'edit' && !this.raw)
      D.pts.forEach((p, i) => {
        g.beginPath();
        g.arc(X(p[0]), Y(p[1]), i === this.sel ? 8 : 5.5, 0, 7);
        g.fillStyle = i === this.sel ? '#e2532d' : '#fff';
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = '#14242c';
        g.stroke();
      });
    if (this.raw) {
      const R = this.raw;
      strokeRoute(g, R, false, X, Y, { width: w, edge: 4 });
      const a = this.ext ? this.def.pts[0] : R[0],
        e = R[R.length - 1],
        cd = 24 / v.s + 16;
      if (R.length > 24 || this.ext) {
        const c = Math.hypot(a[0] - e[0], a[1] - e[1]) < cd;
        g.beginPath();
        g.arc(X(a[0]), Y(a[1]), cd * v.s, 0, 7);
        g.fillStyle = c ? 'rgba(255,178,26,.45)' : 'rgba(255,255,255,.22)';
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = c ? '#ffb21a' : 'rgba(255,255,255,.8)';
        g.stroke();
      }
    }
    // 比例尺
    const m = [50, 100, 200, 500].find((q) => q * v.s > 56) || 500,
      sx = this.W - m * v.s - 18,
      sy = this.H - 20;
    g.strokeStyle = '#14242c';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(sx, sy - 5);
    g.lineTo(sx, sy);
    g.lineTo(sx + m * v.s, sy);
    g.lineTo(sx + m * v.s, sy - 5);
    g.stroke();
    g.fillStyle = '#14242c';
    g.font = '600 12px system-ui,sans-serif';
    g.textAlign = 'center';
    g.fillText(`${m} m`, sx + (m * v.s) / 2, sy - 6);
  }

  // ---------- 海拔编辑 ----------
  _hn() {
    return clamp(Math.round((this.track?.len || 0) / 190), 6, 22);
  }
  _prof() {
    const c = this.pf,
      r = c.getBoundingClientRect(),
      d = Math.min(2, devicePixelRatio || 1);
    if (!r.width) return;
    const w = (c.width = Math.round(r.width * d)),
      H = (c.height = Math.round(r.height * d)),
      g = c.getContext('2d'),
      t = this.track;
    if (!t || !this.prof) {
      g.fillStyle = '#8a979c';
      g.font = `${13 * d}px system-ui,sans-serif`;
      g.textAlign = 'center';
      g.fillText('画好路线后显示海拔', w / 2, H / 2);
      return;
    }
    const p = this.prof,
      lo = this.edrag ? this.edrag.lo : Math.min(p.mn - 10, 0),
      hi = this.edrag ? this.edrag.hi : Math.max(p.mx + 14, lo + 46);
    this.er = { lo, hi, w: r.width, H: r.height };
    const Y = (v) => H - ((v - lo) / (hi - lo)) * H;
    const n = Math.floor(w / d);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1),
        k = Math.min(t.n - 1, Math.floor(u * (t.n - 1))),
        y = Y(p.at(u));
      g.fillStyle = gradeColor(t.grade[k]);
      g.fillRect(i * d, y, d + 0.6, H - y);
    }
    if (lo < 0 && BIOMES[this.def.biome].water) {
      g.fillStyle = 'rgba(63,147,168,.55)';
      g.fillRect(0, Y(0), w, H);
    }
    g.setLineDash([3 * d, 3 * d]);
    g.strokeStyle = 'rgba(20,36,44,.55)';
    g.lineWidth = d;
    g.beginPath();
    for (let i = 0; i < n; i += 2) {
      const y = Y(t.g0[Math.min(t.n - 1, Math.floor((i / (n - 1)) * (t.n - 1)))]);
      if (i) g.lineTo(i * d, y);
      else g.moveTo(0, y);
    }
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = '#14242c';
    g.lineWidth = 2 * d;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const y = Y(p.at(i / (n - 1)));
      if (i) g.lineTo(i * d, y);
      else g.moveTo(0, y);
    }
    g.stroke();
    const m = this.def.elev?.length || this._hn(),
      cl = this.def.closed;
    for (let i = 0; i < m + (cl ? 1 : 0); i++) {
      const u = i / (cl ? m : m - 1),
        x = u * w,
        y = Y(p.at(u));
      g.beginPath();
      g.arc(clamp(x, 6 * d, w - 6 * d), y, 5 * d, 0, 7);
      g.fillStyle = this.edrag?.i === i % m ? '#e2532d' : '#fff';
      g.fill();
      g.lineWidth = 2 * d;
      g.strokeStyle = '#14242c';
      g.stroke();
    }
  }
  _elevUI() {
    const c = this.pf;
    const pick = (e) => {
      const r = c.getBoundingClientRect(),
        m = this.def.elev?.length || this._hn(),
        u = clamp((e.clientX - r.left) / r.width, 0, 1);
      return mod(Math.round(u * (this.def.closed ? m : m - 1)), m);
    };
    c.addEventListener('pointerdown', (e) => {
      if (!this.track) return;
      c.setPointerCapture(e.pointerId);
      this.push();
      if (!this.def.elev) this.def.elev = new Array(this._hn()).fill(0);
      const i = pick(e);
      const end = this.def.drop != null && (i === 0 || i === this.def.elev.length - 1);
      this.edrag = { i, y: e.clientY, v: end ? this.def.drop : this.def.elev[i], end, lo: this.er.lo - 18, hi: this.er.hi + 34 };
      this._prof();
      e.preventDefault();
    });
    c.addEventListener('pointermove', (e) => {
      const q = this.edrag;
      if (!q) return;
      const delta = ((q.y - e.clientY) / this.er.H) * (q.hi - q.lo) * 1.25;
      if (q.end) {
        const value = Math.max(0, Math.round(q.v + (q.i === 0 ? delta : -delta)));
        if (!Number.isFinite(value)) return;
        this.def.drop = value;
        this.dropInput.value = value;
      } else this.def.elev[q.i] = Math.round(clamp(q.v + delta, -60, 90));
      this.soon();
    });
    const up = () => {
      if (!this.edrag) return;
      this.edrag = null;
      this.changed();
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  }
}
