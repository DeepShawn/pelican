package io.github.deepshawn.pelican;

import android.app.Activity;
import android.opengl.GLSurfaceView;
import android.os.Bundle;
import android.view.*;
import android.widget.FrameLayout;

public final class ClassicActivity extends Activity {
  private Game game;
  private Overlay overlay;
  private GLSurfaceView gl;
  private Sound sound;

  private void immersive() {
    getWindow().getDecorView().setSystemUiVisibility(5894);
  }

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    immersive();
    game = new Game(this);
    gl = new GLSurfaceView(this);
    gl.setEGLContextClientVersion(3);
    gl.setEGLConfigChooser(8, 8, 8, 0, 24, 0);
    gl.setPreserveEGLContextOnPause(true);
    gl.setRenderer(new Renderer(game));
    FrameLayout root = new FrameLayout(this);
    overlay = new Overlay(this, game);
    root.addView(gl);
    root.addView(overlay);
    setContentView(root);
  }

  @Override
  public void onWindowFocusChanged(boolean focus) {
    super.onWindowFocusChanged(focus);
    if (focus) immersive();
    else pauseRace();
  }

  void pauseRace() {
    if (game != null)
      synchronized (game) {
        if (game.page == Game.PLAY) game.go(Game.PAUSE);
      }
  }

  @Override
  public void onBackPressed() {
    synchronized (game) {
      if (game.page == Game.HOME) finish();
      else game.back();
    }
  }

  @Override
  protected void onResume() {
    super.onResume();
    gl.onResume();
    sound = new Sound(game);
    sound.start();
  }

  @Override
  protected void onPause() {
    pauseRace();
    sound.running = false;
    gl.onPause();
    super.onPause();
  }

  @Override
  public boolean dispatchKeyEvent(KeyEvent e) {
    if (game.page == Game.PLAY && overlay.key(e)) return true;
    return super.dispatchKeyEvent(e);
  }
}
