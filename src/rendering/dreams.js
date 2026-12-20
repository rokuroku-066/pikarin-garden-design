import { PIKARIN_ANCHOR, PIKARIN_SIZE, pikarinScale } from './pikarin.js';
import { CHEEK_COLORS, dreamColor } from './coat.js';
import { mixColor } from '../core/color.js';
import { dreamScene } from '../character/dreams.js';
import { DREAM_WIDTH, DREAM_HEIGHT, dreamPlacement, dreamBeat } from './dream-pair.js';
import { poses, smallPoses } from './dream-poses.js';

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
  ' #yuuy###yuuy# ',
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
function cloud(ctx, x, y, shape = inset, height = HEIGHT) {
  for (let i = 0; i < shape.length * 2 - 1; i++) {
    const d = Math.abs(i - shape.length + 1);
    const cut = shape[d];
    const next = Math.max(shape[d - 1] ?? 0, shape[d + 1] ?? height / 2);
    const edge = Math.max(cut + 1, next);
    ctx.fillStyle = EDGE;
    ctx.fillRect(x + i, y + cut, 1, height - cut * 2);
    if (edge * 2 >= height) continue;
    ctx.fillStyle = SHADE;
    ctx.fillRect(x + i, y + edge, 1, height - edge * 2);
    ctx.fillStyle = MILK;
    ctx.fillRect(x + i, y + edge, 1, height - edge * 2 - 2);
  }
}

function bubbles(ctx, dots) {
  dots.forEach(([dx, dy, size], index) => {
    const r = size ?? index;
    puff(ctx, EDGE, dx - r - 1, dy - r - 1, 3 + 2 * r, 3 + 2 * r, 1);
    ctx.fillStyle = MILK;
    ctx.fillRect(dx - r, dy - r, 1 + 2 * r, 1 + 2 * r);
  });
}

function petals(color) {
  return color ? { ...palette, h: mixColor(color, '#ffffff', 0.52), f: color,
    r: mixColor(color, '#4a224b', 0.57) } : palette;
}

function sparkle(ctx, x, y, bright) {
  ctx.fillStyle = bright ? '#aa93dc' : SHADE;
  ctx.fillRect(x, y - 1, 1, 3);
  ctx.fillRect(x - 1, y, 3, 1);
}

function dreamer(ctx, body, x, y, { appearance, fur }, dir = 1) {
  const cheek = CHEEK_COLORS[appearance?.cheek] ?? palette.p;
  stamp(ctx, body, x, y, dir, { ...palette, y: fur, u: cheek });
}

function scene(ctx, kind, x, y, time, color, look) {
  const bob = Math.round(Math.sin(time / 440));
  if (kind === 'butterfly') {
    const flap = Math.floor(time / 240) % 2;
    for (const side of [-1, 1]) {
      stamp(ctx, flap ? folded : wings, x + 19 + side * 14, y + 10 + bob + flap * 3, -side);
    }
    ctx.fillStyle = palette.v;
    ctx.fillRect(x + 18, y + 13 + bob, 3, 9);
    dreamer(ctx, pikarin, x + 12, y + 4 + bob, look);
    return;
  }
  if (kind === 'flower') {
    stamp(ctx, ['     g    ', '     g  gg', 'gg   g gag', 'gag  gagg ', ' ggagg    ', '    gg    '], x + 19, y + 16);
    stamp(ctx, flower, x + 16 + bob, y + 6, 1, petals(color));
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
  dreamer(ctx, pikarin, x + 6, y + 10 + bob, look);
}

/** 入眠時の題材と睡眠の長さで場面を選び、表示時刻で動かす。座標はCanvas上の足元。 */
export function drawDream(ctx, kind, x, y, visualTime = 0, visibleBounds = null, flowerColor = null, traits, actionTicks) {
  if (!['butterfly', 'play', 'flower', 'fruit'].includes(kind)) return;
  const bubble = placement(Math.round(x), Math.round(y), visibleBounds
    ?? { left: 0, top: 0, right: ctx.canvas.width, bottom: ctx.canvas.height });
  if (!bubble) return;
  ctx.save();
  bubbles(ctx, bubble.dots);
  const twinkle = Math.floor(visualTime / 650) % 2;
  cloud(ctx, bubble.x, bubble.y);
  sparkle(ctx, bubble.x + 8, bubble.y + 8, twinkle);
  sparkle(ctx, bubble.x + 34, bubble.y + 15, !twinkle);
  const look = { appearance: traits?.appearance, fur: dreamColor(traits?.hue, palette.y) };
  const page = dreamScene(actionTicks);
  if (page === 'begin') scene(ctx, kind, bubble.x, bubble.y, visualTime, flowerColor, look);
  else story(ctx, { ...look, page, kind, color: flowerColor, phase: visualTime / 620 }, pikarin,
    bubble.x + 19, bubble.y, 1);
  ctx.restore();
  return { left: bubble.x, top: bubble.y, width: WIDTH, height: HEIGHT };
}

const twinCloud = [2, 2, 2, 3, 3, 3, 2, 2, 1, 1, 0, 0, 0, 0, 0, 1, 1, 2, 3, 4, 5, 5, 6, 6, 7, 8, 9, 11, 13];
const little = [
  '   #####   ',
  '  #yyyyy#  ',
  ' #ywyyywy# ',
  ' #yeyyyey# ',
  '#yuuy#yuuy#',
  '#syyyyyyys#',
  ' #syyyyys# ',
  '  #sssss#  ',
  '   ## ##   ',
];
const heart = [' rr rr ', 'rwhfhhr', 'rhffffr', ' rfffr ', '  rfr  ', '   r   '];

// 二人で一つの雲に入るときも、一人分の幅に収まる小さな題材。
const tiny = {
  butterfly: [' vv   vv ', 'vcbv vbcv', 'vwcbvbcwv', 'vbbblbbbv', ' vlbvblv ', ' vbcvcbv ', '  vv vv  '],
  flower: ['   rrr   ', ' rrfhfrr ', 'rhhfyfhhr', ' rfyysfr ', 'rhffsffhr', ' rrfhfrr ', '   rrr   '],
  fruit: ['    # gg ', '  dd#gad ', ' dtwdoood', ' dowooodd', ' dooooodd', '  dooood ', '   dddd  '],
  play: ['   sss   ', '  syyys  ', ' sywwwys ', ' sywwwys ', ' sywwwys ', '  syyys  ', '   sss   '],
};
const hug = pikarin.map(row => row.replaceAll('we', 'yy'));
const hugLittle = little.map(row => row.replaceAll('w', 'y').replaceAll('eyyye', 'eeyee'));

// 翼や花弁を左右に広げ、足を乗せても題材の色と輪郭を残す。
const rideColumns = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6, 7, 7, 8];
const rides = Object.fromEntries(Object.entries(tiny).map(([kind, rows]) =>
  [kind, rows.map(row => rideColumns.map(i => row[i]).join(''))]));
const flakes = {
  butterfly: [' b ', 'blb', ' b '], flower: [' ff', 'fhf', 'ff '],
  fruit: [' ag', 'gag', 'gg '], play: [' s ', 'sys', ' s '],
};

function starrySky(ctx, x, y, dir, bob) {
  for (let i = -9; i <= 9; i++) {
    const span = Math.round(11 * Math.sqrt(1 - (i / 9) ** 2));
    ctx.fillStyle = i < 1 ? '#7163ad' : '#9785d4';
    ctx.fillRect(x - span, y + 14 + i, span * 2 + 1, 1);
  }
  for (const [dx, dy] of [[-6, 9], [0, 7], [6, 10], [9, 14], [-9, 15]]) {
    stamp(ctx, [' y ', 'ywy', ' y '], x + dir * (dx - 1), y + dy - 1 + bob, dir);
  }
}

// 両側の物語を雲の内側に向ける。座標の基準は各自の場面の上辺中央。
function story(ctx, beat, body, x, y, dir) {
  const { page, kind, phase, color } = beat;
  const pose = body === little ? smallPoses : poses;
  const bob = Math.round(Math.sin(phase)), sway = Math.round(2 * Math.cos(phase));
  // 上端に寄るときは、二人の雲の外側のくびれをよける。
  const drift = Math.round(Math.cos(phase));
  const side = offset => x + dir * offset;
  const colors = kind === 'flower' ? petals(color) : kind === 'play' ? { ...palette, s: '#f6a92f' } : palette;
  const subject = (dx, top) => stamp(ctx, tiny[kind], side(dx - 4), y + top, dir, colors);
  const actor = (dx, feet, rows = body) =>
    dreamer(ctx, rows, side(dx - Math.floor(rows[0].length / 2)), y + feet - rows.length, beat, dir);
  switch (page) {
    case 'lift':
      subject(drift, 4 + bob);
      actor(0, 24, pose.lift);
      break;
    case 'ride':
      for (const s of [-1, 1]) {
        stamp(ctx, ['l', 'l', 'l', ' ', 'l'], side(s * 10), y + 14 + bob);
      }
      stamp(ctx, rides[kind], side(-7), y + 15 + bob, dir, colors);
      actor(0, 15 + bob, pose.cheer);
      break;
    case 'shower': {
      for (let i = 0; i < 6; i++) {
        const fall = Math.floor(7 + (phase * 4 + i * 7) % 12);
        const dx = i * 3 - 9 + Math.round(Math.sin(phase + i));
        stamp(ctx, flakes[kind], side(dx), y + fall, dir, colors);
      }
      subject(6, 5 + bob);
      actor(-2, 23, pose.cheer);
      break;
    }
    case 'follow':
      stamp(ctx, ['lllll', '     ', ' lll '], side(-11), y + 10 + bob, dir);
      subject(8 + bob, 10 + sway);
      actor(-3, 21 - Math.round(Math.abs(Math.sin(phase * 2)) * 3), pose.run);
      break;
    case 'stars':
      starrySky(ctx, x, y, dir, bob);
      subject(6, 15 + bob);
      actor(-3, 21 + bob);
      break;
    case 'hug':
      actor(0, 19 + bob, body === little ? hugLittle : hug);
      subject(0, 15 + bob);
      dreamer(ctx, ['##       ##', '#ys     sy#', ' ##     ## '], side(-5), y + 16 + bob, beat, dir);
      break;
    case 'hush':
      subject(7, 15);
      actor(-3, 21, pose.sleep);
      stamp(ctx, ['vvv', ' v ', 'vvv'], x - 4, y + 9);
      stamp(ctx, ['vvvvv', '   v ', '  v  ', ' v   ', 'vvvvv'], x + 1 + bob, y + 5 + bob);
      break;
  }
}

// 二人の題材は左右それぞれの側に置き、姿や花色を入れ替えない。
function dreamSide(ctx, beat, x, y, dir) {
  const { kind, phase, rise, color, ageTicks } = beat;
  const lift = Math.round(rise * 3);
  const side = offset => x + dir * offset;
  const center = side((kind === 'butterfly' ? 15 : 17) + Math.round(rise * 2));
  const body = pikarinScale(ageTicks, beat.appearance?.size) < little[0].length / pikarin[0].length ? little : pikarin;
  if (beat.page !== 'begin') return story(ctx, beat, body, side(14), y + 1, dir);
  const base = y + 25 - lift;
  const flutter = Math.sin(phase * 3) > 0;
  if (kind === 'butterfly') {
    stamp(ctx, flutter ? folded : wings, center - dir * 14, base - 10 + (flutter ? 2 : 0), dir);
    stamp(ctx, folded, center + dir * 9, base - 10, -dir);
    ctx.fillStyle = palette.v;
    ctx.fillRect(center - 1, base - 6, 3, 7);
  } else if (kind === 'flower') {
    stamp(ctx, [' g      ', ' gg   gg', ' gaggag ', '  gggg  '], side(7), y + 17, dir);
    stamp(ctx, flower, side(6 + Math.round(Math.cos(phase))), y + 7 - Math.round(rise), dir, petals(color));
  } else if (kind === 'fruit') {
    stamp(ctx, berry, side(6), y + 7 - lift, dir);
  } else {
    const px = side(12 - Math.round(Math.cos(phase) * 3)), py = y + 16 - lift * 2;
    puff(ctx, '#f6a92f', px - 5, py - 5, 11, 11, 3);
    puff(ctx, color, px - 4, py - 4, 9, 9, 2);
    puff(ctx, '#ffffde', px - 2, py - 2, 5, 5, 1);
    sparkle(ctx, px, py, false);
  }
  const feet = kind === 'butterfly' ? base - 6 : base;
  dreamer(ctx, body, center - dir * Math.floor(body[0].length / 2), feet - body.length, beat, dir);
  sparkle(ctx, side(5), y + 13 + lift, flutter);
}

export function drawPairedDream(ctx, world, scene, time, bounds) {
  const bubble = dreamPlacement(scene.figures, scene.dreamNeighborId, bounds
    ?? { left: 0, top: 0, right: ctx.canvas.width, bottom: ctx.canvas.height });
  if (!bubble) return false;
  const { x, y, ids, dots } = bubble;
  const [a, b] = ids.map(id => dreamBeat(world.characters.find(actor => actor.id === id), world.tick, time));
  ctx.save();
  bubbles(ctx, dots);
  cloud(ctx, x, y, twinCloud, DREAM_HEIGHT);
  dreamSide(ctx, a, x, y, 1);
  dreamSide(ctx, b, x + DREAM_WIDTH - 1, y, -1);
  const center = x + Math.floor(DREAM_WIDTH / 2);
  if (Math.min(a.rise, b.rise) > 0.7) {
    stamp(ctx, heart, center - 3, y + 6, 1, petals(mixColor(a.color, b.color, 0.5)));
  } else {
    for (const [i, beat] of [a, b].entries()) {
      const px = center + (i ? 1 : -1) * Math.round(5 - beat.rise * 4);
      const py = y + 10 - Math.round(beat.rise * 4);
      puff(ctx, beat.color, px - 1, py - 1, 3, 3, 1);
    }
  }
  ctx.restore();
  return { left: x, top: y, width: DREAM_WIDTH, height: DREAM_HEIGHT };
}
