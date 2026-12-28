package io.github.deepshawn.pelican;

import static io.github.deepshawn.pelican.Course.*;
import static java.lang.Math.*;

import org.json.JSONObject;

/** Distance along the route is horizontal. Speed is measured along the slope in m/s. */
final class Ride {
  static final class Spec {
    final String key, name, desc, action;
    final float mass,
        drag,
        mu,
        rolling,
        limit,
        high,
        extra,
        force,
        watts,
        duration,
        delay,
        recharge;
    final boolean motor, ev, turbo, nitro;

    Spec(JSONObject j) {
      key = j.optString("key");
      name = j.optString("name");
      desc = j.optString("desc");
      action = j.optString("action", "冲刺");
      motor = j.optBoolean("motor");
      ev = key.equals("electric");
      turbo = key.equals("turbo");
      nitro = key.equals("nitro");
      mass = motor ? 77 + num(j, "mass") : 84;
      drag = num(j, "cda");
      mu = num(j, "mu");
      rolling = num(j, "roll");
      limit = num(j, "limit");
      high = num(j, "high");
      extra = num(j, "extra");
      force = num(j, "force");
      watts = num(j, "watts");
      duration = num(j, "duration");
      delay = num(j, "delay");
      recharge = num(j, "recharge");
    }

    static float num(JSONObject j, String k) {
      return (float) j.optDouble(k, 0);
    }
  }

  static final class Rider {
    final Point pos = new Point();
    float s, side, speed, yaw, lean, height, vy, phase, wheel;

    void place(Course c) {
      pos.get(c, s, side);
    }
  }

  final Rider me = new Rider();
  final Rider[] rivals = {new Rider(), new Rider(), new Rider()};
  final Spec bike;
  final Course c;
  final boolean[] taken;
  final int mode;
  float time, stamina = 100, pressure, charge = 1, delay, control, slide, air, wing, flap, repeat;
  float countdown, rate, top, bonus, stun, grace, noteT, off, travel, fishFlash;
  int fish, rank = 1, gate, postcards;
  boolean finished, locked, tired, push, wet, auto, flapHeld;
  String message = "";
  final boolean bots;
  final float aiSkill;

  Ride(Course course, Spec vehicle, int mode, int level) {
    c = course;
    bike = vehicle;
    this.mode = mode;
    bots = mode == 1;
    aiSkill = .78f + .075f * level;
    countdown = mode == 0 ? 0 : 3;
    taken = new boolean[c.fish.length / 3];
    me.s = c.start;
    me.place(c);
    for (int i = 0; i < rivals.length; i++) {
      Rider r = rivals[i];
      r.s = c.start + (i - 1) * 3;
      r.side = (i == 1 ? 1 : -1) * 1.65f;
      r.place(c);
    }
  }

  void note(String text) {
    message = text;
    noteT = 1.8f;
  }

  void center() {
    me.side = 0;
    me.speed = min(6, me.speed);
    slide = stun = me.yaw = me.height = me.vy = 0;
    me.place(c);
    grace = 1;
    note("已回到赛道");
  }

  void jump() {
    if (stun > 0 || countdown > 0) return;
    if (me.height < .01f && me.vy <= 0) {
      me.vy = 3.35f;
      me.height = .01f;
      air = 0;
      flapHeld = false;
    } else {
      flapHeld = true;
      repeat = 0;
    }
  }

  float engine(
      float dt,
      float v,
      float throttle,
      boolean brake,
      boolean boost,
      boolean contact,
      float grip) {
    push = boost && contact && !brake && throttle > .1f && !(bike.motor ? locked : tired);
    if (bike.motor && bike.duration > 0) {
      if (push) {
        charge = max(0, charge - dt / bike.duration);
        delay = bike.delay;
        if (charge < .00001f) {
          locked = true;
          charge = 0;
        }
      } else {
        delay = max(0, delay - dt);
        float regen = bike.ev && brake && contact ? min(1, v / 9) * .24f : 0;
        charge = min(1, charge + dt * (regen + (delay > 0 ? 0 : 1 / bike.recharge)));
        if (charge >= (boost ? 1 : .2f)) locked = false;
      }
    }
    if (me.height <= 0)
      stamina = bound(stamina + dt * (!bike.motor && push ? -12.5f : 8.5f), 0, 100);
    if (stamina < .5f) tired = true;
    if (stamina > 28) tired = false;
    if (!bike.motor) {
      if (me.height > 0) return 0;
      float watts = push ? 990 : 372 * (1 + 1.25f * (1 - smooth((v - 3.5f) / 6)));
      return throttle * min(watts / max(2, v), push ? 405 : 300);
    }
    float gain = push ? bike.extra : 0, limit = push ? bike.high : bike.limit;
    if (bike.turbo) {
      float t = contact ? throttle * min(1, v / 13) : 0;
      pressure += (t - pressure) * (1 - (float) exp(-dt * (t > pressure ? 1.35 : 4.6)));
      gain = (.65f + gain) * pressure;
      limit = bike.limit + (push ? bike.high - bike.limit : 8) * pressure;
    }
    if (me.height > 0) return 0;
    if (wet) return throttle * 290;
    float power = min(bike.force * (1 + gain * .73f), bike.watts * (1 + gain) / max(1, v));
    return throttle * min(grip * bike.mass * 9.81f, power * smooth((limit - v) / (.08f * limit)));
  }

  void step(float dt, float steer, boolean brake, boolean boost, boolean hold, boolean throttleOn) {
    if (finished) return;
    if (countdown > 0) {
      countdown = max(0, countdown - dt);
      return;
    }
    time += dt;
    grace = max(0, grace - dt);
    bonus = max(0, bonus - dt);
    noteT = max(0, noteT - dt);
    fishFlash = max(0, fishFlash - dt);
    Rider p = me;
    float s = p.s, v = p.speed, grade = c.at(s, GRADE), curvature = c.at(s, K);
    boolean airborne = p.height > 0;
    boolean rail = c.at(s, BRIDGE) > .2f || c.at(s, TUNNEL) > .1f;
    float margin = c.width - .42f;
    wet = !rail && abs(p.side) > c.width + 1.2f && p.pos.y <= c.tide + .08f;
    float grip = c.grip * bike.mu * (c.rain ? .80f : 1);
    float safe = c.at(s, LIMIT) * (c.rain ? .82f : 1);
    if (auto) {
      steer = bound(-p.side * .56f, -1, 1);
      brake = v > min(bike.motor ? 24 : 12, safe * .88f) + .5f;
      throttleOn = true;
      boost = false;
    }
    if (stun > 0) {
      stun = max(0, stun - dt);
      brake = true;
      steer = 0;
      if (stun == 0) {
        grace = 2;
        note("原地起身");
      }
    }
    float throttle = brake || !throttleOn ? 0 : 1;
    float force = engine(dt, v, throttle, brake, boost, !airborne && !wet, grip);
    float scale = (float) sqrt(1 + grade * grade), alt = max(0, p.pos.y);
    float g = 9.81f / (1 + alt / 6371000) / (1 + alt / 6371000);
    float drag = .6f * (float) exp(-alt / 8500) * (push ? .28f : .335f) * bike.drag;
    float roll = abs(p.side) > c.width ? .044f : c.rolling * bike.rolling;
    float a = (force - (drag + (wet ? 3.2f : 0)) * v * v) / bike.mass + (bonus > 0 ? 4 : 0);
    if (!airborne) a -= g * (grade + roll * min(1, 2 * v)) / scale;
    if (brake && !airborne)
      a -= max((bike.motor ? .85f : .64f) * grip * g, abs(g * grade / scale) + 1.5f);
    p.speed = max(0, v + a * dt);
    rate = (p.speed - v) / dt;
    top = max(top, p.speed);
    // Assisted steering follows the road tangent. Lateral grip still limits fast turns.
    control += (steer - control) * min(1, dt * 8);
    float excess = max(0, v * v * abs(curvature) - g * grip);
    float drift = bound(-signum(curvature) * excess * .29f, -6, 6);
    float lateral = control * min(7, 1 + v * .34f) + drift;
    if (auto) lateral = control * 4;
    slide += (lateral - slide) * min(1, dt * (airborne ? 1.8f : 7));
    slide = bound(slide, -v * .66f, v * .66f);
    p.yaw = -(float) atan2(slide, max(2, v));
    float target = bound((float) atan(curvature * v * v / 9.81) + control * .32f, -.83f, .83f);
    p.lean += (target - p.lean) * min(1, dt * 5);
    p.side += slide * dt;
    if (rail && abs(p.side) > margin) {
      p.side = signum(p.side) * margin;
      slide *= -.28f;
      p.speed *= 1 - .35f * dt;
    }
    float roadDistance = (float) sqrt(max(0, p.speed * p.speed - slide * slide));
    float ds = roadDistance * dt / scale;
    p.s += ds;
    travel += p.speed * dt;
    p.phase += min(14, v * 1.12f) * dt * throttle;
    p.wheel += v * dt / .30f;
    if (p.s >= c.finish) {
      if (mode == 0 && c.closed) {
        p.s -= c.length;
        java.util.Arrays.fill(taken, false);
        gate = 0;
      } else {
        p.s = c.finish;
        finished = true;
        push = false;
      }
    }
    p.place(c);
    if (!airborne) {
      for (int j = 0; j < c.ramps.length; j += 5) {
        float d = c.ramps[j], rampOffset = c.ramps[j + 2] * .5f;
        if (s < d + rampOffset
            && p.s >= d + rampOffset
            && abs(p.side - c.ramps[j + 1]) < c.ramps[j + 3] / 2) {
          p.height = .82f;
          p.vy = min(6, 2 + v * .14f);
          air = 0;
          break;
        }
      }
    }
    if (p.height > 0) {
      air += dt;
      repeat -= dt;
      if (!hold) flapHeld = false;
      if (flapHeld && repeat <= 0 && stamina >= 7) {
        stamina -= 7;
        p.vy = min(5, p.vy + 2.5f);
        repeat = .22f;
        flap = .22f;
      }
      p.vy -= g * (hold && p.vy < 0 ? .43f : 1) * dt;
      p.height += p.vy * dt;
      if (p.height < 0) {
        p.height = p.vy = 0;
        flapHeld = false;
      }
      if (c.at(s, TUNNEL) > .1f && p.height > 2.3f) {
        p.height = 2.3f;
        p.vy = min(0, p.vy);
      }
    }
    flap = max(0, flap - dt);
    wing += ((p.height > 0 && (hold || flap > 0) ? 1 : 0) - wing) * min(1, dt * 9);
    if (abs(p.side) > c.width) {
      off += dt;
      if (grace <= 0 && stun <= 0 && p.height < 1) {
        for (int j = 0; j < c.trees.length; j += 4) {
          float dx = p.pos.x - c.trees[j], dz = p.pos.z - c.trees[j + 1];
          if (dx * dx + dz * dz < .59f) {
            stun = 1.05f;
            p.speed = slide = 0;
            note("撞树了，稍后在这里继续");
            break;
          }
        }
      }
    } else off = 0;
    if (!finished) {
      for (int j = 0; j < taken.length; j++) {
        if (!taken[j]
            && abs(p.s - c.fish[j * 3]) < 1.05f
            && abs(p.side - c.fish[j * 3 + 1]) < 1.25f
            && abs(p.height + .8f - c.fish[j * 3 + 2]) < 1.5f) {
          taken[j] = true;
          fish++;
          fishFlash = .22f;
          if (fish % 10 == 0) {
            bonus = 1.8f;
            note("集齐 10 条小鱼 · 顺风加速");
          }
        }
      }
      if (gate < 5 && p.s >= c.start + (gate + .55f) * (c.finish - c.start) / 5) {
        gate++;
        postcards++;
      }
    }
    rank = 1;
    if (bots)
      for (int i = 0; i < rivals.length; i++) {
        Rider r = rivals[i];
        float limit =
            min(
                c.at(r.s, LIMIT) * (c.rain ? .82f : 1),
                bike.motor ? bike.limit + (bike.turbo ? 6 : 1) : 12.5f);
        float desired = limit * aiSkill * (.91f + .052f * i);
        r.speed =
            bound(
                desired,
                max(0, r.speed - 7 * dt),
                r.speed + dt * (bike.motor ? 3.8f : 1.6f) * aiSkill);
        float rg = c.at(r.s, GRADE);
        r.s += r.speed * dt / (float) hypot(1, rg);
        r.side = bound((i - 1) * 1.72f + .38f * (float) sin(time * .62 + i), -margin, margin);
        r.wheel += r.speed * dt / .30f;
        r.phase += min(14, r.speed * 1.12f) * dt;
        r.lean = bound((float) atan(c.at(r.s, K) * r.speed * r.speed / 9.81), -.77f, .77f);
        r.place(c);
        if (r.s > p.s) rank++;
      }
  }
}
