import { clamp } from '../core/config.js';
import { petalColor, mixColor } from '../core/color.js';
import { RAINBOW_TICKS, PRINT_TICKS, LEAF_TICKS, WAVE_GLOW, waveAge } from '../simulation/seasons.js';
import { hash, paintPixels } from './pixels.js';

export const summerPalette = {
  grass: ['#53a46d', '#58a970', '#5dae74', '#62b277', '#67b67b'],
  dry: ['#93ae5c', '#98b260', '#9db664', '#a2ba68', '#a7be6b'],
  shaded: ['#45966b', '#4a9b6e', '#4fa072', '#54a475', '#59a879'],
  tuft: '#347f55', tuftLight: '#ade573', leavesDark: '#2e604a', leaves: '#407c4c',
  leavesLight: '#5e9953', leavesTop: '#8bbb66',
};

/** 先の季節への色移りは後半だけ。日照や生長の係数には使わない。 */
export function seasonBlend(progress) {
  const t = clamp(progress * 2 - 1);
  return t * t * (3 - 2 * t);
}

const spectrum = ['#ff737f', '#ffaf57', '#fff178', '#91e78c', '#73e3f3', '#849aff', '#d7a0ff'];
const leaves = [
  { s: '#a33f2b', c: '#ec5435', h: '#ffaf57' },
  { s: '#b76928', c: '#f5a336', h: '#ffe583' },
  { s: '#8e392f', c: '#df473e', h: '#ff9670' },
];
const leaf = [' hh ', 'hccs', 'css ', 's   '];
const broadLeaf = [' hh ', 'hchc', 'cccs', ' ss '];
const snowTones = ['#eef9ff', '#e8f6ff', '#e4f1fd', '#e7f3ff'];
const freshLeaf = [' hh ', 'hccs', 'css '];
const crystal = [' h ', 'hwh', ' s '];
const frost = { h: '#eaf8ff', w: '#ffffff', s: '#bad8ee' };
const SNOW_PUFF_TICKS = 6;

function box(ctx, color, x, y, width = 1, height = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), width, height);
}

function petalGround(world, tile, x, y) {
  if (x < 0 || y < 0 || x + 2 >= world.width * tile || y + 1 >= world.height * tile) return false;
  for (let row = Math.floor(y / tile); row <= Math.floor((y + 1) / tile); row++) {
    for (let col = Math.floor(x / tile); col <= Math.floor((x + 2) / tile); col++) {
      const cell = world.tiles[row * world.width + col];
      if (cell?.terrain !== 'land' || cell.stone || cell.shallow > .035 || cell.puddle > .35) return false;
    }
  }
  return true;
}

function springPetals(ctx, world, { tile, figures }, flower, time) {
  const x = (flower.x + .5) * tile, y = (flower.y + .7) * tile;
  let breeze = 0;
  if (time > 0 && world.weather !== 'rain') {
    for (const { pose, point } of figures ?? []) {
      if (pose?.moving) breeze = Math.max(breeze, 1 - Math.hypot(point.x - x, point.y - y) / (2 * tile));
    }
  }
  const color = petalColor(flower);
  for (let i = 0; i < 4; i++) {
    const h = hash(flower.x, flower.y, flower.id * 4 + i);
    const side = i % 2 ? 1 : -1;
    const lift = breeze ? breeze * (.5 + .5 * Math.sin(time / 360 + h % 7)) : 0;
    const px = Math.round(x + side * (tile / 2 + h % tile + 8 * lift));
    // 地面の花びらは同じ列に並ぶ隣の花や茎よりも下に散らす。
    const py = Math.round(y + 3 + (h >>> 8) % tile - 16 * lift);
    if (!petalGround(world, tile, px, py)) continue;
    box(ctx, color, px, py + 1, 3);
    box(ctx, '#fff7ea', px + (h & 1), py, 2);
  }
}

function summerLight(ctx, { point: { x, y }, scale }, strength, time) {
  const pulse = time ? .88 + .12 * Math.sin(time / 710) : 1;
  ctx.save();
  // 日なたの斑。影を消さずに足元の外側まで照らす。
  for (let row = -6; row <= 5; row++) {
    const radius = Math.round((22 - row * row / 2) * scale);
    ctx.globalAlpha = strength * pulse * (.36 - Math.abs(row) * .04);
    box(ctx, '#fff691', x - radius, y + row, radius * 2);
  }
  ctx.globalAlpha = strength * pulse * .84;
  for (const side of [-1, 1]) {
    box(ctx, '#fffbc6', x + side * 16 * scale - 3, y + side, 6);
    box(ctx, '#ffed75', x + side * 20 * scale - 1, y + side - 2, 3);
  }
  ctx.restore();
}

/** 住人や株より奥に描き、顔や行動の対象に重ねない。 */
export function drawSeasonLife(ctx, world, scene, season, time, drawings) {
  if (!(world.simulationVersion >= 57) || !world.seasons || world.seasons.snow > 0) return;
  if (season.key === 'spring' && Array.isArray(world.flowers)) {
    for (const flower of world.flowers) {
      if (flower?.phase !== 'bloom' || !Number.isFinite(flower.x) || !Number.isFinite(flower.y)) continue;
      springPetals(ctx, world, scene, flower, time);
    }
  } else if (season.key === 'summer' && world.weather === 'sunny') {
    for (const [i, figure] of (scene.figures ?? []).entries()) {
      const light = drawings?.[i]?.sunlight;
      if (light?.strength > 0) summerLight(ctx, figure, light.strength, time);
    }
  }
}

/** 虹は視野いっぱいに弧を描く。地面の上、人物や木の奥に置く。 */
export function drawRainbow(ctx, world, scene, bounds) {
  if (world.simulationVersion < 57 || world.seasons?.rainbow == null) return;
  const age = world.tick - world.seasons.rainbow;
  const fade = clamp(Math.min(age / 12, (RAINBOW_TICKS - age) / 45));
  if (fade <= 0) return;
  const { left, top, right, bottom } = bounds ?? { left: 0, top: 0, right: scene.pixelWidth, bottom: scene.pixelHeight };
  const width = right - left, height = bottom - top;
  const radius = Math.round(width * .47), rise = Math.min(radius, Math.round(height * .5));
  const cx = Math.round((right + left) / 2 - scene.offsetX), cy = Math.round(top + height * .22 + rise - scene.offsetY);
  const band = Math.max(1, Math.round(Math.min(width, height) / 90));
  // 横一列ずつ外の弧から内の弧へ。隣り合う色の境界を共有して隙間を作らない。
  ctx.save();
  for (let dy = rise; dy > 0; dy--) {
    ctx.globalAlpha = .7 * fade * clamp(dy / (rise * .52));
    let outer = Math.round(radius * Math.sqrt(1 - (dy / rise) ** 2)) + 1;
    for (const [i, color] of spectrum.entries()) {
      const inset = band * (i + 1);
      const inner = dy < rise - inset
        ? Math.round((radius - inset) * Math.sqrt(1 - (dy / (rise - inset)) ** 2)) + 1 : 0;
      box(ctx, color, cx - outer, cy - dy, outer - inner);
      box(ctx, color, cx + inner, cy - dy, outer - inner);
      if (!inner) break;
      outer = inner;
    }
  }
  ctx.restore();
}

export function drawSnowfall(ctx, world, width, height, margin, seed, time) {
  const w = width + margin.left + margin.right, h = height + margin.top + margin.bottom;
  box(ctx, 'rgba(157,192,222,.15)', -margin.left, -margin.top, w, h);
  const count = Math.round(w * h / 1400);
  for (let i = 0; i < count; i++) {
    const a = hash(i, 919, seed), near = i % 4 === 0;
    const drift = Math.sin(time / 1250 + i) * (near ? 6 : 3);
    const x = (a % w + time / 210 + drift + w) % w - margin.left;
    const y = ((a >>> 9) % h + time / (near ? 53 : 96)) % h - margin.top;
    if (near) paintPixels(ctx, crystal, frost, Math.round(x), Math.round(y));
    else box(ctx, '#f8feff', x, y, 1 + (a & 1));
  }
}

function snowCover(ctx, cell, tile, px, py, h, depth, age) {
  const white = depth * (1 - cell.wear * .38) * (1 - cell.shade * .21) * (1 - cell.puddle * .3);
  ctx.save();
  ctx.globalAlpha = .97 * white;
  box(ctx, cell.shade > .35 ? '#c3def4' : snowTones[h % 4], px, py, tile, tile);
  const x = px + 1 + (h >>> 3) % (tile - 4), y = py + 2 + (h >>> 9) % (tile - 4);
  if (h % 3 === 0) {
    box(ctx, '#d4e5f8', x - 1, y + 1, 4);
    box(ctx, '#ffffff', x, y, 3);
  } else if (h % 7 === 0) paintPixels(ctx, crystal, frost, x, y);
  if (age >= 0 && age < PRINT_TICKS && !cell.stone) {
    ctx.globalAlpha = clamp(white * 3) * clamp((PRINT_TICKS - age) / 50);
    const width = tile > 8 ? 3 : 2;
    for (const side of [-1, 1]) {
      const dx = px + tile / 2 + (side < 0 ? -width - 1 : 1), dy = py + tile / 2 + side;
      box(ctx, '#537fa7', dx, dy - 1, width);
      box(ctx, '#94b8d9', dx, dy, width);
      box(ctx, '#fff', dx, dy + 1, width);
    }
  }
  ctx.restore();
}

// 着地したマスから広がる雪は、積雪量と踏んでからの経過時間で濃さを決める。
function snowPuff(ctx, cx, cy, h, depth, age) {
  const t = age / SNOW_PUFF_TICKS;
  ctx.save();
  ctx.globalAlpha = clamp(depth * 3) * (1 - t * t);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = cx + side * (8 + i * 2 + t * 10);
      const y = cy - (5 + i * 4 + (h & 3)) * Math.sin(Math.PI * t);
      box(ctx, '#93b9d9', x, y + 1, 3 - i);
      box(ctx, '#fff', x, y, 3 - i);
    }
  }
  ctx.restore();
}

function leafPile(ctx, cell, tile, px, py, h, lift, airborne) {
  const count = Math.round(cell.leafCover * (tile > 8 ? 10 : 6));
  for (let n = 0; n < count; n++) {
    if (airborne !== (lift > 0 && n < 3)) continue;
    const a = hash(n, 617, h);
    const x = px + a % (tile - 3), y = py + (a >>> 9) % (tile - 3);
    const colors = leaves[a % leaves.length];
    if (airborne) {
      const dx = ((n + h) % 2 ? 1 : -1) * (16 + n * 3) * lift;
      const dy = (9 + n * 4) * lift;
      paintPixels(ctx, leaf, colors, Math.round(x + dx), Math.round(y - dy), lift > .75);
    } else paintPixels(ctx, a & 1 ? freshLeaf : broadLeaf, colors, x, y, !!(a & 2));
  }
}

export function drawSeasonGround(ctx, world, cell, x, y, tile, h, time) {
  if (!(world.simulationVersion >= 57) || !world.seasons || cell.shallow > .035) return;
  const snow = world.seasons.snow;
  if (!snow && !cell.leafCover) return;
  const land = x >= 0 && x < world.width && y >= 0 && y < world.height;
  let airborne;
  if (land && cell.leafCover && !cell.stone && cell.puddle < .65) {
    const age = world.tick - cell.leafStep;
    const lift = time > 0 && age >= 0 && age < LEAF_TICKS ? Math.sin(Math.PI * age / LEAF_TICKS) : 0;
    leafPile(ctx, cell, tile, x * tile, y * tile, h, lift, false);
    if (lift > 0) airborne = () => leafPile(ctx, cell, tile, x * tile, y * tile, h, lift, true);
  }
  if (snow) {
    const age = land ? world.tick - cell.snowStep : Infinity;
    snowCover(ctx, cell, tile, x * tile, y * tile, h, snow, age);
    if (time > 0 && !cell.stone && age >= 0 && age < SNOW_PUFF_TICKS) {
      return () => snowPuff(ctx, (x + .5) * tile, (y + .5) * tile, h, snow, age);
    }
  }
  return airborne;
}

export function drawTreeSnow(ctx, world, structure) {
  const snow = world.seasons?.snow;
  if (!(world.simulationVersion >= 57) || !(snow > .05)) return;
  for (const { x, y, rx, ry } of structure.clusters) {
    if (rx < 2 || ry < 2) continue;
    const cap = Math.max(1, Math.round(rx * .8 * Math.sqrt(snow)));
    const depth = Math.max(1, Math.round(ry * .48 * snow));
    for (let i = -cap; i <= cap; i++) {
      const h = hash(x + i, y);
      const py = y - ry + Math.round(ry * .6 * (i / rx) ** 2);
      const size = depth + (h % 5 === 0 ? 1 : 0);
      box(ctx, '#99bcd4', x + i, py + size - 1, 1, 2);
      box(ctx, '#e7f6ff', x + i, py, 1, size);
      if (h & 1) box(ctx, '#fff', x + i, py);
    }
  }
}

export function drawRoofSnow(ctx, world, px, py, h) {
  const snow = world?.seasons?.snow;
  if (!(world?.simulationVersion >= 57) || !(snow > .05)) return;
  const depth = Math.ceil(snow * 3);
  box(ctx, '#bcd8ef', px - 3, py - 1, 6);
  box(ctx, '#f7fcff', px - 2, py - depth - 1, 5, depth);
  box(ctx, '#fff', px - 2 + h % 3, py - depth - 2, 2);
}

/** 実際に開いた花に限り、花弁の色と金色の花粉が外向きに広がる。 */
export function drawBloomWave(ctx, world, flower, tile, time) {
  if (!(world.simulationVersion >= 57) || !world.seasons?.wave || flower.phase !== 'bloom') return;
  const age = waveAge(world.seasons.wave, flower.id, world.tick);
  if (!(age >= 0 && age < WAVE_GLOW)) return;
  const t = time > 0 ? age / WAVE_GLOW : .35;
  const x = (flower.x + .5) * tile, y = (flower.y + .7) * tile - (tile > 8 ? 5 : 4);
  const color = petalColor(flower), rim = mixColor(color, '#fff', .6);
  ctx.save();
  ctx.globalAlpha = .28 * (1 - t);
  for (let i = -tile; i <= tile; i++) {
    const w = Math.round(Math.sqrt(tile * tile - i * i));
    box(ctx, color, x - w, y + i, w * 2 + 1);
  }
  ctx.globalAlpha = clamp((1 - t) * 2);
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * 2 * i / 7 + t;
    const r = 4 + tile * t;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r - tile * t * t;
    box(ctx, color, px - 1, py, 3, 2);
    box(ctx, rim, px, py - 1, 2);
    box(ctx, '#fffba5', px - 1, py + 2);
  }
  ctx.restore();
}
