import { butterfliesActive, POLLINATION_TICKS } from '../simulation/pollinators.js';
import { FLOWER_SEED_FLIGHT, seedDrift } from '../simulation/dispersal.js';
import { ENVIRONMENT_INTERVAL } from '../core/config.js';
import { mixColor } from '../core/color.js';
import { paintPixels } from './pixels.js';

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

export function drawButterfly(ctx, butterfly, world, tile, time) {
  const active = butterfliesActive(world);
  const flying = butterfly.phase === 'wander' || butterfly.phase === 'leave'
    || (butterfly.phase === 'flower' && butterfly.visitTicks === 0);
  const x = Math.round((butterfly.x + 0.5) * tile);
  const y = Math.round((butterfly.y + 0.5) * tile) - (flying ? 8 : 4);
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
  paintPixels(ctx, pattern, { ...base, p: color ?? base.m }, x - (open ? 4 : 1), y - 4);
}

const cachePositions = [[-3, 0], [1, 0], [-1, -3]];

/** 在庫1個につき実1個。鮮度を色で示し、器や素材を無償生成しない。 */
export function drawFoodCache(ctx, cache, tile) {
  const x = Math.round((cache.x + 0.5) * tile), y = Math.round((cache.y + 0.5) * tile);
  for (let i = 0; i < cache.fruits.length; i++) {
    const { freshness } = cache.fruits[i];
    const px = x + cachePositions[i][0], py = y + cachePositions[i][1];
    const color = freshness > 0.65 ? '#f39346' : freshness > 0.3 ? '#ba703d' : '#978267';
    mark(ctx, '#7a5337', px, py, 3, 3);
    mark(ctx, '#7a5337', px - 1, py + 1, 1);
    mark(ctx, color, px, py, 2, 2);
    mark(ctx, color, px + 2, py + 1);
    mark(ctx, freshness > 0.3 ? '#ffdc86' : '#b0a180', px, py);
    mark(ctx, freshness > 0.3 ? '#4a733c' : '#846537', px + 1, py - 1, 2);
  }
}
