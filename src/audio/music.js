// 配乐：按地貌与种子即兴生成。和弦进行 + 动机变奏的旋律 + 分解和弦 + 贝斯 + 打击。
import { RNG, clamp } from '../core/math.js';

// 每种地貌的调式、音色与速度。chords 为 [根音级数偏移, 和弦音程...]
const MAJ = [0, 4, 7, 11],
  MIN = [0, 3, 7, 10],
  DOM = [0, 4, 7, 10],
  SUS = [0, 5, 7, 12];
const ST = {
  coast: {
    key: 50,
    bpm: 98,
    scale: [0, 2, 4, 7, 9],
    prog: [
      [
        [0, MAJ],
        [9, MIN],
        [2, MIN],
        [7, DOM],
      ],
      [
        [5, MAJ],
        [7, DOM],
        [4, MIN],
        [9, MIN],
      ],
    ],
    lead: 'marimba',
    arp: 'pluck',
    swing: 0.1,
  },
  alpine: {
    key: 55,
    bpm: 92,
    scale: [0, 2, 4, 7, 9],
    prog: [
      [
        [0, MAJ],
        [5, MAJ],
        [9, MIN],
        [7, SUS],
      ],
      [
        [5, MAJ],
        [0, MAJ],
        [2, MIN],
        [7, DOM],
      ],
    ],
    lead: 'flute',
    arp: 'pluck',
    swing: 0,
  },
  autumn: {
    key: 57,
    bpm: 88,
    scale: [0, 3, 5, 7, 10],
    prog: [
      [
        [0, MIN],
        [8, MAJ],
        [3, MAJ],
        [10, DOM],
      ],
      [
        [5, MIN],
        [8, MAJ],
        [0, MIN],
        [7, MIN],
      ],
    ],
    lead: 'ep',
    arp: 'ep',
    swing: 0.14,
  },
  desert: {
    key: 52,
    bpm: 94,
    scale: [0, 3, 5, 7, 10],
    prog: [
      [
        [0, MIN],
        [0, MIN],
        [10, MAJ],
        [5, MIN],
      ],
      [
        [8, MAJ],
        [10, MAJ],
        [0, MIN],
        [0, MIN],
      ],
    ],
    lead: 'pluck',
    arp: 'pluck',
    swing: 0.08,
  },
  spring: {
    key: 50,
    bpm: 84,
    scale: [0, 2, 4, 7, 9],
    prog: [
      [
        [0, SUS],
        [9, MIN],
        [5, MAJ],
        [7, SUS],
      ],
      [
        [2, MIN],
        [9, MIN],
        [7, SUS],
        [0, SUS],
      ],
    ],
    lead: 'flute',
    arp: 'zheng',
    swing: 0,
  },
};
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class Music {
  constructor(a) {
    this.a = a;
    this.c = a.ctx;
    this.bus = this.c.createGain();
    this.bus.gain.value = 0;
    this.bus.connect(a.mus);
    const r = this.c.createGain();
    r.gain.value = 0.3;
    this.bus.connect(r).connect(a.rev);
    this.ks = { pluck: this._ks(220, 0.994, 0.55, 1.6), zheng: this._ks(220, 0.9975, 0.85, 2.6) };
    this.timer = null;
    this.rate = 1;
  }
  /** Karplus–Strong 拨弦采样 */
  _ks(f, fb, bright, dur) {
    const sr = this.c.sampleRate,
      n = Math.floor(sr * dur),
      b = this.c.createBuffer(1, n, sr),
      d = b.getChannelData(0),
      N = Math.round(sr / f),
      buf = new Float32Array(N);
    let lp = 0;
    for (let i = 0; i < N; i++) {
      const w = Math.random() * 2 - 1;
      lp += (w - lp) * bright;
      buf[i] = lp;
    }
    let p = 0,
      m = 0;
    for (let i = 0; i < n; i++) {
      const q = (p + 1) % N,
        y = buf[p];
      buf[p] = fb * 0.5 * (buf[p] + buf[q]);
      p = q;
      d[i] = y;
      m = Math.max(m, Math.abs(y));
    }
    for (let i = 0; i < n; i++) d[i] = (d[i] / m) * Math.min(1, (n - i) / 2000);
    b.f = sr / N;
    return b;
  }

  play(mode, biome = 'coast', seed = 1) {
    const k = `${mode}:${biome}:${seed}`;
    if (this.k === k) return;
    this.k = k;
    const t = this.c.currentTime;
    clearInterval(this.timer);
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(0, t, 0.25);
    if (!mode) return;
    this.s = ST[biome] || ST.coast;
    this.mode = mode;
    const r = (this.r = new RNG(seed * 7 + 13));
    this.bpm = mode === 'race' ? 134 + r.int(0, 8) : this.s.bpm;
    this.rate = 1;
    this.key = this.s.key + r.int(-2, 2);
    this.step = 0;
    this._compose(r);
    this.next = t + 0.7;
    this.bus.gain.setTargetAtTime(mode === 'race' ? 0.95 : 0.85, t + 0.6, 0.6);
    this.timer = setInterval(() => this._tick(), 60);
  }
  push(k) {
    this.rate = k;
  }
  _compose(r) {
    // 两段旋律 A / B，各 4 小节；每小节 8 个八分音符，-1 为休止
    const n = this.s.scale.length;
    const motif = () => {
      const L = [];
      let p = r.int(2, 5);
      for (let i = 0; i < 8; i++) {
        if (r.chance(i % 2 ? 0.52 : 0.18)) L.push(-1);
        else {
          p = clamp(p + r.pick([-2, -1, -1, 0, 1, 1, 2]), 0, n * 2 - 1);
          L.push(p);
        }
      }
      return L;
    };
    const vary = (m) =>
      m.map((x, i) =>
        x < 0
          ? r.chance(0.12)
            ? r.int(2, 6)
            : -1
          : r.chance(0.25)
            ? clamp(x + r.pick([-1, 1]), 0, n * 2 - 1)
            : i === 7 && r.chance(0.4)
              ? -1
              : x,
      );
    const sect = () => {
      const a = motif(),
        b = motif();
      return [a, b, vary(a), vary(b)];
    };
    this.mel = [sect(), sect()];
    this.arpP = r.shuffle([0, 1, 2, 3]).concat([2, 1, 3, 1]);
  }

  _tick() {
    if (this.c.state !== 'running') {
      this.next = Math.max(this.next, this.c.currentTime + 0.1);
      return;
    }
    while (this.next < this.c.currentTime + 0.22) {
      this._step(this.step, this.next);
      const e = 30 / (this.bpm * this.rate),
        sw = this.s.swing * (this.mode === 'race' ? 0.3 : 1);
      this.next += this.step % 2 ? e * (1 - sw) : e * (1 + sw);
      this.step++;
    }
  }
  _step(n, t) {
    const S = this.s,
      R = this.mode === 'race',
      b8 = n % 8,
      bar = Math.floor(n / 8),
      form = Math.floor(bar / 4) % 8,
      sec = [0, 0, 1, 0, 0, 1, 1, 0][form],
      full = form > 0,
      brk = form === 5;
    const [root, iv] = S.prog[sec][bar % 4],
      base = this.key + root > this.key + 7 ? this.key + root - 12 : this.key + root;
    const e = 30 / this.bpm;
    // 贝斯
    if (R ? b8 % 1 === 0 && !brk : b8 === 0 || b8 === 3 || (b8 === 4 && !brk))
      this._bass(
        base - 12 + (R && b8 % 4 === 3 ? 7 : b8 === 3 && !R ? 7 : 0),
        t,
        R ? e * 0.8 : e * 2.2,
        R ? (b8 % 2 ? 0.2 : 0.3) : 0.3,
      );
    // 分解和弦 / 扫弦
    if (S.arp === 'pluck' && !R) {
      if (b8 === 0 || b8 === 3 || b8 === 6) iv.forEach((x, i) => this._voice('pluck', base + 12 + x, t + i * 0.012, 0.1, 0.9));
      else if (b8 % 2 && full) this._voice('pluck', base + 12 + iv[b8 % 4], t, 0.07, 0.6);
    } else {
      const x = iv[this.arpP[b8]];
      if (!brk || b8 % 2 === 0)
        this._voice(R ? 'pluck' : S.arp, base + 12 + x + (b8 > 5 ? 12 : 0), t, R ? 0.1 : 0.11, R ? 0.5 : 1.4);
    }
    if (b8 === 0 && (!R || brk)) iv.slice(0, 3).forEach((x) => this._pad(base + 12 + x, t, e * 8.2, R ? 0.03 : 0.022));
    // 旋律
    if (form !== 0 && !(form === 4)) {
      const m = this.mel[sec][bar % 4][b8];
      if (m >= 0) {
        const k = S.scale.length,
          note = this.key + 24 + S.scale[m % k] + 12 * Math.floor(m / k) - (R ? 0 : 0);
        this._voice(R && S.lead === 'flute' ? 'marimba' : S.lead, note, t, R ? 0.15 : 0.13, 1.1);
      }
    }
    // 打击
    if (R) {
      if (b8 % 4 === 0 || (b8 === 7 && bar % 2)) this._kick(t, 0.42);
      if (b8 % 4 === 2 && !brk) this._snare(t, 0.22);
      this._hat(t, b8 % 2 ? 0.05 : 0.09);
      this._hat(t + e / 2, 0.035);
      if (bar % 16 === 15 && b8 > 3) this._snare(t + e / 2, 0.14);
    } else if (full) {
      if (b8 === 0 || b8 === 5) this._kick(t, 0.2);
      if (b8 === 4) this._rim(t, 0.09);
      this._hat(t, b8 % 2 ? 0.035 : 0.018);
    }
  }
  _out(g, t, a, d, v, dest = this.bus) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    g.connect(dest);
  }
  _osc(type, f, t, d, g, lp) {
    const o = this.c.createOscillator();
    o.type = type;
    o.frequency.value = f;
    let n = o;
    if (lp) {
      const b = this.c.createBiquadFilter();
      b.type = 'lowpass';
      b.frequency.value = lp;
      o.connect(b);
      n = b;
    }
    n.connect(g);
    o.start(t);
    o.stop(t + d + 0.08);
    return o;
  }
  _bass(m, t, d, v) {
    const g = this.c.createGain();
    this._out(g, t, 0.01, d, v);
    this._osc('triangle', hz(m), t, d, g, 900);
    const h = this.c.createGain();
    this._out(h, t, 0.008, d * 0.5, v * 0.25);
    this._osc('sawtooth', hz(m), t, d, h, 420);
  }
  _pad(m, t, d, v) {
    const g = this.c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + d * 0.35);
    g.gain.linearRampToValueAtTime(0.0001, t + d);
    g.connect(this.bus);
    this._osc('sawtooth', hz(m) * 1.003, t, d, g, 900);
    this._osc('sawtooth', hz(m) * 0.997, t, d, g, 900);
  }
  _voice(k, m, t, v, d) {
    const f = hz(m),
      c = this.c;
    if (k === 'pluck' || k === 'zheng') {
      const b = this.ks[k],
        s = c.createBufferSource(),
        g = c.createGain();
      s.buffer = b;
      s.playbackRate.setValueAtTime(f / b.f, t);
      if (k === 'zheng' && this.r.chance(0.18)) {
        s.playbackRate.setValueAtTime((f / b.f) * 0.944, t);
        s.playbackRate.linearRampToValueAtTime(f / b.f, t + 0.09);
      }
      g.gain.setValueAtTime(v * 1.7, t);
      g.gain.setTargetAtTime(0, t + d * 0.6, 0.12);
      s.connect(g).connect(this.bus);
      s.start(t);
      s.stop(t + d + 0.7);
      return;
    }
    const g = c.createGain();
    if (k === 'marimba') {
      this._out(g, t, 0.003, 0.42, v);
      this._osc('sine', f, t, 0.42, g);
      const h = c.createGain();
      this._out(h, t, 0.002, 0.1, v * 0.4);
      this._osc('sine', f * 3.93, t, 0.1, h);
    } else if (k === 'ep') {
      this._out(g, t, 0.006, d, v);
      this._osc('sine', f, t, d, g);
      const h = c.createGain();
      this._out(h, t, 0.004, 0.35, v * 0.3);
      this._osc('sine', f * 2, t, 0.35, h);
      const q = c.createGain();
      this._out(q, t, 0.002, 0.06, v * 0.15);
      this._osc('sine', f * 14, t, 0.06, q);
    } else {
      // 笛
      const L = Math.max(0.28, d * 0.55);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v * 0.8, t + 0.06);
      g.gain.setValueAtTime(v * 0.7, t + L * 0.6);
      g.gain.linearRampToValueAtTime(0.0001, t + L);
      g.connect(this.bus);
      const o = this._osc('triangle', f, t, L, g, 2600),
        l = c.createOscillator(),
        lg = c.createGain();
      l.frequency.value = 5.2;
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(f * 0.007, t + L * 0.6);
      l.connect(lg).connect(o.frequency);
      l.start(t);
      l.stop(t + L + 0.05);
      const s = c.createBufferSource(),
        b = c.createBiquadFilter(),
        n = c.createGain();
      s.buffer = this.a.white;
      b.type = 'bandpass';
      b.frequency.value = f * 2;
      b.Q.value = 3;
      this._out(n, t, 0.03, L * 0.8, v * 0.1);
      s.connect(b).connect(n);
      s.start(t, this.r.next());
      s.stop(t + L);
    }
  }
  _kick(t, v) {
    const g = this.c.createGain();
    this._out(g, t, 0.002, 0.18, v);
    const o = this._osc('sine', 130, t, 0.18, g);
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
  }
  _nz(t, d, v, type, f) {
    const s = this.c.createBufferSource(),
      b = this.c.createBiquadFilter(),
      g = this.c.createGain();
    s.buffer = this.a.white;
    b.type = type;
    b.frequency.value = f;
    this._out(g, t, 0.001, d, v);
    s.connect(b).connect(g);
    s.start(t, this.r.next() * 1.5);
    s.stop(t + d + 0.03);
  }
  _snare(t, v) {
    this._nz(t, 0.13, v, 'highpass', 1700);
    const g = this.c.createGain();
    this._out(g, t, 0.002, 0.08, v * 0.7);
    this._osc('triangle', 195, t, 0.08, g);
  }
  _hat(t, v) {
    this._nz(t, 0.035, v, 'highpass', 7600);
  }
  _rim(t, v) {
    const g = this.c.createGain();
    this._out(g, t, 0.001, 0.035, v);
    this._osc('square', 1650, t, 0.035, g, 2600);
  }
}
