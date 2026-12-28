import { platform } from '../core/platform.js';
// 本地存档：设置、外观、我的路线、计时纪录、明信片。localStorage 不可用时退回内存。
import { encodeTrack, decodeTrack } from '../world/track.js';
import { isMotor, validBike } from '../game/motors.js';
const mem = {};
const K = 'tour-de-pelican:';
const get = (k, d) => {
  try {
    const s = platform ? platform.read(k) : localStorage.getItem(K + k);
    return s ? JSON.parse(s) : (mem[k] ?? d);
  } catch {
    return mem[k] ?? d;
  }
};
const put = (k, v) => {
  mem[k] = v;
  try {
    if (platform) return platform.save(k, JSON.stringify(v));
    localStorage.setItem(K + k, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
};

export const DEF = {
  quality: 'auto',
  master: 0.8,
  sfx: 0.9,
  music: 0.65,
  shake: true,
  blur: true,
  bright: 1,
  gyro: false,
  labels: true,
  postcardPopup: true,
  invert: false,
};
export const store = {
  settings: { ...DEF, ...get('settings', {}) },
  me: { name: '', species: 0, bike: 'road', paint: 0, hat: 1, hatColor: 0, scarf: 0, ...get('me', {}) },
  last: get('last', { mode: 'free', track: 'coast-1', ai: 5, level: 1, items: true, laps: 2, sub: 'race' }),
  save(k) {
    put(k, this[k]);
  },
  /** 路线指纹：同一条路线（不含名字）的纪录归到一起 */
  key(def, laps, mode, bike = this.me.bike) {
    const s = encodeTrack({ ...def, name: '' });
    let a = 7,
      b = 13;
    for (let i = 0; i < s.length; i++) {
      a = (a * 31 + s.charCodeAt(i)) >>> 0;
      b = (b * 131 + s.charCodeAt(i)) >>> 0;
    }
    // 保留原有单车成绩。机车按车型分别存储计时、速降纪录和幽灵。
    const suffix = (mode === 'trial' || mode === 'downhill') && isMotor(bike) ? '-' + bike : '';
    return `${a.toString(36)}${b.toString(36)}x${laps}${mode === 'downhill' ? '-dh' : ''}${suffix}`;
  },
  routes() {
    return get('routes', [])
      .map((r) => {
        try {
          return { id: r.id, t: r.t, def: decodeTrack(r.code) };
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  },
  saveRoute(def, id) {
    const L = get('routes', []);
    const i = L.findIndex((r) => r.id === id);
    const r = { id: i >= 0 ? id : `u${Date.now().toString(36)}`, t: Date.now(), code: encodeTrack(def) };
    if (i >= 0) L[i] = r;
    else L.unshift(r);
    put('routes', L.slice(0, 60));
    return r.id;
  },
  dropRoute(id) {
    put(
      'routes',
      get('routes', []).filter((r) => r.id !== id),
    );
  },
  ghost(key) {
    return get(`g:${key}`, null);
  },
  saveGhost(key, g) {
    const L = get('ghosts', []).filter((k) => k !== key);
    L.unshift(key);
    while (L.length > 16) {
      const k = L.pop();
      delete mem[`g:${k}`];
      try {
        if (platform) platform.remove('g:' + k);
        else localStorage.removeItem(`${K}g:${k}`);
      } catch {
        /* 忽略 */
      }
    }
    put('ghosts', L);
    put(`g:${key}`, g);
  },
  cards() {
    return get('cards', []);
  },
  addCard(c) {
    const L = get('cards', []);
    L.unshift(c);
    while (L.length > 24 || (!put('cards', L) && L.length > 1)) L.pop();
  },
  dropCard(t) {
    put(
      'cards',
      get('cards', []).filter((c) => c.t !== t),
    );
  },
};
store.me.bike = validBike(store.me.bike);
