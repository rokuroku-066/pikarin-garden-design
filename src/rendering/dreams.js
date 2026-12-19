import { PIKARIN_ANCHOR, PIKARIN_SIZE } from './pikarin.js';
import { mixColor } from '../core/color.js';

const WIDTH = 39, HEIGHT = 28;
const EDGE = '#635786', MILK = '#fffdf5', SHADE = '#dbd8f7';

// 頭上に収まらない時は、画面の広い側、それでも狭い時は足元に雲を置く。
// 画面をドラッグして本人が見えなくなったら、雲だけを画面端に残さない。
function placement(x, y, bounds) {
  const left = Math.ceil(bounds.left), right = Math.floor(bounds.right);
  const top = Math.ceil(bounds.top), bottom = Math.floor(bounds.bottom);
  const head = y - PIKARIN_ANCHOR.y;
  if (x < left || x >= right || y - 21 < top || y - 21 >= bottom
    || right - left < WIDTH || bottom - top < HEIGHT) return null;
  const side = right - x >= x - left ? 1 : -1;
  const above = head - HEIGHT - 11;
  const below = y + 11;
  const shoulder = PIKARIN_SIZE / 2 + 11;
  if (above < top + 14 && Math.max(right - x, x - left) >= shoulder + WIDTH) {
    const ty = Math.min(bottom - HEIGHT, Math.max(top + 32, y - 43));
    const dotY = Math.max(top + 5, y - 28);
    return { x: side === 1 ? x + shoulder : x - shoulder - WIDTH, y: ty,
      dots: [[x + side * 25, dotY], [x + side * 30, dotY - 3]] };
  }
  // 縦長の画面では右上の全景ボタンを避けて頭の真上へ寄せる。
  const shift = right - left < 110 ? 3 : 15;
  const tx = Math.max(left, Math.min(right - WIDTH, x + side * shift - 19));
  if (above >= top) return { x: tx, y: above, dots: [[x + side * 3, head - 4], [x + side * 7, head - 8]] };
  if (below + HEIGHT <= bottom) return { x: tx, y: below, dots: [[x + side * 3, y + 4], [x + side * 7, y + 8]] };
  return null;
}

const palette = {
  '#': '#63351f', y: '#fff191', s: '#ffcd5b', p: '#ff955d', e: '#251d27', w: '#ffffff',
  b: '#829cf0', c: '#9fe3f6', v: '#695399', l: '#c2befb',
  g: '#529057', a: '#a4d360', h: '#ffd1d8', f: '#f789aa', r: '#b14d73',
  o: '#e86450', t: '#ffab63', d: '#ad3e4a',
};
const pikarin = [
  '     #####     ',
  '   ##yyyyy##   ',
  '  #yyyyyyyyy#  ',
  ' #yyweyyyweyy# ',
  ' #yyeeyyyeeyy# ',
  ' #yppy###yppy# ',
  '#yyyyy#p#yyyyy#',
  '#ysyyyy#yyyysy#',
  ' ##syyyyyyys## ',
  '  #sssssssss#  ',
  '   ##y###y##   ',
  '    ##   ##    ',
];
const wings = [
  ' vvvv         ',
  'vcwccvv       ',
  'vcwwcbbvv     ',
  'vccbbbcbbv    ',
  ' vbbblbbccvv  ',
  '  vbbblbbccvvv',
  '   vvvvbbbcclv',
  '    vlbvvbbblv',
  '   vlccbbvvbbv',
  '   vblcbbvvvvv',
  '    vbbvv    v',
  '     vv       ',
];
const folded = [
  '  vvvv        ',
  ' vcwccvvv     ',
  ' vcwwcbbbvv   ',
  '  vccbbccbbvvv',
  '   vvvvbbccclv',
  '   vlbbvvvbblv',
  '  vlccbbvvvvvv',
  '   vblbvv    v',
  '    vvv       ',
];
const berry = [
  '     #     gg   ',
  '      #  gaag   ',
  '      # gaag    ',
  '      #gggg     ',
  '   ddd#d dddd   ',
  '  dttooddooood  ',
  ' dtwwtooooooood ',
  ' dtwtoooooooodd ',
  'dtoooooooooooodd',
  'dooooooooooooddd',
  'dooooooooooooddd',
  ' dooooooooooood ',
  ' dooooooooooodd ',
  '  dooooooooodd  ',
  '   ddoooodddd   ',
  '     dddd       ',
];
const flower = [
  '      rrrr      ',
  '     rhhhfr     ',
  '  rrrrhhffrrrr  ',
  ' rhhhfhffrfhhfr ',
  ' rhffrrrrrrhhfr ',
  '  rfrsyyyysrfr  ',
  '   rrsyyyysrr   ',
  '  rhfrssssrfhr  ',
  ' rhhffrrrrfhhfr ',
  ' rhhfrfhffrfhfr ',
  '  rrrrhhffrrrr  ',
  '     rfffr      ',
  '      rrr       ',
];

function stamp(ctx, rows, x, y, direction = 1, colors = palette) {
  rows.forEach((row, dy) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === ' ') continue;
      ctx.fillStyle = colors[row[i]];
      ctx.fillRect(x + i * direction, y + dy, 1, 1);
    }
  });
}

function puff(ctx, color, x, y, width, height, bevel) {
  ctx.fillStyle = color;
  ctx.fillRect(x + bevel, y, width - bevel * 2, height);
  ctx.fillRect(x, y + bevel, width, height - bevel * 2);
  if (bevel > 1) ctx.fillRect(x + 1, y + 1, width - 2, height - 2);
}

// 雲の中央から左右へたどった輪郭。段差が2px以上ある列は輪郭をつなぐ。
const inset = [0, 0, 0, 1, 1, 2, 3, 3, 2, 2, 2, 3, 3, 4, 6, 8, 8, 9, 10, 12];
function cloud(ctx, x, y) {
  for (let i = 0; i < WIDTH; i++) {
    const d = Math.abs(i - 19);
    const cut = inset[d], edge = Math.max(cut + 1, inset[d + 1] ?? HEIGHT / 2);
    ctx.fillStyle = EDGE;
    ctx.fillRect(x + i, y + cut, 1, HEIGHT - cut * 2);
    if (edge * 2 >= HEIGHT) continue;
    ctx.fillStyle = SHADE;
    ctx.fillRect(x + i, y + edge, 1, HEIGHT - edge * 2);
    ctx.fillStyle = MILK;
    ctx.fillRect(x + i, y + edge, 1, HEIGHT - edge * 2 - 2);
  }
}

function sparkle(ctx, x, y, bright) {
  ctx.fillStyle = bright ? '#aa93dc' : SHADE;
  ctx.fillRect(x, y - 1, 1, 3);
  ctx.fillRect(x - 1, y, 3, 1);
}

function scene(ctx, kind, x, y, time, color) {
  const bob = Math.round(Math.sin(time / 440));
  if (kind === 'butterfly') {
    const flap = Math.floor(time / 240) % 2;
    for (const side of [-1, 1]) {
      stamp(ctx, flap ? folded : wings, x + 19 + side * 14, y + 10 + bob + flap * 3, -side);
    }
    ctx.fillStyle = palette.v;
    ctx.fillRect(x + 18, y + 13 + bob, 3, 9);
    stamp(ctx, pikarin, x + 12, y + 4 + bob);
    return;
  }
  if (kind === 'flower') {
    stamp(ctx, ['     g    ', '     g  gg', 'gg   g gag', 'gag  gagg ', ' ggagg    ', '    gg    '], x + 19, y + 16);
    const petals = color ? { ...palette, h: mixColor(color, '#ffffff', 0.52), f: color,
      r: mixColor(color, '#4a224b', 0.57) } : palette;
    stamp(ctx, flower, x + 16 + bob, y + 6, 1, petals);
  } else if (kind === 'fruit') {
    stamp(ctx, berry, x + 16, y + 6 + bob);
  } else {
    const py = y + 17 - Math.round(7 * Math.abs(Math.sin(time / 550)));
    puff(ctx, '#f6a92f', x + 22, py - 4, 9, 9, 2);
    puff(ctx, '#ffe27a', x + 23, py - 3, 7, 7, 2);
    puff(ctx, '#ffffde', x + 24, py - 2, 5, 5, 1);
    ctx.fillStyle = '#f6a92f';
    for (const dx of [-1, 1]) ctx.fillRect(x + 26 + dx * 6, py, 1, 1);
  }
  stamp(ctx, pikarin, x + 6, y + 10 + bob);
}

/** 空想の中は保存された題材と表示時刻だけで描く。座標はCanvas上の足元。 */
export function drawDream(ctx, kind, x, y, visualTime = 0, visibleBounds = null, flowerColor = null) {
  if (!['butterfly', 'play', 'flower', 'fruit'].includes(kind)) return;
  const bubble = placement(Math.round(x), Math.round(y), visibleBounds
    ?? { left: 0, top: 0, right: ctx.canvas.width, bottom: ctx.canvas.height });
  if (!bubble) return;
  ctx.save();
  bubble.dots.forEach(([dx, dy], i) => {
    puff(ctx, EDGE, dx - i - 1, dy - i - 1, 3 + 2 * i, 3 + 2 * i, 1);
    ctx.fillStyle = MILK;
    ctx.fillRect(dx - i, dy - i, 1 + 2 * i, 1 + 2 * i);
  });
  const twinkle = Math.floor(visualTime / 650) % 2;
  cloud(ctx, bubble.x, bubble.y);
  sparkle(ctx, bubble.x + 8, bubble.y + 8, twinkle);
  sparkle(ctx, bubble.x + 34, bubble.y + 15, !twinkle);
  scene(ctx, kind, bubble.x, bubble.y, visualTime, flowerColor);
  ctx.restore();
}
