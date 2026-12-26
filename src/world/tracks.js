// 内置路线。控制点单位为米；其余字段见 track.js 的 defaultDef。
import { defaultDef, randomTrack } from './track.js';
import { clamp } from '../core/math.js';
import { MOTORS } from '../game/motors.js';

const T = (id, name, note, o) => ({ id, note, def: defaultDef({ name, ...o }) });

export const TRACKS = [
  T('coast-1', '灯塔海岸线', '贴着沙滩和礁石跑，最适合第一次上路', {
    biome: 'coast',
    seed: 297,
    tod: 'noon',
    weather: 'clear',
    laps: 1,
    pts: [
      [-395, -379],
      [-253, -443],
      [-6, -493],
      [95, -561],
      [320, -452],
      [487, -335],
      [609, -123],
      [389, -39],
      [332, 56],
      [151, 86],
      [-100, 104],
      [-186, -133],
      [-333, -160],
    ],
  }),
  T('lagoon-1', '双岛回廊', '跨海长桥连接两座椰林岛，可开启水下隧道', {
    biome: 'lagoon',
    seed: 78,
    laps: 1,
    width: 8,
    pts: [
      [-560, -222],
      [-365, -206],
      [-130, -140],
      [135, -154],
      [375, -210],
      [584, -166],
      [665, 26],
      [535, 236],
      [308, 193],
      [80, 128],
      [-154, 146],
      [-366, 195],
      [-568, 211],
      [-655, 20],
    ],
  }),
  T('meadow-1', '金野飞驰', '沿高原草甸的长直道加速，压低身子冲过缓弯', {
    biome: 'meadow',
    seed: 321,
    tod: 'dusk',
    closed: false,
    laps: 1,
    width: 9,
    ramps: false,
    pts: [
      [-102, -810],
      [-50, -660],
      [74, -512],
      [92, -348],
      [-54, -132],
      [-95, 30],
      [-22, 190],
      [66, 382],
      [45, 556],
      [-60, 810],
    ],
  }),
  T('fjord-1', '雪线坠海', '从雪线一路俯冲到峡湾，连续反向弯前记得减速', {
    biome: 'fjord',
    seed: 37,
    closed: false,
    laps: 1,
    width: 8,
    ramps: false,
    pts: [
      [108, -806],
      [120, -696],
      [204, -556],
      [159, -462],
      [67, -390],
      [42, -302],
      [111, -206],
      [157, -96],
      [115, 0],
      [69, 94],
      [120, 182],
      [201, 264],
      [211, 362],
      [133, 459],
      [56, 515],
      [42, 626],
      [115, 808],
    ],
  }),
  T('pelican', '鹈鹕环线', '从地图上看，这条路就是一只鹈鹕', {
    biome: 'coast',
    seed: 190,
    tod: 'dawn',
    weather: 'clear',
    laps: 1,
    pts: [
      [375, -1],
      [385, 39],
      [314, 75],
      [228, 137],
      [105, 184],
      [-28, 184],
      [-133, 137],
      [-190, 56],
      [-195, -39],
      [-163, -124],
      [-169, -183],
      [-220, -162],
      [-285, -142],
      [-353, -162],
      [-427, -215],
      [-532, -278],
      [-399, -269],
      [-285, -269],
      [-211, -305],
      [-142, -322],
      [-87, -276],
      [-84, -191],
      [-106, -107],
      [-82, -43],
      [-9, -79],
      [105, -77],
      [219, -47],
    ],
  }),
  T('coast-2', '跨海八字', '长桥冲向礁岛，再从立交下穿回来', {
    biome: 'coast',
    seed: 316,
    tod: 'dusk',
    weather: 'cloudy',
    laps: 1,
    pts: [
      [-116, -69],
      [-186, -305],
      [-344, -282],
      [-495, -183],
      [-429, 40],
      [-340, 33],
      [53, -104],
      [264, -45],
      [246, 44],
      [66, 247],
      [22, 287],
    ],
  }),
  T('alpine-1', '雪山环湖', '左手松林，右手冰川湖，坡长弯缓', {
    biome: 'alpine',
    seed: 367,
    tod: 'noon',
    weather: 'clear',
    laps: 1,
    pts: [
      [430, -345],
      [499, -118],
      [673, 82],
      [340, 334],
      [185, 192],
      [-136, 220],
      [-280, 104],
      [-172, -290],
      [42, -348],
      [241, -433],
    ],
  }),
  T('alpine-2', '云杉盘山道', '八个发卡弯连续爬升，点到点冲顶', {
    biome: 'alpine',
    seed: 229,
    closed: false,
    tod: 'dawn',
    weather: 'clear',
    laps: 1,
    pts: [
      [-431, 138],
      [-422, 11],
      [-482, -78],
      [-496, -149],
      [-494, -216],
      [-476, -276],
      [-466, -307],
      [-468, -326],
      [-489, -311],
      [-507, -281],
      [-536, -225],
      [-551, -197],
      [-566, -185],
      [-570, -210],
      [-561, -244],
      [-542, -304],
      [-533, -335],
      [-535, -354],
      [-555, -339],
      [-573, -308],
      [-602, -253],
      [-617, -224],
      [-633, -212],
      [-636, -237],
      [-627, -271],
      [-609, -331],
      [-599, -362],
      [-602, -381],
      [-622, -366],
      [-640, -336],
      [-669, -280],
      [-684, -252],
      [-699, -240],
      [-703, -265],
      [-694, -299],
      [-675, -359],
      [-666, -390],
      [-668, -409],
      [-688, -394],
      [-706, -363],
      [-735, -308],
      [-750, -279],
      [-766, -267],
      [-769, -292],
      [-763, -336],
      [-760, -421],
      [-740, -521],
      [-687, -596],
    ],
  }),
  T('autumn-1', '枫湖环线', '落叶铺满车道，逆光时整片林子会发亮', {
    biome: 'autumn',
    seed: 18,
    tod: 'dusk',
    weather: 'clear',
    laps: 1,
    pts: [
      [364, -214],
      [425, -17],
      [433, 169],
      [283, 433],
      [165, 554],
      [-108, 515],
      [-352, 424],
      [-220, 93],
      [-248, -122],
      [-53, -174],
      [118, -256],
    ],
  }),
  T('autumn-2', '雨中枫林', '路面湿滑，入弯前早点刹车', {
    biome: 'autumn',
    seed: 44,
    tod: 'noon',
    weather: 'rain',
    laps: 1,
    pts: [
      [-32, 104],
      [278, 154],
      [470, 27],
      [384, -143],
      [313, -224],
      [180, -371],
      [45, -230],
      [-89, 190],
      [-119, 378],
      [-290, 588],
      [-436, 501],
      [-475, 296],
      [-551, 105],
      [-363, -3],
    ],
  }),
  T('desert-1', '孤岩绕行', '绕着红色台地全速狂奔的短圈', {
    biome: 'desert',
    seed: 32,
    tod: 'dusk',
    weather: 'clear',
    laps: 2,
    pts: [
      [116, 147],
      [-64, -7],
      [-189, -67],
      [-255, -228],
      [-242, -409],
      [-179, -567],
      [-63, -551],
      [103, -476],
      [269, -214],
      [167, -24],
    ],
  }),
  T('desert-2', '峡谷砂石路', '钻过台地间的隘口，后轮会一直想往外滑', {
    biome: 'desert',
    seed: 2,
    tod: 'noon',
    weather: 'clear',
    surface: 'gravel',
    laps: 2,
    pts: [
      [46, 16],
      [-220, -55],
      [-309, -28],
      [-288, 83],
      [-202, 162],
      [-144, 261],
      [-72, 182],
      [21, -54],
      [66, -149],
      [139, -213],
      [248, -177],
      [317, -71],
      [253, 47],
      [183, 45],
    ],
  }),
  T('spring-1', '十里樱堤', '绕湖一圈，花瓣落在车筐里', {
    biome: 'spring',
    seed: 203,
    tod: 'dawn',
    weather: 'clear',
    laps: 1,
    pts: [
      [240, -441],
      [413, -521],
      [584, -340],
      [647, -86],
      [493, 27],
      [332, 139],
      [251, 194],
      [80, 153],
      [20, 108],
      [-35, -13],
      [-112, -148],
      [22, -289],
      [134, -469],
    ],
  }),
  T('spring-2', '灯笼夜巷', '石板路、月光和一路灯笼', {
    biome: 'spring',
    seed: 116,
    tod: 'night',
    weather: 'clear',
    surface: 'cobble',
    laps: 1,
    pts: [
      [198, -252],
      [197, -166],
      [188, -69],
      [218, 93],
      [23, 73],
      [-96, 194],
      [-195, 224],
      [-372, 66],
      [-209, -105],
      [-267, -232],
      [-223, -431],
      [-106, -309],
      [44, -422],
      [110, -318],
    ],
  }),
];

export const DOWNHILL = TRACKS.filter((t) => t.id === 'meadow-1' || t.id === 'fjord-1');

/** 按弯道限速与坡度估算熟练玩家骑完一圈的秒数 */
function lapTime(t, downhill = false, motor) {
  let s = 0;
  const speeds = motor ? t.motorVmax : t.vmax;
  for (let i = 0; i < t.n; i++) {
    const run = Math.min((i + 1) * t.ds, t.finishS) - Math.max(i * t.ds, t.startS);
    if (run <= 0) continue;
    const g = t.roadGrade[i];
    let pace = 12.6 * (1 - clamp(g * 4.2, -0.35, 0.55));
    // 内置速降沿用原奖牌标准。自定义路线可能接近平路，从平路巡航速度开始估算。
    if (downhill && t.def.drop == null) pace = 20 - g * 42;
    else if (downhill && g < 0) pace = 12.6 - g * 110;
    if (motor) {
      // 机车主要受弯道和动力限制，陡坡滑行仍可以超过平路巡航速度。
      const cruise = motor.limit * 0.88 * (1 - clamp(g * 1.45, -0.2, 0.55));
      pace = downhill && g < 0 ? Math.max(cruise, pace) : cruise;
    }
    s += (run * Math.hypot(1, g)) / Math.min(speeds[i] * 0.93, pace);
  }
  return s;
}
/** 计时赛的奖牌时间 [金, 银, 铜] */
export function medalTimes(t, laps, downhill = false, bike) {
  const distance = t.finishS - t.startS;
  const start = !downhill ? 3 : t.def.drop == null ? 17 : clamp(distance / 120, 5, 17);
  const ref = lapTime(t, downhill, MOTORS[bike]) * (t.closed ? laps : 1) + start;
  return [ref * 0.94, ref, ref * (downhill ? 1.13 : 1.08)];
}

export function trackStats(t) {
  let mg = 0,
    turns = 0,
    inTurn = false,
    hard = 0,
    br = 0;
  for (let i = 0; i < t.n; i++) {
    if (i * t.ds < t.startS || i * t.ds > t.finishS) continue;
    const k = Math.abs(t.k[i]);
    mg = Math.max(mg, Math.abs(t.roadGrade[i]));
    br += t.bridge[i];
    // 速降路线的长缓弯半径可达 150 米。用两个阈值防止一个弯被重复计数。
    if (k > 0.006 && !inTurn) {
      inTurn = true;
      turns++;
    } else if (k < 0.003) inTurn = false;
    if (k > 0.045) hard++;
  }
  const distance = t.finishS - t.startS;
  const km = distance / 1000;
  // 体力取决于爬升密度与里程。速降的控速难度取决于坡度，而非落差的绝对值。
  const factors = [
    [hard ? '急弯' : '连续弯道', (hard / t.n) * 9 + (turns / km) * 0.1, '入弯前减速，出弯再加速'],
    ['连续爬坡', (t.ascent / km) * 0.022, '缓坡匀速踩踏，陡坡再冲刺'],
    ['长距离', Math.min(1.2, Math.max(0, km - 3) / 9), '分段冲刺，留体力给后半程'],
    ['持续下坡', Math.max(0, t.drop / distance) * 14, '提前刹车，留出转弯距离'],
    ['陡坡', Math.max(0, mg - 0.08) * 9, '进坡前调整车速，避免急转'],
    [
      t.def.surface === 'gravel' ? '砂石路' : '石板路',
      { asphalt: 0, cobble: 0.7, gravel: 0.9 }[t.def.surface] || 0,
      '减少急转，保持车身稳定',
    ],
    ['雨天湿滑', t.def.weather === 'rain' ? 0.7 : 0, '提早减速，弯中轻打方向'],
  ].sort((a, b) => b[1] - a[1]);
  const level = clamp(Math.round(factors.reduce((sum, f) => sum + f[1], 0.7)), 1, 5);
  const reasons = factors
    .filter((f) => f[1] >= 0.35)
    .slice(0, 2)
    .map((f) => f[0]);
  if (t.def.weather === 'rain' && !reasons.includes('雨天湿滑')) reasons.push('雨天湿滑');
  return {
    len: t.len,
    distance,
    closed: t.closed,
    custom: t.def.drop != null,
    rideLength: t.rideLength,
    startY: t.startY,
    finishY: t.finishY,
    descent: t.descent,
    scaled: !!t.altitude,
    splits: t.splits.map((s) => s / t.len),
    time: lapTime(t),
    tube: t.tube,
    drop: t.drop,
    climb: t.ascent,
    grade: mg,
    turns,
    bridge: br / t.n,
    crossings: t.crossings.length,
    junctions: t.junctions.length,
    level,
    reasons: reasons.join('、') || '坡缓弯少',
    advice: reasons.length ? factors[0][2] : '适合练习转向和冲刺',
  };
}

/** 在给定地形上找一条合适的随机路线：优先陆地、贴近水岸、少量桥梁 */
export function goodRandom(fn, water, salt = Math.floor(Math.random() * 1e6)) {
  let best = null;
  for (let k = 0; k < 46; k++) {
    const a = salt + k * 1.7,
      R = [0, 140, 260, 360][k % 4],
      pts = randomTrack(salt * 7 + k, { cx: Math.cos(a) * R, cz: Math.sin(a) * R, size: [320, 380, 440, 500, 560][k % 5] });
    let wet = 0,
      shore = 0,
      n = 0,
      steep = 0,
      prev = null;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      for (let j = 0; j < 5; j++) {
        const x = p[0] + ((q[0] - p[0]) * j) / 5,
          z = p[1] + ((q[1] - p[1]) * j) / 5,
          h = fn(x, z);
        n++;
        if (water && h < 0.3) wet++;
        else if (water && Math.min(fn(x + 45, z), fn(x - 45, z), fn(x, z + 45), fn(x, z - 45)) < 0) shore++;
        if (prev !== null) steep += Math.max(0, Math.abs(h - prev) - 12);
        prev = h;
      }
    });
    let L = 0;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      L += Math.hypot(q[0] - p[0], q[1] - p[1]);
    });
    const s =
      -Math.abs(L - 2300) / 2600 +
      (water ? 2 * Math.min(shore / n, 0.4) - 3.2 * Math.max(0, wet / n - 0.12) : 0) -
      (steep / n) * 0.12 +
      ((k * 0.37) % 1) * 0.15;
    if (!best || s > best.s) best = { s, pts };
  }
  return best.pts;
}
