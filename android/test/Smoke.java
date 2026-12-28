package io.github.deepshawn.pelican;

import java.nio.*;
import java.nio.file.*;
import java.util.*;
import org.json.*;

public class Smoke {
  static byte[] read(String name) throws Exception {
    return Files.readAllBytes(Paths.get("build/assets", name));
  }

  static void check(boolean value, String message) {
    if (!value) throw new AssertionError(message);
  }

  static final float DT = 1f / 120;

  // The two rigid pieces must be aligned with the current head and jaw,
  // not with the last pose baked by the asset compiler.
  static void checkRig(String id, int bones) throws Exception {
    ByteBuffer b = ByteBuffer.wrap(read(id + ".bin")).order(ByteOrder.LITTLE_ENDIAN);
    for (int i = 0; i < 2; i++) {
      int n = b.getInt(), m = b.getInt();
      b.position(b.position() + (n + m) * 4);
    }
    check(b.remaining() == 25 * bones * 64, id + " clip length");
    float[] first = null;
    for (int i = 0; i < 25; i++) {
      float[] frame = Course.array(b, bones * 16);
      if (i == 0) first = frame;
      for (int k = 0; k < 32; k++)
        check(frame[8 * 16 + k] == frame[(bones - 2) * 16 + k], id + " head/jaw " + i);
      if (i == 18 || i == 24) check(!Arrays.equals(first, frame), id + " frozen pose");
    }
  }

  public static void main(String[] args) throws Exception {
    JSONObject db = new JSONObject(new String(read("catalog.json"), "UTF-8"));
    JSONArray list = db.getJSONArray("routes"), vehicles = db.getJSONArray("vehicles");
    check(list.length() == 14 && vehicles.length() == 7, "catalog");
    int bones = ByteBuffer.wrap(read("bird.bin")).order(ByteOrder.LITTLE_ENDIAN).getInt();
    for (int j = 0; j < vehicles.length(); j++)
      checkRig(vehicles.getJSONObject(j).getString("key"), bones);
    int runs = 0;
    for (int i = 0; i < list.length(); i++) {
      JSONObject item = list.getJSONObject(i);
      for (int t = 0; t <= (item.optBoolean("tunnel") ? 1 : 0); t++) {
        String name = item.getString("id") + (t == 1 ? "-tube" : "") + ".trk";
        Course c =
            new Course(
                ByteBuffer.wrap(read(name)).order(ByteOrder.LITTLE_ENDIAN),
                item.getString("biome"),
                i,
                "rain".equals(item.getString("weather")),
                t == 1);
        for (float f : c.data) check(Float.isFinite(f), name);
        for (int j = 0; j < 7; j++) {
          Ride.Spec spec = new Ride.Spec(vehicles.getJSONObject(j));
          Ride r = new Ride(c, spec, 1, 1);
          r.auto = true;
          boolean submerged = false;
          for (int f = 0; f < 120 * 850 && !r.finished; f++) {
            r.step(DT, 0, false, false, false, true);
            if (r.me.pos.y < 0 && c.at(r.me.s, Course.TUNNEL) > .5f) submerged = true;
          }
          check(
              r.finished && r.time > 0 && Float.isFinite(r.me.pos.y) && r.me.s >= c.finish,
              name + ":" + spec.name + " at " + r.me.s);
          check(!c.tube || submerged, "tunnel not traversed");
          check(r.postcards == 5, "missing cards");
          runs++;
        }
        System.out.println(name + " complete");
        if (i == 0) {
          for (int j = 0; j < 4; j++) {
            Ride r = new Ride(c, new Ride.Spec(vehicles.getJSONObject(j)), 0, 1);
            for (int k = 0; k < 250; k++) r.step(DT, 0, false, true, false, true);
            check(r.push && r.me.speed > 4 && r.stamina == 100, r.bike.key + " launch");
            if (r.bike.turbo) check(r.pressure > .15f, "turbo");
            if (r.bike.nitro || r.bike.ev) check(r.charge < .7f, "charge");
            float charge = r.charge;
            for (int k = 0; k < 500; k++) r.step(DT, 0, true, false, false, true);
            check(r.me.speed < .05f && !r.push, "brake " + r.me.speed);
            if (r.bike.ev) check(r.charge > charge, "regeneration");
            r.jump();
            r.jump();
            for (int k = 0; k < 120; k++) r.step(DT, 0, false, true, true, true);
            check(!r.push && r.me.height > 0 && r.stamina < 80, "continuous flapping");
          }
        }
      }
    }
    System.out.println("PASS " + runs + " rides");
  }
}
