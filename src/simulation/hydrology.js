import { clamp } from '../core/config.js';
import { hashString } from '../core/random.js';
import { daylight, seasonInfo } from './time.js';

// 池の水位と積雪だけを保存する。岸の敷居は不変の地形・シードから求める。
export function initializeHydrology(world) {
  world.hydrology = { level: 0 };
  for (const tile of world.tiles) {
    tile.snow = 0;
    tile.shallow = 0;
  }
  return world;
}

export const surfaceWater = tile => Math.max(tile?.puddle ?? 0, tile?.shallow ?? 0);

// 気候の生育用温度と、夜間に冷える地表の温度を区別する。
export function groundTemperature(world) {
  return seasonInfo(world).temperature - 8 + daylight(world) * 4;
}

export function snowfallFraction(world) {
  if (world.simulationVersion < 40 || world.weather !== 'rain') return 0;
  return clamp((1 - groundTemperature(world)) / 3);
}

export const liquidPrecipitation = world => 1 - snowfallFraction(world);

// 深い雪は生育の進みを止める。根の消耗へ直接掛けず、休眠を保つ。
export const snowGrowthFactor = tile => clamp(1 - (tile?.snow ?? 0) / 0.55);

export function shoreSill(world, x, y) {
  return 0.12 + hashString(`${world.config.seed}:shore-sill:${x}:${y}`) / 4294967296 * 0.36;
}

export function snowRoofCover(world, x, y) {
  let cover = 0;
  for (const nest of [world.nest, ...(world.abandonedNests ?? [])]) {
    if (!nest || Math.abs(nest.x - x) + Math.abs(nest.y - y) > 1) continue;
    const roof = nest.furnishings?.roof ?? 0, frame = nest.furnishings?.frame ?? 0;
    const protection = 0.6 * clamp(roof / 0.48) * clamp(frame / 0.24);
    cover = Math.max(cover, protection * (nest.x === x && nest.y === y ? 1 : 0.4));
  }
  return cover;
}

// 雪を消して水を増やすのでなく、実際に歩いた既存の足跡を雪上でも残す。
export function trampleSnow(world, tile) {
  if (world.simulationVersion >= 40 && tile?.terrain === 'land' && tile.snow > 0) {
    tile.footprints = clamp((tile.footprints ?? 0) + tile.snow * 0.65);
  }
}

/** 固定の環境更新でだけ呼ぶ。浅瀬は通れる陸地を維持し、池を孤立障害物にしない。 */
export function updateHydrology(world) {
  if (world.simulationVersion < 40) return;
  const light = daylight(world), temperature = groundTemperature(world);
  const snowFraction = snowfallFraction(world), rain = world.weather === 'rain';
  const liquid = rain ? 1 - snowFraction : 0;
  let melted = 0, landCount = 0;
  for (let index = 0; index < world.tiles.length; index++) {
    const tile = world.tiles[index];
    if (tile.terrain !== 'land') continue;
    landCount++;
    const x = index % world.width, y = Math.floor(index / world.width);
    const roof = snowRoofCover(world, x, y), shade = clamp(tile.shade);
    const added = rain ? 0.024 * snowFraction * (1 - 0.45 * shade) * (1 - roof) : 0;
    tile.snow = clamp(tile.snow + added);
    const thaw = Math.min(tile.snow, Math.max(0, temperature) * 0.0012
      + light * 0.0035 * (1 - 0.85 * shade) * (1 - roof));
    tile.snow -= thaw;
    // 同じ雪を翌更新で再び還元しない。上限を越えた水は系外への流出として捨てる。
    tile.moisture = clamp(tile.moisture + thaw * 0.6);
    tile.puddle = clamp(tile.puddle + thaw * 0.3);
    tile.footprints = clamp(tile.footprints * (1 - added * 8));
    melted += thaw;
  }
  // 池面への降水と流域の融雪で増水し、無雨・日射で徐々に水際が戻る。
  // 融雪の6割は土、3割は局所の水たまり、残る1割だけを流域から池へ回す。
  world.hydrology.level = clamp(world.hydrology.level + liquid * 0.008
    + (landCount ? melted / landCount * 0.1 : 0) - 0.0012 - light * 0.0013);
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
