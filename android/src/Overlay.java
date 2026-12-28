package io.github.deepshawn.pelican;

import static io.github.deepshawn.pelican.Course.*;
import static io.github.deepshawn.pelican.Game.*;
import static java.lang.Math.*;

import android.app.Activity;
import android.graphics.*;
import android.view.*;
import java.io.File;
import java.util.*;
import org.json.*;

final class Overlay extends View {
  static final int INK = 0xff102b34,
      DUSK = 0xff35575e,
      TEAL = 0xff076972,
      SEA = 0xff348a90,
      SUN = 0xffffb624,
      PAPER = 0xfff7f3e7,
      WHITE = 0xffffffff,
      MUTED = 0xff5b7174,
      SAND = 0xffe5e2d6,
      GLASS = 0xc6122c35,
      CORAL = 0xffd64b32,
      MINT = 0xff70edd7;
  final Paint pen = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
  final Typeface bold = Typeface.create("sans-serif-medium", Typeface.BOLD);
  final Typeface normal = Typeface.create("sans-serif", Typeface.NORMAL);
  final Typeface digits = Typeface.create("sans-serif-condensed", Typeface.BOLD);
  final Path path = new Path();
  final Game g;
  Canvas can;
  float sx, w, h;

  final Activity activity;

  static class Target {
    final float l, t, r, b;
    final Runnable action;

    Target(float x, float y, float a, float c, Runnable r) {
      l = x;
      t = y;
      this.r = x + a;
      b = y + c;
      action = r;
    }

    boolean inside(float x, float y) {
      return x >= l && x < r && y >= t && y < b;
    }
  }

  final ArrayList<Target> hits = new ArrayList<>();
  int steerId = -1, gasId = -1, boostId = -1, brakeId = -1, wingId = -1, rotateId = -1;
  float downX, knob = 0;
  Bitmap card;
  File[] photos = new File[0];
  int index;

  Overlay(Activity a, Game game) {
    super(a);
    activity = a;
    g = game;
    setFocusable(true);
    setClickable(true);
  }

  void fill(int c) {
    pen.setStyle(Paint.Style.FILL);
    pen.setColor(c);
  }

  void rect(float x, float y, float a, float b, float rad, int c) {
    fill(c);
    can.drawRoundRect(x, y, x + a, y + b, rad, rad, pen);
  }

  void dot(float x, float y, float r, int c) {
    fill(c);
    can.drawCircle(x, y, r, pen);
  }

  void rule(float a, float b, float x, float y, float thickness, int color) {
    fill(color);
    pen.setStrokeWidth(thickness);
    pen.setStrokeCap(Paint.Cap.ROUND);
    can.drawLine(a, b, x, y, pen);
  }

  void text(
      String s,
      float x,
      float y,
      float size,
      int color,
      Typeface type,
      Paint.Align align,
      float max) {
    fill(color);
    pen.setTypeface(type);
    pen.setTextAlign(align);
    pen.setTextSize(size);
    if (max > 0 && pen.measureText(s) > max) pen.setTextSize(size * max / pen.measureText(s));
    can.drawText(s, x, y, pen);
  }

  void label(String s, float x, float y, float size, int color) {
    text(s, x, y, size, color, bold, Paint.Align.LEFT, 0);
  }

  void small(String s, float x, float y, float size, int color) {
    text(s, x, y, size, color, normal, Paint.Align.LEFT, 0);
  }

  void center(String s, float x, float y, float size, int color) {
    text(s, x, y, size, color, bold, Paint.Align.CENTER, 0);
  }

  void end(String s, float x, float y, float size, int color) {
    text(s, x, y, size, color, bold, Paint.Align.RIGHT, 0);
  }

  void num(String s, float x, float y, float size, int color) {
    text(s, x, y, size, color, digits, Paint.Align.LEFT, 0);
  }

  void click(float x, float y, float a, float b, Runnable action) {
    hits.add(new Target(x, y, a, b, action));
  }

  void button(String s, float x, float y, float a, float b, int bg, int fg, Runnable action) {
    rect(x, y, a, b, 10, bg);
    text(s, x + a / 2, y + b / 2 + 7, 21, fg, bold, Paint.Align.CENTER, a - 12);
    click(x, y, a, b, action);
  }

  void chevron(float x, float y, int dir, int col) {
    rule(x - 5 * dir, y - 9, x + 4 * dir, y, 3, col);
    rule(x + 4 * dir, y, x - 5 * dir, y + 9, 3, col);
  }

  void launch(String s, float x, float y, float a, Runnable action) {
    rect(x, y, a, 59, 12, SUN);
    label(s, x + 22, y + 38, 25, INK);
    rule(x + a - 59, y + 30, x + a - 26, y + 30, 3, INK);
    chevron(x + a - 30, y + 30, 1, INK);
    click(x, y, a, 59, action);
  }

  static String distance(float s) {
    return String.format(Locale.ROOT, "%.2f km", max(0, s) / 1000);
  }

  static String watch(float t) {
    return String.format(
        Locale.ROOT, "%d:%02d.%d", (int) t / 60, (int) t % 60, (int) (t * 10) % 10);
  }

  void panel(float size) {
    fill(PAPER);
    path.reset();
    path.moveTo(0, 0);
    path.lineTo(size + 44, 0);
    path.lineTo(size, h);
    path.lineTo(0, h);
    path.close();
    can.drawPath(path, pen);
    rule(size + 44, 0, size, h, 5, SUN);
  }

  void mark(float x, float y) {
    for (int i = 0; i < 3; i++)
      rule(x + i * 10, y + 4, x + 5 + i * 10, y - 7, 5, i == 2 ? CORAL : SUN);
  }

  void heading(String s) {
    rect(28, 20, 48, 44, 10, SAND);
    chevron(52, 42, -1, INK);
    click(21, 10, 67, 62, () -> g.go(HOME));
    label(s, 92, 54, 31, INK);
  }

  void modeRow() {
    String[] items = {"休闲", "竞速", "计时", "速降"};
    rect(42, 197, 354, 49, 11, SAND);
    for (int i = 0; i < 4; i++) {
      final int m = i;
      float x = 45 + 87 * i;
      if (i == g.mode) rect(x, 200, 87, 43, 9, INK);
      center(items[i], x + 43, 229, 20, i == g.mode ? WHITE : DUSK);
      click(x, 197, 87, 49, () -> g.changeMode(m));
    }
  }

  void home() {
    panel(430);
    button("返回完整版", w - 162, 22, 138, 44, GLASS, WHITE, activity::finish);
    mark(46, 49);
    text("TOUR  DE  PELICAN", 88, 55, 18, TEAL, digits, Paint.Align.LEFT, 0);
    can.save();
    can.skew(-.09f, 0);
    text("环鹕赛", 50, 149, 86, INK, bold, Paint.Align.LEFT, 325);
    can.restore();
    modeRow();
    JSONObject t = g.track();
    rect(42, 263, 354, 83, 11, WHITE);
    label(t.optString("name"), 57, 297, 23, INK);
    small(
        distance(t.optInt("distance"))
            + "   ·   难度 "
            + t.optInt("level")
            + "/5"
            + (g.course.tube ? "   ·   水下隧道" : ""),
        57,
        326,
        17,
        MUTED);
    chevron(368, 305, 1, TEAL);
    click(42, 261, 354, 87, () -> g.go(TRACKS));
    launch(g.mode == 0 ? "开始骑行" : "开始" + MODES[g.mode], 42, 363, 354, g::start);
    button("车库", 42, 440, 112, 50, INK, WHITE, () -> g.go(GARAGE));
    button("明信片", 163, 440, 112, 50, SAND, INK, this::album);
    button("设置", 284, 440, 112, 50, SAND, INK, () -> g.go(SETTINGS));
    float x = .74f * w;
    rect(x - 152, h - 78, 304, 50, 25, GLASS);
    dot(x - 124, h - 53, 9, paintColor(g.paint));
    center(g.bikes[g.vehicle].name + "  ·  " + g.species[g.bird], x, h - 46, 19, WHITE);
    chevron(x + 126, h - 53, 1, WHITE);
    click(x - 152, h - 78, 304, 50, () -> g.go(GARAGE));
  }

  int paintColor(int index) {
    float[] p = g.color[index];
    return Color.rgb((int) (255 * sqrt(p[0])), (int) (255 * sqrt(p[1])), (int) (255 * sqrt(p[2])));
  }

  void garage() {
    panel(446);
    heading("车库");
    for (int i = 0; i < 7; i++) {
      final int id = i;
      float y = 80 + i * 49;
      boolean selected = id == g.vehicle;
      rect(30, y, 388, 44, 9, selected ? SUN : WHITE);
      num("0" + (i + 1), 45, y + 29, 18, selected ? INK : SEA);
      label(g.bikes[i].name, 82, y + 30, 21, INK);
      end(g.bikes[i].action, 400, y + 29, 16, selected ? INK : MUTED);
      click(
          30,
          y,
          388,
          48,
          () -> {
            g.vehicle = id;
            g.save();
          });
    }
    label("涂装", 32, 459, 19, INK);
    for (int i = 0; i < 8; i++) {
      final int id = i;
      float x = 109 + i * 41;
      dot(x, 452, 18, i == g.paint ? INK : SAND);
      dot(x, 452, 14, paintColor(i));
      click(
          x - 19,
          431,
          38,
          42,
          () -> {
            g.paint = id;
            g.save();
          });
    }
    label("鹈鹕", 32, 509, 19, INK);
    button(
        "‹",
        90,
        480,
        52,
        43,
        SAND,
        INK,
        () -> {
          g.bird = (g.bird + 5) % 6;
          g.save();
        });
    center(g.species[g.bird], 251, 509, 20, INK);
    button(
        "›",
        366,
        480,
        52,
        43,
        SAND,
        INK,
        () -> {
          g.bird = (g.bird + 1) % 6;
          g.save();
        });
    float x = w * .74f;
    rect(x - 202, h - 95, 404, 74, 14, GLASS);
    center(g.bikes[g.vehicle].name + "  /  " + g.paints[g.paint], x, h - 65, 20, SUN);
    text(g.bikes[g.vehicle].desc, x, h - 39, 17, WHITE, normal, Paint.Align.CENTER, 374);
  }

  void tracks() {
    can.drawColor(PAPER);
    heading("选择路线");
    JSONObject t = g.tracks[g.chooser];
    float a = w * .53f;
    rect(30, 82, a, 405, 18, 0xff153e46);
    mark(58, 113);
    label("路线  " + (g.chooser + 1) + " / " + g.tracks.length, 103, 118, 18, WHITE);
    map(t, 61, 138, a - 60, 297, false);
    small(t.optBoolean("closed") ? "环形赛道" : "点对点赛道", 57, 463, 18, MINT);
    end(g.mode == 3 ? "速降专项赛" : MODES[g.mode], a + 6, 463, 18, WHITE);
    float x = a + 61, b = w - x - 34;
    label(t.optString("name"), x, 133, 36, INK);
    text(t.optString("note"), x, 169, 18, MUTED, normal, Paint.Align.LEFT, b);
    num(distance(t.optInt("distance")), x, 219, 31, TEAL);
    end("落差 " + t.optInt("drop") + " m", w - 34, 217, 20, INK);
    rule(x, 239, w - 34, 239, 2, SAND);
    label("难度 " + t.optInt("level") + " / 5", x, 273, 20, INK);
    text(t.optString("advice"), w - 34, 273, 17, MUTED, normal, Paint.Align.RIGHT, b - 125);
    if (t.optBoolean("tunnel"))
      button(
          "水下隧道   " + (g.pendingTube ? "开启" : "关闭"),
          x,
          296,
          b,
          48,
          g.pendingTube ? TEAL : SAND,
          g.pendingTube ? WHITE : INK,
          () -> g.pendingTube = !g.pendingTube);
    else small("累计爬升 " + t.optInt("climb") + " m", x, 324, 19, MUTED);
    button("上一条", x, 363, b * .48f, 49, SAND, INK, () -> g.select(-1));
    button("下一条", x + b * .52f, 363, b * .48f, 49, SAND, INK, () -> g.select(1));
    launch(
        "选用路线",
        x,
        428,
        b,
        () -> {
          g.selected = g.chooser;
          g.tube = g.pendingTube;
          g.loadRoute();
          g.go(HOME);
        });
  }

  void settings() {
    panel(460);
    heading("设置");
    String[] levels = {"轻松", "标准", "困难", "传奇"};
    String[][] rows = {
      {"时段", TIMES[g.clock]},
      {"电脑对手", levels[g.level]},
      {"给油", g.controls ? "手动" : "自动"},
      {"音效", g.audio ? "开启" : "关闭"},
      {"明信片提示", g.hints ? "开启" : "关闭"}
    };
    for (int i = 0; i < rows.length; i++) {
      float y = 83 + i * 64;
      label(rows[i][0], 33, y + 32, 21, INK);
      final int k = i;
      button(
          rows[i][1] + "   ›",
          231,
          y,
          199,
          49,
          SAND,
          INK,
          () -> {
            switch (k) {
              case 0:
                g.clock = (g.clock + 1) % 5;
                break;
              case 1:
                g.level = (g.level + 1) % 4;
                break;
              case 2:
                g.controls = !g.controls;
                break;
              case 3:
                g.audio = !g.audio;
                break;
              default:
                g.hints = !g.hints;
            }
            g.save();
          });
    }
    small("左侧滑动转向，右侧长按加速或刹车。", 32, 430, 18, DUSK);
    small("点击翅膀起跳，空中再按住可连续扑翼。", 32, 463, 18, DUSK);
    small("Android   ·   2.0.0    /    经典骑行", 32, 513, 16, MUTED);
  }

  void album() {
    File[] all = g.album.listFiles();
    photos = all == null ? new File[0] : all;
    Arrays.sort(photos, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
    index = 0;
    loadCard();
    g.go(ALBUM);
  }

  void loadCard() {
    if (photos.length > 0) card = BitmapFactory.decodeFile(photos[index].getPath());
  }

  void gallery() {
    can.drawColor(PAPER);
    heading("明信片");
    if (card == null) {
      center("骑过沿途的取景点，明信片会自动保存在这里", w / 2, 268, 23, TEAL);
      return;
    }
    float hh = 355, ww = hh * card.getWidth() / card.getHeight();
    rect((w - ww) / 2 - 12, 72, ww + 24, hh + 24, 6, WHITE);
    can.drawBitmap(card, null, new RectF((w - ww) / 2, 84, (w + ww) / 2, 84 + hh), null);
    center((index + 1) + "  /  " + photos.length, w / 2, 498, 20, INK);
    button(
        "上一张",
        w / 2 - 235,
        465,
        140,
        49,
        SAND,
        INK,
        () -> {
          index = (index + photos.length - 1) % photos.length;
          loadCard();
        });
    button(
        "下一张",
        w / 2 + 95,
        465,
        140,
        49,
        SAND,
        INK,
        () -> {
          index = (index + 1) % photos.length;
          loadCard();
        });
  }

  void map(JSONObject track, float x, float y, float a, float b, boolean live) {
    JSONArray pts = track.optJSONArray("preview");
    float x0 = 99999, x1 = -99999, z0 = 99999, z1 = -99999;
    for (int i = 0; i < pts.length(); i += 3) {
      int u = pts.optInt(i), v = pts.optInt(i + 1);
      x0 = min(x0, u);
      x1 = max(x1, u);
      z0 = min(z0, v);
      z1 = max(z1, v);
    }
    float scale = min(a / (x1 - x0 + 1), b / (z1 - z0 + 1));
    float ox = x + a / 2 - scale * (x0 + x1) / 2, oz = y + b / 2 - scale * (z0 + z1) / 2;
    path.reset();
    for (int i = 0; i < pts.length(); i += 3) {
      float u = ox + pts.optInt(i) * scale, v = oz + pts.optInt(i + 1) * scale;
      if (i == 0) path.moveTo(u, v);
      else path.lineTo(u, v);
    }
    if (track.optBoolean("closed")) path.close();
    pen.setStyle(Paint.Style.STROKE);
    pen.setStrokeJoin(Paint.Join.ROUND);
    pen.setColor(INK);
    pen.setStrokeWidth(live ? 7 : 14);
    can.drawPath(path, pen);
    pen.setColor(PAPER);
    pen.setStrokeWidth(live ? 3 : 7);
    can.drawPath(path, pen);
    dot(ox + pts.optInt(0) * scale, oz + pts.optInt(1) * scale, live ? 4 : 9, CORAL);
    if (live) {
      Ride r = g.ride;
      if (r.bots)
        for (Ride.Rider bot : r.rivals)
          dot(ox + bot.pos.x * scale, oz + bot.pos.z * scale, 4, MINT);
      Course.Point p = r.me.pos;
      float xx = ox + p.x * scale, yy = oz + p.z * scale;
      dot(xx, yy, 7, INK);
      dot(xx, yy, 5, SUN);
      if (r.off > .12f) {
        float s = signum(r.me.side);
        rule(xx, yy, xx + s * p.tz * 22, yy - s * p.tx * 22, 3, MINT);
        dot(xx + s * p.tz * 22, yy - s * p.tx * 22, 4, MINT);
      }
    }
  }

  void bar(float x, float y, float width, float v, int color) {
    rect(x, y, width, 7, 3, 0x6f839599);
    rect(x, y, width * bound(v, 0, 1), 7, 3, color);
  }

  void control(String t, float x, float y, float rad, boolean down) {
    dot(x, y, rad + 2, 0x77ffffff);
    dot(x, y, rad, down ? SUN : GLASS);
    text(t, x, y + 7, 20, down ? INK : WHITE, bold, Paint.Align.CENTER, rad * 1.8f);
  }

  void hud() {
    Ride r = g.ride;
    Ride.Rider me = r.me;
    Course c = g.course;
    float mid = w / 2;
    rect(18, 17, 201, 103, 16, GLASS);
    label(g.mode == 1 ? "第 " + r.rank + " / 4 名" : MODES[g.mode], 34, 47, 20, SUN);
    num(g.mode == 0 ? distance(r.travel) : watch(r.time), 34, 80, 29, WHITE);
    small(
        g.mode == 0 ? "小鱼 " + r.fish + "   明信片 " + r.postcards : "剩余 " + distance(c.finish - me.s),
        34,
        105,
        17,
        WHITE);
    rect(mid - 111, 13, 222, r.bike.motor ? 132 : 104, 18, GLASS);
    text("" + round(me.speed * 3.6f), mid + 17, 64, 52, WHITE, digits, Paint.Align.RIGHT, 113);
    label("km/h", mid + 26, 61, 18, WHITE);
    bar(mid - 85, 75, 170, r.stamina * .01f, SUN);
    int baseline = 105;
    if (r.bike.motor) {
      float q =
          r.bike.turbo
              ? r.pressure
              : r.bike.duration > 0
                  ? r.charge
                  : (g.brake ? 0 : g.controls && !g.gas && !g.boost ? 0 : 1);
      String status =
          r.push
              ? r.bike.action
              : r.bike.turbo ? "涡压" : r.bike.ev ? "电量" : r.bike.nitro ? "氮气" : "油门";
      label(status, mid - 86, 107, 15, MINT);
      bar(mid - 14, 98, 54, q, MINT);
      end(
          r.bike.nitro ? (round(q * 32) / 10f) + "s" : round(q * 100) + "%",
          mid + 91,
          107,
          14,
          MINT);
      baseline = 132;
    }
    String slope =
        String.format(Locale.ROOT, "坡度 %+.1f%%  ·  %+.1f m/s²", me.pos.grade * 100, r.rate);
    center(
        r.wet ? "水上骑行" : me.height > 0 ? "腾空 " + round(me.height * 10) / 10f + " m" : slope,
        mid,
        baseline,
        16,
        WHITE);
    rect(w - 167, 17, 147, 128, 17, GLASS);
    map(g.track(), w - 152, 32, 117, 98, true);
    button("Ⅱ", w - 237, 17, 58, 55, GLASS, WHITE, () -> g.go(PAUSE));
    button(
        "视角",
        w - 229,
        88,
        53,
        49,
        GLASS,
        WHITE,
        () -> {
          g.view = (g.view + 1) % 3;
          g.save();
        });
    button(
        r.auto ? "接管" : "自动",
        w - 166,
        155,
        66,
        45,
        r.auto ? SUN : GLASS,
        r.auto ? INK : WHITE,
        () -> r.auto = !r.auto);
    button("回正", w - 91, 155, 71, 45, GLASS, WHITE, r::center);
    float y = h - 86;
    rect(24, y - 46, 272, 92, 46, GLASS);
    chevron(55, y, -1, WHITE);
    chevron(265, y, 1, WHITE);
    dot(160 + knob * 86, y, 38, steerId >= 0 ? SUN : 0xd5fff8e6);
    if (g.controls) control("给油", w - 274, y, 42, gasId >= 0);
    control(g.bikes[g.vehicle].action, w - 181, y, 43, boostId >= 0);
    control("扑翼", w - 71, y - 6, 53, wingId >= 0);
    control("刹车", w - 122, y - 115, 45, brakeId >= 0);
    if (r.countdown > 0) {
      dot(mid, h * .48f, 54, GLASS);
      center("" + (int) ceil(r.countdown), mid, h * .48f + 23, 65, SUN);
    }
    String note =
        r.stun > 0
            ? "撞树了，原地起身中"
            : r.off > .55f
                ? (me.side > 0 ? "← 向左回赛道" : "向右回赛道 →")
                : r.noteT > 0 ? r.message : g.touchAge < 4 ? "左侧滑动转向，按住加速，轻点扑翼起跳" : "";
    if (!note.isEmpty() && r.countdown <= 0) {
      rect(mid - 178, 160, 356, 42, 21, GLASS);
      text(note, mid, 188, 17, WHITE, bold, Paint.Align.CENTER, 338);
    }
    float a = mid - 133, b = h - 48;
    rect(a - 5, b - 14, 276, 28, 12, GLASS);
    bar(a, b - 3, 266, (me.s - c.start) / (c.finish - c.start), SUN);
    for (int i = 0; i < 5; i++) dot(a + (i + .55f) * 266 / 5, b, 4, i < r.gate ? MINT : WHITE);
    if (g.page == PAUSE || g.page == RESULTS) {
      can.drawColor(0x7203141e);
      rect(mid - 205, h / 2 - 168, 410, 336, 18, PAPER);
      boolean results = g.page == RESULTS;
      center(
          results ? (r.bots ? "第 " + r.rank + " 名" : "顺利完赛") : "暂停骑行", mid, h / 2 - 111, 34, INK);
      center(
          g.track().optString("name") + "   ·   " + g.bikes[g.vehicle].name,
          mid,
          h / 2 - 70,
          20,
          TEAL);
      center(watch(r.time) + "     最高 " + round(r.top * 3.6) + " km/h", mid, h / 2 - 27, 22, INK);
      center(
          results && g.mode != 0
              ? (g.record ? "刷新纪录  " : "个人最佳  ") + watch(g.savedTime / 1000f)
              : "小鱼 " + r.fish + "    明信片 " + r.postcards,
          mid,
          h / 2 + 9,
          18,
          MUTED);
      button(
          results ? "再来一局" : "继续骑行",
          mid - 172,
          h / 2 + 37,
          344,
          53,
          SUN,
          INK,
          () -> {
            if (results) g.start();
            else g.go(PLAY);
          });
      button("返回首页", mid - 172, h / 2 + 99, 344, 49, SAND, INK, () -> g.go(HOME));
    }
  }

  @Override
  protected void onDraw(Canvas canvas) {
    super.onDraw(canvas);
    can = canvas;
    sx = min(getWidth() / 960f, getHeight() / 540f);
    if (sx <= 0) return;
    w = getWidth() / sx;
    h = getHeight() / sx;
    canvas.save();
    canvas.scale(sx, sx);
    hits.clear();
    synchronized (g) {
      if (g.error != null) {
        can.drawColor(INK);
        center("设备未能启动 OpenGL ES 3.0", w / 2, h / 2, 25, WHITE);
        text(g.error, w / 2, h / 2 + 47, 18, SUN, normal, Paint.Align.CENTER, w - 70);
      } else if (!g.ready) {
        can.drawColor(INK);
        center("环鹕赛", w / 2, h / 2 - 8, 52, PAPER);
        center("正在准备路线…", w / 2, h / 2 + 52, 22, SUN);
      } else
        switch (g.page) {
          case HOME:
            home();
            break;
          case GARAGE:
            garage();
            break;
          case TRACKS:
            tracks();
            break;
          case SETTINGS:
            settings();
            break;
          case ALBUM:
            gallery();
            break;
          default:
            hud();
        }
    }
    canvas.restore();
    postInvalidateDelayed(g.page == PLAY ? 32 : 130);
  }

  private void clear() {
    steerId = brakeId = boostId = wingId = gasId = rotateId = -1;
    knob = 0;
    g.release();
  }

  private boolean near(float x, float y, float a, float b, float r) {
    return (x - a) * (x - a) + (y - b) * (y - b) < r * r;
  }

  @Override
  public boolean onTouchEvent(MotionEvent e) {
    synchronized (g) {
      int k = e.getActionIndex(), id = e.getPointerId(k), event = e.getActionMasked();
      float x = e.getX(k) / sx, y = e.getY(k) / sx;
      if (event == MotionEvent.ACTION_CANCEL) {
        clear();
        return true;
      }
      if (event == MotionEvent.ACTION_DOWN || event == MotionEvent.ACTION_POINTER_DOWN) {
        if (event == MotionEvent.ACTION_DOWN) clear();
        for (int j = hits.size() - 1; j >= 0; j--) {
          Target a = hits.get(j);
          if (a.inside(x, y)) {
            int before = g.page;
            a.action.run();
            if (g.page != before) clear();
            hits.clear();
            invalidate();
            return true;
          }
        }
        if (g.page == PLAY) {
          if (x < w * .46f && y > h * .45f) {
            steerId = id;
            downX = x;
            g.ride.auto = false;
          } else if (near(x, y, w - 122, h - 201, 53)) {
            brakeId = id;
            g.brake = true;
            g.ride.auto = false;
          } else if (near(x, y, w - 181, h - 86, 52)) {
            boostId = id;
            g.boost = true;
            g.ride.auto = false;
          } else if (near(x, y, w - 71, h - 92, 61)) {
            wingId = id;
            g.hold = true;
            g.ride.jump();
          } else if (g.controls && near(x, y, w - 274, h - 86, 51)) {
            gasId = id;
            g.gas = true;
            g.ride.auto = false;
          }
        } else if ((g.page == GARAGE || g.page == HOME) && x > w * .48f) {
          rotateId = id;
          downX = x;
        }
      } else if (event == MotionEvent.ACTION_MOVE) {
        int i = e.findPointerIndex(steerId);
        if (i >= 0) g.steer = knob = bound((e.getX(i) / sx - downX) / 80, -1, 1);
        i = e.findPointerIndex(rotateId);
        if (i >= 0) {
          float now = e.getX(i) / sx;
          g.spin += (now - downX) * .012f;
          downX = now;
        }
      } else {
        if (id == steerId) {
          steerId = -1;
          g.steer = knob = 0;
        }
        if (id == brakeId) {
          brakeId = -1;
          g.brake = false;
        }
        if (id == boostId) {
          boostId = -1;
          g.boost = false;
        }
        if (id == wingId) {
          wingId = -1;
          g.hold = false;
        }
        if (id == gasId) {
          gasId = -1;
          g.gas = false;
        }
        if (id == rotateId) rotateId = -1;
      }
      invalidate();
      return true;
    }
  }

  boolean key(KeyEvent e) {
    synchronized (g) {
      boolean down = e.getAction() == KeyEvent.ACTION_DOWN;
      switch (e.getKeyCode()) {
        case KeyEvent.KEYCODE_W:
        case KeyEvent.KEYCODE_DPAD_UP:
          g.gas = down;
          break;
        case KeyEvent.KEYCODE_S:
        case KeyEvent.KEYCODE_DPAD_DOWN:
          g.brake = down;
          break;
        case KeyEvent.KEYCODE_A:
        case KeyEvent.KEYCODE_DPAD_LEFT:
          g.steer = knob = down ? -1 : 0;
          break;
        case KeyEvent.KEYCODE_D:
        case KeyEvent.KEYCODE_DPAD_RIGHT:
          g.steer = knob = down ? 1 : 0;
          break;
        case KeyEvent.KEYCODE_SHIFT_LEFT:
        case KeyEvent.KEYCODE_SHIFT_RIGHT:
          g.boost = down;
          break;
        case KeyEvent.KEYCODE_SPACE:
          g.hold = down;
          if (down && e.getRepeatCount() == 0) g.ride.jump();
          break;
        default:
          return false;
      }
      return true;
    }
  }
}
