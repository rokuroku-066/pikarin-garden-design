import { paintPixels } from './pixels.js';

// 原稿の薄い橙と無地には何も重ねない。体色とは別に頬と模様を一度ずつ用意する。
export const CHEEK_COLORS = { peach: '#ffaeba', coral: '#ffac82', honey: '#ffc35e' };
export const cheekNames = Object.keys(CHEEK_COLORS);
const cheek = ['  ccc  ', ' ccccc ', 'ccccccc', 'ccccccc', 'ccccccc', ' ccccc ', '  ccc  '];
const marks = {
  dots: ['      oo ', ' oo  ooo ', 'oooo  ss ', ' oos     ', '         '],
  leaves: ['oo     oo', 'oooo oooo', ' soosoos ', '  ss ss  ', '    s    '],
  star: ['    o    ', '   ooo   ', ' ooolooo ', '   oso   ', '    s    '],
};
const gold = { l: '#fff9ce', o: '#ffd16c', s: '#f8bd58' };
const markNames = Object.keys(marks);
const markStart = cheek.length * cheekNames.length;

export function paintCoat(ctx, top) {
  let x = 0;
  for (const color of Object.values(CHEEK_COLORS)) {
    paintPixels(ctx, cheek, { c: color }, x, top);
    x += 7;
  }
  for (const rows of Object.values(marks)) {
    paintPixels(ctx, rows, gold, x, top);
    x += 9;
  }
}

export function drawCoat(ctx, sheet, top, row, look, sleep) {
  const color = cheekNames.indexOf(look.cheek);
  if (!sleep && row !== 2 && color >= 0) {
    const cheekAt = x => ctx.drawImage(sheet, color * 7, top, 7, 7, x, 18, 7, 7);
    if (row === 0) cheekAt(6);
    cheekAt(row === 0 ? 31 : 22);
  }
  const mark = markNames.indexOf(look.mark);
  if (mark < 0) return;
  const x = sleep ? [15, 24, 18][row] : row === 1 ? 23 : 18;
  const y = sleep ? 18 + sleep.exhale : 6;
  ctx.drawImage(sheet, markStart + mark * 9, top, 9, 5, x, y, 9, 5);
}
