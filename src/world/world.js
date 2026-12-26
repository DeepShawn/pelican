// 世界：把赛道、地形、水面、植被、路面、道具与光照装配起来，并提供物理查询。
import * as THREE from 'three';
import { clamp, lerp, sat } from '../core/math.js';
import { G } from '../gfx/shared.js';
import { TOD, WEATHER } from '../gfx/sky.js';
import { BIOMES, LAYER_NAMES, SURFACES, OFFROAD } from './biomes.js';
import { Terrain } from './terrain.js';
import { Track } from './track.js';
import { Water } from './water.js';
import { Road } from './road.js';
import { Vegetation } from './vegetation.js';
import { Props } from './props.js';

for (const k in OFFROAD) OFFROAD[k].off = 1;
export const SURF = { ...SURFACES, ...OFFROAD, shoulder: { mu: 0.72, roll: 0.014, bump: 0.012, snd: 2, off: 0 } };

export class World {
  /** app：{ renderer, q, sky, tg, scene } */
  static async create(app, def, onTick = async () => {}) {
    const w = new World(app, def);
    const step = async (p, t) => {
      await onTick(p, t);
    };
    await step(0.05, '勘测地形');
    const b = (w.biome = BIOMES[def.biome] || BIOMES.coast);
    w.terrain = new Terrain(b, def.seed);
    w.track = new Track(def, w.terrain.fn);
    await step(0.12, '铺设路基');
    await w.terrain.build(w.track, () => step(0.2, '塑造山川'));
    await step(0.34, '调和天光');
    w._light();
    const tg = app.tg;
    if (!app.layerTex) app.layerTex = tg.array(LAYER_NAMES, app.q.tex);
    G.uNoiseTex.value = tg.noise(256);
    await step(0.44, '栽种草木');
    w.props = new Props(app, w);
    w.veg = new Vegetation(app, b, w.terrain, w.track, tg, def.seed);
    await w.veg.plant(w.props.avoid, () => step(0.55, '栽种草木'));
    await step(0.62, '打磨山石');
    w.terrain.initGPU(app, app.layerTex);
    w.terrain.updateShade();
    w.veg.build();
    await step(0.74, '铺设路面');
    w.road = new Road(app, w.track, w.terrain, tg);
    for (const [i, top, base] of w.road.piers) w.props.addPier(w.track, i, base, top);
    if (b.water) {
      w.water = new Water(app, w.terrain, app.sky, tg.water(512));
      w.water.uni.uAmb.value.copy(w.amb);
    }
    await step(0.84, '布置赛会');
    w.props.build();
    {
      const t = w.track,
        n = t.n,
        m = Math.ceil(1.2 / t.ds);
      w.fence = [new Uint8Array(n), new Uint8Array(n)];
      for (const e of w.props.barriers) {
        const o = t.locate(e.x, e.z);
        for (let k = -m; k <= m; k++) w.fence[o.lat > 0 ? 1 : 0][t.closed ? (o.i + k + n) % n : clamp(o.i + k, 0, n - 1)] = 1;
      }
    }
    const g = w.group;
    g.add(w.terrain.group, w.veg.group, w.road.group, w.props.group);
    if (w.water) g.add(w.water.mesh);
    await step(0.95, '清点小鱼');
    return w;
  }
  constructor(app, def) {
    this.app = app;
    this.def = def;
    this.group = new THREE.Group();
    this.group.name = 'world';
    this.surf = SURF;
    this.time = 0;
    this.amb = new THREE.Vector3(0.4, 0.55, 0.7);
    this.wet = def.weather === 'rain' ? 1 : 0;
    this.tod = def.tod;
    this.weather = def.weather;
  }
  get hasWater() {
    return !!this.biome.water;
  }

  _light() {
    const { app, biome: b } = this,
      sky = app.sky,
      tod = TOD[this.tod] || TOD.noon,
      wt = WEATHER[this.weather] || WEATHER.clear;
    sky.set(tod, wt, b.ground, this.def.seed & 1023);
    const s = app.scene;
    s.environment = sky.envRT.texture;
    this.night = tod.night || 0;
    G.uFogA.value.set(0.00022 * b.fog * wt.fog, wt.fogH ?? 0.0045, 0, 1);
    G.uFogB.value.set(1, 1, 1, wt.glow ?? 0.5);
    G.uCloudSh.value.set(wt.shadow ?? 0.5, 0.55, 0, 0);
    G.uWet.value = this.wet;
    G.uNight.value = this.night;
    const a = 0.9 + (this.def.seed % 7) * 0.4;
    G.uWind.value.set(Math.cos(a), Math.sin(a), wt.wind ?? 0.8, 0);
    this.windV = (wt.wind ?? 0.8) * 2.2;
    if (!app.suns) {
      const q = app.q;
      const mk = (R, size, far) => {
        const l = new THREE.DirectionalLight(0xffffff, 1);
        l.castShadow = true;
        l.shadow.mapSize.set(size, size);
        Object.assign(l.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far });
        l.shadow.bias = R < 30 ? -0.0004 : -0.0007;
        l.shadow.normalBias = R < 30 ? 0.012 : 0.06;
        l.userData.R = R;
        s.add(l, l.target);
        return l;
      };
      app.suns = [mk(q.shadowNear, q.shadow0, 260)];
      if (q.shadow1) app.suns.push(mk(q.shadowFar, q.shadow1, 520));
    }
    app.suns.forEach((l) => {
      l.color.copy(sky.sunColor);
    });
    this.expo = sky.exposure * 0.32;
    if (app.post) {
      app.post.key = this.night ? -4.3 : -2.4;
      app.post.snap = true;
    }
    this.amb.set(0.4, 0.55, 0.7).multiplyScalar(this.night ? 0.04 : this.tod === 'noon' ? 1 : 0.55);
  }
  /** 休闲模式里切换时段与天气 */
  setAtmosphere(tod, weather) {
    this.tod = tod;
    this.weather = weather;
    this.wet = weather === 'rain' ? 1 : 0;
    this._light();
    this.terrain.updateShade();
    if (this.water) this.water.uni.uAmb.value.copy(this.amb);
    this.props.atmosphere?.();
  }

  update(dt, cam, focus) {
    this.time += dt;
    G.uTime.value = this.time;
    G.uWind.value.w += dt * G.uWind.value.z;
    G.uCloudSh.value.z += dt * 0.0011;
    G.uCloudSh.value.w += dt * 0.0006;
    this.app.sky.domeU.uCloudRot.value = this.time * 0.00045;
    const cp = cam.position;
    this.terrain.update(cp);
    this.water?.update(cp);
    const f = this._f || (this._f = new THREE.Vector3());
    cam.getWorldDirection(f); // 同时更新视图矩阵，用于剔除镜头外的海底实例
    if (this.road.updateReef) {
      this.road.updateReef(this.time, cam);
      // 玻璃外水层吸收红光，骑手的受光也随下潜逐渐变冷。
      const depth = sat(-cp.y / 7);
      const light = this.app.suns[0].color.copy(this.app.sky.sunColor);
      light.r *= 1 - depth * 0.56;
      light.g *= 1 - depth * 0.14;
    }
    this.veg.update(cp, f, Math.tan((cam.fov * Math.PI) / 360) * cam.aspect);
    this.props.update(dt, cp, focus);
    this._shadows(focus, cp, f);
  }
  // 阴影贴图按纹素吸附，避免移动时闪烁；远级联隔帧更新
  _shadows(focus, cp, f) {
    const S = this.app.suns,
      d = this.app.sky.sunDir;
    const n = this._n || (this._n = { x: new THREE.Vector3(), y: new THREE.Vector3(), c: new THREE.Vector3() });
    n.x.crossVectors(new THREE.Vector3(0, 1, 0), d).normalize();
    n.y.crossVectors(d, n.x);
    this._fr = (this._fr || 0) + 1;
    S.forEach((l, i) => {
      const R = l.userData.R;
      const c = n.c;
      if (i === 0) {
        c.copy(focus);
        c.x += f.x * R * 0.42;
        c.z += f.z * R * 0.42;
      } else {
        const h = Math.hypot(f.x, f.z) || 1;
        c.set(cp.x + (f.x / h) * R * 0.72, focus.y, cp.z + (f.z / h) * R * 0.72);
        if (this._fr % 3 && l.userData.ok && c.distanceTo(l.userData.c) < R * 0.1) {
          l.shadow.needsUpdate = false;
          l.shadow.autoUpdate = false;
          return;
        }
        l.shadow.autoUpdate = false;
        l.shadow.needsUpdate = true;
      }
      const tx = (2 * R) / l.shadow.mapSize.x,
        a = Math.round(c.dot(n.x) / tx) * tx,
        b = Math.round(c.dot(n.y) / tx) * tx,
        e = c.dot(d);
      c.copy(n.x).multiplyScalar(a).addScaledVector(n.y, b).addScaledVector(d, e);
      l.target.position.copy(c);
      l.position.copy(c).addScaledVector(d, i ? 260 : 120);
      l.updateMatrixWorld();
      l.target.updateMatrixWorld();
      l.userData.ok = true;
      (l.userData.c || (l.userData.c = new THREE.Vector3())).copy(c);
      if (i && l.userData.c) l.userData.c.set(cp.x + f.x * R * 0.72, focus.y, cp.z + f.z * R * 0.72);
    });
  }

  // ---------- 物理查询 ----------
  /** 填充 o：gy 地面高，gx/gz 坡度，s/lat 赛道坐标，on 是否在路面，surface 材质，rail 护栏限位，wall/drop */
  ground(x, z, y, o) {
    const t = this.track,
      hw = t.hw;
    t.locate(x, z, o.fi ?? -1, o, y);
    const al = Math.abs(o.lat),
      th = this.terrain.heightAt(x, z);
    let on = false;
    o.ramp = 0;
    o.drop = 0;
    o.rail = 0;
    o.wall = 0;
    const dx = x - o.x,
      dz = z - o.z,
      along = dx * o.tx + dz * o.tz;
    const br = t.bridge[o.i] && t.bridge[t.i(o.i + 1)];
    const fromWater = o.water;
    o.water = false;
    if (al < hw + (br ? 0.9 : 0.6) && Math.abs(along) < 2.5) {
      const lc = clamp(o.lat, -hw, hw),
        dy = o.y - lc * Math.tan(o.bank) - (o.junction ? 0 : 0.012 * Math.abs(lc));
      // 在海面从上方经过隧道时，不能被吸到玻璃下方的车道上。
      if (dy - y < 1.25 && (!br || (o.tunnel ? !fromWater && y - dy < t.tube.wall + 0.3 : y - dy < 40))) {
        on = true;
        let gy = dy;
        const tb = -Math.tan(o.bank);
        o.gx = o.grade * o.tx + tb * -o.tz;
        o.gz = o.grade * o.tz + tb * o.tx;
        o.bankA = o.bank;
        if (al > hw && !br) gy = lerp(dy, th, sat((al - hw) / 0.6));
        for (const r of t.ramps) {
          let q = o.s - r.s;
          if (t.closed && q < -t.len / 2) q += t.len;
          if (q > -0.3 && q < r.len + 1.2 && Math.abs(o.lat - r.lat) < r.w / 2 + 0.12) {
            if (q >= 0 && q <= r.len) {
              const u = q / r.len,
                h = r.h * Math.pow(u, 1.45),
                sl = (r.h * 1.45 * Math.pow(u, 0.45)) / r.len;
              gy += h;
              o.gx += sl * o.tx;
              o.gz += sl * o.tz;
              o.ramp = 1;
              o.wall = 1;
            } else if (q > r.len) o.drop = 1;
          }
        }
        o.gy = gy;
        o.surfKey = this.def.surface;
        o.surface = SURF[this.def.surface];
        if (br && !o.junction && (o.tunnel || y - dy < 1.45)) o.rail = hw + 0.02;
      }
    }
    if (!on && this.hasWater && th < -0.16) {
      // 水面承托车轮。保留真实海床供渲染，避免把海床的坡度施加给漂浮的车。
      o.water = true;
      o.gy = -0.16;
      o.gx = o.gz = o.bankA = 0;
      o.surfKey = 'water';
      o.surface = SURF.water;
    } else if (!on) {
      const e = 0.9,
        hx = this.terrain.heightAt(x + e, z) - this.terrain.heightAt(x - e, z),
        hz = this.terrain.heightAt(x, z + e) - this.terrain.heightAt(x, z - e);
      o.gx = hx / (2 * e);
      o.gz = hz / (2 * e);
      o.gy = th;
      o.bankA = 0;
      const sl = Math.hypot(o.gx, o.gz);
      const b = this.biome;
      const near = al < hw + 1.4 && Math.abs(along) < 3 && Math.abs(o.y - th) < 1.2;
      o.surfKey = near ? 'shoulder' : sl > 0.75 ? 'rock' : b.strata || th < b.shoreH * 0.8 ? 'sand' : 'grass';
      o.surface = SURF[o.surfKey];
      o.wall = sl > 1.5 ? 1 : 0;
    }
    // 路侧的波形护栏与赛事围栏：在路肩外侧拦住骑手
    if (!br && !o.junction && al > hw - 0.2 && al < hw + 2.4 && Math.abs(along) < 3 && y - o.y < 1.2 && o.y - y < 1.5) {
      const q = o.lat > 0 ? 1 : 0;
      if (this.road?.railMask?.[q][o.i]) o.rail = hw + 0.7;
      else if (this.fence?.[q][o.i]) o.rail = hw + 1.2;
    }
    o.tunnel = on && o.tunnel;
    o.on = on;
    return o;
  }
  /** 起跳时轮胎最低点可到达的高度，预留车身、头部与展开的翅膀。 */
  ceiling(x, z, g) {
    const t = this.track;
    if (g.tunnel) {
      const { radius, wall, arch } = t.tube;
      const edge = (Math.abs(g.lat) + 1.25) / radius;
      return g.gy + Math.min(3.8, wall + arch * Math.sqrt(sat(1 - edge * edge)) - 2.35);
    }
    if (!g.on && g.bridge && g.gy < g.y - 1.25 && Math.abs(g.lat) < t.hw + 1) {
      return Math.max(g.gy, t.deckY(g) - 1.05 - 2.35);
    }
    if (!g.on || t.over[g.i]) return Infinity;
    let top = Infinity;
    for (const c of t.crossings) {
      if (Math.hypot(x - c.x, z - c.z) > (t.hw + 8) / c.sin) continue;
      const upper = t.locate(x, z, c.hi, this._upper || (this._upper = {}));
      if (t.over[upper.i] && Math.abs(upper.lat) < t.hw + 1.5 && upper.y > g.gy) {
        top = Math.min(top, t.deckY(upper) - 1.05 - 2.35);
      }
    }
    return Math.max(g.gy, top);
  }
  hit(x, z, r, y) {
    const h = this.veg.hit(x, z, r);
    if (h && y > h.y - 1.5) {
      const height = h.sp >= this.veg.rockSp ? h.s * 1.2 : 4;
      if (y < h.y + height) return h;
    }
    return this.props.hit?.(x, z, r, y) || null;
  }
  dispose() {
    this.terrain.dispose();
    this.veg.dispose();
    this.road.dispose();
    this.water?.dispose();
    this.props.dispose();
    this.group.removeFromParent();
  }
}
