package io.github.deepshawn.pelican;

import java.util.*;
import java.util.regex.*;
import org.json.*;

// Version 1.0 stored indices into ordered tables. Keep those indices stable
// even if the current game later adds more vehicles or reorders the tracks.
final class Legacy {
  static final String[] BIKES = {"moto", "electric", "turbo", "nitro", "road", "gravel", "retro"};
  static final String[] BIKE_LABELS = {"摩托车", "电动车", "涡轮摩托车", "氮气加速摩托车", "疾风公路", "砺石越野", "海风复古"};
  static final String[] TRACKS = {
    "coast-1",
    "lagoon-1",
    "meadow-1",
    "fjord-1",
    "pelican",
    "coast-2",
    "alpine-1",
    "alpine-2",
    "autumn-1",
    "autumn-2",
    "desert-1",
    "desert-2",
    "spring-1",
    "spring-2"
  };
  static final String[] NAMES = {
    "灯塔海岸线", "双岛回廊", "金野飞驰", "雪线坠海", "鹈鹕环线", "跨海八字", "雪山环湖", "云杉盘山道", "枫湖环线", "雨中枫林", "孤岩绕行",
    "峡谷砂石路", "十里樱堤", "灯笼夜巷"
  };
  static final String[] CLOCK = {"", "dawn", "noon", "dusk", "night"};
  static final String[] MODES = {"free", "race", "trial", "downhill"};
  static final String[] EVENTS = {"休闲骑行", "竞速", "计时赛", "速降"};
  static final String[] LEVELS = {"轻松", "标准", "困难", "传奇"};
  private static final Pattern SCORE =
      Pattern.compile("time\\.([a-z0-9-]+)\\.trk\\.([1-3])\\.([0-6])(?:\\.([0-3]))?");

  static String migrate(Map<String, ?> prefs) throws JSONException {
    JSONObject p = new JSONObject(prefs);
    if (!p.has("bike")) return "{}";
    int mode = p.optInt("mode"), route = p.optInt("route");
    String id = TRACKS[route];
    JSONObject me =
        new JSONObject()
            .put("bike", BIKES[p.optInt("bike")])
            .put("species", p.optInt("bird"))
            .put("paint", p.optInt("paint", 2));
    JSONObject last =
        new JSONObject()
            .put("mode", mode == 0 ? "free" : "race")
            .put("sub", mode == 0 ? "race" : MODES[mode])
            .put("track", id)
            .put("level", p.optInt("level", 1))
            .put("items", true)
            .put("laps", 1)
            .put("ai", 3);
    JSONObject options =
        new JSONObject()
            .put("track", id)
            .put("tunnel", p.optBoolean("tube"))
            .put("tod", CLOCK[p.optInt("clock")]);
    JSONObject settings =
        new JSONObject()
            .put("master", p.optBoolean("sound", true) ? .8 : 0)
            .put("postcardPopup", p.optBoolean("hints", true));
    return new JSONObject()
        .put("settings", settings)
        .put("last", last)
        .put("me", me)
        .put("options", options)
        .toString();
  }

  // Keep v1.0 times separate. Steering and timing rules differ from current records.
  static List<String> scores(Map<String, ?> prefs) {
    List<String> lines = new ArrayList<>();
    for (Map.Entry<String, ?> e : prefs.entrySet()) {
      Matcher m = SCORE.matcher(e.getKey());
      if (!m.matches() || !(e.getValue() instanceof Integer)) continue;
      int index = Arrays.asList(TRACKS).indexOf(m.group(1).replace("-tube", ""));
      if (index < 0) continue;
      int ms = (int) e.getValue();
      String title = NAMES[index] + (m.group(1).endsWith("-tube") ? " · 水下隧道" : "");
      String type =
          EVENTS[Integer.parseInt(m.group(2))]
              + (m.group(4) == null ? "" : " · " + LEVELS[Integer.parseInt(m.group(4))]);
      lines.add(
          String.format(
              Locale.ROOT,
              "%s   %d:%02d.%03d\n%s · %s",
              title,
              ms / 60000,
              ms / 1000 % 60,
              ms % 1000,
              BIKE_LABELS[Integer.parseInt(m.group(3))],
              type));
    }
    Collections.sort(lines);
    return lines;
  }
}
