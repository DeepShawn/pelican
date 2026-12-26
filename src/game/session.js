// 一局骑行：休闲 / 竞速 / 计时 / 联机共用的流程与规则。
import * as THREE from 'three';
import { clamp, lerp, damp, sat, smooth, wrapAngle, RNG, TAU } from '../core/math.js';
import { G } from '../gfx/shared.js';
import { Sim, interact } from './physics.js';
import { isMotor } from './motors.js';
import { Brain, LEVELS, NAMES } from './ai.js';
import { Rider } from '../entities/rider.js';
import { Rig, VIEWS } from './camera.js';
import { Pickups } from './pickups.js';
import { ITEMS, roll } from './items.js';
import { RemoteSim, pack } from './remote.js';
import { Particles, Ambient, Trails, PT } from '../fx/particles.js';
import { SPECIES } from '../entities/pelican.js';
import { medalTimes } from '../world/tracks.js';

const DT = 1 / 120,
  V = () => new THREE.Vector3();
const DUST = {
  gravel: [0.46, 0.42, 0.36],
  sand: [0.6, 0.46, 0.32],
  grass: [0.24, 0.24, 0.12],
  rock: [0.45, 0.42, 0.38],
  shoulder: [0.44, 0.39, 0.32],
};

export class Session {
  /** o：{ mode:'free'|'race'|'trial'|'downhill'|'online'|'demo', laps, ai, level, items, me:{cfg}, net, ghost, auto } */
  constructor(app, world, o) {
    this.app = app;
    this.w = world;
    this.o = o;
    this.mode = o.mode;
    this.timed = o.mode === 'trial' || o.mode === 'downhill';
    this.splits = [];
    this.t = 0;
    this.race = 0;
    this.phase = 'ride';
    this.pendingJumps = 0;
    this.acc = 0;
    this.R = [];
    this.cam = new THREE.PerspectiveCamera(60, 1, 0.15, 14000);
    this.rig = new Rig(this.cam);
    this.rig.view = o.view || 0;
    this.laps = world.track.closed ? o.laps || 1 : 1;
    const T = world.track;
    this.total = T.closed ? T.len * this.laps : T.finishS - T.startS;
    this.paused = false;
    this.auto = !!o.auto;
    this.msgs = [];
    this.score = { fish: 0, cards: 0, combo: 0, comboT: 0, best: 0 };
    this.timers = {};
    this.speedK = 1;
    this.ord = [];
    this.fx = new Particles(app);
    this.trails = new Trails();
    world.group.add(this.fx.mesh, this.trails.mesh);
    this._ambient();
    const items = o.items && (this.mode === 'race' || this.mode === 'online');
    this.items = items;
    this.pk = new Pickups(app, world, { items });
    this.net = o.net || null;
    this.v3 = V();
    this.focus = V();
    this.camPos = V();
    this._grid();
    this.app.audio?.world(world);
    if (this.timed) this._loadGhost();
    if (this.mode === 'race' || this.timed || this.mode === 'online') {
      this.phase = 'intro';
      this.introT = this.mode === 'online' ? 1.2 : 4.2;
      this.count = 3.6;
    }
    if (this.mode === 'free') this._cards();
    this.update(0.016, true);
  }
  get me() {
    return this._me;
  }
  _ambient() {
    const w = this.w;
    this.amb?.dispose();
    const k = w.weather === 'rain' ? 'rain' : { spring: 'petal', autumn: 'leaf', desert: 'dustm' }[w.def.biome] || 'pollen';
    this.amb = k ? new Ambient(this.app, k) : null;
    if (this.amb) w.group.add(this.amb.mesh);
    this.app.post.u.uWetLens.value = w.weather === 'rain' ? 0.6 : 0;
  }
  _add(sim, cfg, o = {}) {
    const rider = new Rider(this.app, sim, cfg).attach(this.w);
    const e = {
      sim,
      rider,
      name: cfg.name,
      cfg,
      id: o.id ?? this.R.length,
      me: !!o.me,
      remote: !!sim.remote,
      brain: o.brain || null,
      lap: 0,
      best: Infinity,
      lapT0: 0,
      fin: 0,
      pos: 1,
      ...o,
    };
    sim.name = cfg.name;
    this.R.push(e);
    if (o.me) this._me = e;
    return e;
  }
  /** 发车排位：起点线后两列交错 */
  _slot(i) {
    const T = this.w.track,
      base = T.closed ? 0 : T.startS;
    if (this.mode === 'downhill') return { s: base, prog: 0, lat: 0 };
    return { s: T.wrapS(base - 5 - i * 2.3), prog: -5 - i * 2.3, lat: (i % 2 ? 1 : -1) * Math.min(1.25, T.hw - 1) };
  }
  _place(sim, i) {
    const q = this._slot(i);
    sim.place(q.s, q.lat, 0);
    sim.prog = q.prog;
    if (!this.w.track.closed) sim.prog = sim.s - this.w.track.startS;
  }
  _grid() {
    const o = this.o,
      W = this.w,
      r = new RNG(W.def.seed * 31 + 7);
    const mine = o.me.cfg;
    const mk = (c, id) => new Sim(W, { bike: c.bike, id });
    if (this.mode === 'online') {
      const L = this.net.roster();
      L.forEach((p, i) => {
        if (p.id === this.net.me) {
          const s = mk(p.cfg, p.id);
          this._place(s, i);
          this._add(s, { ...p.cfg, name: p.name }, { me: true, id: p.id, slot: i });
        } else if (p.ai && this.net.host) {
          const s = mk(p.cfg, p.id);
          this._place(s, i);
          this._add(
            s,
            { ...p.cfg, name: p.name },
            { id: p.id, slot: i, brain: new Brain(s, { level: LEVELS[p.level ?? 1], seed: i * 7 + 3 }) },
          );
        } else {
          const s = new RemoteSim(W, p.id, p.cfg.bike);
          const q = this._slot(i),
            pp = W.track.pos(q.s, q.lat, {});
          Object.assign(s, {
            x: pp.px,
            y: pp.py,
            z: pp.pz,
            ox: pp.px,
            oy: pp.py,
            oz: pp.pz,
            yaw: Math.atan2(-pp.tx, -pp.tz),
            prog: q.prog,
            hidden: false,
          });
          s.oyaw = s.yaw;
          this._add(s, { ...p.cfg, name: p.name }, { id: p.id, slot: i, ai: p.ai });
        }
      });
      this.ord = [...this.R];
      this.ord.forEach((e, i) => {
        e.pos = i + 1;
      });
      this._net();
      return;
    }
    const n = this.mode === 'race' ? (o.ai ?? 5) : this.mode === 'demo' ? 2 : 0;
    const names = r.shuffle(NAMES.slice());
    const slot = this.mode === 'race' ? Math.min(n, Math.max(0, Math.round(n * 0.6))) : 0;
    let k = 0;
    for (let i = 0; i <= n; i++) {
      if (i === slot) {
        const s = mk(mine, 0);
        if (this.mode === 'free') {
          s.free = true;
          s.place(W.track.wrapS((W.track.closed ? 0 : W.track.startS) + 4), 0.8, 0);
          s.prog = 0;
        } else this._place(s, i);
        this._add(s, { ...mine }, { me: true, id: 0, slot: i });
        if (this.mode === 'demo') this._me.brain = new Brain(s, { level: LEVELS[1], seed: 4, relax: 1 });
        continue;
      }
      let sp = r.int(0, SPECIES.length - 1);
      if (n <= 5) {
        sp = k;
        if (sp >= mine.species) sp++;
        sp %= SPECIES.length;
      }
      const cfg = {
        species: sp,
        bike: isMotor(mine.bike) ? mine.bike : r.pick(['road', 'road', 'gravel', 'retro']),
        paint: r.int(0, 7),
        hat: r.int(1, 3),
        hatColor: r.int(0, 7),
        scarf: r.chance(0.4) ? r.int(1, 8) : 0,
        name: names[k],
      };
      const s = mk(cfg, k + 1);
      if (this.mode === 'demo') {
        s.place(W.track.wrapS(4 + (k + 1) * 3.2), k ? 1 : -1, 0);
        s.prog = 0;
      } else this._place(s, i);
      this._add(s, cfg, {
        id: k + 1,
        slot: i,
        brain: new Brain(s, {
          level: this.mode === 'demo' ? LEVELS[1] : LEVELS[o.level ?? 1],
          seed: 11 + k * 17,
          relax: this.mode === 'demo' ? 1 : 0,
        }),
      });
      k++;
    }
    this.ord = [...this.R].sort((a, b) => b.sim.prog - a.sim.prog);
    this.ord.forEach((e, i) => {
      e.pos = i + 1;
    });
    if (this.mode === 'free') this._me.auto = new Brain(this._me.sim, { level: LEVELS[1], seed: 9, relax: 1, assist: true });
  }

  /** 车库换装：重建自己的骑手模型 */
  /** 开场环绕从哪一侧起步：挑视线上没有电线杆和树干的那一侧 */
  _introSide() {
    const r = this._me.rider,
      P = r.pos;
    let best = 1,
      bn = 1e9;
    for (const sd of [1, -1]) {
      let n = 0;
      for (let u = 0; u < 0.65; u += 0.08) {
        const a = r.yaw + sd * (2.6 - u * 1.9) + Math.PI,
          D = lerp(17, 5, smooth(0, 1, u)),
          cx = P.x + Math.sin(a) * D,
          cz = P.z + Math.cos(a) * D;
        for (let f = 0; f < 0.8; f += 0.08) {
          const x = lerp(cx, P.x, f),
            z = lerp(cz, P.z, f);
          if (this.w.hit(x, z, 1.1, P.y + 1.5)) n += 1 - f;
          else if (f < 0.45 && this.w.veg.hit(x, z, 4.6)) n += 0.7; // 树冠
        }
      }
      if (n < bn) {
        bn = n;
        best = sd;
      }
    }
    this.ikeep = bn > 1.5 ? 1 : 0;
    return best; // 两侧都有遮挡：机位收进路面上空
  }
  restyle(cfg) {
    const e = this._me,
      r = e.rider;
    e.cfg = { ...e.cfg, ...cfg };
    if (e.sim.bikeKey !== e.cfg.bike) e.sim.setBike(e.cfg.bike);
    e.name = e.cfg.name;
    const n = new Rider(this.app, e.sim, e.cfg).attach(this.w);
    n.update(0.016, 1, this.cam);
    r.dispose();
    e.rider = n;
  }
  /** 车库里只留自己 */
  solo(on) {
    for (const e of this.R) if (!e.me) e.sim.hidden = on;
  }
  /** 暂停时只更新镜头与画面 */
  frozen(dt) {
    const me = this._me;
    this._camera(dt, null);
    this.w.update(0, this.cam, me.rider.pos);
    this._post(dt);
  }

  // ---------- 主循环 ----------
  update(dt, first) {
    const app = this.app,
      inp = app.input;
    if (this.paused && !first) return;
    dt = Math.min(dt, 0.1);
    this.t += dt;
    const me = this._me,
      s = me.sim;
    const cmd = this.mode === 'demo' ? null : inp.read();
    this.cmd = cmd;
    if (this.phase === 'intro') {
      this.introT -= dt;
      if (this.introT <= 0 || (cmd && this.introT < 3.6 && (cmd.jump || cmd.use || inp.pressed('Enter')))) {
        this.phase = 'grid';
        this.rig.reset();
        this.app.ui?.hud?.show();
      }
    } else if (this.phase === 'grid') {
      const c0 = Math.ceil(this.count);
      this.count -= dt;
      const c1 = Math.ceil(this.count);
      if (c1 !== c0 && c1 > 0 && c1 <= 3) {
        this.say('count', c1);
        app.audio?.beep(0);
        if (c1 === 3) this.app.ui?.hud?.show();
      }
      if (this.count <= 0) {
        this.phase = 'race';
        // 只用倒计时结束后剩余的帧时间推进物理，避免低帧率多加速一帧。
        this.race = -this.count;
        this.acc = this.race - dt;
        this.say('go');
        app.audio?.beep(1);
        if (this.launch) {
          s.boost = 0.9;
          this.say('note', '完美起步！');
        }
      }
      this.launch = cmd && cmd.throttle > 0.5 && this.count < 0.55 && (this.launch || (c1 === 1 && !this.preThr));
      this.preThr = cmd && cmd.throttle > 0.5 && this.count > 0.55;
    } else if (this.phase === 'race' || this.phase === 'done') this.race += dt;
    if (this.phase === 'wait') {
      for (const e of this.R) e.rider.update(dt, 1, this.cam);
      this._camera(dt, null);
      this.w.update(dt, this.cam, me.rider.pos);
      this._post(dt);
      this._netTick(dt);
      return;
    }
    const moving = this.phase === 'ride' || this.phase === 'race' || this.phase === 'done';
    this.acc += dt;
    let n = 0;
    // 高刷新率下某些画面帧没有物理步，低刷新率下一帧也可能有多次按下。
    if (moving && cmd?.jump) this.pendingJumps = Math.min(4, this.pendingJumps + (cmd.jumpPresses || 1));
    for (const e of this.R) e.prevProg = e.sim.prog;
    while (this.acc >= DT && n < 14) {
      this.acc -= DT;
      n++;
      this._step(DT, moving, cmd && { ...cmd, jump: this.pendingJumps > 0 });
      if (this.pendingJumps) this.pendingJumps--;
    }
    if (n >= 14) this.acc = 0;
    if (cmd && cmd.use && moving) this.useItem(me);
    this.pk.update(dt);
    if (moving) this._rules(dt, n * DT);
    this._events(dt);
    // 表现层
    const a = this.acc / DT;
    for (const e of this.R) e.rider.update(dt, a, this.cam);
    if (this.ghost) this._ghostStep(dt);
    this._fx(dt);
    this.fx.update(dt);
    this.trails.update();
    this._camera(dt, cmd);
    this._look();
    this.w.update(dt, this.cam, me.rider.pos);
    this._post(dt);
    this._netTick(dt);
    app.audio?.ride(dt, this, me);
  }
  _step(dt, moving, cmd) {
    const list = this._sims || (this._sims = []);
    list.length = 0;
    const me = this._me;
    for (const e of this.R) list.push(e.sim);
    const free = this.mode === 'free';
    for (const e of this.R) {
      const s = e.sim;
      if (e.remote) {
        s.step(dt, this.t + (this.netT0 || 0));
        continue;
      }
      if (!moving) {
        if (e.me && cmd) s.steerVis = damp(s.steerVis, -cmd.steer * 0.3, 8, dt);
        s.ox = s.x;
        s.oy = s.y;
        s.oz = s.z;
        s.oyaw = s.yaw;
        continue;
      }
      let inp;
      if (e.brain)
        inp = e.brain.think(
          dt,
          list,
          this.mode === 'race' ? s.prog - me.sim.prog : 0,
          this.items && !s.item ? this.pk.boxes : null,
        );
      else if (this.auto || (e.fin && this.phase === 'done')) {
        const b = e.auto || (e.auto = new Brain(s, { level: LEVELS[1], seed: 9, relax: 1, assist: true }));
        inp = b.think(dt, list, 0);
        if (cmd && !e.fin && (Math.abs(cmd.steer) > 0.3 || cmd.brake > 0.3)) inp = cmd;
        else if (cmd && !e.fin) inp = { ...inp, jump: cmd.jump, hold: cmd.hold };
        s.skill = 1;
      } else {
        inp = cmd;
        s.skill = 1;
      }
      s.step(dt, inp);
      if (s.crash <= 0) this.pk.collect(s, { fish: (i) => this._fish(e, i), box: (i) => this._box(e, i) });
    }
    interact(list, dt);
    if (this.items) {
      const loc = this.R.filter((e) => !e.remote).map((e) => e.sim);
      for (const h of this.pk.stepShots(dt, loc, this.fx)) this._hit(h);
    }
    if (free) return;
  }

  // ---------- 拾取与道具 ----------
  _fish(e, i) {
    this.pk.takeFish(i, this.mode === 'free' ? 0 : 14);
    const s = e.sim;
    s.stamina = Math.min(100, s.stamina + 7);
    s.stats.fish++;
    e.rider.gulp();
    if (e.me) {
      const q = this.score;
      q.fish++;
      q.combo = q.comboT > 0 ? q.combo + 1 : 1;
      q.comboT = 2.2;
      q.best = Math.max(q.best, q.combo);
      this.app.audio?.fish(q.combo);
      const f = this.pk.fish[i];
      this.fx.sparkle(f.x, f.y, f.z, 7, [0.75, 0.9, 1]);
      if (this.mode === 'free' && this.pk.fish.every((x) => !x.on)) {
        this.say('big', '整条路线的小鱼都进了喉囊！');
        this.app.audio?.fanfare();
        this.pk.fish.forEach((x) => {
          x.t = 6;
        });
      }
    }
  }
  _box(e, i) {
    this.pk.takeBox(i);
    this.net?.send('box', i);
    const b = this.pk.boxes[i];
    this.fx.sparkle(b.x, b.y, b.z, 14, [0.3, 0.9, 0.75]);
    if (e.me) this.app.audio?.glass();
    if (!e.sim.item && !e.rollT) {
      const n = Math.max(1, this.R.length - 1);
      e.next = roll((e.pos - 1) / n);
      e.rollT = e.me ? 0.75 : 0.2;
      if (e.me) this.say('roll');
    }
  }
  useItem(e) {
    const s = e.sim,
      k = s.item;
    if (!k || s.crash > 0 || e.fin) return;
    s.item = null;
    const au = this.app.audio,
      far = e.rider.dist || 0,
      near = e.me || far < 60;
    const net = this.net,
      own = e.id;
    if (near) au?.item(k, e.me ? 1 : clamp(1 - far / 60, 0, 1));
    if (k === 'sardine') s.boost = 1.8;
    else if (k === 'puffer') s.shield = 8;
    else if (k === 'cannon') {
      const id = `${own}-${this.pk.sid++}`;
      this.pk.shoot(s, s.s + 1.4, s.lat, s.v, id);
      net?.send('shot', [own, id, +s.s.toFixed(1), +s.lat.toFixed(2), +s.v.toFixed(1)]);
      e.rider.jawT = 0.5;
    } else if (k === 'jelly') {
      const id = `${own}-${this.pk.sid++}`;
      this.pk.drop(s, s.s - 1.5, s.lat, id);
      net?.send('jelly', [own, id, +(s.s - 1.5).toFixed(1), +s.lat.toFixed(2)]);
    } else {
      this._area(k, e);
      net?.send('area', [k, own]);
    }
    if (e.me) this.app.input.rumble(0.4, 120);
  }
  _area(k, by) {
    for (const e of this.R) {
      if (e === by || e.fin) continue;
      if (e.sim.prog > by.sim.prog && !e.remote) {
        if (e.sim.shield > 0) {
          e.sim.shield = 0;
          e.sim.emit('shieldBreak');
          continue;
        }
        if (k === 'ink') e.sim.ink = 4.5;
        else e.sim.blown = 3;
        if (e.me) {
          this.say('hitby', { k, name: by.name });
          this.app.audio?.hit(k);
        }
      }
    }
    if (k === 'gust') by.sim.boost = Math.max(by.sim.boost, 0.8);
    if (by.me) this.say('note', ITEMS[k].name);
  }
  _hit(h) {
    const e = this.R.find((x) => x.sim === h.r);
    if (!e) return;
    const s = h.r;
    this.net?.send('gone', h.id);
    if (s.shield > 0) {
      s.shield = 0;
      s.emit('shieldBreak');
      return;
    }
    this.fx.splash(s.x, s.y + 0.3, s.z, 0.9);
    const by = this.R.find((x) => x.sim === h.by);
    if (h.kind === 'jelly') s.doCrash('slide', Math.random() < 0.5 ? -1 : 1);
    else {
      s.vx *= 0.45;
      s.vz *= 0.45;
      s.syncSpeed();
      s.spin = 0;
      s.doCrash('hit', Math.random() < 0.5 ? -1 : 1);
    }
    s.stats.hits++;
    if (e.me) {
      this.say('hitby', { k: h.kind, name: by && by !== e ? by.name : '' });
      this.app.audio?.hit(h.kind);
    }
    if (by?.me && by !== e) {
      this.say('note', `命中 ${e.name}`);
    }
    this.net?.send('hit', [e.id, by?.id ?? null, h.kind]);
  }

  // ---------- 规则 ----------
  _rules(dt, simulated) {
    const T = this.w.track,
      L = T.len,
      me = this._me,
      q = this.score;
    if (q.comboT > 0) {
      q.comboT -= dt;
      if (q.comboT <= 0) q.combo = 0;
    }
    for (const e of this.R) {
      const s = e.sim;
      if (e.rollT > 0) {
        e.rollT -= dt;
        if (e.rollT <= 0) {
          s.item = e.next;
          e.rollT = 0;
          if (e.me) {
            this.say('item', s.item);
            this.app.audio?.got();
          }
        }
      }
      if (e.brain && s.item && this.phase === 'race' && !e.fin) {
        e.useT = (e.useT ?? 2 + Math.random() * 5) - dt;
        if (e.useT <= 0) {
          e.useT = 2 + Math.random() * 6;
          if (this._aiUse(e)) this.useItem(e);
        }
      }
    }
    if (this.mode === 'free' || this.mode === 'demo') {
      this._freeRules();
      return;
    }
    for (const e of this.R) {
      const s = e.sim;
      if (e.fin) continue;
      if (e.remote) {
        if (s.finT) {
          e.fin = s.finT;
          this._finished(e);
        }
        e.lap = clamp(Math.floor(s.prog / L), 0, this.laps - 1);
        continue;
      }
      if (!e.remote && s.cut > 3 && !(e.me && s.returning)) {
        s.cut = 0;
        s.respawn();
        if (e.me) this.say('note', '偏离赛道，已送回');
      }
      if (e.me && !s.returning && s.offT > 9 && s.v < 3) {
        s.respawn();
      }
      const lap = T.closed ? Math.floor(Math.max(0, s.prog) / L) : 0;
      if (lap > e.lap && lap < this.laps) {
        const lt = this.race - e.lapT0;
        e.best = Math.min(e.best, lt);
        e.lapT0 = this.race;
        e.lap = lap;
        if (e.me) {
          this.say('lap', { n: lap + 1, last: lap + 1 === this.laps, t: lt });
          this.app.audio?.lap(lap + 1 === this.laps);
        }
      }
      // 计时门在地图里程上。用本帧实际跨过的里程插值，斜坡或横移时不能用车速替代。
      const crossedAt = (target) =>
        this.race - this.acc - simulated * sat((s.prog - target) / Math.max(1e-8, s.prog - e.prevProg));
      if (this.mode === 'downhill') {
        const i = this.splits.length,
          at = T.splits[i];
        if (at !== undefined && s.prog >= at - T.startS) {
          const t = crossedAt(at - T.startS);
          this.splits.push(t);
          this.say('split', { n: i + 1, t, v: s.v });
        }
      }
      if (s.prog >= this.total) {
        e.fin = Math.max(0.01, crossedAt(this.total));
        s.finT = e.fin;
        e.best = Math.min(e.best, e.fin - e.lapT0);
        this._finished(e);
      }
    }
    // 名次
    const ord = this.ord;
    ord.length = 0;
    ord.push(...this.R);
    ord.sort((a, b) => (a.fin && b.fin ? a.fin - b.fin : a.fin ? -1 : b.fin ? 1 : b.sim.prog - a.sim.prog));
    ord.forEach((e, i) => {
      const p = i + 1;
      if (e.me && this.phase === 'race' && this.race > 3 && p !== e.pos && !e.fin) {
        if (!(this.timers.pos > 0)) {
          this.say('pos', { p, up: p < e.pos });
          this.timers.pos = 1.2;
        }
      }
      e.pos = p;
    });
    this.timers.pos = Math.max(0, (this.timers.pos || 0) - dt);
    if (me.sim.wrong > 1.2 && !(this.timers.wr > 0)) {
      this.say('wrong');
      this.timers.wr = 2.5;
    }
    this.timers.wr = Math.max(0, (this.timers.wr || 0) - dt);
    if (this.phase === 'done') {
      this.endT -= dt;
      if (this.endT <= 0 && !this.ended) {
        this.ended = true;
        this.o.onEnd?.(this.result());
      }
    }
    if (this.timed) this._record(dt);
  }
  _finished(e) {
    if (!e.me) {
      if (e.brain) e.brain.relax = 1;
      e.sim.win = this.ord.filter((x) => x.fin).length <= 3;
      return;
    }
    this.phase = 'done';
    const p = this.ord.filter((x) => x.fin && x !== e && x.fin < e.fin).length + 1;
    e.pos = p;
    e.sim.win = p <= 3 || this.timed;
    this.endT = this.mode === 'online' ? 4.5 : 5;
    this.say('finish', { p, t: e.fin });
    this.app.audio?.finish(p);
    this.fx.confetti(e.sim.x, e.sim.y + 2.5, e.sim.z, 110);
    if (this.timed) this._saveGhost(e);
  }
  _aiUse(e) {
    const s = e.sim,
      k = s.item;
    const ahead = this.ord[e.pos - 2],
      behind = this.ord[e.pos];
    const da = ahead ? ahead.sim.prog - s.prog : 999,
      db = behind ? s.prog - behind.sim.prog : 999;
    if (Math.random() > LEVELS[this.o.level ?? 1].item) return false;
    if (k === 'cannon') return da < 40 && Math.abs(ahead.sim.lat - s.lat) < 0.9;
    if (k === 'jelly') return db < 22;
    if (k === 'sardine') return Math.abs(s.gi.k || 0) < 0.012;
    return true;
  }
  result() {
    const me = this._me,
      L = this.ord.map((e) => ({
        id: e.id,
        name: e.name,
        me: e.me,
        t: e.fin || null,
        best: isFinite(e.best) ? e.best : null,
        species: e.cfg.species,
        est: e.fin ? null : this.race + (this.total - e.sim.prog) / Math.max(e.sim.v, 7),
        ai: !!(e.brain || e.ai),
        hits: e.sim.stats?.hits || 0,
      }));
    L.sort((a, b) => (a.t ?? a.est ?? 1e9) - (b.t ?? b.est ?? 1e9));
    return {
      mode: this.mode,
      list: L,
      me: {
        pos: L.findIndex((x) => x.me) + 1,
        t: me.fin,
        best: me.best,
        top: me.sim.stats.top,
        air: me.sim.stats.air,
        fish: this.score.fish,
        crash: me.sim.stats.crash,
      },
      medal: this.medal,
      record: this.record,
      delta: this.delta,
      def: this.w.def,
    };
  }

  // ---------- 休闲：明信片 ----------
  _cards() {
    const w = this.w,
      T = w.track,
      o = {};
    const C = [];
    const names = { lighthouse: '灯塔', pagoda: '宝塔', pavilion: '湖心亭', windpump: '风车' };
    for (const m of w.props.marks) {
      T.locate(m.x, m.z, -1, o);
      if (C.every((c) => Math.abs(c.s - o.s) > 80))
        C.push({ s: o.s, title: names[m.kind] || '地标', at: V().set(m.x, m.y + 6, m.z) });
    }
    const cand = [];
    for (let s = 30; s < T.len - 20; s += 20) {
      T.pos(s, 0, o);
      let hi = o.y,
        wa = 0;
      for (let k = 0; k < 8; k++) {
        const h = w.terrain.heightAt(o.x + Math.cos(k * 0.785) * 60, o.z + Math.sin(k * 0.785) * 60);
        if (h < 0) wa++;
      }
      cand.push({
        s,
        v: hi * 0.05 + wa * 0.6 + (o.bridge ? 1.4 : 0) + (T.over[o.i] ? 1.2 : 0),
        title: o.tunnel ? '水下隧道' : T.over[o.i] ? '立交' : o.bridge ? '长桥' : wa > 2 ? '水岸' : hi > 24 ? '高处' : '林间',
      });
    }
    cand.sort((a, b) => b.v - a.v);
    for (const c of cand) {
      if (C.length >= 5) break;
      if (
        C.every((x) => {
          let d = Math.abs(x.s - c.s);
          if (T.closed) d = Math.min(d, T.len - d);
          return d > T.len / 9;
        })
      )
        C.push(c);
    }
    this.cards = C.slice(0, 5).map((c, i) => {
      const p = T.pos(T.wrapS(c.s), 0, {});
      return { ...c, i, x: p.px, y: p.py, z: p.pz, got: false };
    });
  }
  _freeRules() {
    if (!this.cards || this.mode !== 'free') return;
    const s = this._me.sim;
    for (const c of this.cards)
      if (!c.got && Math.hypot(c.x - s.x, c.z - s.z, c.y - s.y) < this.w.track.hw + 2.5 && s.v > 1) {
        c.got = true;
        this.score.cards++;
        this.o.onCard?.(c, this);
      }
  }

  // ---------- 计时：幽灵 ----------
  _loadGhost() {
    const g = this.o.ghost;
    this.medals = medalTimes(this.w.track, this.laps, this.mode === 'downhill', this._me.cfg.bike);
    this.rec = [];
    this.recT = 0;
    if (!g) return;
    this.ghost = { g, i: 0, sim: Object.assign(new RemoteSim(this.w, 'ghost', g.cfg.bike), { hidden: false }) };
    const r = (this.ghost.rider = new Rider(this.app, this.ghost.sim, g.cfg).attach(this.w));
    r.root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
      }
    });
    this.ghost.t = 0;
    this._ghostMat(r);
  }
  _ghostMat(r) {
    const m = new THREE.MeshBasicMaterial({
      color: 0x9fe8ff,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.gm = m;
    r.root.traverse((o) => {
      if (o.isMesh && o !== r.bike.plumes) o.material = m;
    });
  }
  _record(dt) {
    const s = this._me.sim;
    if (this._me.fin) return;
    this.recT -= dt;
    if (this.recT > 0) return;
    this.recT += 0.1;
    const r = Math.round;
    this.rec.push([
      r(s.x * 20),
      r(s.y * 20),
      r(s.z * 20),
      r(s.yaw * 500),
      r(s.lean * 100),
      r(s.cadence * 10),
      r(s.pitch * 100),
      s.air ? 1 : 0,
      r(s.prog),
      r(s.v * 20),
      s.flapT > 0 ? 1 : 0,
      s.sprinting ? 1 : 0,
    ]);
  }
  _ghostStep(dt) {
    const h = this.ghost,
      g = h.g,
      s = h.sim;
    const t = this.phase === 'race' || this.phase === 'done' ? this.race : 0;
    const f = clamp(t / 0.1, 0, g.rec.length - 1.001),
      i = Math.floor(f),
      k = f - i,
      a = g.rec[i],
      b = g.rec[Math.min(i + 1, g.rec.length - 1)];
    if (!a) return;
    const L = (q, d) => lerp(a[q], b[q], k) / d;
    s.x = s.ox = L(0, 20);
    s.y = s.oy = L(1, 20);
    s.z = s.oz = L(2, 20);
    s.yaw = s.oyaw = a[3] / 500 + wrapAngle((b[3] - a[3]) / 500) * k;
    s.lean = L(4, 100);
    s.cadence = L(5, 10);
    s.pitch = L(6, 100);
    s.air = !!a[7];
    s.open = damp(s.open, s.air ? 1 : 0, 8, dt);
    s.crank += s.cadence * dt;
    s.flapT = a[10] || 0;
    s.sprinting = !!a[11];
    const v = a.length > 9 ? L(9, 20) : Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 20 / 0.1;
    s.v = v;
    s.wheel += (v * dt) / 0.3;
    s.prog = L(8, 1);
    s.hidden = f >= g.rec.length - 2;
    h.rider.update(dt, 1, this.cam);
    const me = this._me.sim;
    let j = Math.min(this.gj || 0, g.rec.length - 1);
    while (j < g.rec.length - 1 && g.rec[j][8] < me.prog) j++;
    while (j > 0 && g.rec[j - 1][8] > me.prog) j--;
    this.gj = j;
    if (this.phase === 'race') this.gap = this.race - j * 0.1;
  }
  _saveGhost(e) {
    const m = this.medals;
    this.medal = e.fin <= m[0] ? 1 : e.fin <= m[1] ? 2 : e.fin <= m[2] ? 3 : 0;
    const old = this.o.ghost;
    this.delta = old ? e.fin - old.t : null;
    this.record = !old || e.fin < old.t;
    if (this.record) this.o.onGhost?.({ t: e.fin, cfg: e.cfg, rec: this.rec });
  }

  // ---------- 事件 → 音效 / 粒子 / 镜头 ----------
  say(k, d) {
    this.o.onMsg?.(k, d, this);
  }
  _events() {
    const au = this.app.audio,
      fx = this.fx;
    for (const e of this.R) {
      const s = e.sim;
      if (!s.events.length) continue;
      const d = e.rider.dist || 0,
        near = d < 70,
        vol = e.me ? 1 : clamp(1 - d / 45, 0, 1) * 0.7;
      const fcol = this.uFeather(e);
      for (const v of s.events) {
        if (v.type === 'crash') {
          if (near) {
            if (v.kind === 'water') {
              fx.splash(s.x, s.y + 0.3, s.z, 1.5);
              au?.splash(vol);
            } else {
              au?.crash(vol);
              for (let i = 0; i < 8; i++) fx.dust(s.x, s.y, s.z, s.vx, s.vz, 1.1, DUST[s.surf] || [0.4, 0.38, 0.35]);
            }
            fx.feathers(s.x, s.y + 1, s.z, 16, s.vx, s.vz, fcol);
            au?.squawk(vol);
          }
          if (e.me) {
            this.rig.kick(1.1);
            this.app.input.rumble(1, 350);
            this.say('crash', v.kind);
          }
        } else if ((v.type === 'respawn' || v.type === 'standUp') && e.me) {
          this.rig.reset();
        } else if (v.type === 'splash' && near) {
          fx.splash(s.x, 0, s.z, 0.75);
          au?.splash(vol * 0.6);
        } else if (v.type === 'hop') {
          if (near) au?.hop(vol);
        } else if (v.type === 'flap') {
          if (near) {
            au?.flap(vol);
            fx.feathers(s.x, s.y + 1.1, s.z, 1, s.vx, s.vz, fcol);
            for (let i = 0; i < 4; i++)
              fx.dust(s.x + (Math.random() - 0.5), s.y, s.z + (Math.random() - 0.5), 0, 0, 0.6, [0.6, 0.6, 0.6]);
          }
        } else if (v.type === 'land') {
          if (near && v.im > 1.2) {
            au?.land(vol * sat(v.im / 6), s.surf);
            for (let i = 0; i < Math.min(8, v.im * 1.4); i++)
              fx.dust(s.x, s.y, s.z, s.vx, s.vz, 0.8, DUST[s.surf] || [0.42, 0.41, 0.4]);
          }
          if (e.me) {
            this.rig.kick(sat(v.im / 9) * 0.7);
            this.app.input.rumble(sat(v.im / 8), 140);
            if (v.t > 1.1) this.say('air', v.t);
          }
        } else if (v.type === 'scrape') {
          if (near) {
            if (Math.random() < 0.3) {
              const T = this.w.track,
                o = T.pos(s.s, v.sd * (T.hw + 0.1), {});
              fx.burst(3, () => ({
                x: o.px,
                y: s.y + 0.6 + Math.random() * 0.2,
                z: o.pz,
                vx: s.vx * 0.5 + (Math.random() - 0.5) * 2,
                vy: Math.random() * 2,
                vz: s.vz * 0.5 + (Math.random() - 0.5) * 2,
                s: 0.05,
                life: 0.3,
                r: 1,
                gC: 0.7,
                b: 0.3,
                a: 1,
                ty: PT.spark,
                mode: 2,
                gr: 8,
              }));
            }
            au?.scrape(vol);
          }
          if (e.me) this.rig.kick(0.05);
        } else if (v.type === 'bonk' || v.type === 'bump') {
          if (near && (v.nv || v.im * 3) > 0.8) au?.bump(vol * sat((v.nv || v.im * 2) / 5));
          if (e.me) this.rig.kick(0.12);
        } else if (v.type === 'shieldBreak') {
          if (near) {
            au?.pop(vol);
            fx.burst(18, () => {
              const a = Math.random() * TAU,
                y = Math.random() * 2 - 1;
              return {
                x: s.x + Math.cos(a) * 0.7,
                y: s.y + 0.9 + y * 0.7,
                z: s.z + Math.sin(a) * 0.7,
                vx: Math.cos(a) * 2,
                vy: y * 2,
                vz: Math.sin(a) * 2,
                s: 0.05 + Math.random() * 0.08,
                life: 0.6,
                r: 1,
                gC: 0.75,
                b: 0.35,
                ty: PT.bubble,
                mode: 2,
                dr: 2,
              };
            });
          }
          if (e.me) this.say('note', '河豚盾挡下一击');
        } else if (v.type === 'takeoff' && e.me && v.ramp) au?.flap(0.8);
      }
      s.events.length = 0;
    }
  }
  uFeather(e) {
    const c = e.rider.bird.uPal.value[0];
    return [c.x, c.y, c.z];
  }
  _fx(dt) {
    const fx = this.fx,
      wet = this.w.wet;
    for (const e of this.R) {
      const s = e.sim,
        d = e.rider.dist || 0;
      if (d > 60 || s.hidden) continue;
      const f = Math.sin(s.yaw),
        g = Math.cos(s.yaw);
      const rx = s.x + f * 0.42,
        rz = s.z + g * 0.42,
        fxx = s.x - f * 0.5,
        fz = s.z - g * 0.5;
      if (!s.air && s.crash <= 0 && s.v > 2.5) {
        const c = DUST[s.surf];
        e.dT = (e.dT || 0) + dt * sat(s.v / 10) * (c ? 34 : 0) * (1 - wet);
        while (e.dT > 1) {
          e.dT -= 1;
          fx.dust(rx, s.y, rz, s.vx, s.vz, 0.55 + s.slip * 2, c);
        }
        if ((wet && !s.gi?.tunnel) || s.afloat) {
          e.wT = (e.wT || 0) + dt * s.v * 5;
          while (e.wT > 1) {
            e.wT -= 1;
            fx.spray(rx, s.afloat ? 0.08 : s.y + 0.1, rz, s.vx, s.vz, 1);
            if (Math.random() < 0.4) fx.spray(fxx, s.y + 0.05, fz, s.vx, s.vz, 0.7);
          }
        }
        const sk =
          clamp((s.slip - 0.05) * 3.5 + (s.braking > 0.75 && s.v > 5 && !s.remote ? 0.35 : 0), 0, 0.8) *
          (s.surf === 'asphalt' || s.surf === 'cobble' ? 1 : 0.5);
        this.trails.add(e.id + 'r', rx, s.y + 0.018, rz, sk);
        this.trails.add(e.id + 'f', fxx, s.y + 0.018, fz, sk * 0.6);
        if (sk > 0.3 && Math.random() < dt * 40)
          fx.spawn({
            x: rx,
            y: s.y + 0.06,
            z: rz,
            vx: s.vx * 0.2,
            vy: 0.4,
            vz: s.vz * 0.2,
            s: 0.12,
            g: 0.8,
            life: 0.7,
            a: 0.22,
            r: 0.72,
            gC: 0.72,
            b: 0.72,
            ty: PT.puff,
            rot: Math.random() * 6,
            dr: 2,
          });
      } else {
        this.trails.add(e.id + 'r', 0, 0, 0, 0);
        this.trails.add(e.id + 'f', 0, 0, 0, 0);
      }
      if (s.boost > 0 && s.v > 4) {
        e.bT = (e.bT || 0) + dt * 60;
        while (e.bT > 1) {
          e.bT -= 1;
          const a = Math.random() * TAU,
            R = 0.35 + Math.random() * 0.5;
          fx.spawn({
            x: s.x + g * Math.cos(a) * R + f * (Math.random() - 0.2),
            y: s.y + 0.8 + Math.sin(a) * R,
            z: s.z - f * Math.cos(a) * R + g * (Math.random() - 0.2),
            vx: s.vx * 0.25,
            vy: 0,
            vz: s.vz * 0.25,
            s: 0.1 + Math.random() * 0.08,
            g: -0.12,
            life: 0.35,
            r: 0.55,
            gC: 0.85,
            b: 1,
            a: 0.65,
            ty: PT.drop,
            mode: 0,
          });
        }
      }
      if (s.blown > 0 && Math.random() < dt * 30)
        fx.spawn({
          x: s.x + (Math.random() - 0.5) * 2 - f * 2,
          y: s.y + 0.4 + Math.random() * 1.6,
          z: s.z + (Math.random() - 0.5) * 2 - g * 2,
          vx: f * 12,
          vy: 0,
          vz: g * 12,
          s: 0.5,
          life: 0.35,
          a: 0.25,
          r: 1,
          gC: 1,
          b: 1,
          ty: PT.puff,
          st: 0.25,
        });
    }
  }

  // ---------- 镜头与后期 ----------
  _ground() {
    return (
      this._gf ||
      (this._gf = (x, z) => {
        const h = this.w.terrain.heightAt(x, z);
        if (this._me.sim.gi.tunnel) return h;
        return this.w.hasWater ? Math.max(h, 0.05) : h;
      })
    );
  }
  _camera(dt, cmd) {
    const me = this._me,
      inp = this.app.input,
      g = this._ground();
    const inside = me.sim.gi.tunnel;
    if (this.w.road.bikePosition) {
      this.w.road.bikePosition.copy(me.rider.pos);
      this.w.road.bikeDirection.set(-Math.sin(me.rider.yaw), -Math.cos(me.rider.yaw));
    }
    this.w.road.updateGuide?.(me.sim.s, me.sim.onRoad && !this.orbit && this.mode !== 'demo' && this.phase !== 'done');
    this.rig.tunnel = inside ? this.w.track : null;
    if (this.amb) this.amb.mesh.visible = !inside;
    this.app.post.u.uWetLens.value = !inside && this.w.weather === 'rain' ? 0.6 : 0;
    this.cam.aspect = this.app.aspect;
    if (this.orbit) {
      const o = this.orbit;
      o.yaw -= inp.drag.x * 0.006;
      o.pitch = clamp(o.pitch + inp.drag.y * 0.005, o.pmin ?? -0.25, 1.35);
      o.dist = clamp(o.dist * Math.exp(inp.drag.wheel * 0.0011), o.dmin ?? 1.1, o.dmax ?? 14);
      if (o.spin && !inp.drag.on) o.yaw += dt * o.spin;
      const p = me.rider.pos;
      const h = o.h ?? 0.9;
      if (o.rel) {
        o.ry = o.ry === undefined ? me.rider.yaw : o.ry + wrapAngle(me.rider.yaw - o.ry) * (1 - Math.exp(-3.5 * dt));
      }
      this.rig.orbitView(
        dt,
        { ...o, yaw: o.yaw + (o.ry || 0), hard: o.rel, tx: p.x, ty: p.y + h, tz: p.z, track: o.rel ? this.w.track : null },
        g,
      );
      return;
    }
    if (this.mode === 'demo') {
      this.rig.cinematic(dt, me.rider, g, this.w.track, this.app.ui?.sideBias?.() ?? 0, this.app.ui?.topBias?.() ?? 0);
      return;
    }
    if (this.phase === 'intro' || this.phase === 'wait') {
      const u = this.phase === 'wait' ? 0 : 1 - this.introT / (this.mode === 'online' ? 1.2 : 4.2),
        s = me.rider.pos;
      const a = me.rider.yaw + (this.isd ??= this._introSide()) * (2.6 - u * 1.9),
        D = lerp(17, 5, smooth(0, 1, u)),
        h = lerp(7, 1.5, smooth(0, 1, u));
      this.rig.orbitView(
        dt,
        {
          yaw: a + Math.PI,
          pitch: Math.asin(clamp(h / D, 0, 0.9)),
          dist: D,
          fov: 46,
          tx: s.x,
          ty: s.y + 0.9,
          tz: s.z,
          track: this.w.track,
          keep: Math.max(this.ikeep, smooth(0.45, 0.9, u)),
        },
        g,
      );
      return;
    }
    if (inp.drag.on) {
      this.rig.freeYaw = clamp(this.rig.freeYaw - inp.drag.x * 0.006, -Math.PI, Math.PI);
      this.rig.freeP = clamp(this.rig.freeP + inp.drag.y * 0.004, -0.5, 1.6);
      this.idle = 0;
    } else {
      this.idle = (this.idle || 0) + dt;
      if (this.idle > 1.2) {
        this.rig.freeYaw = damp(this.rig.freeYaw, 0, 3, dt);
        this.rig.freeP = damp(this.rig.freeP, 0, 3, dt);
      }
    }
    if (this.phase === 'done') {
      const bz = this.app.ui?.sideBias?.() ?? 0,
        u = (this.doneT = (this.doneT || 0) + dt);
      const s = me.rider.pos;
      this.rig.orbitView(
        dt,
        {
          yaw: me.rider.yaw + Math.PI + 0.5 + u * 0.22,
          pitch: 0.1,
          dist: 3.6 * clamp(1.3 / (this.cam.aspect * (1 - Math.abs(bz))), 1, 2.2),
          fov: 42,
          bias: bz,
          tx: s.x,
          ty: s.y + 0.95,
          tz: s.z,
          track: this.w.track,
        },
        g,
      );
      return;
    }
    this.rig.update(dt, me.rider, g, { lookBack: cmd?.back });
  }
  _look() {
    // 其他骑手经过时扭头看；完赛后看镜头
    for (const e of this.R) {
      let t = null;
      if (this.orbit || this.phase === 'done' || this.phase === 'intro') {
        if (e.me) t = this.cam.position;
      } else if (e.rider.dist < 40) {
        let b = 9;
        for (const o of this.R) {
          if (o === e) continue;
          const d = Math.hypot(o.sim.x - e.sim.x, o.sim.z - e.sim.z);
          const a = wrapAngle(Math.atan2(-(o.sim.x - e.sim.x), -(o.sim.z - e.sim.z)) - e.sim.yaw);
          if (d < b && d > 0.8 && Math.abs(a) < 1.9 && Math.abs(a) > 0.35) {
            b = d;
            t = this.v3.set(o.sim.x, o.sim.y + 1.4, o.sim.z).clone();
          }
        }
      }
      e.rider.headAt = t;
    }
  }
  _post(dt) {
    const u = this.app.post.u,
      s = this._me.sim,
      W = this.w,
      b = W.biome.grade;
    u.uExp.value = W.expo * (this.app.settings?.bright ?? 1);
    u.uWarm.value = b.warm * (W.night ? 0.3 : 1);
    u.uSat.value = b.sat;
    u.uCon.value = b.con;
    if (W.water) W.water.uni.uWake.value.set(s.x, s.z, s.afloat ? s.vx : 0, s.afloat ? s.vz : 0);
    const k =
      this.orbit || this.phase === 'intro' || this.phase === 'done' || this.mode === 'demo'
        ? 0
        : smooth(9, 22, s.v) * 0.55 + (s.boost > 0 ? 0.45 : 0);
    u.uSpeed.value = damp(u.uSpeed.value, k * (this.app.settings?.blur ?? 1), 6, dt);
    const v = this.v3
      .set(-Math.sin(this.rig.yaw), 0, -Math.cos(this.rig.yaw))
      .multiplyScalar(200)
      .add(this.cam.position)
      .project(this.cam);
    u.uFoe.value.set(clamp(v.x * 0.5 + 0.5, 0, 1), clamp(v.y * 0.5 + 0.5, 0, 1));
    if (W.night) {
      const f = this.v3
        .set(-Math.sin(s.yaw - s.steerVis * -0.4), -0.115 + s.pitch, -Math.cos(s.yaw - s.steerVis * -0.4))
        .normalize();
      const p = this._me.rider.pos;
      G.uHeadP.value.set(p.x + f.x * 0.62, p.y + 0.8, p.z + f.z * 0.62, 24);
      G.uHeadD.value.set(f.x, f.y, f.z, 0.9);
    } else G.uHeadP.value.w = 0;
  }
  sunScreen() {
    if (this._me.sim.gi.tunnel && this.cam.position.y < 0) return null;
    const d = this.app.sky.sunDir,
      v = this.v3.copy(d).multiplyScalar(5000).add(this.cam.position);
    this.cam.getWorldDirection(this.focus);
    const k = this.focus.dot(d);
    if (k < 0.25) return null;
    v.project(this.cam);
    const x = v.x * 0.5 + 0.5,
      y = v.y * 0.5 + 0.5;
    const e = smooth(0.35, 0.0, Math.max(0, -x, x - 1, -y, y - 1));
    return { x, y, k: e * smooth(0.25, 0.8, k) * (this.w.night ? 0.25 : this.w.def.tod === 'noon' ? 0.35 : 0.8) };
  }

  // ---------- 联机 ----------
  _net() {
    const N = this.net;
    this.netT0 = 0;
    this.sendT = 0;
    const by = (id) => this.R.find((e) => e.id === id);
    // 只接受本人（或房主替电脑骑手）发来的消息
    const own = (id, from) => (N.owns(from, id) ? by(id) : null);
    N.on('st', (d, from) => {
      for (const [id, a] of d) {
        const e = own(id, from);
        if (e && e.remote) e.sim.push(a, this.t);
      }
    });
    N.on('box', (i) => this.pk.takeBox(i));
    N.on('shot', ([o, id, s, lat, v], from) => {
      const e = own(o, from);
      if (!e) return;
      this.pk.shoot(e.sim, s, lat, v, id);
      e.rider.jawT = 0.5;
      if (e.rider.dist < 60) this.app.audio?.item('cannon', 0.6);
    });
    N.on('jelly', ([o, id, s, lat], from) => {
      const e = own(o, from);
      if (e) this.pk.drop(e.sim, s, lat, id);
    });
    N.on('gone', (id) => this.pk.removeById(id));
    N.on('area', ([k, o], from) => {
      const e = own(o, from);
      if (e) this._area(k, e);
    });
    N.on('hit', ([v, b], from) => {
      const a = own(v, from);
      if (!a) return;
      if (by(b)?.me) {
        this.say('note', `命中 ${a.name}`);
        this.app.audio?.got();
      }
      this.fx.splash(a.sim.x, a.sim.y + 0.3, a.sim.z, 0.8);
    });
    N.on('left', (id) => {
      const e = by(id);
      if (e) {
        this.say('note', `${e.name} 离开了比赛`);
        e.rider.dispose();
        this.R = this.R.filter((x) => x !== e);
      }
    });
  }
  _netTick(dt) {
    if (!this.net) return;
    this.sendT -= dt;
    if (this.sendT > 0) return;
    this.sendT = 1 / (this.net.rate || 16);
    const L = [];
    for (const e of this.R) if (!e.remote) L.push([e.id, pack(e.sim, this.t)]);
    if (L.length) this.net.send('st', L, true);
  }

  respawnMe() {
    const s = this._me.sim;
    if (this._me.fin) return;
    s.respawn();
    this.rig.reset();
  }
  cycleView() {
    const v = this.rig.next();
    this.o.onView?.(v);
    return v;
  }
  dispose() {
    this.net?.off?.();
    for (const e of this.R) e.rider.dispose();
    this.ghost?.rider.dispose();
    this.gm?.dispose();
    this.fx.dispose();
    this.trails.dispose();
    this.amb?.dispose();
    this.pk.dispose();
    G.uHeadP.value.w = 0;
    this.app.post.u.uSpeed.value = 0;
    this.app.post.dof.on = false;
    this.app.post.u.uWetLens.value = 0;
  }
}
export { VIEWS };
