// Only the APK build imports this module. All routes, shaders, physics and match
// logic come from src/ unchanged. The Android host never navigates to a server.
import { h } from '../src/ui/dom.js';

const bridge = globalThis.PelicanAndroid;
const shareURL = 'https://deepshawn.github.io/pelican/';
const legacy = JSON.parse(bridge.previous());
const defaults = legacy.me ? { me: legacy.me, last: legacy.last, settings: legacy.settings } : {};
let options = JSON.parse(bridge.read('options') || 'null') || legacy.options;
let address = bridge.read('relay') || '';
let seq = 0,
  active,
  pendingPhoto;

class RelaySocket {
  constructor(code, create) {
    this.readyState = 0;
    this.id = ++seq;
    if (!bridge.openRelay(this.id, address, code, create))
      throw new Error('请输入局域网服务器的 IPv4 地址和端口，如 192.168.1.8:8080');
    bridge.save('relay', address);
    active = this;
  }
  send(m) {
    if (this.readyState === 1) bridge.transmit(this.id, m);
  }
  close() {
    if (active === this) {
      active = null;
      bridge.stopRelay(this.id);
    }
    this.readyState = 3;
  }
}

globalThis.pelicanRelay = (id, kind, data) => {
  if (!active || id !== active.id) return;
  if (kind === 'open') active.readyState = 1;
  else if (kind === 'data') active.onmessage?.({ data });
  else {
    const old = active;
    old.close();
    old.onclose?.();
  }
};
globalThis.pelicanPhoto = (ok) => {
  pendingPhoto?.(ok);
  pendingPhoto = null;
};
export const platform = {
  shareURL,
  lan: true,
  graphicsError: () => bridge.graphicsError(),
  read: (key) => bridge.read(key) ?? JSON.stringify(defaults[key]),
  save: (key, value) => bridge.save(key, value),
  remove: (key) => bridge.remove(key),
  restoreOptions(id, opt) {
    if (options?.track !== id) return;
    if (options.tunnel != null) opt.tunnel = options.tunnel;
    if (options.tod) opt.tod = options.tod;
    if (options.weather) opt.weather = options.weather;
  },
  saveOptions(track, opt) {
    options = { track, ...opt };
    bridge.save('options', JSON.stringify(options));
  },
  classicButton: (ui) =>
    h(
      'button.btn.ghost',
      {
        type: 'button',
        onclick: () =>
          ui.dialog(
            '经典骑行',
            h('p', '打开 1.0 的原生单机游戏。经典版使用旧画面与内置赛道，成绩单独保存。点击“返回完整版”可切回。'),
            [
              ['取消', () => {}],
              ['打开', () => bridge.classic(), 'pri'],
            ],
          ),
      },
      '经典骑行',
    ),
  archiveButton: () =>
    legacy.me ? h('button.btn.ghost', { type: 'button', onclick: () => bridge.archive() }, '1.0 骑行档案') : null,
  copy: (text) => bridge.copy(text),
  invitation: (net) =>
    net.kind === 'ws' ? 'http://' + address + '/#join=' + net.code + '.ws' : shareURL + '#join=' + net.code + '.p2p',
  relayField(kind) {
    const input = h('input.tx', {
      type: 'text',
      placeholder: '192.168.1.8:8080',
      value: address,
      maxLength: 21,
      'aria-label': '局域网服务器地址',
      oninput: (e) => {
        address = e.target.value.trim();
      },
    });
    return h(
      'div',
      { hidden: kind !== 'ws' },
      h('h3', '局域网服务器地址'),
      input,
      h('p.note', '在同一 Wi-Fi 的电脑上运行 node server.mjs，填入它显示的 IP 和端口。所有人使用同一地址。'),
    );
  },
  socket: (code, create) => new RelaySocket(code, create),
  download(url, name) {
    if (pendingPhoto || !url.startsWith('data:image/jpeg;base64,')) return false;
    return new Promise((resolve) => {
      pendingPhoto = resolve;
      bridge.exportPhoto(name, url.slice(url.indexOf(',') + 1));
    });
  },
  fullscreen: () => bridge.fullscreen(),
  attach(app) {
    globalThis.pelicanBack = () => {
      if (app.ui.modal) {
        app.ui.closeModal();
        return true;
      }
      if (app.state === 'home' || app.state === 'boot' || app.lost) return false;
      app.key('Escape');
      return true;
    };
    globalThis.pelicanPause = () => {
      if (app.state === 'ride' && !app.net) app.pause();
    };
    // Report a successful render of the menu, not merely a finished HTML request.
    const observer = new MutationObserver(() => {
      if (document.body.dataset.screen !== 'home') return;
      observer.disconnect();
      requestAnimationFrame(() => bridge.ready(app.q.key));
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-screen'] });
  },
};
