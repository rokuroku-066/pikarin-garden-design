// 並び順は系統と突然変異から花色を決める時にも使う。
export const FLOWER_COLORS = Object.freeze({
  '#ff9588': 'さんご色', '#fff3b0': 'たまご色', '#c6a1ff': 'すみれ色',
  '#ffb6d8': '桃色', '#9ddfff': '空色', '#ffb661': 'あんず色',
});

// 形質を持たない株は、元の種類に対応する花色で描く。
export function petalColor(flower) {
  if (/^#[0-9a-f]{6}$/i.test(flower.heritage?.color)) return flower.heritage.color;
  const kind = Number.isFinite(flower.kind) ? Math.max(0, Math.min(2, Math.floor(flower.kind))) : 0;
  return ['#f7e9c3', '#eab7b1', '#bcc0e6'][kind];
}

// 保存する花色も描画用パレットも、同じ8bitの丸めで混ぜる。
export function mixColor(from, to, ratio) {
  const component = offset => Math.round(parseInt(from.slice(offset, offset + 2), 16) * (1 - ratio)
    + parseInt(to.slice(offset, offset + 2), 16) * ratio).toString(16).padStart(2, '0');
  return `#${component(1)}${component(3)}${component(5)}`;
}
