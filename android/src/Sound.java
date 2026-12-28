package io.github.deepshawn.pelican;

import static java.lang.Math.*;

import android.media.*;

// Continuous wind, tyre noise and combustion pulses. Silence outside an active ride.
final class Sound extends Thread {
  final Game g;
  volatile boolean running = true;

  Sound(Game g) {
    super("ride-sfx");
    this.g = g;
  }

  public void run() {
    AudioTrack out = null;
    try {
      int hz = 24000;
      int minimum =
          AudioTrack.getMinBufferSize(
              hz, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
      short[] data = new short[720];
      float level = 0, freq = 0, noise = 0, volume = 0;
      int random = 7919;
      double phase = 0;
      boolean active = false;
      while (running) {
        Ride r = g.ride;
        if (!g.audio || g.page != Game.PLAY || r == null) {
          if (active) {
            out.pause();
            out.flush();
            active = false;
          }
          Thread.sleep(100);
          continue;
        }
        if (out == null)
          out =
              new AudioTrack.Builder()
                  .setAudioAttributes(
                      new AudioAttributes.Builder()
                          .setUsage(AudioAttributes.USAGE_GAME)
                          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                          .build())
                  .setAudioFormat(
                      new AudioFormat.Builder()
                          .setSampleRate(hz)
                          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                          .build())
                  .setBufferSizeInBytes(max(4096, minimum))
                  .build();
        if (!active) {
          out.play();
          active = true;
        }
        float v = r.me.speed;
        float target =
            r.bike.ev
                ? 88 + v * 13
                : r.bike.motor ? 39 + min(96, 2.9f * v) + (r.push ? 12 : 0) : v * 5;
        float vol = r.bike.motor ? (r.bike.ev ? .06f : .108f) : .028f;
        float wind = min(.14f, v * .0035f) + (r.push ? .034f : 0) + r.pressure * .05f;
        for (int i = 0; i < data.length; i++) {
          freq += (target - freq) * .002f;
          volume += (vol * min(1, v / 3) - volume) * .003f;
          level += (wind - level) * .003f;
          phase += 6.2831853 * freq / hz;
          random = random * 1664525 + 1013904223;
          noise += (random * 4.656613e-10f - noise) * .34f;
          double pulse = sin(phase) + (r.bike.ev ? 0 : .5 * sin(phase * 2) + .25 * sin(phase * 4));
          data[i] = (short) (32767 * (pulse * volume + level * noise));
        }
        out.write(data, 0, data.length);
      }
    } catch (IllegalArgumentException | IllegalStateException | InterruptedException e) {
      android.util.Log.w("Pelican", "Sound unavailable", e);
    } finally {
      if (out != null) out.release();
    }
  }
}
