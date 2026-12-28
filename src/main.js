import { platform } from './core/platform.js';
// 入口：渲染器、状态切换、主循环、自适应分辨率。
import * as THREE from 'three';
import { TexGen } from './gfx/texgen.js';
import { Sky, TOD, WEATHER } from './gfx/sky.js';
import { Post } from './gfx/post.js';
import { PRESETS, guessQuality } from './core/quality.js';
import * as PEL from './entities/pelican.js';
import { World } from './world/world.js';
import { TRACKS } from './world/tracks.js';
import { decodeTrack, encodeTrack } from './world/track.js';
import { Input } from './game/input.js';
import { Session } from './game/session.js';
import { Audio } from './audio/audio.js';
import { Hud } from './ui/hud.js';
import { UI } from './ui/screens.js';
import { Editor } from './ui/editor.js';
import { store } from './ui/store.js';
import { artifactRoom } from './net/transport.js';
import { h } from './ui/dom.js';
import { clamp } from './core/math.js';

const SAY = ['叮铃！', '借过！', '好险！', '漂亮！', '嘎！'];
const nap = () =>
  new Promise((r) => {
    let ok = 0;
    const f = () => {
      if (!ok) {
        ok = 1;
        r();
      }
    };
    requestAnimationFrame(() => setTimeout(f, 0));
    setTimeout(f, 60);
  });
const same = (a, b) =>
  a &&
  b &&
  encodeTrack({ ...a, name: '', tod: 'noon', weather: 'clear', laps: 1 }) ===
    encodeTrack({ ...b, name: '', tod: 'noon', weather: 'clear', laps: 1 });

class App {
  constructor() {
    this.settings = store.settings;
    this.canvas = document.getElementById('gl');
    this.root = document.getElementById('ui');
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0, 0.001);
    this.audio = new Audio(this.settings);
    this.input = new Input(this.canvas);
    this.hud = new Hud(this, this.root);
    this.ui = new UI(this, this.root);
    this.ui.hud = this.hud;
    this.dyn = 1;
    this.ft = 16;
    this.slow = 0;
    this.fast = 0;
    this.fade = 1;
    this.fadeTo = 1;
    this.last = 0;
    this.muted = false;
    this.busy = false;
    this.state = 'boot';
  }
  get aspect() {
    return innerWidth / innerHeight;
  }

  async boot() {
    const r = (this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      powerPreference: 'high-performance',
    }));
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;
    if (!__DEBUG__) r.debug.checkShaderErrors = false;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      fatal('显卡暂时掉线了', '通常是显存不足或驱动重启。刷新页面即可恢复，也可以在设置里调低画质。');
    });
    const g = guessQuality(r);
    this.autoKey = g.key;
    this.gpu = g.name;
    this.mobile = g.mobile;
    const force = new URLSearchParams(location.search).get('q');
    this.force = PRESETS[force] ? force : null; // 只在这次打开时生效，不写进设置
    if (globalThis.claude?.use) artifactRoom(); // 先问一声，点开联机页时就不用等
    if (g.mobile || matchMedia('(pointer:coarse)').matches) this.hud.enableTouch();
    addEventListener('touchstart', () => this.hud.enableTouch(), { once: true, passive: true });
    await Promise.race([
      document.fonts?.load('48px "Pelican Display"', '环鹕赛 TOUR') ?? 0,
      new Promise((f) => setTimeout(f, 2500)),
    ]).catch(() => {}); // 路面与拱门贴图要用到标题字体
    this._gfx();
    this._events();
    this.applySettings();
    this._size();
    requestAnimationFrame((t) => {
      this.last = t;
      this._tick(t);
    });
    const H = location.hash.slice(1),
      join = H.match(/^join=([A-Z0-9]{4,8})\.?(\w+)?/i),
      t = H.match(/^t=([\w-]+)/);
    let def = TRACKS[0].def,
      shared = null;
    if (t)
      try {
        shared = decodeTrack(t[1]);
        def = shared;
      } catch (e) {
        setTimeout(() => this.ui.toast(`链接里的路线打不开：${e.message}`, 1), 1500);
      }
    if (H)
      try {
        history.replaceState(null, '', location.pathname + location.search);
      } catch {
        /* 忽略 */
      }
    await this.demo(def, true);
    document.getElementById('boot')?.classList.add('out');
    setTimeout(() => document.getElementById('boot')?.remove(), 700);
    if (shared) {
      const id = store.saveRoute(shared);
      this.go('setup', { mode: 'free', id });
      this.ui.toast(`收到路线「${shared.name}」，已放进我的路线`);
    } else if (join) this.go('online', { code: join[1].toUpperCase(), kind: join[2] });
    else this.go('home');
  }
  _gfx() {
    const k = this.force || (this.settings.quality === 'auto' ? this.autoKey : this.settings.quality);
    const q = (this.q = { ...PRESETS[k], key: k });
    const r = this.renderer;
    this.tg = new TexGen(r, q);
    this.sky = new Sky(r, q);
    this.scene.add(this.sky.dome);
    this.post = new Post(r, q);
    this.pel = PEL.make(r, q);
    this.dyn = 1;
  }
  /** 换画质：释放全部显存资源后重建 */
  async changeQuality(back) {
    const S = this.session,
      w = this.world;
    if (!S || S.mode !== 'demo') {
      this.ui.toast('新画质会在下一局生效');
      this.pendQ = true;
      back();
      return;
    }
    const def = w.def;
    this._teardown();
    await this.demo(def);
    back();
  }
  _teardown() {
    this.session?.dispose();
    this.session = null;
    this.world?.dispose();
    this.world = null;
    this.scene.remove(this.sky.dome);
    this.suns?.forEach((l) => {
      l.shadow.dispose();
      this.scene.remove(l, l.target);
    });
    this.suns = null;
    this.layerTex = null;
    this.post.destroy();
    this.sky.dispose();
    this.tg.dispose();
    this.pel.dispose();
    this._gfx();
    this._size();
    this.pendQ = false;
  }

  // ---------- 世界与一局 ----------
  async load(def, cover = true) {
    if (this.pendQ || this.degrade) {
      if (this.degrade) {
        const o = ['low', 'medium', 'high', 'ultra'];
        this.autoKey = o[Math.max(0, o.indexOf(this.q.key) - 1)];
        this.degrade = false;
      }
      this._teardown();
    }
    if (this.world && same(this.world.def, def)) {
      const w = this.world;
      if (w.tod !== def.tod || w.weather !== def.weather) w.setAtmosphere(def.tod, def.weather);
      w.def = def;
      w.track.def = def;
      return w;
    }
    const prog = cover ? this.ui.loading(def) : boot;
    this.busy = true;
    this.hud.show(false);
    this.session?.dispose();
    this.session = null;
    this.world?.dispose();
    this.world = null;
    await nap();
    let shown = 0;
    const anim = async (to, text) => {
      while (shown < to - 1e-3) {
        shown = Math.min(to, shown + 0.05);
        prog(shown, text);
        if (cover) await nap();
        else break;
      }
      shown = Math.max(shown, to);
      prog(shown, text);
      await nap();
    };
    const w = await World.create(this, def, (p, t) => anim(p, t));
    this.scene.add(w.group);
    this.world = w;
    prog(1, '出发');
    await nap();
    this.busy = false;
    return w;
  }
  _begin(o) {
    this.session?.dispose();
    this.cardQ = null;
    const S = (this.session = new Session(this, this.world, {
      me: { cfg: { ...store.me, name: store.me.name || '我' } },
      view: this.view || 0,
      onMsg: (k, d) => this.hud.msg(k, d),
      onView: (v) => {
        this.view = this.session.rig.view;
        this.hud.note(v.name);
      },
      onCard: (c) => {
        this.cardQ = c;
      },
      ...o,
    }));
    S.rig.shakeK = this.settings.shake ? 1 : 0;
    this.fade = 1;
    this.fadeTo = 0;
    this.hud.bind(S);
    return S;
  }
  async demo(def, first) {
    if (!this.world || first) await this.load(def || TRACKS[0].def, !first);
    this._begin({ mode: 'demo' });
    this.hud.show(false);
    this.audio.play('calm', this.world.def.biome, this.world.def.seed);
    this.editBack = null;
  }
  /** 开始一局。o：{ mode, def, laps, ai, level, items, edit } */
  async ride(o) {
    if (this.busy) return;
    this.lastRide = o;
    this.editBack = o.edit || null;
    this.setHud = null;
    await this.load(o.def);
    this._start(o);
  }
  _start(o) {
    this.ui.hide();
    this.state = 'ride';
    this.photoOn = false;
    this.input.enabled = true;
    const def = this.world.def,
      key = store.key(def, o.laps || 1, o.mode);
    const S = this._begin({
      ...o,
      ghost: o.mode === 'trial' || o.mode === 'downhill' ? store.ghost(key) : null,
      onGhost: (g) => store.saveGhost(key, g),
      onEnd: (r) => this._end(r, S),
    });
    if (o.mode === 'free') {
      this.hud.show();
      this._hints();
    }
    this.audio.play(o.mode === 'free' ? 'calm' : 'race', def.biome, def.seed);
    this.canvas.focus?.();
    return S;
  }
  _hints() {
    const { bikeKey, bike } = this.session.me.sim;
    this.hinted ??= new Set();
    if (this.hinted.has(bikeKey)) return;
    this.hinted.add(bikeKey);
    const L = this.input.touch.active
      ? [
          bike.motor ? `自动给油，按住闪电键${bike.action}` : '左下角左右滑动转向，车会自己往前走',
          '翅膀键起跳，空中再按住可连续扑翼',
          '红点是明信片机位，骑过去自动拍照',
        ]
      : [
          bike.motor ? `W 给油，A D 转向，Shift ${bike.action}` : 'W 踩踏，A D 转向，Shift 冲刺',
          '空格起跳并滑翔，空中再按住可连续扑翼',
          'C 换视角，F 拍照，Z 自动骑行，Esc 菜单',
        ];
    L.forEach((t, i) => setTimeout(() => this.state === 'ride' && this.hud.note(t), 1200 + i * 3400));
  }
  _end(r, S) {
    if (this.session !== S) return;
    this.state = 'results';
    this.hud.show(false);
    this.ui.results(r, S, this.net);
    if (S.phase === 'done') S.doneHold = true;
  }
  again() {
    const o = this.lastRide;
    if (!o) {
      this.go('home');
      return;
    }
    this.resume();
    if (this.pendQ || this.degrade || !same(this.world?.def, o.def)) this.ride(o);
    else {
      this.load(o.def);
      this._start(o);
    }
  }

  // ---------- 页面 ----------
  async go(s, o = {}) {
    if (this.busy) return;
    if (this.editor && s !== 'editor') {
      this.editor.close();
      this.editor = null;
    }
    const S = this.session;
    if (S?.mode !== 'demo' && !(s === 'settings' && o.from)) {
      await this.demo();
    }
    if (s !== 'garage' && this.session?.garage) this._garage(false);
    this.state = s;
    this.photoOn = false;
    const u = this.ui;
    if (s === 'home') u.home();
    else if (s === 'setup') u.setup(o);
    else if (s === 'garage') {
      u.garage();
      this._garage(true);
    } else if (s === 'online') u.online(o);
    else if (s === 'editor') {
      this.editor?.close();
      this.editor = new Editor(this, o);
    } else if (s === 'settings') u.settings(o);
    else if (s === 'album') u.album();
  }
  backToEditor() {
    const o = this.editBack;
    this.resume();
    if (o) {
      this.go('editor', o).then(() => {
        if (this.editor) this.editor.dirty = o.dirty;
      });
    }
  }
  _garage(on) {
    const S = this.session;
    if (!S) return;
    S.garage = on;
    S.solo(on);
    S.orbit = on
      ? { yaw: -2.35, pitch: 0.12, dist: 3.9, fov: 34, h: 0.82, rel: true, dmin: 1.2, dmax: 7, pmin: -0.08, spin: 0.14 }
      : null;
    S.rig.reset();
    this._layout();
  }
  _layout() {
    const S = this.session;
    if (!S?.garage) return;
    const wide = !this.ui.port;
    S.orbit.bias = this.ui.sideBias();
    S.orbit.lift = wide ? 0 : 0.56;
    S.orbit.raw = !wide;
    S.orbit.fov = wide ? 34 : 72;
  }
  restyle() {
    const S = this.session;
    if (S) S.restyle({ ...store.me, name: store.me.name || '我' });
  }

  pause() {
    const S = this.session;
    if (!S || this.state !== 'ride') return;
    if (S.mode !== 'online') {
      S.paused = true;
      this.audio.hush();
    }
    this.state = 'pause';
    this.hud.show(false);
    this.input.touch.steer = 0;
    this.ui.pause(S);
  }
  resume() {
    const S = this.session;
    if (!S) return;
    S.paused = false;
    this.ui.hide();
    this.state = 'ride';
    if (S.phase !== 'intro') this.hud.show();
  }
  photo() {
    const S = this.session;
    if (!S || this.busy) return;
    if (S.mode !== 'online') {
      S.paused = true;
      this.audio.hush();
    }
    this.state = 'photo';
    this.hud.show(false);
    const p = S.cam.position,
      m = S.me.rider.pos;
    S.orbit = {
      yaw: Math.atan2(p.x - m.x, p.z - m.z),
      pitch: 0.12,
      dist: 3.6,
      fov: 38,
      h: 0.95,
      dmin: 0.7,
      dmax: 45,
      pmin: -0.3,
    };
    S.rig.reset();
    const D = this.post.dof;
    D.on = true;
    D.aperture = 0.45;
    this.ui.photo(S);
  }
  endPhoto() {
    const S = this.session;
    S.orbit = null;
    S.rig.reset();
    this.post.dof.on = false;
    this.resume();
  }
  async shoot() {
    this.audio.shutter();
    this.flash = 1;
    this.grab = async (cv) => {
      const url = cv.toDataURL('image/jpeg', 0.93);
      if (await this.download(url, `环鹕赛 ${this.world.def.name}.jpg`)) this.ui.toast('照片已保存');
    };
  }
  /** 保存文件：普通网页直接下载，Artifact 里走下载能力 */
  async download(url, name) {
    if (platform) return platform.download(url, name);
    if (globalThis.claude?.use) {
      try {
        const d = await globalThis.claude.use('downloads');
        if (d) {
          // 那里的安全策略不许 fetch(data:)，自己解码
          await d.save({ filename: name, data: Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0)) });
          return true;
        }
      } catch (e) {
        if (e?.code === 'declined') return false;
      }
      this.ui.toast('照片没有保存成功', 1);
      return false;
    }
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    return true;
  }
  atmosphere(tod, weather) {
    if (this.atm) return;
    this.atm = { tod, weather, t: 0 };
  }

  // ---------- 联机 ----------
  enterLobby(net) {
    this.net = net;
    net.onEnd = (why) => {
      if (this.net !== net) return;
      this.ui.toast(why, 1);
      this.leaveNet();
    };
    net.onStart = (s) => this._netStart(net, s);
    net.onGo = (off) => {
      const S = this.session;
      if (this.net !== net) return;
      if (S?.mode === 'online') {
        S.phase = 'intro';
        S.introT = Math.max(0.05, 1.2 - off);
        this.ui.hide();
        this.state = 'ride';
        this.fadeTo = 0;
      }
    };
    net.onEmote = (f, i) => {
      this.hud.bubble(f, SAY[i] || SAY[0]);
      this.audio.bell(0.4);
    };
    this.state = 'lobby';
    this.ui.lobby(net);
  }
  async _netStart(net, s) {
    let def;
    try {
      def = decodeTrack(s.track);
    } catch {
      this.ui.toast('房主发来的路线无法读取', 1);
      this.leaveNet();
      return;
    }
    def.laps = s.laps;
    while (this.busy) await nap();
    await this.load(def);
    if (this.net !== net) return;
    const prog = this.ui.loading(def);
    prog(1, '等待其他骑手');
    this.state = 'wait';
    this._begin({
      mode: 'online',
      laps: s.laps,
      items: s.items,
      net,
      level: net.lobby?.level ?? 1,
      onEnd: (r) => this._end(r, this.session),
    });
    this.session.phase = 'wait';
    this.audio.play('race', def.biome, def.seed);
    net.ready();
  }
  async backToLobby() {
    const n = this.net;
    if (!n) {
      this.go('home');
      return;
    }
    this.session?.dispose();
    this.session = null;
    await this.demo();
    n.backToLobby();
    this.state = 'lobby';
    this.ui.lobby(n);
  }
  async leaveNet() {
    const n = this.net;
    this.net = null;
    n?.close();
    this.ui.closeModal();
    while (this.busy) await nap();
    if (this.session?.mode === 'online') {
      this.session.dispose();
      this.session = null;
      await this.demo();
    }
    this.go('home');
  }

  // ---------- 按键 ----------
  key(c) {
    const S = this.session;
    if (c === 'KeyM') {
      this.toggleMute();
      this.ui.toast(this.muted ? '已静音' : '声音已打开');
      return;
    }
    if (c === 'Escape' || c === 'KeyP') {
      if (c === 'KeyP' && this.state !== 'ride' && this.state !== 'pause') return;
      if (this.state === 'ride') this.pause();
      else if (this.ui.escape()) {
        /* 已处理 */
      }
      return;
    }
    if (this.state !== 'ride' || !S) return;
    if (c === 'KeyC') S.cycleView();
    else if (c === 'KeyF') this.photo();
    else if (c === 'KeyQ') {
      this.audio.bell(1, S.me.cfg.bike === 'retro');
      this.net?.send('emo', 0);
    } else if (c === 'KeyR') S.respawnMe();
    else if (c === 'KeyH') {
      this.hud.show(!this.hud.on);
    } else if (/^Digit[1-4]$/.test(c) && this.net) {
      const i = +c[5];
      this.net.send('emo', i);
      this.hud.note(`你：${SAY[i]}`);
    } else if (S.mode === 'free') {
      if (c === 'KeyZ') {
        S.auto = !S.auto;
        this.hud.note(S.auto ? '自动骑行：转向或刹车可随时接管' : '手动骑行');
      } else if (c === 'KeyT') {
        const K = Object.keys(TOD),
          k = K[(K.indexOf(S.w.tod) + 1) % K.length];
        this.atmosphere(k, S.w.weather);
        this.hud.note(TOD[k].name);
      } else if (c === 'KeyY') {
        const K = Object.keys(WEATHER),
          k = K[(K.indexOf(S.w.weather) + 1) % K.length];
        this.atmosphere(S.w.tod, k);
        this.hud.note(WEATHER[k].name);
      }
    }
  }
  toggleMute() {
    this.muted = !this.muted;
    this.audio.mute(this.muted);
  }
  fullscreen() {
    if (platform) return platform.fullscreen();
    const d = document;
    try {
      if (d.fullscreenElement) d.exitFullscreen();
      else
        d.documentElement
          .requestFullscreen({ navigationUI: 'hide' })
          .then(() => {
            if (this.input.touch.active) screen.orientation?.lock?.('landscape').catch(() => {});
          })
          .catch(() => this.ui.toast('这个页面不允许全屏', 1));
    } catch {
      this.ui.toast('当前浏览器不支持全屏', 1);
    }
  }
  applySettings() {
    const s = this.settings;
    this.audio.volumes();
    this.input.gyro.on = s.gyro;
    this.hud.hideLab = !s.labels;
    if (this.session) this.session.rig.shakeK = s.shake ? 1 : 0;
  }
  _events() {
    this.input.onKey = (e) => {
      if (this.ui.modal) {
        if (e.code === 'Escape') this.ui.closeModal();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.key(e.code);
    };
    const un = () => this.audio.unlock();
    for (const k of ['pointerdown', 'keydown', 'touchend']) addEventListener(k, un, { passive: true });
    let rz;
    const f = () => {
      clearTimeout(rz);
      rz = setTimeout(() => this._size(), 80);
    };
    addEventListener('resize', f);
    addEventListener('orientationchange', f);
    document.addEventListener('visibilitychange', () => {
      const hid = document.hidden;
      if (hid) {
        if (this.state === 'ride' && !this.net) this.pause();
        if (!this.net && this.audio.ctx) this.audio.ctx.suspend();
        if (this.net) {
          let l = performance.now();
          clearInterval(this.bg);
          this.bg = setInterval(() => {
            const n = performance.now();
            let d = Math.min(2, (n - l) / 1000);
            l = n;
            const S = this.session;
            if (S?.mode === 'online' && !this.busy)
              while (d > 0) {
                S.update(Math.min(0.1, d));
                d -= 0.1;
              }
          }, 250);
        }
      } else {
        clearInterval(this.bg);
        if (!this.muted) this.audio.ctx?.resume();
        this.last = performance.now();
      }
    });
    addEventListener('pagehide', () => this.net?.close());
    addEventListener('error', (e) => {
      if (__DEBUG__) console.error(e.message);
    });
  }

  // ---------- 尺寸与自适应分辨率 ----------
  _size() {
    const q = this.q,
      d = Math.min(devicePixelRatio || 1, q.dpr),
      W = Math.max(2, Math.round(innerWidth * d)),
      H = Math.max(2, Math.round(innerHeight * d));
    this.renderer.setSize(W, H, false);
    this.post.setSize(W, H, q.scale * this.dyn);
    this.hud.resize();
    this._layout();
  }
  _adapt(dt) {
    if (document.hidden || dt > 0.25 || this.busy) {
      this.slow = this.fast = 0;
      return;
    }
    this.ft += (dt * 1000 - this.ft) * 0.06;
    if (this.ft > 21.5) {
      this.slow += dt;
      this.fast = 0;
    } else if (this.ft < 17.4) {
      this.fast += dt;
      this.slow = 0;
    } else this.slow = Math.max(0, this.slow - dt);
    if (this.slow > 1.2) {
      this.slow = 0;
      if (this.dyn > 0.52) {
        if (this.raised) this.cap = this.dyn * 0.97;
        this.dyn = Math.max(0.5, this.dyn * clamp(19 / this.ft, 0.74, 0.93));
        this.raised = false;
        this._size();
        this.ft = 18;
      } else if (this.ft > 30 && this.settings.quality === 'auto' && !this.force && this.q.key !== 'low') this.degrade = true;
    } else if (this.fast > 5 && this.dyn < Math.min(1, this.cap || 1) - 0.01) {
      this.fast = 0;
      this.dyn = Math.min(1, this.cap || 1, this.dyn * 1.08);
      this.raised = true;
      this._size();
    }
  }

  // ---------- 主循环 ----------
  _tick(t) {
    requestAnimationFrame((n) => this._tick(n));
    const dt = Math.max(0, (t - this.last) / 1000);
    this.last = t;
    if (this.lost) return;
    try {
      this.frame(dt);
    } catch (e) {
      if (!this.err) {
        this.err = 1;
        console.error(e);
      }
    }
    this.input.flush();
  }
  frame(dt) {
    this._adapt(dt);
    const S = this.session,
      w = this.world;
    if (this.busy || !S || !w) return;
    dt = Math.min(dt, 0.1);
    this.time = (this.time || 0) + dt;
    for (const b of this.input.padHit || [])
      if (this.state === 'ride') {
        if (b === 3) this.key('KeyC');
        else if (b === 9) this.key('Escape');
        else if (b === 8) this.key('KeyR');
        else if (b === 12) this.key('KeyQ');
      } else if (b === 9 && this.state === 'pause') this.resume();
    const u = this.post.u;
    this.fade = this.fadeTo > this.fade ? Math.min(this.fadeTo, this.fade + dt * 3) : Math.max(this.fadeTo, this.fade - dt * 1.9);
    let fd = this.fade;
    if (this.atm) {
      const a = this.atm;
      a.t += dt;
      if (a.t > 0.28 && !a.ok) {
        a.ok = 1;
        w.setAtmosphere(a.tod, a.weather);
        S._ambient();
      }
      fd = Math.max(fd, a.t < 0.28 ? a.t / 0.28 : 1 - (a.t - 0.28) / 0.4);
      if (a.t > 0.68) this.atm = null;
    }
    u.uFade.value = fd * fd * (3 - 2 * fd);
    this.flash = Math.max(0, (this.flash || 0) - dt * 3.5);
    u.uFlash.value = this.flash * this.flash * 0.8;
    if (S.paused) S.frozen(dt);
    else S.update(dt);
    if (this.state === 'editor' || this.state === 'album') {
      if ((this.skip = (this.skip || 0) + 1) % 12) return;
    }
    if (this.cardQ && !this.atm) {
      const c = this.cardQ;
      this.cardQ = null;
      this._card(c, S);
    }
    this.hud.update(dt);
    this.ui.stageTick();
    if (this.post.dof.on) this.post.dof.focus = S.cam.position.distanceTo(S.me.rider.pos);
    this.draw(S.cam, dt);
    if (this.grab) {
      const g = this.grab;
      this.grab = null;
      g(this.canvas);
    }
  }
  draw(cam, dt) {
    this.renderer.info.reset();
    this.world?.road.updateCaustics?.(this.renderer, cam);
    this.post.render(this.scene, cam, dt, this.session.sunScreen());
  }
  /** 明信片：把镜头摆到能同时拍下骑手与景物的位置，渲染一帧后裁成 3:2 */
  _card(c, S) {
    const cam = S.cam.clone(),
      p = S.me.rider.pos,
      g = S._ground(),
      yaw = S.me.rider.yaw;
    let best = null;
    const sd = this.sky.sunDir;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2,
        dx = Math.sin(a),
        dz = Math.cos(a),
        x = p.x + dx * 4.3,
        z = p.z + dz * 4.3,
        y = Math.max(p.y + 1.25, g(x, z) + 0.5);
      let s = (dx * sd.x + dz * sd.z) * 0.8 + Math.cos(a - yaw - Math.PI) * 0.5 * -1;
      if (y > p.y + 2.2) s -= 3;
      if (c.at) {
        const l = Math.hypot(c.at.x - p.x, c.at.z - p.z) || 1;
        s += (-(dx * (c.at.x - p.x) + dz * (c.at.z - p.z)) / l) * 3;
      } else
        for (const R of [60, 160, 320]) {
          const e = S.w.terrain.heightAt(p.x - dx * R, p.z - dz * R);
          if (e < 0) s += 0.35;
        }
      if (this.world.hit(x, z, 0.8, y)) s -= 2;
      if (!best || s > best.s) best = { s, x, y, z, dx, dz };
    }
    cam.position.set(best.x, best.y, best.z);
    if (S.me.sim.gi.tunnel) S.rig.corridor(S.w.track, cam.position, p.y);
    cam.fov = 44;
    cam.near = 0.1;
    cam.up.set(0, 1, 0);
    cam.updateProjectionMatrix();
    cam.lookAt(p.x - best.dz * 0.9, p.y + 1.15, p.z + best.dx * 0.9);
    cam.updateMatrixWorld();
    const u = this.post.u,
      sp = u.uSpeed.value,
      w0 = u.uWetLens.value;
    u.uSpeed.value = 0;
    u.uWetLens.value = 0;
    this.world.update(0, cam, p);
    this.draw(cam, 0);
    u.uSpeed.value = sp;
    u.uWetLens.value = w0;
    const W = this.canvas.width,
      H = this.canvas.height,
      k = Math.min(W / 3, H / 2),
      o = document.createElement('canvas');
    o.width = 600;
    o.height = 400;
    o.getContext('2d').drawImage(this.canvas, (W - k * 3) / 2, (H - k * 2) / 2, k * 3, k * 2, 0, 0, 600, 400);
    const url = o.toDataURL('image/jpeg', 0.82);
    this.world.update(0, S.cam, p);
    const place = `${this.world.biome.name}，${this.world.def.name}`;
    store.addCard({ t: Date.now(), title: c.title, place, img: url });
    if (!this.settings.postcardPopup) return;
    this.audio.shutter();
    this.flash = 0.7;
    this.ui.postcard(url, c.title, place, S.score.cards, S.cards.length);
    if (S.score.cards === S.cards.length)
      setTimeout(() => {
        if (this.session !== S || !this.settings.postcardPopup) return;
        this.hud.msg('big', '明信片集齐了！');
        this.audio.fanfare();
      }, 3800);
  }
}

const boot = (k) => {
  const e = document.querySelector('#boot i');
  if (e) e.style.transform = `scaleX(${k})`;
};
function fatal(t, s) {
  if (platform) return platform.graphicsError();
  document.getElementById('boot')?.remove();
  document.body.append(
    h('div.fatal', h('b', t), h('p', s), h('button.btn.pri', { type: 'button', onclick: () => location.reload() }, '刷新页面')),
  );
}
const ok = (() => {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
})();
if (!ok || (platform && (!globalThis.WeakRef || !globalThis.FinalizationRegistry)))
  fatal('这个浏览器打不开 3D 画面', '需要 WebGL 2。请换用新版 Chrome、Edge、Safari 或 Firefox，并确认没有关闭硬件加速。');
else {
  const app = new App();
  globalThis.__app = app;
  platform?.attach(app);
  app.codec = { encodeTrack, decodeTrack };
  app.tracks = TRACKS;
  app.boot().catch((e) => {
    console.error(e);
    fatal('启动失败', String(e.message || e));
  });
}
