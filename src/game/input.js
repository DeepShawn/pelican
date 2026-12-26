// 输入：键盘、触屏、手柄统一成一份指令。
import { clamp } from '../core/math.js';

export class Input {
  constructor(el) {
    this.keys = new Set();
    this.hit = new Set();
    this.jumpPresses = 0;
    this.el = el;
    this.touch = { steer: 0, thr: 0, brk: 0, sprint: 0, jump: 0, hold: 0, active: false };
    this.pad = null;
    this.padPrev = [];
    this.drag = { x: 0, y: 0, on: false, wheel: 0 };
    this.enabled = true;
    this.last = 'key';
    this.gyro = { on: false, v: 0 };
    const typing = (e) => /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '');
    addEventListener('keydown', (e) => {
      if (typing(e)) return;
      if (!e.repeat) {
        if (e.code === 'Space') this.jumpPresses++;
        this.hit.add(e.code);
        this.onKey?.(e);
      }
      this.keys.add(e.code);
      this.last = 'key';
      if (this.enabled && /^(Arrow|Space|Tab)/.test(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      this.hit.clear();
      this.jumpPresses = this.touch.jump = this.touch.hold = 0;
      this.touch.steer = 0;
    });
    let px = 0,
      py = 0,
      id = null;
    el.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      px = e.clientX;
      py = e.clientY;
      this.drag.on = true;
      try {
        el.setPointerCapture(id);
      } catch {
        /* 忽略 */
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      this.drag.x += e.clientX - px;
      this.drag.y += e.clientY - py;
      px = e.clientX;
      py = e.clientY;
    });
    const up = (e) => {
      if (e.pointerId === id) {
        id = null;
        this.drag.on = false;
      }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener(
      'wheel',
      (e) => {
        this.drag.wheel += e.deltaY;
        e.preventDefault();
      },
      { passive: false },
    );
    addEventListener('deviceorientation', (e) => {
      if (!this.gyro.on || e.gamma == null) return;
      const o = screen.orientation?.angle || 0;
      const v = o === 90 ? e.beta : o === 270 || o === -90 ? -e.beta : e.gamma;
      this.gyro.v = clamp(v / 28, -1, 1);
    });
  }
  key(...c) {
    return c.some((k) => this.keys.has(k));
  }
  pressed(...c) {
    return c.some((k) => this.hit.has(k));
  }
  /** 每帧调用一次，返回指令；一次性按键由 pressed 读取，帧末调用 flush */
  read() {
    const k = (...a) => this.key(...a),
      t = this.touch;
    let steer = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0),
      thr = k('KeyW', 'ArrowUp') ? 1 : 0,
      brk = k('KeyS', 'ArrowDown') ? 1 : 0,
      spr = k('ShiftLeft', 'ShiftRight') ? 1 : 0,
      jump = this.jumpPresses,
      hold = k('Space') ? 1 : 0,
      tuck = k('ControlLeft', 'KeyX') ? 1 : 0;
    let use = this.pressed('KeyE', 'Enter'),
      back = k('KeyV');
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let g = null;
    for (const p of pads)
      if (p && p.connected && p.mapping === 'standard') {
        g = p;
        break;
      }
    this.padHit = [];
    if (g) {
      const b = (i) => g.buttons[i]?.pressed,
        h = (i) => b(i) && !this.padPrev[i];
      const ax = Math.abs(g.axes[0]) > 0.12 ? (g.axes[0] - Math.sign(g.axes[0]) * 0.12) / 0.88 : 0;
      if (ax) {
        steer = ax;
        this.last = 'pad';
      }
      if (b(14)) steer = -1;
      if (b(15)) steer = 1;
      thr = Math.max(thr, g.buttons[7]?.value || 0);
      brk = Math.max(brk, g.buttons[6]?.value || 0);
      if (b(5) || b(10)) spr = 1;
      if (h(0)) jump++;
      if (b(0)) hold = 1;
      if (h(2) || h(1)) use = true;
      if (b(4)) back = true;
      for (let i = 0; i < 17; i++)
        if (h(i)) {
          this.padHit.push(i);
          this.last = 'pad';
        }
      this.padPrev = g.buttons.map((q) => q.pressed);
      this.pad = g;
    }
    if (t.active) {
      steer = steer || (this.gyro.on ? this.gyro.v : t.steer);
      thr = Math.max(thr, t.thr);
      brk = Math.max(brk, t.brk);
      spr = spr || t.sprint;
      hold = hold || t.hold;
      if (t.jump) {
        jump += t.jump;
        t.jump = 0;
      }
      if (t.use) {
        use = true;
        t.use = 0;
      }
    }
    return {
      steer: clamp(steer, -1, 1),
      throttle: brk > 0.1 ? 0 : thr,
      brake: brk,
      sprint: !!spr,
      jump: !!jump,
      jumpPresses: jump,
      hold: !!hold,
      tuck: !!tuck,
      use,
      back,
      reverse: brk > 0.5,
    };
  }
  rumble(s = 0.5, ms = 120) {
    try {
      this.pad?.vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: s, weakMagnitude: s * 0.6 });
    } catch {
      /* 忽略 */
    }
    if (this.touch.active && navigator.vibrate && ms > 60)
      try {
        navigator.vibrate(Math.min(60, ms * s));
      } catch {
        /* 忽略 */
      }
  }
  flush() {
    this.hit.clear();
    this.jumpPresses = 0;
    this.drag.x = this.drag.y = this.drag.wheel = 0;
  }
}
