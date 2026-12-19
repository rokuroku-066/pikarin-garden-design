import { mixColor } from '../core/color.js';
import { tileAt } from '../simulation/spatial.js';
import { paintPixels } from './pixels.js';

const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// すぐ岸のそばか、もう一つ沖まで。入り江でも一つのマスを何度も数えない。
export function lilyPad(world, x, y, hash, foliage, light) {
  const water = tileAt(world, x, y);
  if (water?.terrain !== 'water') return null;
  let shore = null, supply = 0;
  for (const [dx, dy] of directions) {
    const near = tileAt(world, x + dx, y + dy);
    const steps = near?.terrain === 'water' ? 2 : 1;
    const bank = steps === 1 ? near : tileAt(world, x + 2 * dx, y + 2 * dy);
    if (bank?.terrain !== 'land') continue;
    const growth = ((bank.grass + bank.fertility) / 2) * (1 - bank.wear) / steps;
    if (growth > supply) {
      supply = growth;
      shore = bank;
    }
  }
  const vigor = supply * foliage * (1 - water.shade) * (1 + (world.hydrology?.level ?? 0)) / 2;
  const need = hash / 0x100000000;
  if (!(vigor > need)) return null;
  const surplus = 1 - need / vigor;
  const bud = surplus > .5;
  return { size: Math.min(2, Math.floor(3 * surplus)), bud, open: surplus * light > .5, glow: shore.flowerGlow };
}

const leaves = [
  [' hh ', 'hggd', ' dd ', ' ww '],
  [' hhh ', 'hgggg', 'ggldd', ' dd d', ' www '],
  ['  hhh  ', ' hgggg ', 'hgglgld', 'gggg dd', ' ddd  d', '  wwww '],
];
const greens = { h: '#c6eb86', g: '#84c767', l: '#acd56d', d: '#398a65', w: '#399fa7' };
const flower = ['   a   ', ' a b a ', ' aboba ', '  bbb  ', '   d   '];
const bud = [' a ', ' b ', ' d '];

export function drawLilyPad(ctx, pad, px, py, tile, hash) {
  const leaf = leaves[pad.size];
  const width = leaf[0].length;
  const mirror = Boolean(hash & 1);
  const x = px + ((hash >>> 4) % (tile - width + 1));
  const y = py + tile - leaf.length - ((hash >>> 12) % (tile - leaf.length - 1));
  if (tile >= width + leaves[0][0].length && pad.size > 0) {
    const offX = x - px < (tile - width) / 2 ? tile - leaves[0][0].length : 0;
    paintPixels(ctx, leaves[0], greens, px + offX, y - 1, !mirror);
  }
  paintPixels(ctx, leaf, greens, x, y, mirror);
  if (!pad.bud) return;
  const tint = pad.glow ? mixColor('#ffbace', pad.glow.color, pad.glow.strength) : '#ffbace';
  const petals = { a: '#fffde7', b: tint, o: '#ffb341', d: mixColor(tint, '#993c61', .55) };
  const rows = pad.open ? flower : bud;
  paintPixels(ctx, rows, petals, x + ((width - rows[0].length) >> 1), y - 2);
}
