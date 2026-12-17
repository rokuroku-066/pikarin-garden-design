import { clamp } from '../core/config.js';
import { hashString } from '../core/random.js';
import { daylight } from './time.js';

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

/** 固定の環境更新でだけ呼ぶ。浅瀬は通れる陸地を維持し、池を孤立障害物にしない。 */
export function updateHydrology(world) {
  if (world.simulationVersion < 40) return;
  const light = daylight(world), rain = world.weather === 'rain';
  // 気温にかかわらず雨で増水し、無雨・日射で徐々に水際が戻る。
  world.hydrology.level = clamp(world.hydrology.level + (rain ? 0.008 : 0) - 0.0012 - light * 0.0013);
  for (let index = 0; index < world.tiles.length; index++) {
    const tile = world.tiles[index];
    if (tile.terrain !== 'land') continue;
    const x = index % world.width, y = Math.floor(index / world.width);
    const shore = tile.shore && [[0, -1], [1, 0], [0, 1], [-1, 0]].some(([dx, dy]) => {
      const nx = x + dx, ny = y + dy;
      return nx >= 0 && nx < world.width && ny >= 0 && ny < world.height
        && world.tiles[ny * world.width + nx].terrain === 'water';
    });
    const target = shore ? clamp((world.hydrology.level - shoreSill(world, x, y)) * 2.4) : 0;
    tile.shallow = clamp(tile.shallow + (target - tile.shallow) * 0.06);
    if (tile.shallow < 0.00001) tile.shallow = 0;
    // 浅瀬そのものを水たまりへ複製せず、池に接した土の湿りとして作用させる。
    tile.moisture = clamp(tile.moisture + tile.shallow * 0.018 * (1 - tile.moisture));
  }
}
