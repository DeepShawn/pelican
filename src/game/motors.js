// 轮上功率（W）、最大牵引力（N）、整车质量（kg），以及普通 / 强化挡的断油速度（m/s）。
// 断油只收掉驱动力，坡道重力、尾流和道具仍按实际速度计算。
export const MOTORS = {
  moto: {
    name: '摩托车',
    desc: '均衡街车，按住强制降挡提速',
    action: '降挡加速',
    mass: 132,
    cda: 1.46,
    mu: 1.1,
    roll: 1.7,
    off: 0.93,
    turn: 0.95,
    tire: 0.063,
    bar: [0.244, 0.867, -0.305],
    stats: { speed: 3.6, grip: 4.5, accel: 3.7, off: 3 },
    watts: 17400,
    force: 945,
    limit: 31,
    extra: 0.4,
    high: 36,
  },
  electric: {
    name: '电动车',
    desc: '电机起步快，刹车回充加速电量',
    action: '电驱加速',
    mass: 84,
    cda: 1.61,
    mu: 1.05,
    roll: 1.48,
    off: 1.08,
    turn: 1.1,
    tire: 0.052,
    bar: [0.236, 0.91, -0.279],
    stats: { speed: 2.8, grip: 4, accel: 4.6, off: 2 },
    watts: 8800,
    force: 967,
    limit: 21.5,
    extra: 0.44,
    high: 26,
    electric: true,
    duration: 5,
    recharge: 16,
    delay: 0.35,
  },
  turbo: {
    name: '涡轮摩托车',
    desc: '持续给油建立涡压，按住超增压',
    action: '超增压',
    mass: 158,
    cda: 1.23,
    mu: 1.13,
    roll: 1.8,
    off: 1.34,
    turn: 0.87,
    tire: 0.074,
    bar: [0.244, 0.813, -0.359],
    stats: { speed: 4.6, grip: 4.4, accel: 4.2, off: 1.5 },
    watts: 16700,
    force: 899,
    limit: 33,
    extra: 0.62,
    high: 48,
  },
  nitro: {
    name: '氮气加速摩托车',
    desc: '按住喷射 3.2 秒，松开自动补气',
    action: '氮气喷射',
    mass: 149,
    cda: 1.32,
    mu: 1.12,
    roll: 1.75,
    off: 1.3,
    turn: 0.9,
    tire: 0.077,
    bar: [0.25, 0.829, -0.337],
    stats: { speed: 5, grip: 4, accel: 5, off: 1.5 },
    watts: 18100,
    force: 997,
    limit: 32,
    extra: 2.5,
    high: 55,
    duration: 3.2,
    recharge: 9,
    delay: 1.2,
  },
};
export const isMotor = (key) => typeof key === 'string' && Object.hasOwn(MOTORS, key);
export const validBike = (key) => (isMotor(key) || ['road', 'gravel', 'retro'].includes(key) ? key : 'road');

// 电容、氮气和涡压独立于扑翼体力。刹车切断驱动，空中与水上不能喷射。
export function driveForce(s, dt, speed, throttle, brake, sprint) {
  const m = s.bike;
  const contact = !s.air && !s.afloat;
  const electric = m.electric;
  const turbo = s.bikeKey === 'turbo';
  const braking = brake > 0.1;
  const load = contact && !braking ? throttle : 0;
  const active = sprint && load > 0.1 && !s.depleted;
  s.sprinting = active;
  if (m.duration) {
    if (active) {
      s.charge = Math.max(0, s.charge - dt / m.duration);
      s.rechargeDelay = m.delay;
      if (s.charge < 1e-9) {
        s.charge = 0;
        s.depleted = true;
      }
    } else {
      s.rechargeDelay = Math.max(0, s.rechargeDelay - dt);
      const regen = electric && contact && braking ? brake * Math.min(1, speed / 9) * 0.24 : 0;
      s.charge = Math.min(1, s.charge + dt * (regen + (s.rechargeDelay ? 0 : 1 / m.recharge)));
      // 一直按住时等充满再启动，避免耗尽后反复短促喷射。
      if (s.charge >= (sprint ? 1 : 0.2)) s.depleted = false;
    }
  }
  // 涡轮随负载和车速起压，收油时泄压更快。基础增压无需按键。
  let gain = active ? m.extra : 0;
  let limit = active ? m.high : m.limit;
  if (turbo) {
    const target = load * Math.min(1, speed / 13);
    s.pressure += (target - s.pressure) * (1 - Math.exp(-dt * (target > s.pressure ? 1.35 : 4.6)));
    gain = (0.65 + gain) * s.pressure;
    limit = m.limit + (active ? m.high - m.limit : 8) * s.pressure;
  }
  const motor = Math.min(m.force * (1 + gain * 0.73), (m.watts * (1 + gain)) / Math.max(speed, 1));
  // 最后 8% 的转速区间平滑减小扭矩，不钳制车速。
  const cut = Math.min(1, Math.max(0, (limit - speed) / (0.08 * limit)));
  const force = motor * cut * cut * (3 - 2 * cut);
  return s.air || braking ? 0 : throttle * (s.afloat ? 290 : force) * s.skill * (s.blown > 0 ? 0.45 : 1);
}
