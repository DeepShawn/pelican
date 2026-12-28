package io.github.deepshawn.pelican;

import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public final class HostTest {
  private static void check(boolean valid, String label) {
    if (!valid) throw new AssertionError(label);
  }

  public static void main(String[] args) throws Exception {
    HashMap<String, Object> p = new HashMap<>();
    check(Legacy.migrate(p).equals("{}"), "clean install");
    p.put("bike", 3);
    p.put("paint", 5);
    p.put("bird", 2);
    p.put("route", 1);
    p.put("tube", true);
    p.put("mode", 2);
    p.put("sound", false);
    p.put("hints", false);
    p.put("time.lagoon-1-tube.trk.2.3", 92340);
    p.put("time.pelican.trk.1.2.1", 43101);
    JSONObject state = new JSONObject(Legacy.migrate(p));
    check(state.getJSONObject("me").getString("bike").equals("nitro"), "old vehicle");
    check(
        state.getJSONObject("me").getInt("paint") == 5
            && state.getJSONObject("me").getInt("species") == 2,
        "old paint/species");
    check(
        state.getJSONObject("options").getBoolean("tunnel")
            && state.getJSONObject("last").getString("track").equals("lagoon-1"),
        "old track");
    check(
        !state.getJSONObject("settings").getBoolean("postcardPopup")
            && state.getJSONObject("settings").getDouble("master") == 0,
        "old settings");
    check(
        Legacy.scores(p).size() == 2 && Legacy.scores(p).get(0).contains("1:32.340"),
        "old results");
    System.out.println("PASS 1.0 migration");
    for (String s :
        new String[] {
          "127.0.0.1:1234",
          "0.0.0.0:80",
          "192.168.000.12:8080",
          "9.9.9.9:80",
          "example.com:80",
          "10.1.1.1:70000",
          "172.32.2.3:1134",
          "172.16.0.1:8080/other"
        }) check(Relay.target(s, "ABCDE", true) == null, "invalid server address " + s);
    check(
        Relay.target("192.168.1.10:8080", "ABCDE", true)
            .getRawQuery()
            .equals("room=ABCDE&create=1"),
        "local connection");
    check(Relay.target("192.168.1.10:8080", "A&create=1", false) == null, "room format");
    System.out.println("PASS relay validation");
    if (args.length > 0) testRelay(args[0]);
  }

  static class Peer {
    final BlockingQueue<String> queue = new LinkedBlockingQueue<>();
    final Relay relay =
        new Relay(
            (id, type, value) -> {
              if (type.equals("data")) queue.offer(value);
            });

    JSONObject await(String kind) throws Exception {
      String s = queue.poll(10, TimeUnit.SECONDS);
      check(s != null, "timeout waiting for " + kind);
      JSONObject m = new JSONObject(s);
      check(m.getString("k").equals(kind), "expected " + kind + " got " + s);
      return m;
    }
  }

  static void testRelay(String endpoint) throws Exception {
    Peer a = new Peer(), b = new Peer();
    try {
      check(a.relay.open(1, endpoint, "TEST8", true), "create room");
      String owner = a.await("hi").getString("id");
      check(b.relay.open(2, endpoint, "TEST8", false), "join room");
      check(b.await("hi").getString("host").equals(owner), "same lobby");
      String peer = a.await("join").getString("id");
      b.relay.send(2, new JSONObject().put("k", "m").put("d", "ready").toString());
      JSONObject notice = a.await("m");
      check(notice.getString("f").equals(peer) && notice.getString("d").equals("ready"), "relay");
      a.relay.stop(1);
      check(b.await("leave").getString("host").equals(peer), "owner migration");
      System.out.println("PASS Java Android relay -> server.mjs -> Java Android relay");
    } finally {
      a.relay.shutdown();
      b.relay.shutdown();
    }
  }
}
