// 轻量 DOM 工具与全部图标（手绘 SVG，不依赖图标库）。
export function h(tag, props, ...kids) {
  const [t, ...cls] = tag.split('.'),
    e = document.createElement(t || 'div');
  if (cls.length) e.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props.nodeType || Array.isArray(props))) {
    kids.unshift(props);
    props = null;
  }
  for (const k in props || {}) {
    const v = props[k];
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') e.style.cssText = v;
    else if (k === 'cls') e.className += ` ${v}`;
    else if (k.includes('-') || k === 'role' || k === 'for') e.setAttribute(k, v);
    else e[k] = v;
  }
  add(e, kids);
  return e;
}
export function add(e, kids) {
  for (const k of [kids].flat(4)) if (k !== null && k !== undefined && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
}
export const clear = (e) => {
  e.textContent = '';
  return e;
};
export const $ = (s, r = document) => r.querySelector(s);

const P = {
  moto: '<circle cx="5" cy="16" r="3.5"/><circle cx="19" cy="16" r="3.5"/><path d="M5 16l4-6h5l2-2 3 8M12 5h3l1.5 4M3 9l6 1 3 6H5M12 16l4.5-6"/>',
  electric:
    '<circle cx="5" cy="17" r="3"/><circle cx="19" cy="17" r="3"/><path d="M2 12h6l2 5h4l3-6 2 6M17 11l-2-6h3M10 2 6 7h4l-2 4"/>',
  turbo: '<path d="M21 12a9 9 0 1 0-9 9h9v-5h-9a4 4 0 1 1 4-4z"/><path d="m12 8 2-4m-5 5L6 6m2 6-4 1m6 3-2 4m7-11 4-2"/>',
  nitro: '<path d="m15 3 6 3m-3-1-2 3m-4-2 7 4-6 11q-1 2-4 0l-4-2q-2-1-1-3zM9 11l7 4m-10 1 6 4M2 8h3m-1-4h5"/>',
  bike: '<circle cx="5.6" cy="16.4" r="4.1"/><circle cx="18.4" cy="16.4" r="4.1"/><path d="M5.6 16.4 9 9.6h6.4l3 6.8M9 9.6l3 6.8H5.6M12 16.4l3.4-6.8L14.4 6.6h2.8M7.4 7.4h3.2"/>',
  flag: '<path d="M5 21V3.6M5 4.4h14l-2.8 4.3L19 13H5M9.6 4.4V13M14.2 4.4V13M5 8.7h11.2"/>',
  people:
    '<circle cx="8.4" cy="8" r="3.3"/><path d="M2.4 19.6c.5-4 2.8-6 6-6s5.500 2 6 6M15.6 5.200a3 3 0 0 1 0 5.700M17.400 14c2.300.6 3.800 2.500 4.200 5.600"/>',
  pen: '<path d="m4 20 1.100-4.700L16 4.400a2.200 2.200 0 0 1 3.200 0 2.200 2.200 0 0 1 0 3.200L8.700 18.600 4 20ZM14 6.500l3.300 3.300"/>',
  garage:
    '<path d="M12 4.200a2.200 2.200 0 1 1 1.600 2.700c-1 .3-1.600.9-1.600 1.900M12 8.800 2.900 15.600c-1 .8-.5 2.400.8 2.400h16.600c1.300 0 1.800-1.600.8-2.400L12 8.800Z"/>',
  gear: '<circle cx="12" cy="12" r="3.100"/><path d="M12 2.800v3M12 18.200v3M2.800 12h3M18.200 12h3M5.500 5.500l2.100 2.100M16.400 16.400l2.100 2.100M5.500 18.500l2.100-2.100M16.400 7.600l2.100-2.100"/>',
  sound:
    '<path d="M4 9.500v5h3.300L12 18.700V5.300L7.300 9.500H4ZM15.500 9a4.300 4.300 0 0 1 0 6M18.200 6.300a8 8 0 0 1 0 11.400"/>',
  mute: '<path d="M4 9.500v5h3.300L12 18.700V5.300L7.300 9.500H4ZM16 9.500l5 5M21 9.500l-5 5"/>',
  full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  back: '<path d="M10.500 5 3.500 12l7 7M4 12h16.500"/>',
  play: '<path d="M7 4.500v15l12-7.500-12-7.500Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m4.500 12.500 5 5 10-11"/>',
  trash: '<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l.9 12.500h9.200L17.500 7M10.300 10.500v5.500M13.700 10.500v5.500"/>',
  copy: '<path d="M8.500 8.500h11v11h-11zM5 15.500H4.500v-11h11V5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 1 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 1 0 11 18.700l1-1"/>',
  undo: '<path d="M8 5 4 9l4 4M4.500 9H14a5.300 5.300 0 0 1 0 10.600H9"/>',
  redo: '<path d="m16 5 4 4-4 4M19.500 9H10a5.300 5.300 0 0 0 0 10.600h5"/>',
  hand: '<path d="M8 12.500V6a1.500 1.500 0 0 1 3 0v5M11 10.500V4.700a1.500 1.500 0 0 1 3 0v5.800M14 10.800V6.300a1.500 1.500 0 0 1 3 0V14c0 4-2 6.500-5.300 6.500-2.600 0-3.900-1-5.200-3.200l-2.300-4c-.9-1.600 1-2.700 2.100-1.500L8 13.700"/>',
  node: '<circle cx="5" cy="17" r="2.200"/><circle cx="12" cy="7" r="2.200"/><circle cx="19" cy="15" r="2.200"/><path d="M6.300 15.200 10.700 9M13.800 8.300l3.600 5"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.500"/><g fill="currentColor" stroke="none"><circle cx="8.500" cy="8.500" r="1.400"/><circle cx="15.500" cy="15.500" r="1.400"/><circle cx="12" cy="12" r="1.400"/><circle cx="15.500" cy="8.500" r="1.400"/><circle cx="8.500" cy="15.500" r="1.400"/></g>',
  loop: '<path d="M12 5c4.700 0 8 2.700 8 6.500S16.700 18 12 18s-8-2.700-8-6.500C4 8.600 6.400 6 10 5.200M7.500 3 10.300 5.100 8 8"/>',
  line: '<circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M6.500 16.700C11 13 8 9.500 12 8.200c2-.7 3.300 0 5.200-1.200"/>',
  flip: '<path d="M4 9h15l-3.500-4M20 15H5l3.500 4"/>',
  camera: '<path d="M3.500 8h4L9 5.500h6L16.500 8h4v11h-17V8Z"/><circle cx="12" cy="13.200" r="3.400"/>',
  eye: '<path d="M2.500 12S6 5.800 12 5.800 21.500 12 21.500 12 18 18.200 12 18.200 2.500 12 2.500 12Z"/><circle cx="12" cy="12" r="2.800"/>',
  bell: '<path d="M4 17c1.600-1.400 2-3.200 2-6a6 6 0 0 1 12 0c0 2.800.4 4.600 2 6H4ZM12 5V3M10 20.300c1 .9 3 .9 4 0"/>',
  dawn: '<path d="M3 18.500h18M6.500 15a5.500 5.500 0 0 1 11 0M12 3.500V7M9.800 5.500 12 3.300l2.200 2.200M4 10.500l1.700 1.200M20 10.500l-1.700 1.200"/>',
  noon: '<circle cx="12" cy="12" r="4.200"/><path d="M12 2.800v2.400M12 18.800v2.400M2.800 12h2.400M18.800 12h2.400M5.500 5.500l1.700 1.700M16.800 16.800l1.700 1.700M5.500 18.500l1.700-1.700M16.800 7.200l1.700-1.700"/>',
  dusk: '<path d="M3 18.500h18M6.500 15a5.500 5.500 0 0 1 11 0M12 3.300v3.500M9.800 4.900 12 7.100l2.200-2.200M4 10.500l1.700 1.200M20 10.500l-1.700 1.200"/>',
  night: '<path d="M19.500 14.200A8 8 0 0 1 9.800 4.500a8 8 0 1 0 9.700 9.700Z"/>',
  clear: '<circle cx="12" cy="12" r="4.200"/><path d="M12 2.800v2.400M12 18.800v2.400M2.800 12h2.400M18.800 12h2.400"/>',
  cloudy: '<path d="M7 18.500h10a4 4 0 0 0 .6-7.950A5.800 5.800 0 0 0 6.500 11 3.800 3.800 0 0 0 7 18.500Z"/>',
  mist: '<path d="M4 8h12M8 12h12M4 16h10M17 16h3M18.500 8H20"/>',
  rain: '<path d="M7 14.500h10a3.700 3.700 0 0 0 .5-7.350A5.500 5.500 0 0 0 7 7.600a3.500 3.500 0 0 0 0 6.900ZM8.500 17.500l-1 3M12.500 17.500l-1 3M16.500 17.500l-1 3"/>',
  fish: '<path d="M3 12c3-4.500 6.500-5.500 9.500-5.500S18 9 18.500 12c-.5 3-3 5.500-6 5.500S6 16.500 3 12Z" transform="matrix(-1 0 0 1 21.500 0)"/><path d="m18.200 12 3.300-3.500v7L18.200 12Z"/><circle cx="7.500" cy="10.800" r=".7" fill="currentColor"/>',
  card: '<path d="M3.500 5.500h17v13h-17zM14.500 8.500h3.500v4h-3.500zM6.500 12h5M6.500 15.200h8"/>',
  clock: '<circle cx="12" cy="13" r="7.500"/><path d="M12 9v4l2.700 1.800M9.500 2.800h5M12 2.800v2.700"/>',
  home: '<path d="m3.500 11.500 8.500-7.500 8.500 7.500M6 9.500V20h12V9.500"/>',
  retry: '<path d="M19.500 12A7.500 7.500 0 1 1 17 6.400M17.500 2.800v4h-4"/>',
  save: '<path d="M4.500 4.500h12l3 3v12h-15zM8 4.500v5h7v-5M8 19.500v-6h8v6"/>',
  hill: '<path d="m2.500 19 6.500-11 4 6.500L15.500 11l6 8H2.500Z"/>',
  auto: '<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500v5.700M4.300 15.700l5-2.600M19.700 15.700l-5-2.600"/><circle cx="12" cy="12" r="2.800"/>',
  crown: '<path d="M4 17.500 3 7.500l5 3.500 4-6.500 4 6.500 5-3.500-1 10H4Z"/>',
  kick: '<path d="M15 4.500H5v15h10M10 12h10.500M17 8.500l3.500 3.500-3.500 3.500"/>',
  help: '<circle cx="12" cy="12" r="8.700"/><path d="M9.500 9.600c.2-1.500 1.200-2.300 2.600-2.300 1.500 0 2.600.9 2.600 2.300 0 1.900-2.600 2.100-2.600 4"/><circle cx="12" cy="16.600" r=".7" fill="currentColor"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  sprint: '<path d="m13 3-8 11h6l-1 7 8-11h-6l1-7Z"/>',
  wing: '<path d="M3 6c5 .5 7.500 2 9 5.500C14 9 17 7.500 21 7.500c-1 5-4 9.500-9 10.500-4-1-8-5-9-12ZM7 9.500c2 1 3.500 2.500 4.500 5"/>',
  brake: '<circle cx="12" cy="12" r="8.200"/><circle cx="12" cy="12" r="2.600"/><path d="M19 6.500c1.500 3 1.500 7 0 10"/>',
};
export const icon = (k, s = 24) => {
  const e = document.createElement('span');
  e.className = 'ic';
  e.innerHTML = `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[k] || ''}</svg>`;
  return e;
};

// 道具插画（48×48，带色）
const IT = {
  sardine:
    '<path d="M5 17c0-4 3-6 7-6h24c4 0 7 2 7 6v14c0 4-3 6-7 6H12c-4 0-7-2-7-6V17Z" fill="#c4ced2"/><path d="M8 18c0-2.600 2-4 4.500-4h23c2.500 0 4.500 1.400 4.500 4v12c0 2.600-2 4-4.500 4h-23C10 34 8 32.600 8 30V18Z" fill="#8a6a34"/><g fill="#7fb0c2"><path d="M11 20.500c5-3.500 13-3.500 19 0l5-2.500v5l-5-2.500c-6 3.500-14 3.500-19 0Z"/><path d="M37 27.500c-5-3.500-13-3.500-19 0l-5-2.500v5l5-2.500c6 3.500 14 3.500 19 0Z"/></g><circle cx="15" cy="20" r="1" fill="#14242c"/><circle cx="33" cy="27" r="1" fill="#14242c"/><path d="M9 11c1-5 8-7 15-6.500S39 7 39 11" fill="none" stroke="#e8eef0" stroke-width="3" stroke-linecap="round"/>',
  cannon:
    '<path d="M3 21c7-6 18-6 25-2l-3 9C16 34 5 30 3 21Z" fill="#f0a82a"/><path d="M3 21c7-6 18-6 25-2" fill="none" stroke="#c96f1c" stroke-width="2.600" stroke-linecap="round"/><path d="M30 24c3-5 5-8 7-11 2.500 3.500 6 8 6 12.500a6.500 6.500 0 0 1-13 0Z" fill="#4fb3d9"/><path d="M33.500 26c0 2 1.300 3.500 3 3.800" fill="none" stroke="#e6f7ff" stroke-width="2" stroke-linecap="round"/><circle cx="28" cy="36" r="2.600" fill="#4fb3d9"/><circle cx="41" cy="8.500" r="2" fill="#4fb3d9"/>',
  jelly:
    '<path d="M7 25C7 13 14 6 24 6s17 7 17 19c-3 3-5 3-8.500.5-3 3-5.500 3-8.500 0-3 3-5.500 3-8.500 0C12 28 10 28 7 25Z" fill="#dd96cf"/><path d="M14 16c1-3.500 3.500-5.500 7-6" fill="none" stroke="#fbe3f6" stroke-width="2.600" stroke-linecap="round"/><g fill="none" stroke="#c277b6" stroke-width="2.600" stroke-linecap="round"><path d="M13 29c3 4-2 7 1 12M20 29c-2.500 5 2.500 8 0 13M28 29c2.500 5-2.500 8 0 13M35 29c-3 4 2 7-1 12"/></g>',
  puffer:
    '<g fill="#d98a1e"><path d="m24 3 2.500 7h-5L24 3ZM24 45l2.500-7h-5L24 45ZM3 24l7-2.500v5L3 24ZM45 24l-7-2.500v5L45 24ZM9 9l6.700 3.200-3.500 3.500L9 9ZM39 39l-6.700-3.200 3.500-3.500L39 39ZM39 9l-3.200 6.700-3.500-3.500L39 9ZM9 39l3.200-6.700 3.500 3.500L9 39Z"/></g><circle cx="24" cy="24" r="14.500" fill="#f6bd3c"/><path d="M11 29a14.500 14.500 0 0 0 26 0c-6 3.500-20 3.500-26 0Z" fill="#fff2cf"/><circle cx="18" cy="21" r="3.600" fill="#fff"/><circle cx="30" cy="21" r="3.600" fill="#fff"/><circle cx="18.600" cy="21.400" r="1.800" fill="#14242c"/><circle cx="29.400" cy="21.400" r="1.800" fill="#14242c"/><path d="M21.500 27.500c1.500 1.300 3.500 1.300 5 0" fill="none" stroke="#9c5a12" stroke-width="2" stroke-linecap="round"/>',
  ink: '<path d="M24 4c7 3 10 10 9 18l-1 5H16l-1-5C14 14 17 7 24 4Z" fill="#6a5a8c"/><path d="M15 22 8 26l5-10M33 22l7 4-5-10" fill="#584a78"/><circle cx="20" cy="22" r="2.400" fill="#fff"/><circle cx="28" cy="22" r="2.400" fill="#fff"/><circle cx="20.300" cy="22.300" r="1.100" fill="#14242c"/><circle cx="27.700" cy="22.300" r="1.100" fill="#14242c"/><g fill="none" stroke="#6a5a8c" stroke-width="3" stroke-linecap="round"><path d="M18 28c-1 5-6 5-7 9M22 28c0 6-3 7-3 12M26 28c0 6 3 7 3 12M30 28c1 5 6 5 7 9"/></g>',
  gust: '<g fill="none" stroke="#e9f4f7" stroke-width="3.600" stroke-linecap="round"><path d="M5 18h22a6 6 0 1 0-6-6.500"/><path d="M5 26h31a6 6 0 1 1-6 6.500"/><path d="M9 34h12a4.500 4.500 0 1 1-4.500 5"/></g>',
};
export const itemIcon = (k, s = 48) => {
  const e = document.createElement('span');
  e.className = 'ic';
  e.innerHTML = IT[k] ? `<svg viewBox="0 0 48 48" width="${s}" height="${s}" aria-hidden="true">${IT[k]}</svg>` : '';
  return e;
};

/** 分段选择器：opts = [[值, 文案, 图标?]] */
export function seg(opts, val, on, o = {}) {
  const el = h('div.seg', { role: 'radiogroup', 'aria-label': o.label || '' });
  const bs = opts.map(([v, t, ic]) =>
    h(
      'button',
      {
        type: 'button',
        role: 'radio',
        title: o.icon ? t : undefined,
        'aria-label': t,
        onclick: () => {
          set(v);
          on(v);
        },
      },
      ic ? icon(ic, 20) : null,
      o.icon ? null : h('span', t),
    ),
  );
  const set = (v) => {
    opts.forEach(([x], i) => {
      bs[i].classList.toggle('on', x === v);
      bs[i].setAttribute('aria-checked', x === v);
    });
  };
  bs.forEach((b) => el.append(b));
  set(val);
  el.set = set;
  return el;
}
export function step(val, min, max, on, unit = '') {
  const o = h('output');
  const e = h(
    'div.step',
    h('button', { type: 'button', 'aria-label': '减少', onclick: () => go(-1) }, icon('minus', 18)),
    o,
    h('button', { type: 'button', 'aria-label': '增加', onclick: () => go(1) }, icon('plus', 18)),
  );
  const show = () => {
    o.textContent = `${val}${unit}`;
  };
  const go = (d) => {
    const n = Math.max(min, Math.min(max, val + d));
    if (n !== val) {
      val = n;
      show();
      on(val);
    }
  };
  show();
  e.set = (v) => {
    val = v;
    show();
  };
  return e;
}
export function toggle(val, on, label) {
  const e = h(
    'button.tog',
    {
      type: 'button',
      role: 'switch',
      'aria-label': label,
      'aria-checked': String(!!val),
      onclick: () => {
        val = !val;
        e.setAttribute('aria-checked', val);
        on(val);
      },
    },
    h('i'),
  );
  e.set = (v) => {
    val = v;
    e.setAttribute('aria-checked', !!v);
  };
  return e;
}
export function slider(val, on, o = {}) {
  const e = h('input.sl', { type: 'range', min: o.min ?? 0, max: o.max ?? 1, step: o.step ?? 0.01, 'aria-label': o.label || '' });
  e.value = val;
  const paint = () => e.style.setProperty('--p', `${((e.value - e.min) / (e.max - e.min)) * 100}%`);
  e.addEventListener('input', () => {
    paint();
    on(+e.value);
  });
  paint();
  e.set = (v) => {
    e.value = v;
    paint();
  };
  return e;
}
export const row = (label, ctl, hint) => h('div.row', h('span.lb', label, hint ? h('small', hint) : null), ctl);
