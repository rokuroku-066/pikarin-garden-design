import { butterfliesActive, POLLINATION_TICKS } from '../simulation/pollinators.js';
import { FLOWER_SEED_FLIGHT, seedDrift } from '../simulation/dispersal.js';
import { ENVIRONMENT_INTERVAL } from '../core/config.js';
import { mixColor } from '../core/color.js';
import { paintPixels } from './pixels.js';
import { flowerLayout } from './wildflowers.js';

const mark = (ctx, color, x, y, width = 1, height = 1) => {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
};

// 風向が変わるまでは、環境更新までの一歩を少しずつ見せる。奥行きにも同じ位置を使う。
export function flyingSeedPosition(world, seed, time) {
  const fraction = time ? world.tick % ENVIRONMENT_INTERVAL / ENVIRONMENT_INTERVAL : 0;
  if (!fraction) return seed;
  const { dx, dy } = seedDrift(world, seed);
  return { ...seed, x: seed.x + dx * fraction, y: seed.y + dy * fraction };
}

export function drawWindSeed(ctx, seed, tile, time) {
  const airborne = seed.flight > 0;
  const rise = airborne ? tile * seed.flight / FLOWER_SEED_FLIGHT : 0;
  const bob = airborne && time ? Math.sin(time / 470 + seed.id) : 0;
  const x = Math.round((seed.x + 0.5) * tile), y = Math.round((seed.y + 0.5) * tile - rise - bob);
  if (airborne) {
    paintPixels(ctx, ['w  w  w', ' wswsw ', '  sss  ', '   w   ', '  #cc# ', '   c#  '],
      { w: '#fffef3', s: '#f9ebc9', '#': '#80583e', c: seed.heritage?.color ?? '#d4aa6e' },
      x - 3, y - 5);
    return;
  }
  mark(ctx, '#866c46', x, y);
  if (seed.journey) {
    mark(ctx, '#664636', x - 1, y, 3);
    mark(ctx, '#e0a54f', x, y - 1, 2);
    mark(ctx, '#fffce3', x - 2, y - 3, 3);
    mark(ctx, '#f5dba5', x - 1, y - 2, 2);
  }
}

// 前翅の白い斑点と後翅の濃いふちを、羽を畳んだときにも残す。
const wings = [
  { '#': '#614338', s: '#ce7032', m: '#ffc754', w: '#fff6ca' },
  { '#': '#654056', s: '#c95875', m: '#ff9fae', w: '#fff0d8' },
  { '#': '#443e64', s: '#7861bb', m: '#b6baff', w: '#edfaff' },
];
const spread = ['ss     ss', 'swm# #mws', 'smms#smms', ' ssp#pss ', ' sps#sps ', '  s # s  '];
const folded = ['   ss', '  sws', '#smms', ' #ps ', ' #ps ', ' #s  '];

export function butterflyPerch(butterfly, world, tile, time) {
  if (butterfly.phase !== 'flower' || !butterfly.visitTicks) return null;
  const target = world.flowers.find(f => f.id === butterfly.targetFlowerId);
  return target ? flowerLayout(target, tile, time, world.weather === 'rain') : null;
}

export function drawButterfly(ctx, butterfly, world, tile, time, perch = butterflyPerch(butterfly, world, tile, time)) {
  const active = butterfliesActive(world);
  const flying = butterfly.phase === 'wander' || butterfly.phase === 'leave'
    || (butterfly.phase === 'flower' && butterfly.visitTicks === 0);
  const x = perch ? perch.headX : Math.round((butterfly.x + 0.5) * tile);
  const y = perch ? perch.headY - 1 : Math.round((butterfly.y + 0.5) * tile) - (flying ? 8 : 4);
  const open = (active || flying) && Math.floor(time / 140 + butterfly.id) % 2 === 0;
  const base = wings[butterfly.id % wings.length];
  const previous = butterfly.phase !== 'leave' && butterfly.lastFlowerId != null
    ? world.flowers.find(flower => flower.id === butterfly.lastFlowerId) : null;
  const color = previous?.heritage?.color;
  if (color) {
    // 今の羽ばたきと滞在の進みから描く。滞在を終えるまでは前の花の色。
    const scatter = 1 - butterfly.visitTicks / POLLINATION_TICKS;
    const shade = mixColor(color, '#613757', .45);
    for (const side of [-1, 1]) {
      const wave = Math.sin(time / 360 + butterfly.id + side);
      const px = x + side * Math.round(2 + (4 + wave) * scatter);
      const py = y + Math.round((side + 1 + wave) * scatter) + 2;
      mark(ctx, shade, px - 1, py, 3);
      mark(ctx, color, px - 1, py - 1, 3);
      mark(ctx, '#fff8dc', px, py - 2);
    }
  }
  const pattern = open ? spread : folded;
  const visitor = world.coevolution.visitor;
  const m = visitor && visitor.id === butterfly.id ? visitor.color : base.m;
  paintPixels(ctx, pattern, { ...base, m, p: color ?? base.m }, x - (open ? 4 : 1), y - 4);
}

const cachePositions = [[-6, -5], [1, -5], [-2, -10]];

/** 場所ごとに葉の日よけがある貯蔵庫。山の高さと色は実の数・鮮度から決まる。 */
export function drawFoodCache(ctx, cache, tile) {
  const x = Math.round((cache.x + 0.5) * tile), y = Math.round((cache.y + 0.5) * tile);
  if (!cache.fruits.length) return;
  const post = '#6e4830';
  for (const dx of [-9, 7]) {
    mark(ctx, post, x + dx, y - 13, 3, 14);
    mark(ctx, '#e8a451', x + dx + 1, y - 12, 1, 11);
  }
  mark(ctx, post, x - 10, y - 1, 21, 4);
  mark(ctx, '#cb8047', x - 9, y, 19, 2);
  mark(ctx, '#ffda86', x - 7, y, 14);
  for (let step = 0; step < 4; step++) {
    const span = 5 + step * 2;
    mark(ctx, '#375343', x - span, y - 19 + step, 2 * span + 1, 4);
    mark(ctx, '#84a939', x - span + 1, y - 18 + step, 2 * span - 1, 2);
    mark(ctx, '#c0dc62', x - span + 1, y - 18 + step, span);
  }
  for (const dx of [-9, -5, -1, 3, 7]) mark(ctx, '#639446', x + dx, y - 14, 3, 2);
  for (let i = 0; i < cache.fruits.length; i++) {
    const { freshness } = cache.fruits[i];
    const px = x + (cache.fruits.length === 1 ? -2 : cachePositions[i][0]), py = y + cachePositions[i][1];
    const color = freshness > 0.65 ? '#ff8743' : freshness > 0.3 ? '#ba703d' : '#978267';
    mark(ctx, '#713c35', px, py, 5, 5);
    mark(ctx, '#713c35', px - 1, py + 1, 7, 3);
    mark(ctx, color, px, py + 1, 5, 3);
    mark(ctx, freshness > 0.3 ? '#ffdc86' : '#b0a180', px + 1, py + 1, 2);
    mark(ctx, freshness > 0.3 ? '#488248' : '#846537', px + 2, py - 1, 3, 2);
  }
}
