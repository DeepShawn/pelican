// 声音：全部实时合成，没有任何音频文件。
// 总线：sfx（车与鸟）、amb（环境）、mus（配乐）→ 压限 → 输出
import { clamp, lerp, damp, sat } from '../core/math.js';
import { Music } from './music.js';

const SURF = {
  asphalt: { f: 620, q: 0.5, g: 0.5, cr: 0.0 },
  cobble: { f: 260, q: 0.8, g: 1.1, cr: 0.35 },
  gravel: { f: 1500, q: 0.4, g: 1.0, cr: 1.0 },
  shoulder: { f: 1500, q: 0.4, g: 0.9, cr: 0.9 },
  grass: { f: 900, q: 0.4, g: 0.8, cr: 0.15 },
  sand: { f: 1900, q: 0.4, g: 1.0, cr: 0.25 },
  rock: { f: 700, q: 0.5, g: 1.0, cr: 0.6 },
  water: { f: 1200, q: 0.3, g: 0.8, cr: 0.0 },
};

export class Audio {
  constructor(settings) {
    this.set = settings;
    this.ctx = null;
    this.t = 0;
    this.v = {};
    this.birdT = 2;
    this.crowdT = 0;
    this.last = {};
  }
  /** 必须在用户手势里调用 */
  unlock() {
    if (this.ctx) {
      // iPhone 来电打断后状态是 interrupted，也要恢复
      if (this.ctx.state !== 'running' && !this.muted) this.ctx.resume();
      return;
    }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    let c;
    try {
      c = this.ctx = new AC({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    const lim = (this.lim = c.createDynamicsCompressor());
    lim.threshold.value = -5;
    lim.knee.value = 3;
    lim.ratio.value = 20;
    lim.attack.value = 0.001;
    lim.release.value = 0.09;
    this.master = c.createGain();
    this.master.connect(comp).connect(lim).connect(c.destination);
    const bus = () => {
      const g = c.createGain();
      g.connect(this.master);
      return g;
    };
    this.sfx = bus();
    this.amb = bus();
    this.mus = bus();
    // 共用混响：指数衰减噪声冲激响应
    const n = Math.floor(c.sampleRate * 1.7),
      ir = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const k = i / n;
        lp += (Math.random() * 2 - 1 - lp) * lerp(0.75, 0.18, k);
        d[i] = lp * Math.pow(1 - k, 3.2);
      }
    }
    this.rev = c.createConvolver();
    this.rev.buffer = ir;
    const rg = c.createGain();
    rg.gain.value = 0.5;
    this.rev.connect(rg).connect(this.master);
    const mk = (sec, fn) => {
      const L = Math.floor(c.sampleRate * sec),
        b = c.createBuffer(1, L, c.sampleRate),
        d = b.getChannelData(0);
      fn(d, L, c.sampleRate);
      return b;
    };
    this.white = mk(2, (d, L) => {
      for (let i = 0; i < L; i++) d[i] = Math.random() * 2 - 1;
    });
    this.pink = mk(4, (d, L) => {
      let a = 0,
        b = 0,
        e = 0;
      for (let i = 0; i < L; i++) {
        const w = Math.random() * 2 - 1;
        a = 0.99765 * a + w * 0.099;
        b = 0.963 * b + w * 0.2965;
        e = 0.57 * e + w * 1.0526;
        d[i] = (a + b + e + w * 0.1848) * 0.14;
      }
      const f = 4000;
      for (let i = 0; i < f; i++) {
        const k = i / f;
        d[i] = d[i] * k + d[L - f + i] * (1 - k);
      }
    });
    this.crack = mk(2, (d, L) => {
      for (let k = 0; k < 520; k++) {
        const p = Math.floor(Math.random() * L),
          a = Math.pow(Math.random(), 3) * 0.9,
          l = 20 + Math.random() * 160;
        for (let i = 0; i < l * 4 && p + i < L; i++) d[p + i] += (Math.random() * 2 - 1) * a * Math.exp(-i / l);
      }
    });
    this.tick = mk(1, (d, L) => {
      const N = 24;
      for (let k = 0; k < N; k++) {
        const p = Math.floor((k / N) * L),
          a = 0.8 + Math.random() * 0.2;
        for (let i = 0; i < 300 && p + i < L; i++)
          d[p + i] += (Math.sin(i * 0.52) * 0.6 + (Math.random() * 2 - 1) * 0.5) * a * Math.exp(-i / 38);
      }
    });
    // 排气脉冲与轮毂电机分开合成。整秒内闭合相位，循环时没有接缝。
    const exhaust = mk(1, (d, L) => {
      for (let i = 0; i < L; i++) {
        const t = (i / L) * Math.PI * 2;
        const phase = 48 * t + 0.11 * Math.sin(5 * t);
        const pulse = Math.sin(phase) + 0.64 * Math.sin(2 * phase) + 0.33 * Math.sin(4 * phase);
        d[i] = Math.tanh(pulse * 1.7) * (0.64 + 0.13 * Math.cos(phase * 0.5)) + 0.09 * (Math.random() - 0.5);
      }
    });
    const hub = mk(1, (d, L) => {
      for (let i = 0; i < L; i++) {
        const phase = (i / L) * 2 * Math.PI * 172;
        d[i] = 0.64 * Math.sin(phase) + 0.21 * Math.sin(phase * 3) + 0.08 * Math.sin(phase * 6);
      }
    });
    const loop = (buf, type, f, q, out = this.sfx, rate = 1) => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = rate;
      const fl = c.createBiquadFilter();
      fl.type = type;
      fl.frequency.value = f;
      fl.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      s.connect(fl).connect(g).connect(out);
      s.start(0, Math.random() * 1.5);
      return { s, f: fl, g };
    };
    this.L = {
      wind: loop(this.pink, 'bandpass', 480, 0.5),
      gust: loop(this.pink, 'bandpass', 1500, 0.7),
      exhaust: loop(exhaust, 'lowpass', 620, 0.65),
      hub: loop(hub, 'lowpass', 1400, 0.6),
      boost: loop(this.pink, 'bandpass', 2700, 1.4),
      tire: loop(this.pink, 'bandpass', 700, 0.5),
      crack: loop(this.crack, 'highpass', 500, 0.3),
      free: loop(this.tick, 'bandpass', 3100, 1.1),
      chain: loop(this.tick, 'bandpass', 1500, 2),
      brake: loop(this.white, 'bandpass', 2100, 9),
      skid: loop(this.white, 'bandpass', 1050, 3),
      aWind: loop(this.pink, 'lowpass', 420, 0.3, this.amb),
      sea: loop(this.pink, 'lowpass', 700, 0.2, this.amb, 0.8),
      sea2: loop(this.pink, 'bandpass', 1700, 0.3, this.amb, 1.1),
      rain: loop(this.white, 'highpass', 2600, 0.2, this.amb),
      rain2: loop(this.crack, 'bandpass', 2600, 0.5, this.amb, 1.7),
      leaf: loop(this.pink, 'highpass', 2400, 0.3, this.amb, 1.2),
      ink: loop(this.pink, 'lowpass', 160, 0.6),
    };
    this.music = new Music(this);
    this.volumes();
    if (this.w) this.world(this.w);
    if (this.want) this.music.play(...this.want);
  }
  volumes() {
    if (!this.ctx) return;
    const s = this.set,
      t = this.ctx.currentTime;
    const v = (x) => x * x;
    this.master.gain.setTargetAtTime(this.muted ? 0 : v(s.master) * 1.95, t, 0.05);
    this.sfx.gain.setTargetAtTime(v(s.sfx) * 1.2, t, 0.05);
    this.amb.gain.setTargetAtTime(v(s.sfx) * 0.9 * (this.quiet ?? 1), t, 0.05);
    this.mus.gain.setTargetAtTime(v(s.music) * 1.6, t, 0.05);
  }
  mute(m) {
    this.muted = m;
    this.volumes();
    if (this.ctx) {
      if (m) setTimeout(() => this.muted && this.ctx.suspend(), 250);
      else this.ctx.resume();
    }
  }
  /** 载入新世界：决定环境声 */
  world(w) {
    this.w = w;
    this.birds = w.biome.birds;
    this.biomeKey = w.def.biome;
  }
  play(mode, biome, seed) {
    this.want = [mode, biome, seed];
    this.music?.play(mode, biome, seed);
  }

  // ---------- 合成基元 ----------
  _env(g, t, a, d, v) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  tone(o) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + (o.t || 0),
      s = c.createOscillator(),
      g = c.createGain();
    s.type = o.type || 'sine';
    s.frequency.setValueAtTime(o.f, t);
    if (o.f2) s.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t + (o.ft || o.d));
    this._env(g, t, o.a || 0.004, o.d, o.g);
    let n = s;
    if (o.lp) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lp;
      n.connect(f);
      n = f;
    }
    n.connect(g).connect(o.out || this.sfx);
    if (o.rev) {
      const r = c.createGain();
      r.gain.value = o.rev;
      g.connect(r).connect(this.rev);
    }
    s.start(t);
    s.stop(t + (o.a || 0.004) + o.d + 0.05);
    return s;
  }
  noise(o) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + (o.t || 0),
      s = c.createBufferSource(),
      f = c.createBiquadFilter(),
      g = c.createGain();
    s.buffer = o.pink ? this.pink : this.white;
    s.loop = true;
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.f, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + o.d);
    f.Q.value = o.q ?? 0.8;
    this._env(g, t, o.a || 0.003, o.d, o.g);
    s.connect(f)
      .connect(g)
      .connect(o.out || this.sfx);
    if (o.rev) {
      const r = c.createGain();
      r.gain.value = o.rev;
      g.connect(r).connect(this.rev);
    }
    s.start(t, Math.random());
    s.stop(t + (o.a || 0.003) + o.d + 0.05);
  }
  metal(fs, d, g, t = 0, rev = 0.2, out) {
    fs.forEach((f, i) => this.tone({ f, d: d * (1 - i * 0.12), g: g / (1 + i * 0.7), t, rev, out }));
  }
  _gate(k, s) {
    const n = this.ctx?.currentTime ?? 0;
    if (!this.ctx || n - (this.last[k] ?? -9) < s) return true;
    this.last[k] = n;
    return false;
  }

  // ---------- 鹈鹕 ----------
  /** 低沉的"嘎——"：锯齿波过三个共振峰，叠加喉部颤动 */
  squawk(v = 1, p = 1) {
    const c = this.ctx;
    if (!c || this._gate('sq', 0.18)) return;
    const t = c.currentTime,
      d = 0.34 + Math.random() * 0.12;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(150 * p, t);
    o.frequency.linearRampToValueAtTime(205 * p, t + 0.06);
    o.frequency.exponentialRampToValueAtTime(96 * p, t + d);
    const am = c.createGain(),
      lfo = c.createOscillator(),
      lg = c.createGain();
    lfo.frequency.value = 31;
    lg.gain.value = 0.42;
    am.gain.value = 0.6;
    lfo.connect(lg).connect(am.gain);
    o.connect(am);
    const g = c.createGain();
    this._env(g, t, 0.02, d, 0.55 * v);
    [
      [560, 6, 1],
      [1180, 8, 0.7],
      [2500, 9, 0.35],
    ].forEach(([f, q, a]) => {
      const b = c.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.value = f * (0.95 + 0.1 * p);
      b.Q.value = q;
      const k = c.createGain();
      k.gain.value = a * 2.2;
      am.connect(b).connect(k).connect(g);
    });
    g.connect(this.sfx);
    const r = c.createGain();
    r.gain.value = 0.18;
    g.connect(r).connect(this.rev);
    o.start(t);
    lfo.start(t);
    o.stop(t + d + 0.1);
    lfo.stop(t + d + 0.1);
  }
  flap(v = 1) {
    this.noise({ pink: 1, f: 260, f2: 760, q: 0.7, a: 0.035, d: 0.13, g: 1.1 * v });
    this.tone({ f: 92, f2: 60, d: 0.1, g: 0.2 * v });
  }
  hop(v = 1) {
    this.tone({ f: 190, f2: 330, d: 0.1, g: 0.1 * v, type: 'triangle' });
    this.noise({ f: 1700, q: 0.6, d: 0.05, g: 0.16 * v });
  }
  land(v = 1, surf = 'asphalt') {
    this.tone({ f: 120, f2: 48, d: 0.16, g: 0.55 * v });
    const s = SURF[surf] || SURF.asphalt;
    this.noise({ f: s.f * 1.3, q: 0.5, d: 0.1 + s.cr * 0.12, g: 0.4 * v });
    this.metal([880, 1430, 2310], 0.09, 0.05 * v);
  }
  crash(v = 1) {
    if (this._gate('cr', 0.12)) return;
    this.tone({ f: 110, f2: 38, d: 0.28, g: 0.8 * v });
    this.noise({ f: 1400, f2: 500, q: 0.4, d: 0.45, g: 0.8 * v, rev: 0.3 });
    [0, 0.09, 0.21, 0.36].forEach((t, i) =>
      this.metal([412 + i * 60, 633, 987 + i * 90, 1530, 2210], 0.22 - i * 0.03, 0.17 * v * (1 - i * 0.2), t),
    );
  }
  splash(v = 1) {
    this.noise({ f: 900, f2: 380, q: 0.4, a: 0.01, d: 0.6, g: 0.9 * v, rev: 0.3 });
    this.noise({ type: 'highpass', f: 2600, q: 0.3, a: 0.05, d: 0.8, g: 0.28 * v });
    [0.12, 0.2, 0.31, 0.45].forEach((t) =>
      this.tone({ f: 380 + Math.random() * 500, f2: 900 + Math.random() * 600, d: 0.07, g: 0.07 * v, t }),
    );
  }
  bump(v = 1) {
    if (this._gate('bu', 0.09)) return;
    this.tone({ f: 150, f2: 70, d: 0.09, g: 0.4 * v });
    this.metal([720, 1210], 0.07, 0.07 * v);
  }
  scrape(v = 1) {
    if (this._gate('sc', 0.05)) return;
    this.noise({ f: 3200 + Math.random() * 1200, q: 3, d: 0.09, g: 0.25 * v });
  }
  pop(v = 1) {
    this.tone({ f: 420, f2: 1500, d: 0.09, g: 0.35 * v });
    this.noise({ f: 1800, q: 0.5, d: 0.16, g: 0.4 * v });
  }
  bell(v = 1, retro = false) {
    if (this._gate('be', 0.12)) return;
    const L = retro ? [0, 0.055, 0.11, 0.165, 0.3, 0.355, 0.41, 0.465] : [0, 0.17];
    L.forEach((t, i) =>
      this.metal(
        retro ? [2093, 3322, 5588] : [2637, 4186, 7040],
        retro ? 0.35 : 0.75,
        (retro ? 0.1 : 0.16) * v * (i % 2 ? 0.8 : 1),
        t,
        0.35,
      ),
    );
  }

  // ---------- 拾取与道具 ----------
  fish(n = 1) {
    const s = [0, 2, 4, 7, 9];
    const k = Math.min(n - 1, 14),
      f = 523.25 * Math.pow(2, (s[k % 5] + 12 * Math.floor(k / 5)) / 12);
    this.tone({ f, d: 0.16, g: 0.16, type: 'triangle', rev: 0.25 });
    this.tone({ f: f * 2, d: 0.1, g: 0.05, t: 0.03 });
    this.tone({ f: 260, f2: 620, d: 0.06, g: 0.1 });
  }
  glass() {
    this.metal([1760, 2790, 4430, 6100], 0.5, 0.13, 0, 0.5);
    this.noise({ type: 'highpass', f: 5200, d: 0.12, g: 0.12 });
  }
  got() {
    [0, 0.07, 0.14].forEach((t, i) => this.tone({ f: [659, 831, 1109][i], d: 0.16, g: 0.13, t, type: 'triangle', rev: 0.3 }));
  }
  item(k, v = 1) {
    if (k === 'sardine') {
      this.noise({ pink: 1, f: 400, f2: 2600, q: 0.6, a: 0.08, d: 0.7, g: 0.8 * v });
      this.tone({ f: 180, f2: 720, d: 0.4, g: 0.14 * v, type: 'sawtooth', lp: 1200 });
    } else if (k === 'puffer') {
      this.tone({ f: 130, f2: 390, ft: 0.25, d: 0.32, g: 0.3 * v, type: 'triangle' });
      this.noise({ f: 700, f2: 1800, d: 0.22, g: 0.25 * v });
    } else if (k === 'cannon') {
      this.tone({ f: 260, f2: 70, d: 0.2, g: 0.6 * v });
      this.noise({ f: 1500, f2: 500, q: 0.5, d: 0.35, g: 0.7 * v });
    } else if (k === 'jelly') {
      this.tone({ f: 520, f2: 240, d: 0.18, g: 0.25 * v });
      this.tone({ f: 340, f2: 160, d: 0.2, g: 0.2 * v, t: 0.1 });
    } else if (k === 'ink') {
      this.noise({ pink: 1, f: 900, f2: 180, q: 0.7, a: 0.02, d: 0.6, g: 0.9 * v });
      this.tone({ f: 190, f2: 60, d: 0.5, g: 0.3 * v });
    } else {
      this.noise({ pink: 1, f: 300, f2: 1500, q: 0.9, a: 0.35, d: 1.3, g: 1.1 * v, rev: 0.3 });
    }
  }
  hit(k) {
    if (k === 'ink') this.tone({ f: 300, f2: 70, d: 0.6, g: 0.4 });
    else if (k === 'gust') this.noise({ pink: 1, f: 600, f2: 1800, a: 0.2, d: 1.2, g: 0.9 });
    else this.splash(0.8);
  }

  // ---------- 赛事 ----------
  beep(go) {
    this.tone({ f: go ? 1046 : 523, d: go ? 0.6 : 0.2, g: 0.24, type: 'triangle', rev: 0.3 });
    this.tone({ f: go ? 1568 : 784, d: go ? 0.5 : 0.12, g: 0.08, rev: 0.3 });
    if (go) this.noise({ f: 1800, q: 0.4, d: 0.2, g: 0.3, rev: 0.4 });
  }
  lap(last) {
    const s = last ? [784, 988, 1175, 1568] : [784, 1175];
    s.forEach((f, i) => this.tone({ f, d: 0.3, g: 0.15, t: i * 0.09, type: 'triangle', rev: 0.4 }));
    if (last) {
      for (let i = 0; i < 9; i++) this.cowbell(0.5, i * 0.11);
      this.music?.push(1.07);
    }
  }
  finish(p) {
    const s = p <= 3 ? [523, 659, 784, 1046, 784, 1046, 1318] : [523, 494, 440, 392];
    s.forEach((f, i) => {
      this.tone({ f, d: 0.42, g: 0.17, t: i * 0.13, type: 'triangle', rev: 0.4 });
      this.tone({ f: f / 2, d: 0.4, g: 0.1, t: i * 0.13, type: 'sawtooth', lp: 900 });
    });
    if (p <= 3) {
      this.cheer(1);
      for (let i = 0; i < 16; i++) this.cowbell(0.6, i * 0.12 + Math.random() * 0.04);
    }
  }
  fanfare() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone({ f, d: 0.35, g: 0.16, t: i * 0.1, type: 'triangle', rev: 0.4 }));
  }
  shutter() {
    this.noise({ f: 3000, q: 0.6, d: 0.04, g: 0.5 });
    this.noise({ f: 2200, q: 0.6, d: 0.05, g: 0.4, t: 0.09 });
  }
  ui(k = 0) {
    if (!this.ctx) return;
    if (k === 1) {
      this.tone({ f: 587, d: 0.09, g: 0.09, type: 'triangle' });
      this.tone({ f: 880, d: 0.12, g: 0.08, t: 0.05, type: 'triangle' });
    } else if (k === 2) this.tone({ f: 440, f2: 330, d: 0.09, g: 0.08, type: 'triangle' });
    else this.tone({ f: 740, d: 0.035, g: 0.045, type: 'triangle' });
  }
  cowbell(v = 1, t = 0, out) {
    const p = 0.92 + Math.random() * 0.16;
    this.metal([562 * p, 845 * p, 1390 * p], 0.16, 0.1 * v, t, 0.25, out);
  }
  quack(v = 1, t = 0) {
    const c = this.ctx;
    if (!c) return;
    const n = 1 + Math.floor(Math.random() * 3),
      p = 0.8 + Math.random() * 0.6;
    for (let i = 0; i < n; i++) {
      const T = c.currentTime + t + i * 0.15,
        o = c.createOscillator(),
        b = c.createBiquadFilter(),
        g = c.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(330 * p, T);
      o.frequency.exponentialRampToValueAtTime(210 * p, T + 0.1);
      b.type = 'bandpass';
      b.frequency.value = 1250 * p;
      b.Q.value = 3;
      this._env(g, T, 0.01, 0.1, 0.3 * v);
      o.connect(b).connect(g).connect(this.amb);
      o.start(T);
      o.stop(T + 0.16);
    }
  }
  cheer(v = 1) {
    this.noise({ pink: 1, f: 900, f2: 1300, q: 0.8, a: 0.3, d: 2.4, g: 0.5 * v, rev: 0.4, out: this.amb });
    for (let i = 0; i < 12; i++) this.quack(0.5 * v, Math.random() * 1.8);
  }

  // ---------- 环境鸟鸣与虫鸣 ----------
  _bird() {
    const c = this.ctx,
      k = this.w.night ? 'cricket' : this.birds,
      v = 0.35 + Math.random() * 0.65,
      pan = c.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    pan.connect(this.amb);
    const T = (o) => this.tone({ out: pan, rev: 0.35, ...o, g: o.g * v });
    if (k === 'cricket') {
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) T({ f: 4350, d: 0.024, g: 0.035, t: i * 0.34 + j * 0.045 });
      return;
    }
    if (k === 'gull') {
      const n = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        T({ f: 1150, f2: 1720, ft: 0.07, d: 0.1, g: 0.05, t: i * 0.34, type: 'sawtooth', lp: 3200 });
        T({ f: 1650, f2: 980, d: 0.24, g: 0.05, t: i * 0.34 + 0.08, type: 'sawtooth', lp: 3000 });
      }
    } else if (k === 'hawk') T({ f: 2850, f2: 1900, d: 0.9, g: 0.04, type: 'sawtooth', lp: 4200 });
    else if (k === 'crow') {
      for (let i = 0; i < 3; i++) T({ f: 520, f2: 400, d: 0.2, g: 0.07, t: i * 0.36, type: 'sawtooth', lp: 1900 });
    }
    if ((k !== 'crow' && k !== 'hawk') || Math.random() < 0.6) {
      const b = 2300 + Math.random() * 2200,
        n = 3 + Math.floor(Math.random() * 6),
        m = Math.random();
      for (let i = 0; i < n; i++)
        T({
          f: b * (1 + 0.16 * Math.sin(i * (1 + m * 3))),
          f2: b * (m > 0.5 ? 1.22 : 0.82),
          d: 0.05 + m * 0.05,
          g: 0.028,
          t: 0.4 + i * (0.09 + m * 0.07),
        });
    }
  }

  // ---------- 每帧：连续声 ----------
  _set(L, g, f, r) {
    const t = this.ctx.currentTime;
    L.g.gain.setTargetAtTime(g, t, 0.05);
    if (f) L.f.frequency.setTargetAtTime(f, t, 0.06);
    if (r) L.s.playbackRate.setTargetAtTime(clamp(r, 0.05, 4), t, 0.06);
  }
  ride(dt, S, me) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const L = this.L,
      s = me.sim,
      w = this.w,
      v = s.v,
      demo = S.mode === 'demo' || S.orbit ? 0.35 : 1,
      on = !s.air && !(s.crash > 0) ? 1 : 0;
    this.t += dt;
    const dr = 1 - 0.45 * sat(s.draft || 0),
      a = sat(v / 17);
    this._set(L.wind, (a * a * 0.95 * dr + (s.air ? 0.1 : 0)) * demo, 320 + v * 48);
    this._set(L.gust, (Math.pow(a, 3) * 0.4 * dr + (s.boost > 0 ? 0.3 : 0) + (s.blown > 0 ? 0.7 : 0)) * demo, 1200 + v * 60);
    const q = SURF[s.surf] || SURF.asphalt;
    this._set(L.tire, on * sat(v / 12) * q.g * 0.42 * demo, q.f * (0.6 + v * 0.045));
    this._set(L.crack, on * q.cr * sat(v / 9) * 0.8 * demo, 0, 0.5 + v * 0.11);
    const ped = s.cadence > 1.5 ? 1 : 0;
    const powered = s.bike.motor,
      ev = s.bikeKey === 'electric';
    const throttle = (s.thr || 0) * on,
      load = s.sprinting ? 1 : throttle * 0.66;
    const rev = powered ? sat(v / s.bike.high) : 0;
    const jet = s.bikeKey === 'nitro' && s.sprinting ? 1 : (s.pressure || 0) * 0.42;
    this._set(
      L.exhaust,
      powered && !ev ? (0.036 + 0.085 * load) * demo * on : 0,
      430 + 900 * load,
      0.68 + 2.35 * rev + 0.38 * load,
    );
    this._set(L.hub, ev ? (0.016 + 0.036 * load) * sat(v / 4) * demo * on : 0, 820 + rev * 950, 0.43 + 2.1 * rev);
    this._set(L.boost, jet * 0.49 * demo * on, 1450 + 1850 * jet);
    this._set(L.free, (!powered && !ped && v > 1.2 && !(s.crash > 0) ? 0.17 * sat(v / 6) : 0) * demo, 0, v * 0.115);
    this._set(L.chain, ped * on * 0.05 * demo, 0, s.cadence * 0.09);
    this._set(L.brake, on * sat((s.braking - 0.25) * 1.4) * sat(v / 7) * 0.12 * demo, 1900 + v * 40);
    this._set(L.skid, on * sat((s.slip - 0.08) * 3) * 0.5 * demo * (q.cr > 0.5 ? 0.3 : 1), 820 + s.slip * 700);
    // 振翅与环境
    const wv = w.windV || 1;
    this._set(L.aWind, 0.1 * wv, 300 + 160 * Math.sin(this.t * 0.31) + 90 * Math.sin(this.t * 0.83));
    const bx = this.biomeKey,
      sea = !w.hasWater ? 0 : bx === 'coast' || bx === 'lagoon' ? 1 : 0.28;
    if (sea && (this.seaT = (this.seaT || 0) - dt) < 0) {
      this.seaT = 0.5;
      const p = me.rider.pos;
      let d = 400;
      for (let i = 0; i < 12; i++)
        for (const R of [25, 60, 120, 220])
          if (w.terrain.heightAt(p.x + Math.cos(i * 0.524) * R, p.z + Math.sin(i * 0.524) * R) < -0.2) d = Math.min(d, R);
      this.seaV = damp(this.seaV || 0, sea * sat(1 - (d - 20) / 260), 1.2, 0.5);
    }
    const sv = sea && !s.gi.tunnel ? this.seaV || 0 : 0,
      wave = 0.55 + 0.45 * Math.sin(this.t * 0.62) * Math.sin(this.t * 0.23 + 1);
    this._set(L.sea, sv * wave * 0.55, 420 + 420 * wave);
    this._set(L.sea2, sv * Math.pow(sat(Math.sin(this.t * 0.62 - 0.7)), 2) * 0.22);
    const rn = w.wet && !s.gi.tunnel ? 1 : 0;
    this._set(L.rain, rn * 0.075);
    this._set(L.rain2, rn * 0.3);
    this._set(L.leaf, bx === 'desert' ? 0 : 0.035 * wv * (0.6 + 0.4 * Math.sin(this.t * 0.5)));
    this._set(L.ink, s.ink > 0 ? 0.6 : 0);
    if ((this.birdT -= dt) < 0) {
      this.birdT = w.night ? 1.4 + Math.random() * 2 : rn ? 9 : 2.2 + Math.random() * 5;
      if (!(rn && !w.night)) this._bird();
    }
    // 观众：鸭子与牛铃
    if ((this.crowdT -= dt) < 0) {
      this.crowdT = 0.18 + Math.random() * 0.3;
      const C = w.props.crowd;
      let near = 0;
      const p = me.rider.pos;
      for (let i = 0; i < C.length; i += 2) {
        const dx = C[i].x - p.x,
          dz = C[i].z - p.z,
          d2 = dx * dx + dz * dz;
        if (d2 < 1600) near += 1 - Math.sqrt(d2) / 40;
      }
      const k = sat(near / 9) * (S.mode === 'free' || S.mode === 'demo' ? 0.45 : 1);
      if (k > 0.05) {
        if (Math.random() < k) this.quack(0.5 * k * (0.4 + Math.random()), Math.random() * 0.2);
        if (Math.random() < k * 0.8)
          for (let i = 0; i < 2; i++) this.cowbell(0.35 * k, i * 0.12 + Math.random() * 0.03, this.amb);
      }
    }
  }
  /** 暂停 / 离开骑行时收掉连续声 */
  hush() {
    if (!this.ctx) return;
    for (const k of ['wind', 'gust', 'exhaust', 'hub', 'boost', 'tire', 'crack', 'free', 'chain', 'brake', 'skid', 'ink'])
      this._set(this.L[k], 0);
  }
}
