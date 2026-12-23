// 道具表与掉落权重。名次越靠后越容易拿到追赶型道具。
export const ITEMS = {
  sardine: { name: '沙丁鱼罐头', tip: '猛冲 1.8 秒', w: (r) => 1.0 + 1.6 * r },
  cannon: { name: '喉囊水炮', tip: '沿路喷出水弹，击中者打滑', w: (r) => (r > 0.01 ? 1.5 : 0.25) },
  jelly: { name: '海蜇', tip: '丢在身后，踩中就滑倒', w: (r) => 1.5 - 0.9 * r },
  puffer: { name: '河豚盾', tip: '8 秒内挡住一次攻击或碰撞', w: (r) => 1.3 - 0.6 * r },
  ink: { name: '乌贼墨', tip: '前方所有对手视线模糊', w: (r) => (r > 0.01 ? 0.9 : 0) },
  gust: { name: '海上强风', tip: '前方对手遭遇逆风，自己顺风', w: (r) => (r > 0.3 ? 1.1 * r : 0) },
};
export const ITEM_KEYS = Object.keys(ITEMS);
/** rel：0 领先 … 1 垫底 */
export function roll(rel, rnd = Math.random) {
  const w = ITEM_KEYS.map((k) => ITEMS[k].w(rel));
  let t = rnd() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) {
    t -= w[i];
    if (t <= 0) return ITEM_KEYS[i];
  }
  return 'sardine';
}
