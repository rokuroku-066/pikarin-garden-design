import { paintPixels } from './pixels.js';

// 中央は原稿の黄色。色見本・夢・本体のシートで同じ順に使う。
export const COAT_TONES = [
  ['山吹色', 255, 205, 65],
  ['ひまわり色', 255, 214, 84],
  ['たんぽぽ色', 255, 222, 105],
  ['たまご色', 254, 229, 129],
  ['淡い黄色', 252, 236, 156],
  ['バター色', 253, 240, 173],
  ['薄いレモン色', 254, 243, 190],
  ['クリーム色', 255, 246, 205],
  ['淡いクリーム色', 255, 249, 221],
].map(([name, r, g, b], index) => ({
  name, r, g, b, index, color: '#' + [r, g, b].map(c => c.toString(16).padStart(2, '0')).join(''),
}));

export function coatTone(hue = 0.5) {
  // 親子のわずかな差も見えるよう、0.25～0.75を9段階に広げる。
  return COAT_TONES[Math.max(0, Math.min(8, Math.round((hue - 0.25) * 16)))];
}

// 夢の中の初代は、その絵に使っていた黄色を保つ。
export function dreamColor(hue, original) {
  const tone = coatTone(hue);
  return tone === coatTone() ? original : tone.color;
}

// 原稿の薄い橙の頬には何も重ねない。
export const CHEEK_COLORS = { peach: '#ffaeba', coral: '#ffac82', honey: '#ffc35e' };
export const cheekNames = Object.keys(CHEEK_COLORS);
const cheek = ['  ccc  ', ' ccccc ', 'ccccccc', 'ccccccc', 'ccccccc', ' ccccc ', '  ccc  '];

export function paintCheeks(ctx, top) {
  let x = 0;
  for (const color of Object.values(CHEEK_COLORS)) {
    paintPixels(ctx, cheek, { c: color }, x, top);
    x += 7;
  }
}

export function drawCheeks(ctx, sheet, top, row, name) {
  const color = cheekNames.indexOf(name);
  if (row === 2 || color < 0) return;
  const cheekAt = x => ctx.drawImage(sheet, color * 7, top, 7, 7, x, 18, 7, 7);
  if (row === 0) cheekAt(6);
  cheekAt(row === 0 ? 31 : 22);
}
