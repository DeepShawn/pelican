package io.github.deepshawn.pelican;

import android.app.*;
import android.graphics.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.*;

final class Archive {
  static void show(RideActivity app) {
    File dir = new File(app.getFilesDir(), "cards");
    File[] cards = dir.listFiles((file, name) -> name.matches("[0-9]{1,2}\\.jpg"));
    List<String> scores = Legacy.scores(app.getSharedPreferences("tour", 0).getAll());
    List<String> rows = new ArrayList<>();
    List<File> pictures = new ArrayList<>();
    if (cards != null) {
      Arrays.sort(cards, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
      for (File card : cards) {
        int index = Integer.parseInt(card.getName().split("\\.")[0]);
        if (index >= Legacy.NAMES.length * 5) continue;
        pictures.add(card);
        rows.add("明信片   " + Legacy.NAMES[index / 5] + "  ·  " + (index % 5 + 1) + "/5");
      }
    }
    rows.addAll(scores);
    AlertDialog.Builder dialog =
        new AlertDialog.Builder(app).setTitle("1.0 骑行档案").setNegativeButton("返回", null);
    if (rows.isEmpty()) dialog.setMessage("旧版没有保存过成绩或明信片。");
    else
      dialog.setAdapter(
          new ArrayAdapter<String>(app, android.R.layout.simple_list_item_1, rows) {
            @Override
            public View getView(int i, View view, ViewGroup parent) {
              TextView t = (TextView) super.getView(i, view, parent);
              t.setSingleLine(false);
              return t;
            }

            @Override
            public boolean isEnabled(int i) {
              return i < pictures.size();
            }

            @Override
            public boolean areAllItemsEnabled() {
              return false;
            }
          },
          (d, n) -> {
            if (n >= pictures.size()) return;
            File file = pictures.get(n);
            ImageView photo = new ImageView(app);
            photo.setAdjustViewBounds(true);
            photo.setImageBitmap(BitmapFactory.decodeFile(file.getPath()));
            new AlertDialog.Builder(app)
                .setView(photo)
                .setNegativeButton("返回", (x, y) -> show(app))
                .setPositiveButton(
                    "保存图片",
                    (x, y) -> {
                      try {
                        app.export(
                            rows.get(n) + ".jpg", java.nio.file.Files.readAllBytes(file.toPath()));
                      } catch (IOException ex) {
                        Toast.makeText(app, "无法读取旧照片", Toast.LENGTH_SHORT).show();
                      }
                    })
                .show();
          });
    dialog.show();
  }
}
