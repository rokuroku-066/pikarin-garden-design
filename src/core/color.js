// 並び順は系統と突然変異から花色を決める時にも使う。
export const FLOWER_COLORS = Object.freeze({
  '#ff9588': 'さんご色', '#fff3b0': 'たまご色', '#c6a1ff': 'すみれ色',
  '#ffb6d8': '桃色', '#9ddfff': '空色', '#ffb661': 'あんず色',
});

// 色相を赤・黄・緑・水色・青・紫の6区間で表す。明暗の幅を保ち、何代混ぜても灰色に寄せない。
function pigment(color) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const high = Math.max(r, g, b), low = Math.min(r, g, b), span = high - low;
  const hue = !span ? 0 : high === r ? (g - b) / span
    : high === g ? 2 + (b - r) / span : 4 + (r - g) / span;
  return { hue: (hue + 6) % 6, high, low };
}

function hueDistance(from, to) {
  const delta = to - from;
  return Math.abs(delta) <= 3 ? delta : delta - Math.sign(delta) * 6;
}

export const flowerHue = color => pigment(color).hue;

export function seedColor(mother, pollen, ratio, moistureGap, glows) {
  const a = pigment(mother), b = pollen ? pigment(pollen) : a;
  const hue = a.hue + hueDistance(a.hue, b.hue) * ratio + moistureGap;
  const base = ((hue % 6) + 6) % 6;
  let shift = 0, weight = 1;
  for (const { color, strength } of glows) {
    const light = pigment(color);
    if (light.high === light.low) continue;
    shift += hueDistance(base, light.hue) * strength;
    weight += strength;
  }
  const angle = base + shift / weight;
  const high = a.high + (b.high - a.high) * ratio;
  const low = a.low + (b.low - a.low) * ratio;
  const channel = peak => {
    const distance = Math.abs(hueDistance(peak, (angle + 6) % 6));
    const value = high - (high - low) * Math.max(0, Math.min(1, distance - 1));
    return Math.round(value).toString(16).padStart(2, '0');
  };
  return '#' + channel(0) + channel(2) + channel(4);
}

// 色名は表示だけに使う。新しい呼び名を初期色・突然変異の候補には加えない。
const names = Object.entries({ ...FLOWER_COLORS, '#caff92': '若草色', '#85ffba': 'ミント色',
  '#8afffa': '浅葱色', '#9396ff': '藤色', '#ff91fd': '牡丹色' })
  .map(([color, name]) => ({ ...pigment(color), name }));

export function flowerColorName(color) {
  if (!color) return undefined;
  const { hue, high, low } = pigment(color);
  if (high !== 255 || low === high) return undefined;
  const distance = item => Math.abs(hueDistance(hue, item.hue));
  return names.reduce((best, item) => distance(item) < distance(best) ? item : best).name;
}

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
