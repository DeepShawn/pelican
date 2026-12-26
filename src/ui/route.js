// 编辑器和比赛准备页使用同一套计时门数据、难度与骑行提示。
import { h } from './dom.js';
import { fmtGrade, fmtMeters } from '../core/math.js';

const names = ['入门', '休闲', '进阶', '困难', '极限'];
export const km = (m) => (m < 995 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 9950 ? 2 : 1)} km`);
export const routeDrop = (t) => fmtMeters(t.def?.drop != null || t.custom ? t.drop : +t.drop.toFixed(1));
export const elevations = (s) => {
  const finish = +s.finishY.toFixed(2);
  const start = s.custom ? finish + s.drop : +s.startY.toFixed(2);
  return `海拔 ${fmtMeters(start)} → ${fmtMeters(finish)}`;
};

export function level(n) {
  const label = `难度 ${n}/5 · ${names[n - 1]}`;
  return h(
    'span.lv',
    { title: label, 'aria-label': label },
    names.map((_, i) => h(i < n ? 'i.on' : 'i')),
  );
}

export function routeStats(s) {
  const stat = (key, value) => h('div', h('dt', key), h('dd', value));
  return [
    stat(s.closed ? '每圈' : '水平里程', km(s.distance)),
    s.closed
      ? stat('爬升', fmtMeters(Math.round(s.climb)))
      : s.drop < 0
        ? stat('净上升', fmtMeters(+(-s.drop).toFixed(1)))
        : stat('净落差', routeDrop(s)),
    stat('最陡', fmtGrade(s.grade)),
    stat('弯道', `${s.turns} 个`),
  ];
}

export function routeGuide(s) {
  return h(
    'div.route-guide',
    h('p', h('b', level(s.level), ` ${names[s.level - 1]} ${s.level}/5`), s.reasons, '，', s.advice, '。'),
    s.scaled ? h('p', '超陡路段已压缩画面高度。车速和坡度按完整海拔计算。') : null,
    s.rideLength > 100000 ? h('p', '沿坡里程超过 100 公里，水平进度会很慢。') : null,
    h(
      'details',
      h('summary', '难度与里程说明'),
      h('p', '从易到难分为入门、休闲、进阶、困难和极限。评级考虑坡度、爬升、弯道、里程、路面和雨天抓地力。'),
      s.closed ? null : h('p', elevations(s), `，平均坡度 ${fmtGrade(-s.drop / s.distance)}。净落差为起点海拔减去终点海拔。`),
      h(
        'p',
        `累计爬升 ${fmtMeters(+s.climb.toFixed(1))}，累计下降 ${fmtMeters(+s.descent.toFixed(1))}。赛程按水平里程计算，沿坡中心线约 ${fmtMeters(Math.round(s.rideLength))}。`,
      ),
    ),
  );
}
