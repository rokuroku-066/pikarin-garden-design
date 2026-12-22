import { clamp } from '../core/config.js';
import { midgeDensity } from '../simulation/coevolution.js';
import { daylight, seasonInfo } from '../simulation/time.js';
import { hash, paintPixels } from './pixels.js';

export const FISH_WIDTH = 10, FISH_HEIGHT = 6;
const trails = [0, 8, 11, 20, 24];

// 連続した三行の水面を広い順に使う。岸や中州にかからず向きを変えられる幅を残す。
function swimmingLanes({ tiles, width, height }) {
  const lanes = [];
  for (let y = 1; y < height - 1; y++) {
    let start = 0;
    for (let x = 0; x <= width; x++) {
      const i = y * width + x;
      if (x < width && tiles[i].terrain === 'water' && tiles[i - width].terrain === 'water'
        && tiles[i + width].terrain === 'water') continue;
      if (x - start >= 4) lanes.push({ x: start, y, length: x - start });
      start = x + 1;
    }
  }
  const chosen = [];
  for (const lane of lanes.sort((a, b) => b.length - a.length)) {
    if (!chosen.some(other => Math.abs(other.y - lane.y) < 4
      && other.x < lane.x + lane.length && lane.x < other.x + other.length)) chosen.push(lane);
  }
  return chosen;
}

// 足元や鳥に近づくほど深く潜る。視点が切り替わっても全員の位置を同じように使う。
function visibility(world, x, y) {
  const depth = (point, reach) => clamp((Math.hypot(x - point.x, y - point.y) - 1.3) / reach);
  const heron = world.coevolution.heron;
  let light = heron ? depth(heron, 2.6) : 1;
  for (const actor of world.characters) light = Math.min(light, depth(actor.character, 1.5));
  return light;
}

export function pondFish(world, tile, seed, time) {
  if (!world.coevolution || !daylight(world)) return [];
  const warmth = clamp((seasonInfo(world).temperature - 6) / 12);
  const fish = [];
  for (const lane of swimmingLanes(world)) {
    const { x, y, length } = lane;
    const h = hash(x, y, seed);
    const food = (midgeDensity(world, lane) + midgeDensity(world, { x: x + length - 1, y })) / 2;
    const count = 1 + warmth * (1 + world.hydrology.level + 2 * food);
    // 先頭の軌道を両側の子が時間差でたどる。折り返しも一匹ずつ。
    const radius = length * tile / 2 - 11;
    const phase = (h % 628) / 100 + time / (radius * 84 + 730 + h % 640);
    const middle = (y + .5) * tile + 3 * Math.sin(phase * 1.6);
    for (let i = 0; i < count; i++) {
      const t = phase - trails[i] / radius;
      const cx = Math.round((x + length / 2) * tile + radius * Math.sin(t));
      // 折り返して前の二匹に追いつくときだけ、外側にふくらむ。
      let offset = 6;
      if (i >= 3) {
        const ahead = phase - trails[i - 2] / radius;
        const gap = Math.abs(radius * (Math.sin(t) - Math.sin(ahead)));
        offset = 3 + 9 * clamp((12 - gap) / 3);
      }
      const cy = Math.round(middle + (i === 0 ? 0 : i % 2 ? offset : -offset));
      const alpha = clamp(count - i) * visibility(world, cx / tile - .5, cy / tile - .5);
      if (alpha <= 0) continue;
      fish.push({ x: cx - FISH_WIDTH / 2, y: cy - FISH_HEIGHT / 2, leader: i === 0, left: Math.cos(t) < 0,
        wag: Math.round(Math.sin(time / 145 + i + h)), color: (h + i) % 3, alpha });
    }
  }
  return fish;
}

const scales = [
  { h: '#ffe5ad', b: '#f69c72', d: '#c66b57' },
  { h: '#fdfce6', b: '#cbe5d3', d: '#5898a1' },
  { h: '#fff5b2', b: '#f0bd68', d: '#c88755' },
].map(palette => ({ ...palette, e: '#31516a', s: '#409eae' }));
const large = ['    hh   ', '  hbhhbb ', 'dbbbbbbeh', '  dbbbbd ', '   dddd  ', '   sssss '];
const small = ['   hh  ', '  bhhbb', 'dbbbbeh', '  dddd ', '  ssss '];
const fin = ['b  ', 'hbb', 'd  '];

export function drawFish(ctx, fish) {
  const { x, y, leader, left, wag, color, alpha } = fish;
  const colors = scales[color];
  const body = leader ? large : small;
  const top = y + Number(!leader);
  const previous = ctx.globalAlpha;
  ctx.globalAlpha = previous * alpha;
  paintPixels(ctx, fin, colors, x + (left ? 7 : 0), top + 1 + wag, left);
  paintPixels(ctx, body, colors, x + (left ? 9 - body[0].length : 1), top, left);
  ctx.globalAlpha = previous;
}
