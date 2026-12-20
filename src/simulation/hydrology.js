import { clamp } from '../core/config.js';
import { hashString } from '../core/random.js';
import { daylight } from './time.js';
import { RAIN_CAPACITY } from './seasons.js';

const edges = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// 池の水位と岸の浅瀬を保存する。岸の敷居は不変の地形・シードから求める。
export function initializeHydrology(world) {
  world.hydrology = { level: 0 };
  for (const tile of world.tiles) {
    tile.shallow = 0;
  }
  return world;
}

export const surfaceWater = tile => Math.max(tile?.puddle ?? 0, tile?.shallow ?? 0);
export const footingWater = tile => tile?.stone ? 0 : surfaceWater(tile);

export function shoreSill(world, x, y) {
  return 0.12 + hashString(`${world.config.seed}:shore-sill:${x}:${y}`) / 4294967296 * 0.36;
}

// 池を起点に水の通る低地だけを辿る。高い草地は水路に囲まれても陸のまま。
// 水位と長雨の強さから毎回求め、前回の浅瀬や走査順に水を足し込まない。
export function floodDepths(world) {
  if (!(world.simulationVersion >= 57 && world.seasons?.runoff > 20)) return null;
  const head = clamp((world.seasons.runoff - 20) / (RAIN_CAPACITY - 20)) * clamp(world.hydrology.level * 4);
  if (head <= .08) return null;
  const { width, height, tiles } = world;
  const depths = new Float32Array(tiles.length);
  let queue = [];
  for (let i = 0; i < tiles.length; i++) if (tiles[i].terrain === 'water') queue.push(i);
  for (let reach = 1; reach <= 4 && queue.length; reach++) {
    const next = [];
    for (const from of queue) for (const [dx, dy] of edges) {
      const x = from % width + dx, y = Math.floor(from / width) + dy;
      if (x < 0 || x >= width || y < 0 || y >= height) continue;
      const i = y * width + x;
      if (depths[i] || tiles[i].terrain !== 'land') continue;
      const h = hashString(`${world.config.seed}:creek:${x}:${y}`);
      const sill = .08 + (reach - 1) * .15 + (h % 1024) / 1024 * .65;
      if (head <= sill) continue;
      const depth = Math.fround(clamp((head - sill) * 4));
      if (depth < .00001) continue;
      depths[i] = depth;
      if (depths[i] >= .6) next.push(i);
    }
    queue = next;
  }
  return depths;
}

/** 固定の環境更新でだけ呼ぶ。浅瀬は通れる陸地を維持し、池を孤立障害物にしない。 */
export function updateHydrology(world) {
  const light = daylight(world), rain = world.weather === 'rain';
  // 雪も水の収支には降水として一度だけ数え、無降水・日射で徐々に水際が戻る。
  world.hydrology.level = clamp(world.hydrology.level + (rain ? 0.008 : 0) - 0.0012 - light * 0.0013);
  const flood = floodDepths(world);
  for (let index = 0; index < world.tiles.length; index++) {
    const tile = world.tiles[index];
    if (tile.terrain !== 'land') continue;
    const x = index % world.width, y = Math.floor(index / world.width);
    const shore = tile.shore && edges.some(([dx, dy]) => {
      const nx = x + dx, ny = y + dy;
      return nx >= 0 && nx < world.width && ny >= 0 && ny < world.height
        && world.tiles[ny * world.width + nx].terrain === 'water';
    });
    const target = shore ? clamp((world.hydrology.level - shoreSill(world, x, y)) * 2.4) : 0;
    const normal = !shore && world.simulationVersion >= 57 ? 0 : clamp(tile.shallow + (target - tile.shallow) * 0.06);
    tile.shallow = Math.max(normal, flood?.[index] ?? 0);
    if (tile.shallow < 0.00001) tile.shallow = 0;
    // 浅瀬そのものを水たまりへ複製せず、池に接した土の湿りとして作用させる。
    tile.moisture = clamp(tile.moisture + tile.shallow * 0.018 * (1 - tile.moisture));
  }
}
