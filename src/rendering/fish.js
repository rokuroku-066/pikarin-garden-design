import { clamp } from '../core/config.js';
import { midgeDensity } from '../simulation/coevolution.js';
import { daylight, seasonInfo } from '../simulation/time.js';
import { hash } from './hash.js';

const trails = [0, 2 / 3, 11 / 12, 5 / 3, 2];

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

export function pondFish(world, seed, time) {
  if (!world.coevolution || !daylight(world)) return [];
  const warmth = clamp((seasonInfo(world).temperature - 6) / 12);
  const fish = [];
  for (const lane of swimmingLanes(world)) {
    const { x, y, length } = lane;
    const h = hash(x, y, seed);
    const food = (midgeDensity(world, lane) + midgeDensity(world, { x: x + length - 1, y })) / 2;
    const count = 1 + warmth * (1 + world.hydrology.level + 2 * food);
    // 先頭の軌道を両側の子が時間差でたどる。折り返しも一匹ずつ。
    const radius = length / 2 - 11 / 12;
    const phase = (h % 628) / 100 + time / (radius * 1008 + 730 + h % 640);
    const middle = y + .5 + .25 * Math.sin(phase * 1.6);
    for (let i = 0; i < count; i++) {
      const t = phase - trails[i] / radius;
      const cx = x + length / 2 + radius * Math.sin(t);
      // 折り返して前の二匹に追いつくときだけ、外側にふくらむ。
      let offset = .5;
      if (i >= 3) {
        const ahead = phase - trails[i - 2] / radius;
        const gap = Math.abs(radius * (Math.sin(t) - Math.sin(ahead)));
        offset = .25 + .75 * clamp((1 - gap) * 4);
      }
      const cy = middle + (i === 0 ? 0 : i % 2 ? offset : -offset);
      const alpha = clamp(count - i) * visibility(world, cx - .5, cy - .5);
      if (alpha <= 0) continue;
      // 両端で体ごと向きを変える。岸に近い両外側の魚は長い尾を池の内側に回す。
      const forward = Math.cos(t);
      const across = i >= 3 ? (i % 2 ? 1 : -1) : Math.sin(t);
      const yaw = Math.atan2(-across * .24 / radius, forward);
      fish.push({ x: cx, z: cy, leader: i === 0, left: forward < 0, yaw,
        wag: Math.sin(time / 145 + i + h), color: (h + i) % 3, alpha });
    }
  }
  return fish;
}
