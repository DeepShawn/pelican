import { platform } from '../core/platform.js';
// 菜单各页：首页、选路线、车库、联机大厅、结算、暂停、设置、拍照、相册、载入。
import { h, add, clear, icon, seg, step, toggle, slider, row } from './dom.js';
import { thumb, profile, gradeColor, fit, strokeRoute, startMark, reliefWindow } from './map.js';
import { store } from './store.js';
import { TRACKS, DOWNHILL, trackStats, medalTimes } from '../world/tracks.js';
import { Track, encodeTrack, decodeTrack, centerline } from '../world/track.js';
import { BIOMES, SURFACES } from '../world/biomes.js';
import { TOD, WEATHER } from '../gfx/sky.js';
import { SPECIES, HATS } from '../entities/pelican.js';
import { BIKES, PAINTS } from '../entities/bike.js';
import { HAT_COL } from '../entities/rider.js';
import { LEVELS, NAMES } from '../game/ai.js';
import { KINDS, MAX, available, newCode, cleanCode, Net } from '../net/net.js';
import { PRESETS } from '../core/quality.js';
import { clamp, fmtTime } from '../core/math.js';
import { km, level, routeDrop, elevations, routeStats, routeGuide } from './route.js';

const css = (c) => `rgb(${c.map((v) => Math.round(255 * Math.pow(clamp(v, 0, 1), 1 / 2.2))).join()})`;
const cap = (o) => Object.entries(o).map(([k, v]) => [k, v.name]);

// ---------- 路线信息缓存 ----------
const infos = new Map();
export function info(def) {
  const k = store.key(def, 0);
  if (!infos.has(k)) {
    const t = new Track(def, BIOMES[def.biome].make(def.seed));
    infos.set(k, {
      st: trackStats(t),
      lift: t.lift,
      medals: (laps, downhill) => medalTimes(t, laps, downhill, store.me.bike),
      pf: profile(t, 200),
      g: Float64Array.from({ length: 200 }, (_, i) => t.roadGrade[Math.floor((i / 199) * (t.n - 1))]),
    });
    if (infos.size > 40) infos.delete(infos.keys().next().value);
  }
  return infos.get(k);
}
export function drawProfile(cv, I, o = {}) {
  const d = Math.min(2, devicePixelRatio || 1),
    r = cv.getBoundingClientRect(),
    w = (cv.width = Math.max(2, Math.round((r.width || o.w || 300) * d))),
    H = (cv.height = Math.max(2, Math.round((r.height || o.h || 60) * d))),
    g = cv.getContext('2d'),
    n = Math.floor(w / d);
  const Y = (v) => H - 3 * d - I.pf.y(v) * (H - 12 * d);
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1),
      y = Y(I.pf.at(u));
    g.fillStyle = gradeColor(I.g[Math.floor(u * 199)]);
    g.fillRect(i * d, y, d + 0.6, H - y);
  }
  g.strokeStyle = o.line || '#14242c';
  g.lineWidth = 1.8 * d;
  g.lineJoin = 'round';
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const y = Y(I.pf.at(i / (n - 1)));
    if (i) g.lineTo(i * d, y);
    else g.moveTo(i * d, y);
  }
  g.stroke();
  if (o.splits) {
    for (const [i, u] of I.st.splits.entries()) {
      const x = u * w,
        y = Y(I.pf.at(u));
      g.strokeStyle = '#10242c';
      g.setLineDash([3 * d, 3 * d]);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, H);
      g.stroke();
      g.beginPath();
      g.arc(x, y, 5 * d, 0, 2 * Math.PI);
      g.fillStyle = '#ffb21a';
      g.fill();
      g.setLineDash([]);
      g.stroke();
      g.fillStyle = '#10242c';
      g.font = 'bold ' + 12 * d + 'px sans-serif';
      g.fillText('0' + (i + 1), x + 8 * d, y - 6 * d);
    }
  }
}
/** 路线列表。sel：当前 id；on(entry) 选中回调 */
function routeList(sel, on, o = {}) {
  let tab = String(sel).startsWith('u') ? 'mine' : 'in';
  const box = h('div.cards');
  let q = 0;
  const card = (e) => {
    const compact = innerWidth <= 600 || innerHeight <= 520;
    const cv = h('canvas', o.downhill ? { width: 420, height: compact ? 280 : 500 } : { width: 320, height: 176 }),
      meta = h('small');
    const b = h(
      'button.card',
      {
        type: 'button',
        'aria-pressed': e.id === sel,
        onclick: () => {
          sel = e.id;
          box.querySelectorAll('.card').forEach((x) => x.setAttribute('aria-pressed', x === b));
          on(e);
        },
      },
      cv,
      h('b', e.def.name),
      meta,
    );
    const my = q;
    const fill = () => {
      if (q !== my || !document.contains(b)) return;
      const I = info(e.def);
      const t = thumb(e.def, cv.width, cv.height, o.downhill ? { line: 6, pad: 40, lift: I.lift } : { lift: I.lift });
      cv.getContext('2d').drawImage(t, 0, 0);
      add(meta, [`${BIOMES[e.def.biome].name} · ${km(I.st.distance)}`, level(I.st.level)]);
      if (o.downhill) {
        b.append(h('span.altitude', elevations(I.st)));
        if (sel === e.id) b.scrollIntoView({ block: 'nearest' });
      }
    };
    jobs.push(fill);
    return b;
  };
  let jobs = [];
  const pump = () => {
    const f = jobs.shift();
    if (f) {
      f();
      setTimeout(pump, 0);
    }
  };
  const draw = () => {
    q++;
    jobs = [];
    clear(box);
    const L = o.downhill ?? (tab === 'in' ? TRACKS : store.routes());
    if (!L.length)
      add(
        box,
        h(
          'div.empty',
          h('b', '还没有自己画的路线'),
          h('span', '在地图上画一笔就能生成一条，也可以粘贴朋友的分享码。'),
          h('div.acts', h('button.btn.pri', { type: 'button', onclick: () => o.draw?.() }, icon('pen', 20), '去画一条')),
        ),
      );
    else L.forEach((e) => box.append(card(e)));
    requestAnimationFrame(() => setTimeout(pump, 0));
  };
  const tabs = seg(
    [
      ['in', '内置路线'],
      ['mine', '我的路线'],
    ],
    tab,
    (v) => {
      tab = v;
      draw();
    },
    { label: '路线来源' },
  );
  draw();
  if (o.downhill)
    return h(
      'div.routes',
      h(
        'div.bar',
        h('b', '速降路线'),
        h('span', '单人计时 · 2 个计时点'),
        h('span.sp'),
        h('button.lk', { type: 'button', onclick: o.draw }, '自定义速降'),
      ),
      box,
    );
  const paste = h('button.btn.ghost', { type: 'button', onclick: () => o.paste?.() }, icon('link', 20), '分享码');
  return h('div.routes', h('div.bar', tabs, h('span.sp'), o.paste ? paste : null), box);
}

export class UI {
  constructor(app, root) {
    this.app = app;
    this.root = root;
    this.stack = null;
    this.el = h('div.screens');
    this.toasts = h('div.toasts', { role: 'status' });
    root.append(this.el, this.toasts);
    this.modal = null;
  }
  get a() {
    return this.app;
  }
  /** 换页。back：返回键 / Esc 的动作 */
  show(el, back = null, key = '') {
    this.closeModal();
    clear(this.el);
    this.cur = el;
    this.back = back;
    this.key = key;
    if (el) this.el.append(el);
    document.body.dataset.screen = key;
  }
  hide() {
    this.show(null, null, '');
  }
  /** 竖放的手机或窄窗口：菜单改成上下排布（与样式表同一条件） */
  get port() {
    return innerWidth <= 600 || (innerWidth <= 860 && innerHeight >= innerWidth);
  }
  /** 竖屏首页：标题在上、菜单在下，主体抬到中间偏上 */
  topBias() {
    return this.key === 'home' && this.port ? 0.12 : 0;
  }
  /** 菜单遮住的一侧：返回主体应偏移的比例（1 = 半个画面宽），正值向右 */
  sideBias() {
    const k = this.key;
    if (this.port) return 0;
    if (k === 'home') return 0.4;
    if (/^(setup|album|online|lobby|settings|garage|results)$/.test(k)) {
      const s = this.el.querySelector('.sheet');
      if (s) return -Math.min(0.62, s.offsetWidth / innerWidth);
    }
    return 0;
  }
  toast(t, bad) {
    const n = h(bad ? 'p.bad' : 'p', t);
    this.toasts.append(n);
    while (this.toasts.children.length > 3) this.toasts.firstChild.remove();
    setTimeout(() => n.classList.add('out'), 2800);
    setTimeout(() => n.remove(), 3200);
  }
  escape() {
    if (this.modal) {
      this.closeModal();
      return true;
    }
    if (this.back) {
      this.app.audio.ui(2);
      this.back();
      return true;
    }
    return false;
  }
  head(title, back, ...x) {
    return h(
      'header.hd',
      h(
        'button.icb',
        {
          type: 'button',
          'aria-label': '返回',
          onclick: () => {
            this.app.audio.ui(2);
            back();
          },
        },
        icon('back'),
      ),
      h('h2', title),
      h('span.sp'),
      x,
    );
  }
  /** 对话框 */
  dialog(title, body, acts) {
    this.closeModal();
    const prev = document.activeElement;
    const m = (this.modal = h(
      'div.modal',
      {
        onpointerdown: (e) => {
          if (e.target === m) this.closeModal();
        },
      },
      h(
        'div.dlg',
        { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h3', title),
        body,
        h(
          'div.acts',
          acts.map(([t, fn, c]) =>
            h(
              `button.btn${c ? `.${c}` : ''}`,
              {
                type: 'button',
                onclick: () => {
                  if (fn() !== false) this.closeModal();
                },
              },
              t,
            ),
          ),
        ),
      ),
    ));
    m.prev = prev;
    this.root.append(m);
    setTimeout(
      () => (m.querySelector('input,textarea') || m.querySelector('.btn.pri') || m.querySelector('button'))?.focus(),
      30,
    );
    return m;
  }
  closeModal() {
    if (this.modal) {
      const p = this.modal.prev;
      this.modal.remove();
      this.modal = null;
      if (p && document.contains(p)) p.focus();
    }
  }
  pasteCode(done) {
    const ta = h('textarea', { rows: 4, placeholder: '把分享码或分享链接粘贴到这里', 'aria-label': '分享码' }),
      err = h('p.err', { role: 'alert' });
    this.dialog('导入路线', h('div', ta, err), [
      ['取消', () => {}],
      [
        '导入',
        () => {
          try {
            const d = decodeTrack(ta.value.replace(/\s+/g, ''));
            const id = store.saveRoute(d);
            this.toast(`已导入「${d.name}」`);
            done({ id, def: d });
            return true;
          } catch (e) {
            err.textContent = e.message;
            return false;
          }
        },
        'pri',
      ],
    ]);
  }
  async copy(t, msg) {
    try {
      if (platform) platform.copy(t);
      else await navigator.clipboard.writeText(t);
      this.toast(msg);
    } catch {
      const i = h('textarea', { rows: 4, readOnly: true, 'aria-label': '内容' });
      i.value = t;
      this.dialog('手动复制', h('div', h('p', '浏览器没有允许自动复制，请选中下面的内容复制。'), i), [['好', () => {}, 'pri']]);
      setTimeout(() => i.select(), 60);
    }
  }

  // ---------- 首页 ----------
  home() {
    const a = this.app,
      go = (f) => () => {
        a.audio.ui(0);
        f();
      };
    const it = (ic, t, s, f) => h('button.mi', { type: 'button', onclick: go(f) }, icon(ic, 26), h('b', t), h('span', s));
    const snd = h('button.icb', {
      type: 'button',
      title: '声音',
      'aria-label': '开关声音',
      onclick: () => {
        a.toggleMute();
        paint();
      },
    });
    const paint = () => clear(snd).append(icon(a.muted ? 'mute' : 'sound'));
    paint();
    const cv = h('canvas'),
      nm = h('b'),
      sub = h('span');
    const st = h('footer.stage', h('div.sl', nm, sub), cv);
    const el = h(
      'div.scr.home',
      h('div.brand', h('h1', '环鹕赛'), h('p', 'Tour de Pelican')),
      h(
        'nav.menu',
        { 'aria-label': '主菜单' },
        it('bike', '休闲骑行', '一个人慢慢骑，捡小鱼，集明信片', () => a.go('setup', { mode: 'free' })),
        it('flag', '竞速', '对手赛、计时赛和速降专项赛', () => a.go('setup', { mode: 'race' })),
        it('people', '联机对抗', '凭房间码开赛，最多 8 人，道具随便扔', () => a.go('online')),
        it('pen', '绘制路线', '在地图上画一笔，马上就能骑上去', () => a.go('editor')),
        it('garage', '车库', '换载具、换鹈鹕、换配色', () => a.go('garage')),
      ),
      h(
        'div.corner',
        h(
          'button.icb',
          { type: 'button', title: '相册', 'aria-label': '明信片相册', onclick: go(() => a.go('album')) },
          icon('card'),
        ),
        h(
          'button.icb',
          { type: 'button', title: '操作说明', 'aria-label': '操作说明', onclick: go(() => this.help()) },
          icon('help'),
        ),
        snd,
        h('button.icb', { type: 'button', title: '全屏', 'aria-label': '全屏', onclick: () => a.fullscreen() }, icon('full')),
        h(
          'button.icb',
          { type: 'button', title: '设置', 'aria-label': '设置', onclick: go(() => a.go('settings')) },
          icon('gear'),
        ),
        globalThis.claude?.use ? h('claude-share') : null,
      ),
      st,
    );
    this.show(el, null, 'home');
    this.stage = { cv, nm, sub, k: '' };
  }
  /** 首页底部的实时海拔条：鹈鹕此刻骑到哪儿 */
  stageTick() {
    const S = this.app.session,
      g0 = this.stage;
    if (!S || this.key !== 'home' || !g0) return;
    const T = S.w.track,
      d = Math.min(2, devicePixelRatio || 1),
      r = g0.cv.getBoundingClientRect(),
      w = Math.round(r.width * d),
      H = Math.round(r.height * d);
    if (!w) return;
    const k = `${S.w.def.name}${w}x${H}`;
    const s = S.me.sim.s;
    if (g0.k !== k) {
      g0.k = k;
      g0.cv.width = w;
      g0.cv.height = H;
      g0.pf = profile(T, 260);
      g0.nm.textContent = S.w.def.name;
      g0.sub.textContent = `${S.w.biome.name}，${km(T.finishS - T.startS)}，${T.drop > 0 ? '净落差 ' + routeDrop(T) : '爬升 ' + Math.round(T.ascent) + ' m'}`;
      const b = (g0.b = document.createElement('canvas'));
      b.width = w;
      b.height = H;
      const q = b.getContext('2d');
      const Y = (g0.Y = (v) => H - g0.pf.y(v) * (H * 0.55) - H * 0.14);
      q.beginPath();
      q.moveTo(0, H);
      for (let i = 0; i <= 260; i++) q.lineTo((i / 260) * w, Y(g0.pf.at(i / 260)));
      q.lineTo(w, H);
      q.closePath();
      q.fillStyle = 'rgba(16,36,44,.62)';
      q.fill();
      q.beginPath();
      for (let i = 0; i <= 260; i++) q.lineTo((i / 260) * w, Y(g0.pf.at(i / 260)));
      q.strokeStyle = 'rgba(245,242,233,.9)';
      q.lineWidth = 2.2 * d;
      q.stroke();
    }
    const g = g0.cv.getContext('2d');
    g.clearRect(0, 0, w, H);
    g.drawImage(g0.b, 0, 0);
    const u = s / T.len,
      x = u * w;
    g.save();
    g.beginPath();
    g.rect(0, 0, x, H);
    g.clip();
    g.beginPath();
    for (let i = 0; i <= 260; i++) g.lineTo((i / 260) * w, g0.Y(g0.pf.at(i / 260)));
    g.strokeStyle = '#ffb21a';
    g.lineWidth = 3.4 * d;
    g.stroke();
    g.restore();
    const y = g0.Y(g0.pf.at(u));
    g.beginPath();
    g.arc(x, y, 6 * d, 0, 7);
    g.fillStyle = '#ffb21a';
    g.fill();
    g.lineWidth = 2.4 * d;
    g.strokeStyle = '#10242c';
    g.stroke();
  }
  help() {
    const K = (k, t) => h('div.kv', h('kbd', k), h('span', t));
    this.dialog(
      '怎么骑',
      h(
        'div.help',
        h(
          'div.keys',
          K('W / ↑', '踩踏板或给油'),
          K('S / ↓', '刹车，停下后倒车'),
          K('A D / ← →', '转向，车会跟着侧倾'),
          K('Shift', '给油时按住，冲刺或启动载具加速'),
          K('空格', '起跳后按住滑翔，空中再按扑翼'),
          K('E', '使用道具'),
          K('X', '趴低身子，减小风阻'),
          K('V', '回头看'),
          K('C', '切换六个视角'),
          K('Q', '按车铃'),
          K('F', '拍照模式'),
          K('R', '回到路上'),
          K('T / Y', '休闲模式里换时段、换天气'),
          K('Z', '休闲模式里自动骑行'),
        ),
        h(
          'ul',
          h('li', '在车库或出发前选择载具。手机自动给油，按住闪电键加速。'),
          h('li', '电动车刹车回充，涡轮摩托车连续给油就能增压。氮气用完后等到补足 20% 可再喷射。'),
          h('li', '动力车加速不影响扑翼体力。计时和速降按动力车型单独保存成绩。'),
          h('li', '贴近前车能减小风阻，体力也恢复得更快。'),
          h('li', '下坡时按 X 趴低，速度能多出一截。'),
          h('li', '过弯前刹车，弯中再踩。前轮锁死会侧滑。'),
          h('li', '空中连按可多次扑翼，再按住可连续扑翼。每次消耗 7 点体力，落地后恢复。'),
          h('li', '手柄和触屏都支持，手机请横过来玩。'),
        ),
      ),
      [['知道了', () => {}, 'pri']],
    );
  }

  // ---------- 选路线 ----------
  setup({ mode, id }) {
    const a = this.app,
      L = store.last,
      all = () => [...TRACKS, ...store.routes()];
    const race = mode === 'race';
    L.sub ??= 'race';
    const downhill = race && L.sub === 'downhill';
    const timed = race && (downhill || L.sub === 'trial');
    const routes = downhill ? [...DOWNHILL, ...store.routes().filter((e) => !e.def.closed && e.def.drop > 0)] : all();
    let cur = routes.find((e) => e.id === (id || L.track)) || routes[0];
    const pick = (e) => {
      cur = e;
      L.track = e.id;
      opt.laps = e.def.closed ? e.def.laps : 1;
      opt.tod = e.def.tod;
      opt.weather = e.def.weather;
      opt.tunnel = !!e.def.tunnel;
      paint();
      side.scrollTop = 0;
      a.audio.ui(0);
    };
    const opt = { laps: cur.def.closed ? cur.def.laps : 1, tod: cur.def.tod, weather: cur.def.weather, tunnel: !!cur.def.tunnel };
    platform?.restoreOptions(cur.id, opt);
    const side = h('div.detail');
    const go = () => {
      const def = { ...cur.def, ...opt };
      L.track = cur.id;
      platform?.saveOptions(cur.id, opt);
      store.save('last');
      a.audio.ui(1);
      if (!race) a.ride({ mode: 'free', def });
      else if (timed) a.ride({ mode: L.sub, def, laps: opt.laps });
      else a.ride({ mode: 'race', def, laps: opt.laps, ai: L.ai, level: L.level, items: L.items });
    };
    const paint = () => {
      clear(side);
      const d = { ...cur.def, weather: opt.weather, tunnel: opt.tunnel },
        I = info(d),
        st = I.st;
      const map = downhill ? null : h('canvas.map', { width: 640, height: 330 }),
        pf = h('canvas.pf');
      const mine = String(cur.id).startsWith('u');
      add(side, [
        h(
          st.tube ? 'div.mapbox.crossing' : 'div.mapbox',
          map,
          h('div.cap', h('b', d.name), h('span', cur.note || `${BIOMES[d.biome].name}，${SURFACES[d.surface].name}`)),
        ),
        pf,
        h('dl.stats', routeStats(st)),
        routeGuide(st),
      ]);
      const o = h('div.opts');
      const boostHint = () => `${a.input.touch.active ? '闪电键' : 'Shift'} · ${BIKES[store.me.bike].action || '冲刺'}`;
      const vehicle = row(
        '载具',
        h(
          'select.vehicle',
          {
            'aria-label': '载具',
            onchange: (e) => {
              store.me.bike = e.target.value;
              store.save('me');
              a.restyle();
              vehicle.querySelector('small').textContent = boostHint();
              rec();
            },
          },
          Object.entries(BIKES).map(([key, b]) => h('option', { value: key, selected: key === store.me.bike }, b.name)),
        ),
        boostHint(),
      );
      o.append(vehicle);
      const aiGuide = h('p.ai-guide', { 'aria-live': 'polite' }, LEVELS[L.level]?.hint);
      if (st.tube) {
        pf.before(
          row(
            '水下隧道',
            toggle(
              opt.tunnel,
              (v) => {
                opt.tunnel = v;
                paint();
                side.querySelector('[role="switch"]').focus({ preventScroll: true });
              },
              '水下隧道',
            ),
            `${Math.round(st.tube.length)} 米 · 最深 ${st.tube.depth} 米`,
          ),
        );
      }
      if (race) {
        if (L.sub === 'race')
          add(o, [
            row(
              '电脑对手',
              step(
                L.ai,
                1,
                7,
                (v) => {
                  L.ai = v;
                },
                ' 名',
              ),
            ),
            row(
              '水平',
              seg(
                LEVELS.map((l, i) => [i, l.name]),
                L.level,
                (v) => {
                  L.level = v;
                  aiGuide.textContent = LEVELS[v].hint;
                },
                { label: '电脑水平' },
              ),
            ),
            aiGuide,
            row(
              '道具',
              toggle(
                L.items,
                (v) => {
                  L.items = v;
                },
                '道具',
              ),
              '浮球里随机开出',
            ),
          ]);
        if (d.closed)
          o.append(
            row(
              '圈数',
              step(
                opt.laps,
                1,
                9,
                (v) => {
                  opt.laps = v;
                  if (L.sub === 'trial') rec();
                },
                ' 圈',
              ),
            ),
          );
      }
      add(o, [
        row(
          '时段',
          seg(
            cap(TOD),
            opt.tod,
            (v) => {
              opt.tod = v;
              if (timed) rec();
            },
            { label: '时段' },
          ),
        ),
        row(
          '天气',
          seg(
            cap(WEATHER),
            opt.weather,
            (v) => {
              const scroll = side.scrollTop;
              opt.weather = v;
              paint();
              side.scrollTop = scroll;
              side.querySelector('[aria-label="天气"] .on')?.focus({ preventScroll: true });
            },
            { label: '天气' },
          ),
        ),
      ]);
      const rb = h('div.rec');
      const rec = () => {
        clear(rb);
        if (!timed) return;
        const g = store.ghost(store.key({ ...d, ...opt }, opt.laps, L.sub));
        const [m1, m2, m3] = I.medals(opt.laps, downhill);
        add(rb, [
          h('span', '金牌 ', h('b', fmtTime(m1, 1))),
          h('span', '银牌 ', h('b', fmtTime(m2, 1))),
          h('span', '铜牌 ', h('b', fmtTime(m3, 1))),
          h('span.me', g ? ['我的纪录 ', h('b', fmtTime(g.t, 2))] : '还没有纪录'),
        ]);
      };
      rec();
      if (timed) o.prepend(rb);
      side.append(o);
      side.append(
        h(
          'div.acts',
          mine
            ? h(
                'button.btn.ghost',
                {
                  type: 'button',
                  onclick: () =>
                    this.dialog('删除路线', h('p', `删除「${d.name}」后无法恢复。`), [
                      ['取消', () => {}],
                      [
                        '删除',
                        () => {
                          store.dropRoute(cur.id);
                          a.go('setup', { mode, id: 'coast-1' });
                        },
                        'bad',
                      ],
                    ]),
                },
                icon('trash', 20),
                '删除',
              )
            : null,
          h(
            'button.btn.ghost',
            {
              type: 'button',
              onclick: () => a.go('editor', { def: d, id: mine ? cur.id : null, from: () => a.go('setup', { mode }) }),
            },
            icon('pen', 20),
            mine ? '编辑' : '改一改',
          ),
          h('button.btn.ghost', { type: 'button', onclick: () => this.share(d) }, icon('copy', 20), '分享码'),
          h('button.btn.pri.big', { type: 'button', onclick: go }, '出发'),
        ),
      );
      requestAnimationFrame(() => {
        if (map) map.getContext('2d').drawImage(thumb(d, 640, 330, { line: 6, pad: 40, res: 0.6, lift: I.lift }), 0, 0);
        drawProfile(pf, I, { splits: downhill });
      });
    };
    const el = h(
      downhill ? 'div.scr.sheet.setup.downhill' : 'div.scr.sheet.setup',
      this.head(
        race ? '竞速' : '休闲骑行',
        () => a.go('home'),
        race
          ? seg(
              [
                ['race', '对手赛'],
                ['trial', '计时赛'],
                ['downhill', '速降专项赛'],
              ],
              L.sub,
              (v) => {
                if (v === L.sub) return;
                L.sub = v;
                this.setup({ mode, id: cur.id });
              },
              { label: '赛制' },
            )
          : null,
      ),
      h(
        'div.two',
        routeList(cur.id, pick, {
          downhill: downhill ? routes : null,
          draw: () =>
            a.go('editor', {
              def: downhill ? { ...cur.def, drop: cur.def.drop ?? +info(cur.def).st.drop.toFixed(1) } : null,
              from: () => a.go('setup', { mode }),
            }),
          paste: () => this.pasteCode((e) => a.go('setup', { mode, id: e.id })),
        }),
        side,
      ),
    );
    this.show(el, () => a.go('home'), 'setup');
    paint();
  }
  share(def) {
    const code = encodeTrack(def),
      web = /^https?:$/.test(location.protocol) && !globalThis.claude?.use;
    this.copy(
      web ? `${platform?.shareURL ?? location.origin + location.pathname}#t=${code}` : code,
      web ? '分享链接已复制' : '分享码已复制',
    );
  }

  // ---------- 车库 ----------
  garage() {
    const a = this.app,
      m = store.me;
    const ch = (k, v, soft) => {
      m[k] = v;
      store.save('me');
      a.restyle(soft);
      a.audio.ui(0);
    };
    const sw = (cols, cur, on, none) => {
      const w = h('div.sw');
      const L = none ? [null, ...cols] : cols;
      L.forEach((c, i) => {
        const b = h(`button${c ? '' : '.none'}`, {
          type: 'button',
          title: c?.name || (c ? `颜色 ${i}` : '不戴'),
          'aria-label': c?.name || (c ? `颜色 ${i + (none ? 0 : 1)}` : '不戴'),
          'aria-pressed': i === cur,
          style: c ? `background:${c.bg}` : '',
          onclick: () => {
            [...w.children].forEach((x) => x.setAttribute('aria-pressed', x === b));
            on(i);
          },
        });
        w.append(b);
      });
      return w;
    };
    const nt = h('p.note');
    const paintN = () => {
      const s = SPECIES[m.species];
      clear(nt).append(h('i', s.latin), `　${s.note}`);
    };
    const sp = h('div.pick');
    SPECIES.forEach((s, i) => {
      const b = h(
        'button',
        {
          type: 'button',
          'aria-pressed': i === m.species,
          onclick: () => {
            [...sp.children].forEach((x) => x.setAttribute('aria-pressed', x === b));
            ch('species', i, 1);
            paintN();
          },
        },
        h('i', { style: `background:linear-gradient(115deg,${s.body} 0 42%,${s.fly} 42% 58%,${s.pouch} 58%)` }),
        s.name,
      );
      sp.append(b);
    });
    paintN();
    const bk = h('div.pick.bikes', { 'aria-label': '动力车', role: 'group' });
    const cycles = h('div.pick.bikes', { 'aria-label': '自行车', role: 'group' });
    const current = h('span.chosen', BIKES[m.bike].name);
    Object.entries(BIKES).forEach(([k, b]) => {
      const e = h(
        'button',
        {
          type: 'button',
          'aria-pressed': k === m.bike,
          onclick: () => {
            [...bk.children, ...cycles.children].forEach((x) => x.setAttribute('aria-pressed', x === e));
            ch('bike', k);
            current.textContent = b.name;
          },
        },
        h('b', icon(b.motor ? k : 'bike', 22), b.name),
        h('small', b.desc),
        h(
          'dl',
          [
            ['极速', 'speed'],
            ['抓地', 'grip'],
            ['加速', 'accel'],
            ['越野', 'off'],
          ].map(([t, q]) => h('div', h('dt', t), h('dd', { style: `--v:${b.stats[q] / 5}` }))),
        ),
      );
      (b.motor ? bk : cycles).append(e);
    });
    const nm = h('input.tx', { type: 'text', maxLength: 12, placeholder: '给自己起个名字', 'aria-label': '名字' });
    nm.value = m.name;
    nm.addEventListener('input', () => {
      m.name = nm.value.trim();
      store.save('me');
    });
    const hats = seg(
      HATS.map((t, i) => [i, t]),
      m.hat,
      (v) => ch('hat', v, 1),
      { label: '头部装备' },
    );
    const el = h(
      'div.scr.sheet.garage',
      this.head('车库', () => a.go('home')),
      h(
        'div.body',
        h('h3', '载具', current),
        bk,
        h('h3', '自行车'),
        cycles,
        h('h3', '涂装'),
        sw(
          PAINTS.map((p) => ({ name: p.name, bg: `linear-gradient(135deg,${css(p.a)} 0 62%,${css(p.b)} 62%)` })),
          m.paint,
          (i) => ch('paint', i, 1),
        ),
        h('h3', '鹈鹕'),
        sp,
        nt,
        h('h3', '头部'),
        hats,
        sw(
          HAT_COL.map((c) => ({ bg: css(c) })),
          m.hatColor,
          (i) => ch('hatColor', i, 1),
        ),
        h('h3', '围巾'),
        sw(
          HAT_COL.map((c) => ({ bg: css(c) })),
          m.scarf,
          (i) => ch('scarf', i, 1),
          true,
        ),
        h('h3', '名字'),
        nm,
      ),
    );
    this.show(el, () => a.go('home'), 'garage');
  }

  // ---------- 联机 ----------
  async online(o = {}) {
    const a = this.app,
      m = store.me;
    const nm = h('input.tx', { type: 'text', maxLength: 12, placeholder: '其他人看到的名字', 'aria-label': '名字' });
    nm.value = m.name;
    nm.addEventListener('input', () => {
      m.name = nm.value.trim();
      store.save('me');
    });
    const code = h('input.tx.code', {
      type: 'text',
      maxLength: 8,
      placeholder: '房间码',
      'aria-label': '房间码',
      autocapitalize: 'characters',
      autocomplete: 'off',
      spellcheck: false,
    });
    code.value = o.code || '';
    code.addEventListener('input', () => {
      code.value = cleanCode(code.value);
    });
    code.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') join();
    });
    const err = h('p.err', { role: 'alert' }),
      ways = h('div.ways', h('p.note', '正在检查可用的联机方式…'));
    let kind = null,
      busy = false;
    const act = async (create) => {
      if (busy || !kind) return;
      const c = create ? newCode() : cleanCode(code.value);
      if (!create && c.length < 4) {
        err.textContent = '请输入房间码';
        code.focus();
        return;
      }
      busy = true;
      err.textContent = '';
      el.classList.add('busy');
      (create ? b1 : b2).querySelector('span').textContent = create ? '正在建房…' : '正在加入…';
      const n = new Net();
      try {
        const e = TRACKS.find((t) => t.id === store.last.track) || TRACKS[0];
        await n.open(
          kind,
          c,
          create,
          { name: m.name || NAMES[Math.floor(Math.random() * NAMES.length)], cfg: m },
          create ? { track: encodeTrack(e.def), laps: e.def.closed ? Math.min(2, e.def.laps) : 1, ai: 0 } : {},
        );
        if (this.key !== 'online') {
          n.close();
          return;
        }
        a.enterLobby(n);
      } catch (e) {
        n.close();
        err.textContent = e.message || '连接失败';
      } finally {
        busy = false;
        el.classList.remove('busy');
        b1.querySelector('span').textContent = '新建房间';
        b2.querySelector('span').textContent = '加入';
      }
    };
    const join = () => act(false);
    const b1 = h('button.btn.pri.big', { type: 'button', onclick: () => act(true) }, icon('plus', 22), h('span', '新建房间')),
      b2 = h('button.btn.big', { type: 'button', onclick: join }, h('span', '加入'));
    const el = h(
      'div.scr.sheet.online',
      this.head('联机对抗', () => a.go('home')),
      h(
        'div.body',
        h('h3', '名字'),
        nm,
        h('h3', '联机方式'),
        ways,
        h(
          'div.join',
          h('section', h('h3', '开一个房间'), h('p', '建好后把房间码发给朋友，路线和规则由你定。'), b1),
          h('section', h('h3', '加入朋友的房间'), h('p', '输入对方给你的五位房间码。'), h('div.cr', code, b2)),
        ),
        err,
      ),
    );
    this.show(el, () => a.go('home'), 'online');
    const L = await available();
    if (this.key !== 'online' || this.cur !== el) return;
    clear(ways);
    if (!L.length) {
      ways.append(h('p.note', '当前环境不支持联机。用浏览器打开网页版，或在电脑上运行 node server.mjs。'));
      return;
    }
    kind = L.includes(o.kind) ? o.kind : L[0];
    const w = h('div.pick.way');
    const relay = platform?.relayField(kind);
    L.forEach((k) => {
      const b = h(
        'button',
        {
          type: 'button',
          'aria-pressed': k === kind,
          onclick: () => {
            kind = k;
            if (relay) relay.hidden = k !== 'ws';
            [...w.children].forEach((x) => x.setAttribute('aria-pressed', x === b));
          },
        },
        h('b', KINDS[k].name),
        h('small', KINDS[k].tip),
      );
      w.append(b);
    });
    ways.append(w);
    if (relay) ways.append(relay);
    if (o.code) join();
  }
  lobby(net) {
    const a = this.app;
    const body = h('div.lob');
    const el = h(
      'div.scr.sheet.lobby',
      this.head('房间', () =>
        this.dialog(
          '离开房间',
          h('p', net.host ? '你是房主，离开后会由下一位接任；点对点房间会直接解散。' : '离开后可以凭房间码重新加入。'),
          [
            ['留下', () => {}],
            ['离开', () => a.leaveNet(), 'bad'],
          ],
        ),
      ),
      body,
    );
    this.show(el, () => el.querySelector('.hd .icb').click(), 'lobby');
    const web = /^https?:$/.test(location.protocol) && !globalThis.claude?.use;
    const paint = () => {
      const L = net.lobby;
      if (!L || this.cur !== el) return;
      const H = net.host,
        mine = L.players.find((p) => p.id === net.me);
      let def = null;
      try {
        def = decodeTrack(L.track);
      } catch {
        /* 等待房主选路线 */
      }
      const slots = [];
      for (let i = 0; i < MAX; i++) {
        const p = L.players[i];
        if (!p) {
          slots.push(h('li.empty', i < L.players.length + L.ai ? '电脑骑手' : '空位'));
          continue;
        }
        const s = SPECIES[p.cfg.species];
        slots.push(
          h(
            `li${p.id === net.me ? '.me' : ''}`,
            h('i', { style: `background:linear-gradient(115deg,${s.body} 0 42%,${s.fly} 42% 58%,${s.pouch} 58%)` }),
            h('b', p.name),
            h('small', i === 0 || (p.id === (net.hostId || net.me) && !H) ? '房主' : p.ready ? '已准备' : '准备中'),
            H && p.id !== net.me
              ? h(
                  'button.icb.sm',
                  { type: 'button', 'aria-label': `移出 ${p.name}`, onclick: () => net.kick(p.id) },
                  icon('kick', 18),
                )
              : null,
          ),
        );
      }
      clear(body);
      const cv = h('canvas', { width: 480, height: 240 });
      const ready = L.players.every((p) => p.ready || p.id === net.me);
      add(body, [
        h(
          'div.codebox',
          h('span', '房间码'),
          h('b', net.code),
          h(
            'div.acts',
            h(
              'button.btn.ghost',
              { type: 'button', onclick: () => this.copy(net.code, '房间码已复制') },
              icon('copy', 20),
              '复制',
            ),
            web
              ? h(
                  'button.btn.ghost',
                  {
                    type: 'button',
                    onclick: () =>
                      this.copy(
                        platform?.invitation(net) ?? `${location.origin}${location.pathname}#join=${net.code}.${net.kind}`,
                        '邀请链接已复制',
                      ),
                  },
                  icon('link', 20),
                  '邀请链接',
                )
              : null,
            net.kind === 'room' ? h('claude-share') : null,
          ),
        ),
        h('ul.players', slots),
        h(
          'div.ltrack',
          h(
            'div.mapbox',
            cv,
            h(
              'div.cap',
              h('b', def?.name || '尚未选择路线'),
              h(
                'span',
                def ? `${BIOMES[def.biome].name}，${km(info(def).st.distance)}${def.closed ? ` × ${L.laps} 圈` : ''}` : '',
              ),
            ),
          ),
          H
            ? h(
                'button.btn',
                {
                  type: 'button',
                  onclick: () =>
                    this.pickTrack(def, (d) => net.set({ track: encodeTrack(d), laps: d.closed ? Math.min(3, d.laps) : 1 })),
                },
                icon('flag', 20),
                '更换路线',
              )
            : null,
        ),
        h(
          'div.opts',
          H
            ? [
                def?.closed
                  ? row(
                      '圈数',
                      step(L.laps, 1, 9, (v) => net.set({ laps: v }), ' 圈'),
                    )
                  : null,
                row(
                  '电脑补位',
                  step(Math.min(L.ai, MAX - L.players.length), 0, MAX - L.players.length, (v) => net.set({ ai: v }), ' 名'),
                ),
                L.ai
                  ? row(
                      '电脑水平',
                      seg(
                        LEVELS.map((l, i) => [i, l.name]),
                        L.level,
                        (v) => net.set({ level: v }),
                        { label: '电脑水平' },
                      ),
                    )
                  : null,
                L.ai ? h('p.ai-guide', LEVELS[L.level]?.hint) : null,
                row(
                  '道具',
                  toggle(L.items, (v) => net.set({ items: v }), '道具'),
                ),
              ]
            : [row('道具', h('span', L.items ? '开' : '关')), row('电脑补位', h('span', `${L.ai} 名`))],
        ),
        h(
          'div.acts',
          H
            ? h(
                'button.btn.pri.big',
                {
                  type: 'button',
                  disabled: !def || L.players.length + L.ai < 2,
                  onclick: () => {
                    if (!ready)
                      this.dialog('还有人没准备好', h('p', '现在开赛的话，他们会直接进入比赛。'), [
                        ['再等等', () => {}],
                        ['直接开赛', () => net.begin(), 'pri'],
                      ]);
                    else net.begin();
                  },
                },
                L.players.length + L.ai < 2 ? '至少需要两名骑手' : '开赛',
              )
            : h(
                `button.btn.big${mine?.ready ? '' : '.pri'}`,
                { type: 'button', onclick: () => net.setMe({ ready: !mine?.ready }) },
                mine?.ready ? '取消准备' : '准备好了',
              ),
        ),
      ]);
      if (def)
        requestAnimationFrame(() =>
          cv.getContext('2d').drawImage(thumb(def, 480, 240, { line: 5, pad: 30, lift: info(def).lift }), 0, 0),
        );
    };
    net.onLobby = paint;
    net.onNote = (t) => this.toast(t);
    paint();
  }
  pickTrack(cur, done) {
    const box = h(
      'div.pickt',
      routeList(
        '',
        (e) => {
          done(e.def);
          this.closeModal();
        },
        { draw: () => this.toast('先离开房间，再去画路线') },
      ),
    );
    this.dialog('选择路线', box, [['取消', () => {}]]);
    this.modal.firstChild.classList.add('wide');
  }

  // ---------- 结算 ----------
  results(R, S, net) {
    const a = this.app,
      me = R.me;
    const trial = S.timed;
    const list = h('ol.res');
    const paint = () => {
      const r = S.result();
      clear(list);
      r.list.forEach((p, i) =>
        list.append(
          h(
            `li${p.me ? '.me' : ''}`,
            h('b', i + 1),
            h('i', {
              style: `background:linear-gradient(115deg,${SPECIES[p.species].body} 0 42%,${SPECIES[p.species].fly} 42% 58%,${SPECIES[p.species].pouch} 58%)`,
            }),
            h('span', p.name),
            h('time', p.t ? (i && r.list[0].t ? `+${(p.t - r.list[0].t).toFixed(2)}` : fmtTime(p.t, 2)) : '还在路上'),
          ),
        ),
      );
    };
    const medal = ['', '金牌', '银牌', '铜牌'][R.medal || 0];
    const title = trial ? fmtTime(me.t, 2) : me.pos === 1 ? '冠军！' : `第 ${me.pos} 名`;
    const sub = trial
      ? [
          R.record
            ? R.delta
              ? `刷新纪录，快了 ${(-R.delta).toFixed(2)} 秒`
              : '第一次留下纪录'
            : R.delta < 0.005
              ? '追平纪录'
              : `比纪录慢 ${R.delta.toFixed(2)} 秒`,
          medal ? h(`em.m${R.medal}`, medal) : null,
        ]
      : `用时 ${fmtTime(me.t, 2)}`;
    const el = h(
      'div.scr.sheet.results',
      h('header.rh', h('h2', title), h('p', sub)),
      list,
      h(
        'dl.stats',
        R.mode === 'downhill' ? h('div', h('dt', '速降落差'), h('dd', routeDrop(S.w.track))) : null,
        S.splits.map((t, i) => h('div', h('dt', `计时点 ${i + 1}`), h('dd', fmtTime(t, 2)))),
        me.best && S.laps > 1 ? h('div', h('dt', '最快圈'), h('dd', fmtTime(me.best, 2))) : null,
        h('div', h('dt', '最高时速'), h('dd', `${Math.round(me.top * 3.6)} km/h`)),
        h('div', h('dt', '最长滞空'), h('dd', `${me.air.toFixed(1)} 秒`)),
        h('div', h('dt', '吃到小鱼'), h('dd', `${me.fish} 条`)),
        h('div', h('dt', '摔车'), h('dd', `${me.crash} 次`)),
      ),
      h(
        'div.acts',
        h(
          'button.btn.ghost',
          { type: 'button', onclick: () => (net ? a.leaveNet() : a.go('home')) },
          icon('home', 20),
          net ? '离开房间' : '回首页',
        ),
        net ? null : h('button.btn', { type: 'button', onclick: () => a.go('setup', { mode: 'race' }) }, '换条路线'),
        h(
          'button.btn.pri.big',
          { type: 'button', onclick: () => (net ? a.backToLobby() : a.again()) },
          icon('retry', 22),
          net ? '回到房间' : '再来一局',
        ),
      ),
    );
    this.show(el, null, 'results');
    if (trial) {
      const m = S.medals || [],
        g = S.o.ghost;
      const L = [
        ['金牌', m[0], 'm1'],
        ['银牌', m[1], 'm2'],
        ['铜牌', m[2], 'm3'],
        g ? ['之前的纪录', g.t, ''] : null,
        ['这一次', me.t, 'me'],
      ]
        .filter(Boolean)
        .sort((a, b) => a[1] - b[1] || (a[2] === 'me' ? -1 : 1));
      L.forEach(([n, t, c]) =>
        list.append(
          h(`li${c === 'me' ? '.me' : ''}`, h(`i.md${c && c !== 'me' ? `.${c}` : ''}`), h('span', n), h('time', fmtTime(t, 2))),
        ),
      );
    }
    if (!trial) {
      paint();
      clearInterval(this.rt);
      this.rt = setInterval(() => {
        if (this.cur !== el || a.session !== S) clearInterval(this.rt);
        else paint();
      }, 500);
    }
  }
  freeEnd(S) {
    const q = S.score,
      s = S.me.sim;
    this.dialog(
      '结束骑行',
      h(
        'dl.stats',
        h('div', h('dt', '里程'), h('dd', km(s.stats.dist))),
        h('div', h('dt', '小鱼'), h('dd', `${q.fish} 条`)),
        h('div', h('dt', '明信片'), h('dd', `${q.cards}/${S.cards.length}`)),
        h('div', h('dt', '最高时速'), h('dd', `${Math.round(s.stats.top * 3.6)} km/h`)),
      ),
      [
        ['继续骑', () => {}],
        ['回首页', () => this.app.go('home'), 'pri'],
      ],
    );
  }

  // ---------- 暂停 ----------
  pause(S) {
    const a = this.app,
      on = S.mode === 'online',
      free = S.mode === 'free';
    const b = (ic, t, f, c = '') =>
      h(
        `button.pm${c}`,
        {
          type: 'button',
          onclick: () => {
            a.audio.ui(0);
            f();
          },
        },
        icon(ic, 24),
        t,
      );
    const el = h(
      'div.scr.pause',
      h(
        'div.pbox',
        h('h2', on ? '菜单' : '暂停'),
        on ? h('p.note', '联机比赛不会停下来等你') : null,
        b('play', '继续', () => a.resume(), '.pri'),
        on ? null : b('retry', free ? '回到起点' : '重新开始', () => a.again()),
        b('auto', '回到路上', () => {
          a.resume();
          S.respawnMe();
        }),
        b('camera', '拍照模式', () => a.photo()),
        a.editBack ? b('pen', '回到路线编辑', () => a.backToEditor()) : null,
        b('gear', '设置', () => a.go('settings', { from: () => this.pause(S) })),
        b('help', '操作说明', () => this.help()),
        b('home', on ? '离开比赛' : '回首页', () =>
          on
            ? this.dialog('离开比赛', h('p', '离开后这场比赛就不能再加入了。'), [
                ['继续比赛', () => {}],
                ['离开', () => a.leaveNet(), 'bad'],
              ])
            : free
              ? this.freeEnd(S)
              : a.go('home'),
        ),
      ),
    );
    this.show(el, () => a.resume(), 'pause');
  }

  // ---------- 设置 ----------
  settings(o = {}) {
    const a = this.app,
      s = store.settings,
      sv = () => {
        store.save('settings');
        a.applySettings();
      };
    const back = o.from || (() => a.go('home'));
    const q = [['auto', `自动（${PRESETS[a.autoKey]?.label || ''}）`], ...Object.entries(PRESETS).map(([k, v]) => [k, v.label])];
    const q0 = s.quality;
    const need = h('p.note');
    const el = h(
      'div.scr.sheet.settings',
      this.head('设置', () => {
        if (s.quality !== q0) a.changeQuality(back);
        else back();
      }),
      h(
        'div.body',
        h('h3', '画面'),
        row(
          '画质',
          seg(
            q,
            s.quality,
            (v) => {
              s.quality = v;
              a.force = null;
              sv();
              need.textContent = v !== q0 ? '返回时会重新生成场景' : '';
            },
            { label: '画质' },
          ),
        ),
        need,
        row(
          '亮度',
          slider(
            s.bright,
            (v) => {
              s.bright = v;
              sv();
            },
            { min: 0.6, max: 1.5, label: '亮度' },
          ),
        ),
        row(
          '速度模糊',
          toggle(
            s.blur,
            (v) => {
              s.blur = v;
              sv();
            },
            '速度模糊',
          ),
        ),
        row(
          '镜头震动',
          toggle(
            s.shake,
            (v) => {
              s.shake = v;
              sv();
            },
            '镜头震动',
          ),
        ),
        row(
          '骑手名牌',
          toggle(
            s.labels,
            (v) => {
              s.labels = v;
              sv();
            },
            '骑手名牌',
          ),
        ),
        row(
          '明信片弹窗',
          toggle(
            s.postcardPopup,
            (v) => {
              s.postcardPopup = v;
              sv();
            },
            '明信片弹窗',
          ),
          '关闭后仍会自动存入相册',
        ),
        h('h3', '声音'),
        row(
          '总音量',
          slider(
            s.master,
            (v) => {
              s.master = v;
              sv();
            },
            { label: '总音量' },
          ),
        ),
        row(
          '音效与环境',
          slider(
            s.sfx,
            (v) => {
              s.sfx = v;
              sv();
            },
            { label: '音效与环境' },
          ),
        ),
        row(
          '配乐',
          slider(
            s.music,
            (v) => {
              s.music = v;
              sv();
            },
            { label: '配乐' },
          ),
        ),
        h('h3', '操作'),
        row(
          '重力感应转向',
          toggle(
            s.gyro,
            async (v) => {
              if (v && globalThis.DeviceOrientationEvent?.requestPermission) {
                try {
                  if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') {
                    this.toast('没有获得动作感应权限', 1);
                    return;
                  }
                } catch {
                  return;
                }
              }
              s.gyro = v;
              sv();
            },
            '重力感应转向',
          ),
          '仅手机与平板',
        ),
        platform?.archiveButton(),
        platform && !o.from ? platform.classicButton(this) : null,
        h('p.note', `显卡：${a.gpu || '未知'}`),
      ),
    );
    this.show(el, () => el.querySelector('.hd .icb').click(), 'settings');
  }

  // ---------- 拍照 ----------
  photo(S) {
    const a = this.app,
      o = S.orbit;
    const hidden = h(
      'div.scr.photo',
      h(
        'div.pbar',
        h('button.btn.ghost', { type: 'button', onclick: () => a.endPhoto() }, icon('close', 20), '退出'),
        row(
          '焦距',
          slider(
            o.fov,
            (v) => {
              o.fov = v;
            },
            { min: 14, max: 80, step: 1, label: '焦距' },
          ),
        ),
        row(
          '景深',
          slider(
            a.post.dof.aperture,
            (v) => {
              a.post.dof.aperture = v;
              a.post.dof.on = v > 0.02;
            },
            { min: 0, max: 1.4, label: '景深' },
          ),
        ),
        row(
          '倾斜',
          slider(
            0,
            (v) => {
              o.roll = v;
            },
            { min: -0.6, max: 0.6, label: '倾斜' },
          ),
        ),
        row(
          '时段',
          seg(cap(TOD), S.w.tod, (v) => a.atmosphere(v, S.w.weather), { label: '时段' }),
        ),
        row(
          '天气',
          seg(cap(WEATHER), S.w.weather, (v) => a.atmosphere(S.w.tod, v), { label: '天气' }),
        ),
        h('button.btn.pri', { type: 'button', onclick: () => a.shoot() }, icon('camera', 22), '拍下'),
      ),
      h('p.tip', '拖动旋转，滚轮拉近'),
    );
    this.show(hidden, () => a.endPhoto(), 'photo');
  }
  /** 明信片动画 */
  postcard(url, title, place, n, total) {
    const c = h(
      'div.pc',
      h('img', { src: url, alt: title }),
      h('div.pcb', h('b', title), h('span', place), h('i', `${n}/${total}`)),
    );
    this.root.append(c);
    setTimeout(() => c.classList.add('out'), 3600);
    setTimeout(() => c.remove(), 4300);
  }
  album() {
    const a = this.app,
      L = store.cards();
    const g = h('div.album');
    if (!L.length)
      g.append(h('div.empty', h('b', '相册还是空的'), h('span', '休闲骑行时经过地图上的红点，会自动拍下一张明信片。')));
    L.forEach((c) =>
      g.append(
        h(
          'button.pc.st',
          {
            type: 'button',
            onclick: () =>
              this.dialog(c.title, h('img.full', { src: c.img, alt: c.title }), [
                [
                  '删除',
                  () => {
                    store.dropCard(c.t);
                    a.go('album');
                  },
                  'bad',
                ],
                [
                  '保存图片',
                  () => {
                    a.download(c.img, `${c.title}.jpg`);
                    return false;
                  },
                ],
                ['关闭', () => {}, 'pri'],
              ]),
          },
          h('img', { src: c.img, alt: c.title }),
          h('div.pcb', h('b', c.title), h('span', c.place)),
        ),
      ),
    );
    this.show(
      h(
        'div.scr.sheet.alb',
        this.head('明信片', () => a.go('home'), platform?.archiveButton()),
        h('div.body', g),
      ),
      () => a.go('home'),
      'album',
    );
  }

  // ---------- 载入：在地图上把路线一点点描出来 ----------
  loading(def) {
    const cv = h('canvas'),
      t = h('b', '准备出发'),
      p = h('i');
    const el = h('div.scr.load', cv, h('div.lt', h('h2', def.name), h('p', t), h('div.lb', p)));
    this.show(el, null, 'load');
    const d = Math.min(1.5, devicePixelRatio || 1),
      w = (cv.width = Math.round(innerWidth * d)),
      H = (cv.height = Math.round(innerHeight * d));
    const g = cv.getContext('2d'),
      P = centerline(def.pts, def.closed, 5).pts,
      port = w < H;
    const f0 = fit(P, port ? w : w * 0.62, port ? H * 0.62 : H, Math.min(w, H) * 0.12, 260),
      off = port ? 0 : w * 0.38,
      X = (x) => f0.X(x) + off,
      Y = f0.Y;
    const S = 7;
    let base = null;
    const mk = () => {
      const sx = w / f0.s,
        sz = H / f0.s;
      base = reliefWindow(
        def.biome,
        def.seed,
        f0.ix(-off),
        f0.iy(0),
        sx,
        sz,
        Math.round(w / S),
        Math.round(H / S),
        def.drop != null ? info(def).lift : null,
      );
    };
    mk();
    let shown = 0;
    const draw = (k) => {
      g.imageSmoothingQuality = 'high';
      g.drawImage(base, 0, 0, w, H);
      strokeRoute(g, P, def.closed, X, Y, { width: 5 * d, color: 'rgba(245,242,233,.55)', casing: 'rgba(20,36,44,.35)' });
      const n = Math.max(2, Math.floor(P.length * k));
      strokeRoute(g, k >= 1 && def.closed ? P : P.slice(0, n), k >= 1 && def.closed, X, Y, { width: 8 * d, edge: 5 * d });
      const a = P[0],
        b = P[1];
      startMark(g, X(a[0]), Y(a[1]), b[0] - a[0], b[1] - a[1], 12 * d);
      const e = P[Math.min(n, P.length) - 1];
      g.beginPath();
      g.arc(X(e[0]), Y(e[1]), 9 * d, 0, 7);
      g.fillStyle = '#ffb21a';
      g.fill();
      g.lineWidth = 4 * d;
      g.strokeStyle = '#10242c';
      g.stroke();
    };
    draw(0);
    return (k, text) => {
      if (text) t.textContent = text;
      p.style.transform = `scaleX(${k})`;
      if (k !== shown) {
        shown = k;
        draw(k);
      }
    };
  }
}
