// 五种地貌：高度函数、地表材质、植被与色调。
// height(x, z) 返回未经道路修整的自然地形高度（米），水面固定在 y = 0。
import { Noise, clamp, sat, smooth, smoother, lerp } from '../core/math.js';

export const HALF = 1024; // 近景高度图半边长
export const FAR_HALF = 8192; // 远景高度图半边长
export const DRAW_HALF = 820; // 允许绘制路线的范围

// 渲染层顺序与 texgen 的数组层一致
const LAYERS = ['grass', 'dry', 'soil', 'rock', 'sand', 'gravel', 'litter', 'snow'];
export const LAYER_NAMES = LAYERS;

export const BIOMES = {
  coast: {
    name: '碧海湾',
    desc: '礁石、沙滩与灯塔，海风正好',
    make(seed) {
      const n = new Noise(seed),
        n2 = new Noise(seed + 77);
      const ang = n2.get(3.3, 1.7) * 0.5,
        ca = Math.cos(ang),
        sa = Math.sin(ang);
      return (x, z) => {
        const u = x * ca - z * sa,
          v = x * sa + z * ca,
          r = Math.hypot(x, z);
        const wob = 300 * n.get(u / 760 + 5, 0.3) + 110 * n.get(u / 260, v / 520 + 9) + 34 * n.get(x / 95, z / 95);
        const s = -v + 210 + wob; // 到海岸线的带符号距离，正为陆地
        const cliff = smooth(0.02, 0.34, n.get(u / 330 + 40, 7.1));
        let h;
        if (s < 0) {
          // 海底与零星礁岛
          h = 0.075 * s - lerp(-0.03, 0.145, cliff) * 38 * (1 - Math.exp(s / 38));
          h = Math.max(h, -26 - 6 * n.get(x / 300, z / 300));
          const isl = n2.fbm(x / 210 + 11, z / 210, 4) - 0.22 - 0.24 * smooth(300, 900, -s);
          if (isl > 0 && s < -70) h = lerp(h, 26 * isl * 3.2, smooth(0, 0.07, isl));
        } else {
          const beach = s < 46 ? 0.052 * s : 2.4 + (s - 46) * 0.012;
          const cl = 11.5 * smooth(0, 12, s) + 3 * smooth(12, 60, s) + 2.2 * n.get(x / 40, z / 40) * smooth(4, 30, s);
          h = lerp(beach, cl, cliff);
          const roll = 0.5 + 0.5 * n.fbm(x / 330 + 3, z / 330, 4);
          h += 24 * smooth(60, 330, s) * roll;
          const hill = Math.pow(n2.ridged(x / 760 + 2.2, z / 760, 5), 1.35);
          h += 96 * smooth(200, 900, s) * hill + 330 * smooth(1300, 4200, s) * Math.pow(n.ridged(x / 2300, z / 2300, 5), 1.7);
          h += 1.6 * n.fbm(x / 46, z / 46, 3) * smooth(50, 160, s);
        }
        return h + (r > 5200 ? -0 : 0);
      };
    },
    water: { shallow: [0.1, 0.42, 0.42], deep: [0.008, 0.055, 0.095], clarity: 0.17, wave: 1, foam: 1 },
    layers: { ground: 0, ground2: 1, shore: 4, slope: 3, floor: 2, peak: 3, road: 5 },
    tint: { grass: [1.02, 1.0, 0.86], dry: [1, 1, 1], rock: [1.12, 1.04, 0.92], shore: [1.06, 1.0, 0.92] },
    ground: [0.16, 0.17, 0.09],
    shoreH: 2.7,
    snowH: 1e9,
    dryness: 0.42,
    grass: {
      density: 1,
      height: 0.4,
      col1: [0.085, 0.15, 0.026],
      col2: [0.27, 0.32, 0.085],
      dry: 0.28,
      flowers: [
        [0.95, 0.85, 0.2],
        [0.92, 0.92, 0.95],
        [0.86, 0.3, 0.42],
      ],
    },
    trees: [
      ['pine', 0.32],
      ['oak', 0.3],
      ['cypress', 0.16],
      ['palm', 0.1],
      ['bush', 0.42],
    ],
    treeDensity: 0.62,
    treeScale: 1,
    forest: { s: 150, lo: 0.0, hi: 0.36, base: 0.1, cell: 7.4 },
    avenue: { sp: ['cypress', 'pine', 'palm'], gap: 11, p: 0.42 },
    grade: { warm: 0.12, sat: 1.18, con: 1.12 },
    birds: 'gull',
    village: 'coast',
    fog: 1,
    defaultTod: 'noon',
  },
  alpine: {
    name: '雪山湖',
    desc: '松林环抱冰川湖，远处雪峰',
    make(seed) {
      const n = new Noise(seed + 9),
        n2 = new Noise(seed + 501);
      return (x, z) => {
        const wx = x + 60 * n.get(x / 300, z / 300 + 4),
          wz = z + 60 * n.get(x / 300 + 8, z / 300),
          r = Math.hypot(x, z);
        const lk = n2.fbm(wx / 640 + 1.7, wz / 640, 3) + 0.24 * Math.exp(-((x * x + z * z) / (460 * 460))); // 湖盆
        const land = smoother(0.2, -0.08, lk);
        let h = lerp(-15, 5, land);
        h += land * (30 * (0.5 + 0.5 * n.fbm(x / 420, z / 420, 5)) + 40 * smooth(0.0, -0.4, lk));
        const mt = Math.pow(n.ridged(wx / 1250 + 3, wz / 1250, 6, 2.05, 0.5), 1.5);
        h += land * 85 * mt * smooth(180, 900, r);
        h += 1050 * smooth(950, 3600, r) * Math.pow(n2.ridged(x / 2600 + 5, z / 2600, 7, 2.08, 0.52), 1.55);
        return h + 1.3 * n.fbm(x / 40, z / 40, 3) * land;
      };
    },
    water: { shallow: [0.1, 0.38, 0.4], deep: [0.01, 0.075, 0.1], clarity: 0.13, wave: 0.28, foam: 0.15 },
    layers: { ground: 0, ground2: 1, shore: 5, slope: 3, floor: 2, peak: 7, road: 5 },
    tint: { grass: [0.92, 1.0, 0.82], dry: [1, 0.98, 0.9], rock: [0.92, 0.95, 1.0], shore: [0.95, 0.98, 1.02] },
    ground: [0.11, 0.13, 0.08],
    shoreH: 1.3,
    snowH: 165,
    dryness: 0.26,
    grass: {
      density: 1,
      height: 0.36,
      col1: [0.06, 0.125, 0.026],
      col2: [0.21, 0.29, 0.08],
      dry: 0.16,
      flowers: [
        [0.42, 0.36, 0.86],
        [0.95, 0.95, 0.97],
        [0.95, 0.8, 0.22],
      ],
    },
    trees: [
      ['spruce', 0.8],
      ['birch', 0.16],
      ['bush', 0.18],
    ],
    treeDensity: 0.95,
    treeScale: 1.1,
    forest: { s: 190, lo: -0.22, hi: 0.12, base: 0.1, cell: 6.0 },
    avenue: { sp: ['birch', 'spruce'], gap: 13, p: 0.3 },
    grade: { warm: -0.12, sat: 1.14, con: 1.14 },
    birds: 'hawk',
    village: 'chalet',
    fog: 1.15,
    defaultTod: 'noon',
  },
  autumn: {
    name: '枫林道',
    desc: '层林尽染，落叶铺满车道',
    make(seed) {
      const n = new Noise(seed + 21),
        n2 = new Noise(seed + 801);
      return (x, z) => {
        const r = Math.hypot(x, z);
        const b = n.fbm(x / 520 + 2, z / 520, 5),
          riv = Math.abs(n2.get(x / 900 + 4, z / 900) + 0.35 * n2.get(x / 300, z / 300 + 3));
        let h = 13 + 38 * b + 16 * n2.fbm(x / 210, z / 210 + 6, 3);
        h = lerp(-5.5, Math.max(h, 2.2), smoother(0.012, 0.115, riv)); // 蜿蜒的溪河
        h += 420 * smooth(1000, 3900, r) * Math.pow(n.ridged(x / 2100 + 1, z / 2100, 5), 1.7);
        return h + 1.1 * n.fbm(x / 38, z / 38, 3);
      };
    },
    water: { shallow: [0.13, 0.24, 0.18], deep: [0.012, 0.04, 0.04], clarity: 0.42, wave: 0.2, foam: 0.1 },
    layers: { ground: 0, ground2: 6, shore: 5, slope: 3, floor: 6, peak: 3, road: 5 },
    tint: { grass: [1.2, 0.98, 0.66], dry: [1, 1, 1], rock: [1.0, 0.95, 0.88], shore: [0.92, 0.88, 0.8] },
    ground: [0.17, 0.12, 0.06],
    shoreH: 1.0,
    snowH: 1e9,
    dryness: 0.62,
    grass: {
      density: 0.75,
      height: 0.34,
      col1: [0.125, 0.125, 0.025],
      col2: [0.37, 0.31, 0.085],
      dry: 0.5,
      flowers: [
        [0.9, 0.45, 0.12],
        [0.86, 0.75, 0.55],
      ],
    },
    trees: [
      ['maple', 0.62],
      ['birchA', 0.24],
      ['spruce', 0.1],
      ['bushA', 0.24],
    ],
    treeDensity: 0.9,
    treeScale: 1.05,
    forest: { s: 170, lo: -0.26, hi: 0.08, base: 0.14, cell: 6.6 },
    avenue: { sp: ['maple', 'maple', 'birchA'], gap: 11, p: 0.62 },
    farForest: [0.115, 0.055, 0.016],
    farForestK: 0.9,
    grade: { warm: 0.42, sat: 1.16, con: 1.12 },
    birds: 'crow',
    village: 'chalet',
    fog: 1.5,
    defaultTod: 'dusk',
  },
  desert: {
    name: '赤岩谷',
    desc: '红色台地与仙人掌，热浪翻滚',
    make(seed) {
      const n = new Noise(seed + 33),
        n2 = new Noise(seed + 611);
      const terr = (v) => {
        const k = v * 4,
          f = Math.floor(k);
        return (f + smoother(0.55, 0.95, k - f)) / 4;
      };
      return (x, z) => {
        const r = Math.hypot(x, z);
        const wx = x + 50 * n.get(x / 170, z / 170),
          wz = z + 50 * n.get(x / 170 + 5, z / 170);
        let h =
          6.5 +
          7 * n.fbm(x / 360, z / 360, 4) +
          1.7 * Math.sin((x * 0.6 + z) / 34 + 2.4 * n.get(x / 200, z / 200)) * smooth(-0.1, 0.4, n2.get(x / 500, z / 500));
        const m = n2.fbm(wx / 430 + 7, wz / 430, 4) + 0.13 * smooth(500, 1500, r);
        const mesa = smooth(0.115, 0.29, m);
        h += terr(mesa) * (52 + 26 * n.get(x / 700, z / 700 + 2)) * lerp(0.75, 2.7, smooth(1000, 3500, r));
        h += 5 * n2.ridged(x / 85, z / 85, 3) * mesa;
        const gully = Math.abs(n.get(x / 480 + 9, z / 480));
        h -= 6.5 * smooth(0.06, 0.0, gully) * (1 - mesa);
        return Math.max(h, 0.8) + 0.7 * n.fbm(x / 34, z / 34, 3);
      };
    },
    water: null,
    layers: { ground: 4, ground2: 1, shore: 4, slope: 3, floor: 2, peak: 3, road: 5 },
    tint: { grass: [1, 1, 1], dry: [1.08, 0.86, 0.66], rock: [1.72, 0.86, 0.52], shore: [1.16, 0.84, 0.62] },
    ground: [0.3, 0.17, 0.09],
    shoreH: -10,
    snowH: 1e9,
    dryness: 0.5,
    strata: 1,
    grass: {
      density: 0.16,
      height: 0.34,
      col1: [0.2, 0.155, 0.06],
      col2: [0.5, 0.4, 0.18],
      dry: 0.9,
      flowers: [[0.95, 0.72, 0.15]],
    },
    trees: [
      ['cactus', 0.46],
      ['bushD', 0.9],
      ['joshua', 0.2],
    ],
    treeDensity: 0.4,
    treeScale: 1,
    forest: { s: 120, lo: -0.6, hi: 0.4, base: 0.12, cell: 9.0 },
    farForestK: 0,
    grade: { warm: 0.3, sat: 1.14, con: 1.12 },
    birds: 'hawk',
    village: 'desert',
    fog: 1.1,
    defaultTod: 'dusk',
  },
  spring: {
    name: '樱花堤',
    desc: '烟波湖上十里长堤，花瓣纷飞',
    make(seed) {
      const n = new Noise(seed + 45),
        n2 = new Noise(seed + 911);
      return (x, z) => {
        const r = Math.hypot(x, z);
        const l = n.fbm(x / 470 + 3, z / 470 + 1, 4) + 0.05;
        let h = lerp(-5.5, 2.1, smoother(-0.055, 0.045, l));
        const hill = Math.pow(sat(n2.fbm(x / 540 + 6, z / 540, 4) * 1.5 + 0.12 * smooth(400, 1000, r)), 1.25);
        h += smooth(0.02, 0.16, l) * (2.4 * (0.5 + 0.5 * n2.get(x / 120, z / 120)) + 62 * hill);
        h += 520 * smooth(1050, 3700, r) * Math.pow(n2.ridged(x / 1700 + 3, z / 1700, 5, 2.0, 0.46), 1.35);
        return h + 0.35 * n.fbm(x / 30, z / 30, 3);
      };
    },
    water: { shallow: [0.14, 0.32, 0.26], deep: [0.018, 0.075, 0.075], clarity: 0.36, wave: 0.18, foam: 0.05 },
    layers: { ground: 0, ground2: 1, shore: 2, slope: 3, floor: 2, peak: 0, road: 5 },
    tint: { grass: [1.02, 1.08, 0.82], dry: [1, 1.02, 0.85], rock: [0.95, 0.97, 0.95], shore: [0.9, 0.9, 0.85] },
    ground: [0.14, 0.17, 0.08],
    shoreH: 0.9,
    snowH: 1e9,
    dryness: 0.22,
    grass: {
      density: 1.1,
      height: 0.36,
      col1: [0.075, 0.165, 0.03],
      col2: [0.26, 0.37, 0.095],
      dry: 0.08,
      flowers: [
        [0.96, 0.72, 0.8],
        [0.95, 0.95, 0.92],
        [0.95, 0.84, 0.3],
        [0.55, 0.5, 0.88],
      ],
    },
    trees: [
      ['sakura', 0.56],
      ['willow', 0.18],
      ['oak', 0.18],
      ['bush', 0.28],
    ],
    treeDensity: 0.7,
    treeScale: 0.98,
    forest: { s: 140, lo: -0.05, hi: 0.32, base: 0.1, cell: 7.2 },
    avenue: { sp: ['sakura', 'sakura', 'sakura', 'willow'], gap: 9.5, p: 0.8 },
    farForest: [0.055, 0.075, 0.035],
    farForestK: 0.75,
    grade: { warm: 0.02, sat: 1.12, con: 1.08 },
    birds: 'heron',
    village: 'jiangnan',
    fog: 2.3,
    defaultTod: 'dawn',
  },
};

export const BIOME_KEYS = Object.keys(BIOMES);

export const SURFACES = {
  asphalt: { name: '柏油路', mu: 0.98, roll: 0.0045, bump: 0.002, snd: 0 },
  cobble: { name: '石板路', mu: 0.8, roll: 0.0085, bump: 0.012, snd: 1 },
  gravel: { name: '砂石路', mu: 0.68, roll: 0.011, bump: 0.009, snd: 2 },
};
// 赛道外地表：抓地、滚阻、颠簸
export const OFFROAD = {
  grass: { mu: 0.62, roll: 0.034, bump: 0.018, snd: 3 },
  sand: { mu: 0.48, roll: 0.075, bump: 0.01, snd: 4 },
  rock: { mu: 0.75, roll: 0.022, bump: 0.03, snd: 2 },
  wood: { mu: 0.85, roll: 0.006, bump: 0.004, snd: 5 },
};
