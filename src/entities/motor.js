// 机车沿用骑手的轮轴、转向轴和鞍座基准。几何体按车架、前叉、前后轮分别合批。
import * as THREE from 'three';
import { TAU } from '../core/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const black = [0.021, 0.026, 0.033],
  rubber = [0.012, 0.014, 0.017],
  steel = [0.4, 0.44, 0.48],
  alloy = [0.7, 0.72, 0.75],
  gun = [0.069, 0.082, 0.094],
  brass = [0.83, 0.432, 0.083],
  red = [1, 0.018, 0.008],
  led = [0.82, 0.98, 1],
  cyan = [0.02, 0.85, 1],
  blue = [0.018, 0.16, 0.88],
  leather = [0.117, 0.046, 0.024],
  white = [1, 1, 1];

// 车壳放样，每一截依次给出纵向位置、中心高、半宽、半高。圆角截面减少反光断面。
function shell(b, rows, color, slot = 0, metal = 0.42, rough = 0.26, exp = 0.67) {
  const P = [],
    I = [],
    n = 16;
  const round = (x) => Math.sign(x) * Math.abs(x) ** exp;
  for (const [i, [z, y, w, h]] of rows.entries()) {
    for (let j = 0; j < n; j++) {
      const a = (TAU * j) / n;
      P.push(w * round(Math.cos(a)), y + h * round(Math.sin(a)), z);
      const A = i * n + j,
        B = i * n + ((j + 1) % n);
      if (i) I.push(A - n, B - n, A, B - n, B, A);
    }
  }
  const last = (rows.length - 1) * n;
  for (let j = 1; j < n - 1; j++) I.push(0, j + 1, j, last, last + j, last + j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  b.add(g, color, metal, rough, slot);
}

function oval(b, x, y, z, w, h, d, color, metal = 0.45, rough = 0.3, slot = 0, em = 0) {
  b.add(new THREE.SphereGeometry(1, 18, 10).scale(w, h, d).translate(x, y, z), color, metal, rough, slot, em);
}
function tube(b, path, r, c, m = 0.7, rough = 0.28, slot = 0, sides = 10) {
  b.tube(
    path.map((p) => V(...p)),
    r,
    c,
    m,
    rough,
    slot,
    sides,
  );
}
function ring(b, x, y, z, r, w, color, slot = 0, em = 0) {
  b.add(new THREE.TorusGeometry(r, w, 6, 40).rotateY(Math.PI / 2).translate(x, y, z), color, 0.66, 0.28, slot, em);
}
function fender(b, z, w, start, end) {
  const points = [];
  for (let i = 0; i <= 21; i++) {
    const a = start + ((end - start) * i) / 21;
    points.push(V(0, 0.3 + 0.322 * Math.cos(a), z + 0.322 * Math.sin(a)));
  }
  b.tube(points, 0.017, white, 0.48, 0.25, 1, 12, w / 0.017);
}

export function motorWheel(b, spec, front) {
  const electric = spec.electric === true;
  const t = spec.tire * (front ? 0.82 : 1);
  const rim = 0.3 - 1.22 * t,
    profile = [];
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16 - 0.5) * 3.8;
    profile.push([0.3 - t * (1 - Math.cos(a)), t * Math.sin(a)]);
  }
  b.latheX(profile, 60, rubber, 0, 0.71);
  b.latheX(
    [
      [rim - 0.016, -0.72 * t],
      [rim - 0.006, -0.92 * t],
      [rim + 0.006, -0.9 * t],
      [rim + 0.006, 0.9 * t],
      [rim - 0.006, 0.92 * t],
      [rim - 0.016, 0.72 * t],
      [rim - 0.016, -0.72 * t],
    ],
    48,
    gun,
    0.76,
    0.23,
  );
  const hub = electric && !front ? 0.125 : 0.048;
  b.latheX(
    [
      [0, -0.056],
      [hub * 0.88, -0.056],
      [hub, -0.04],
      [hub, 0.04],
      [hub * 0.88, 0.056],
      [0, 0.056],
    ],
    32,
    gun,
    0.77,
    0.26,
  );
  for (const side of [-1, 1]) {
    ring(b, side * t * 0.923, 0, 0, rim - 0.001, 0.0034, electric ? cyan : white, electric ? 0 : 1, electric ? 0.46 : 0);
    ring(b, 0.056 * side, 0, 0, hub * 0.76, 0.005, steel);
    // 胎肩斜纹
    for (let i = 0; i < 36; i++) {
      const a = (i * TAU) / 36;
      const g = new THREE.BoxGeometry(t * 0.45, 0.003, 0.006)
        .rotateZ(-side * 0.56)
        .rotateY(0.52 * side)
        .translate(side * t * 0.52, 0.3 - t * 0.15, 0)
        .rotateX(a);
      b.add(g, black, 0, 0.8);
    }
  }
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6;
    const p = (r, phi) => [0, r * Math.sin(a + phi), r * Math.cos(a + phi)];
    tube(b, [p(hub * 0.7, 0), p(rim * 0.66, 0.14), p(rim, 0.25)], [0.022, 0.016, 0.013], steel, 0.82);
    if (!electric) tube(b, [p(rim * 0.64, 0.14), p(rim, -0.08)], 0.009, gun);
  }
  // 打孔刹车盘与盘芯螺栓
  const x = front ? -0.068 : 0.064;
  if (front || !electric) {
    const radius = front ? 0.147 : 0.118;
    b.latheX(
      [
        [radius * 0.56, x],
        [radius, x],
        [radius, x + 0.007],
        [radius * 0.56, x + 0.007],
        [radius * 0.56, x],
      ],
      40,
      steel,
      0.74,
      0.36,
    );
    for (let j = 0; j < 18; j++) {
      const a = (j * TAU) / 18;
      for (const r of j % 3 === 0 ? [0.65, 0.89] : [0.89]) {
        const hole = r > 0.7;
        const p = V(x, radius * r * Math.cos(a), radius * r * Math.sin(a));
        b.latheX(
          [
            [0, -0.002],
            [0.006, -0.002],
            [0.006, 0.009],
            [0, 0.009],
          ],
          6,
          hole ? rubber : brass,
          hole ? 0 : 0.69,
          0.42,
          0,
          0,
          p,
        );
      }
    }
  } else {
    ring(b, 0.058, 0, 0, 0.082, 0.009, cyan, 0, 0.5);
    ring(b, -0.058, 0, 0, 0.082, 0.009, cyan, 0, 0.5);
  }
  return b.build();
}

// 随转向一起运动的叉管、灯组、后视镜与握把。
export function motorFork(b, type, spec) {
  const ev = type === 'electric',
    sport = type === 'turbo' || type === 'nitro';
  const { x, y, z } = spec.grip;
  fender(b, -0.5, spec.tire + 0.02, -1.08, 0.76);
  for (const d of [-1, 1]) {
    const a = d * 0.096;
    tube(
      b,
      [
        [a, 0.28, -0.5],
        [a, 0.67, -0.355],
        [a, 0.772, -0.32],
      ],
      0.021,
      alloy,
    );
    tube(
      b,
      [
        [a, 0.31, -0.49],
        [a, 0.46, -0.438],
      ],
      0.029,
      gun,
    );
    tube(
      b,
      [
        [a, 0.514, -0.414],
        [a, 0.77, -0.32],
      ],
      0.029,
      sport ? brass : steel,
    );
    tube(
      b,
      [
        [0, 0.754, -0.323],
        [d * 0.104, 0.766, -0.325],
        [d * (x - 0.075), y - 0.007, z - 0.018],
        [d * (x + 0.054), y, z],
      ],
      0.014,
      gun,
    );
    tube(
      b,
      [
        [d * (x - 0.048), y - 0.003, z - 0.013],
        [d * (x + 0.052), y, z],
      ],
      0.021,
      rubber,
      0,
      0.75,
    );
    tube(
      b,
      [
        [d * (x - 0.067), y, z - 0.011],
        [d * (x - 0.052), y, z - 0.062],
        [d * (x + 0.053), y - 0.018, z - 0.046],
      ],
      0.005,
      alloy,
    );
    tube(
      b,
      [
        [d * (x - 0.065), y, z - 0.01],
        [d * x, y + 0.102, z - 0.065],
        [d * (x + 0.046), y + 0.127, z - 0.077],
      ],
      0.008,
      gun,
    );
    oval(b, d * (x + 0.045), y + 0.134, z - 0.078, 0.057, 0.036, 0.019, black);
    oval(b, d * (x + 0.045), y + 0.134, z - 0.071, 0.05, 0.03, 0.016, steel, 0.94, 0.12);
    b.box(0.045, 0.023, 0.04, V(d * 0.15, 0.69, -0.473), brass, 0.36, 0.2, 0, null, 0.75);
  }
  b.box(0.039, 0.074, 0.054, V(-0.08, 0.37, -0.397), red, 0.52, 0.27, 0, [-0.28, 0, 0]);
  tube(
    b,
    [
      [-0.112, 0.749, -0.326],
      [0.112, 0.749, -0.326],
    ],
    0.025,
    black,
  );
  b.box(0.142, 0.065, 0.046, V(0, 0.808, -0.375), black, 0.37, 0.27, 0, [-0.65, 0, 0]);
  b.box(0.12, 0.046, 0.007, V(0, 0.827, -0.353), cyan, 0.26, 0.18, 0, [-0.65, 0, 0], 0.6);
  if (sport) {
    shell(
      b,
      [
        [-0.678, 0.7, 0.061, 0.018],
        [-0.571, 0.738, 0.185, 0.09],
        [-0.464, 0.757, 0.214, 0.112],
        [-0.385, 0.718, 0.129, 0.056],
      ],
      white,
      1,
    );
    shell(
      b,
      [
        [-0.602, 0.777, 0.08, 0.011],
        [-0.526, 0.85, 0.133, 0.027],
        [-0.397, 0.935, 0.119, 0.019],
        [-0.374, 0.94, 0.102, 0.005],
      ],
      gun,
      0,
      0.75,
      0.14,
    );
    for (const d of [-1, 1]) {
      b.box(0.129, 0.039, 0.055, V(d * 0.092, 0.724, -0.605), black, 0.32, 0.21, 0, [0, -d * 0.61, d * 0.22]);
      b.box(
        0.116,
        0.02,
        0.048,
        V(d * 0.092, 0.727, -0.619),
        type === 'turbo' ? led : cyan,
        0.23,
        0.18,
        0,
        [0, -d * 0.61, d * 0.22],
        2.4,
      );
    }
  } else if (ev) {
    shell(
      b,
      [
        [-0.51, 0.802, 0.076, 0.084],
        [-0.436, 0.706, 0.164, 0.158],
        [-0.343, 0.652, 0.155, 0.191],
        [-0.264, 0.504, 0.134, 0.145],
        [-0.162, 0.292, 0.118, 0.054],
      ],
      white,
      1,
    );
    oval(b, 0, 0.797, -0.501, 0.109, 0.059, 0.035, gun);
    oval(b, 0, 0.799, -0.515, 0.096, 0.04, 0.027, led, 0.28, 0.14, 0, 2);
    for (const d of [-1, 1])
      tube(
        b,
        [
          [d * 0.137, 0.845, -0.443],
          [d * 0.154, 0.715, -0.46],
          [d * 0.139, 0.559, -0.36],
        ],
        0.009,
        white,
        0.44,
        0.3,
        2,
      );
  } else {
    tube(
      b,
      [
        [0, 0.723, -0.389],
        [0, 0.723, -0.53],
      ],
      [0.077, 0.091],
      gun,
    );
    tube(
      b,
      [
        [0, 0.723, -0.518],
        [0, 0.723, -0.546],
      ],
      0.094,
      alloy,
      0.74,
      0.2,
      0,
      28,
    );
    oval(b, 0, 0.723, -0.543, 0.083, 0.083, 0.028, led, 0.34, 0.13, 0, 2.4);
    b.box(0.15, 0.01, 0.018, V(0, 0.72, -0.569), gun, 0.67, 0.27);
  }
  return b.build();
}

// 发动机与冷却鳍片，车架两侧留出膝盖和脚踏的空间。
function engine(b, turbo) {
  shell(
    b,
    [
      [-0.213, 0.38, 0.074, 0.09],
      [-0.161, 0.372, 0.121, 0.169],
      [0.033, 0.34, 0.116, 0.149],
      [0.103, 0.322, 0.078, 0.09],
    ],
    gun,
    0,
    0.7,
    0.31,
  );
  b.latheX(
    [
      [0, -0.128],
      [0.088, -0.125],
      [0.103, -0.09],
      [0.103, 0.09],
      [0.088, 0.125],
      [0, 0.128],
    ],
    28,
    steel,
    0.75,
    0.32,
    0,
    0,
    V(0, 0.326, -0.016),
  );
  for (const d of [-1, 1]) {
    ring(b, 0.128 * d, 0.326, -0.016, 0.063, 0.007, gun);
    ring(b, 0.128 * d, 0.326, -0.016, 0.045, 0.002, alloy);
    tube(
      b,
      [
        [d * 0.076, 0.478, -0.178],
        [d * 0.088, 0.408, -0.197],
        [d * 0.092, 0.234, -0.146],
        [d * 0.101, 0.177, -0.082],
        [d * 0.12, 0.178, 0.15],
        [d * 0.141, 0.273, 0.334],
      ],
      0.021,
      brass,
    );
    tube(
      b,
      [
        [d * 0.062, 0.656, -0.311],
        [d * 0.105, 0.511, -0.066],
        [d * 0.097, 0.286, 0.063],
        [d * 0.069, 0.642, 0.367],
      ],
      0.024,
      white,
      0.54,
      0.29,
      2,
    );
  }
  for (let i = 0; i < 7; i++)
    b.box(0.237, 0.009, 0.113, V(0, 0.413 + i * 0.017, -0.113 - i * 0.004), steel, 0.78, 0.32, 0, [-0.22, 0, 0]);
  if (turbo) {
    // 涡壳、进气叶片和绕过缸体的增压管
    b.latheX(
      [
        [0, 0.102],
        [0.101, 0.121],
        [0.093, 0.17],
        [0, 0.17],
      ],
      28,
      gun,
      0.7,
      0.21,
      0,
      0,
      V(0, 0.426, -0.128),
    );
    ring(b, 0.167, 0.426, -0.128, 0.071, 0.025, steel);
    for (let i = 0; i < 9; i++) {
      const a = (i * TAU) / 9;
      b.box(0.018, 0.011, 0.043, V(0.174, 0.426 + 0.025 * Math.sin(a), -0.128 + 0.025 * Math.cos(a)), alloy, 0.8, 0.22, 0, [
        -a + 0.47,
        0,
        0,
      ]);
    }
    tube(
      b,
      [
        [0.162, 0.49, -0.117],
        [0.168, 0.493, -0.215],
        [0.148, 0.557, -0.264],
        [0.105, 0.67, -0.23],
      ],
      0.027,
      brass,
    );
    for (let i = 0; i < 5; i++)
      b.box(0.235, 0.012, 0.069, V(0, 0.426 + i * 0.024, -0.233 - i * 0.009), black, 0.53, 0.4, 0, [-0.27, 0, 0]);
  }
}

export function motorFrame(b, type, spec) {
  const ev = type === 'electric',
    nitro = type === 'nitro',
    turbo = type === 'turbo',
    sport = nitro || turbo;
  const tail = ev ? 0.648 : sport ? 0.59 : 0.625;
  fender(b, 0.4, spec.tire + 0.012, -0.69, 1.26);
  for (const d of [-1, 1]) {
    const x = d * 0.105;
    tube(
      b,
      [
        [x, 0.339, 0.009],
        [x, 0.313, 0.285],
        [x, 0.3, 0.408],
      ],
      [0.041, 0.032, 0.022],
      gun,
    );
    tube(
      b,
      [
        [x, 0.324, 0.379],
        [x, 0.624, 0.252],
      ],
      0.018,
      alloy,
    );
    for (let i = 0; i < 8; i++)
      tube(
        b,
        [
          [x, 0.418 + 0.021 * i, 0.34 - 0.009 * i],
          [x, 0.427 + 0.021 * i, 0.336 - 0.009 * i],
        ],
        0.032,
        ev ? steel : brass,
      );
    tube(
      b,
      [
        [x, 0.32, 0.4],
        [x, 0.3, 0.4],
      ],
      0.021,
      steel,
    );
    if (!ev) {
      tube(
        b,
        [
          [d * 0.072, 0.258, 0.016],
          [d * 0.204, 0.258, 0.016],
        ],
        0.015,
        steel,
      );
      tube(
        b,
        [
          [d * 0.144, 0.257, 0.016],
          [d * 0.207, 0.257, 0.016],
        ],
        0.019,
        rubber,
        0,
        0.67,
      );
    }
  }
  if (ev) {
    shell(
      b,
      [
        [-0.282, 0.32, 0.12, 0.081],
        [-0.205, 0.241, 0.166, 0.054],
        [0.017, 0.235, 0.165, 0.049],
        [0.129, 0.29, 0.133, 0.069],
      ],
      white,
      1,
    );
    b.box(0.348, 0.025, 0.292, V(0, 0.288, -0.081), rubber, 0, 0.86);
    shell(
      b,
      [
        [-0.015, 0.463, 0.085, 0.115],
        [0.047, 0.474, 0.148, 0.163],
        [0.184, 0.476, 0.185, 0.174],
        [0.488, 0.538, 0.19, 0.137],
        [tail, 0.578, 0.098, 0.072],
      ],
      white,
      1,
    );
    for (const d of [-1, 1]) {
      b.box(0.008, 0.03, 0.31, V(0.185 * d, 0.507, 0.34), white, 0.45, 0.36, 2, [-0.18, 0, 0]);
      b.box(0.013, 0.014, 0.165, V(0.187 * d, 0.507, 0.364), cyan, 0.2, 0.21, 0, [-0.18, 0, 0], 1);
      tube(
        b,
        [
          [d * 0.14, 0.629, 0.391],
          [d * 0.149, 0.726, 0.531],
          [d * 0.12, 0.727, 0.621],
          [0, 0.727, 0.65],
        ],
        0.012,
        alloy,
      );
    }
    shell(
      b,
      [
        [0.002, 0.656, 0.071, 0.024],
        [0.065, 0.657, 0.13, 0.048],
        [0.409, 0.664, 0.158, 0.051],
        [0.558, 0.668, 0.116, 0.041],
        [0.58, 0.674, 0.082, 0.02],
      ],
      leather,
      0,
      0,
      0.65,
    );
  } else {
    engine(b, turbo);
    // 油箱、侧导流板和分体后座
    shell(
      b,
      [
        [-0.354, 0.619, 0.061, 0.068],
        [-0.282, 0.657, 0.136, 0.137],
        [-0.147, 0.642, 0.155, 0.144],
        [-0.041, 0.635, 0.109, 0.086],
        [0.075, 0.629, 0.082, 0.042],
      ],
      white,
      1,
      0.47,
      0.23,
      sport ? 0.58 : 0.9,
    );
    shell(
      b,
      [
        [-0.029, 0.616, 0.077, 0.043],
        [0.096, 0.59, 0.108, 0.065],
        [0.252, 0.61, 0.118, 0.055],
        [0.427, 0.665, 0.139, 0.063],
        [tail, 0.69, 0.067, 0.029],
      ],
      white,
      1,
    );
    shell(
      b,
      [
        [0.012, 0.68, 0.068, 0.019],
        [0.089, 0.671, 0.099, 0.032],
        [0.186, 0.672, 0.12, 0.036],
        [0.352, 0.707, 0.118, 0.036],
        [0.501, 0.724, 0.1, 0.025],
        [tail - 0.02, 0.723, 0.056, 0.014],
      ],
      sport ? black : leather,
      0,
      0.02,
      0.72,
    );
    for (const d of [-1, 1]) {
      tube(
        b,
        [
          [0.128 * d, 0.618, -0.29],
          [0.155 * d, 0.637, -0.174],
          [0.144 * d, 0.643, -0.097],
          [0.11 * d, 0.665, -0.04],
        ],
        0.01,
        white,
        0.46,
        0.21,
        2,
      );
      // 排气筒留出后轮间隙
      const x = 0.154 * d;
      tube(
        b,
        [
          [0.12 * d, 0.179, 0.139],
          [x, 0.282, 0.292],
          [x, 0.389, 0.589],
        ],
        [0.021, 0.026, 0.046],
        steel,
      );
      tube(
        b,
        [
          [x, 0.291, 0.316],
          [x, 0.305, 0.354],
          [x, 0.41, 0.648],
        ],
        [0.038, 0.053, 0.05],
        sport ? gun : alloy,
      );
      tube(
        b,
        [
          [x, 0.394, 0.603],
          [x, 0.411, 0.653],
        ],
        0.051,
        steel,
      );
      tube(
        b,
        [
          [x, 0.411, 0.651],
          [x, 0.417, 0.669],
        ],
        0.039,
        nitro ? blue : rubber,
        0.2,
        0.72,
      );
      tube(
        b,
        [
          [x, 0.416, 0.668],
          [x, 0.418, 0.673],
        ],
        0.032,
        rubber,
      );
      if (nitro) {
        // 双蓝瓶与金色阀门
        const n = d * 0.157;
        tube(
          b,
          [
            [n, 0.569, 0.271],
            [n, 0.574, 0.315],
            [n, 0.612, 0.603],
            [n, 0.615, 0.635],
          ],
          [0.025, 0.048, 0.048, 0.026],
          blue,
          0.61,
          0.18,
          0,
          16,
        );
        for (const z of [0.366, 0.545])
          tube(
            b,
            [
              [n, 0.575 + 0.13 * (z - 0.315), z],
              [n, 0.577 + 0.13 * (z - 0.315), z + 0.016],
            ],
            0.05,
            alloy,
          );
        tube(
          b,
          [
            [n, 0.615, 0.626],
            [n, 0.617, 0.655],
          ],
          0.02,
          brass,
        );
        tube(
          b,
          [
            [n, 0.617, 0.655],
            [n, 0.623, 0.684],
            [n, 0.65, 0.695],
            [d * 0.074, 0.69, 0.566],
          ],
          0.007,
          cyan,
        );
        b.box(0.013, 0.019, 0.1, V(d * 0.203, 0.596, 0.451), led, 0.42, 0.28, 0, [-0.13, 0, 0], 0.38);
      }
      if (sport) {
        const cover = new THREE.BoxGeometry(0.045, 0.135, 0.231)
          .rotateX(-0.39)
          .rotateY(-0.09 * d)
          .translate(d * 0.132, 0.571, -0.209);
        b.add(cover, white, 0.4, 0.21, 1);
        for (let i = 0; i < 3; i++)
          b.box(0.016, 0.066, 0.014, V(d * 0.159, 0.56, -0.206 - i * 0.026), gun, 0.66, 0.25, 0, [-0.48, 0, 0]);
        if (turbo)
          tube(
            b,
            [
              [d * 0.096, 0.61, 0.107],
              [d * 0.151, 0.644, 0.279],
              [d * 0.18, 0.7, 0.49],
              [d * 0.118, 0.707, 0.62],
            ],
            [0.017, 0.036, 0.032, 0.006],
            white,
            0.51,
            0.23,
            2,
          );
      }
    }
  }
  const h = ev ? 0.599 : 0.674;
  b.box(0.183, 0.06, 0.058, V(0, h, tail - 0.003), gun, 0.48, 0.36);
  for (const d of [-1, 1]) {
    const len = ev ? 0.083 : 0.069;
    b.box(len, 0.026, 0.022, V(d * 0.041, h, tail + 0.027), red, 0.14, 0.18, 0, [0, 0, sport ? d * 0.24 : 0], 2.1);
    b.box(0.031, 0.024, 0.04, V(d * 0.119, h - 0.011, tail), brass, 0.3, 0.2, 0, null, 0.78);
  }
  tube(
    b,
    [
      [0, h - 0.037, tail - 0.04],
      [0, h - 0.081, 0.71],
    ],
    0.02,
    gun,
  );
  b.box(0.119, 0.057, 0.01, V(0, h - 0.09, 0.716), white, 0.42, 0.32, 0, [-0.35, 0, 0]);
  for (const d of [-1, 0, 1]) b.box(0.019, 0.022, 0.013, V(0.027 * d, h - 0.091, 0.72), gun, 0.33, 0.44, 0, [-0.35, 0, 0]);
  return b.build();
}

// 排气口局部坐标下的一对渐隐蓝焰，随车身侧倾和转向。只在氮气实际喷射时提交。
export function exhaustPlumes() {
  const g = new THREE.CylinderGeometry(0.002, 0.041, 1, 12, 1, true);
  g.translate(0, 0.5, 0).rotateX(Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: `varying vec2 vUV;
      void main(){vUV=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 vUV;
      void main(){
        float t=vUV.y;
        vec3 c=mix(vec3(1.8,3.5,4.),vec3(.12,.54,2.8),smoothstep(0.,.57,t));
        gl_FragColor=vec4(c,(1.-t)*(1.-.29*t));
      }`,
  });
  const m = new THREE.InstancedMesh(g, material, 2);
  for (const [i, d] of [-1, 1].entries()) m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(d * 0.154, 0.418, 0));
  m.position.z = 0.672;
  m.frustumCulled = false;
  m.visible = false;
  return m;
}
