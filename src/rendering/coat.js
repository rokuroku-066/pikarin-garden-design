const tones = [
  ['山吹色', '#ffcd41'],
  ['ひまわり色', '#ffd654'],
  ['たんぽぽ色', '#ffde69'],
  ['たまご色', '#fee581'],
  ['淡い黄色', '#fcec9c'],
  ['バター色', '#fdf0ad'],
  ['薄いレモン色', '#fef3be'],
  ['クリーム色', '#fff6cd'],
  ['淡いクリーム色', '#fff9dd'],
].map(([name, color]) => ({ name, color }));

export function coatTone(hue = 0.5) {
  // 親子のわずかな差も見えるよう、0.25～0.75を9段階に広げる。
  return tones[Math.max(0, Math.min(8, Math.round((hue - 0.25) * 16)))];
}

export const CHEEK_COLORS = { peach: '#ffaeba', coral: '#ffac82', honey: '#ffc35e' };
