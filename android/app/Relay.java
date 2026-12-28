package io.github.deepshawn.pelican;

import java.net.URI;
import java.util.Collections;
import java.util.regex.Pattern;
import org.java_websocket.client.WebSocketClient;
import org.java_websocket.drafts.Draft_6455;
import org.java_websocket.handshake.ServerHandshake;

// Implements only server.mjs's room protocol. Online P2P uses WebRTC in the shared engine.
// No general-purpose URL loader, remote scripts, or mixed-content exception is required.
final class Relay {
  interface Sink {
    void accept(int id, String type, String message);
  }

  private final Sink events;
  private WebSocketClient current;
  private int generation;
  private static final Pattern IPV4 = Pattern.compile("(?:[0-9]{1,3}\\.){3}[0-9]{1,3}:[0-9]{1,5}");
  private static final Pattern ROOM = Pattern.compile("[A-Z0-9]{4,8}");

  Relay(Sink events) {
    this.events = events;
  }

  static URI target(String address, String room, boolean create) {
    if (room == null
        || address == null
        || !ROOM.matcher(room).matches()
        || !IPV4.matcher(address).matches()) return null;
    String[] parts = address.split("[.:]");
    int[] fields = new int[5];
    for (int i = 0; i < 5; i++) {
      if (parts[i].length() > 1 && parts[i].startsWith("0")) return null;
      fields[i] = Integer.parseInt(parts[i]);
      if (i < 4 && fields[i] > 255) return null;
    }
    if (fields[4] < 1 || fields[4] > 65535 || fields[3] == 255) return null;
    if (!(fields[0] == 10
        || (fields[0] == 172 && fields[1] >= 16 && fields[1] <= 31)
        || (fields[0] == 192 && fields[1] == 168))) return null;
    return URI.create("ws://" + address + "/ws?room=" + room + (create ? "&create=1" : ""));
  }

  synchronized boolean open(int id, String address, String room, boolean create) {
    URI url = target(address, room, create);
    if (url == null) return false;
    shutdown();
    generation = id;
    current =
        new WebSocketClient(url, new Draft_6455(), Collections.emptyMap(), 6500) {
          public void onOpen(ServerHandshake handshake) {
            events.accept(id, "open", "");
          }

          public void onMessage(String message) {
            if (message.length() > 65536) {
              close();
              return;
            }
            events.accept(id, "data", message);
          }

          public void onClose(int code, String reason, boolean remote) {
            events.accept(id, "close", "");
          }

          public void onError(Exception ex) {
            events.accept(id, "close", "");
          }
        };
    current.setConnectionLostTimeout(30);
    current.connect();
    return true;
  }

  synchronized void send(int id, String msg) {
    if (id != generation
        || current == null
        || !current.isOpen()
        || msg == null
        || msg.length() > 65536) return;
    try {
      current.send(msg);
    } catch (RuntimeException e) {
      stop(id);
      events.accept(id, "close", "");
    }
  }

  synchronized void stop(int id) {
    if (generation == id) shutdown();
  }

  synchronized void shutdown() {
    if (current != null) current.close();
    current = null;
  }
}
