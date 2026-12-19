import { carriedSeeds, distanceToHome } from './actors.js';
import { clamp, ENVIRONMENT_INTERVAL, MAX_FLOWERS, TICKS_PER_DAY } from '../core/config.js';
import { hashString } from '../core/random.js';
import { distance, tileAt } from './spatial.js';
import { inheritHeritage } from './heritage.js';
import { flowerOffspring, preserveSeed } from '../progression/lineage.js';

export const MAX_FLOWER_SEEDS = 96;
export const FLOWER_SEED_LIFETIME = TICKS_PER_DAY * 12;
export const FLOWER_SEED_FLIGHT = 240;

/** 花が作った種だけを保持する。旧保存へ過去の散種は作らない。 */
export function initializeDispersal(world, { overwrite = false } = {}) {
  if (overwrite || !world.flowerSeeds) world.flowerSeeds = [];
  if (overwrite || world.nextFlowerSeedId === undefined) world.nextFlowerSeedId = 0;
  if (overwrite || world.stats.windSeedsReleased === undefined) world.stats.windSeedsReleased = 0;
  for (const flower of world.flowers) if (overwrite || flower.pollination === undefined) flower.pollination = 0;
  return world;
}

/** 風向は天候区間ごとに固定。風上の生きた木立が移動量を減らす。描画も同じ値を読める。 */
export function windAt(world, point = world.nest, direction = null) {
  const weatherSpan = Math.floor(world.tick / 400);
  const h = hashString(`${world.config.seed}:wind:${weatherSpan}`);
  const [dx, dy] = [[1, 0], [0, 1], [-1, 0], [0, -1]][direction === null ? h % 4 : direction];
  let shelter = 0;
  for (const plant of [...world.trees, ...(world.bushes ?? [])]) {
    const along = (point.x - plant.x) * dx + (point.y - plant.y) * dy;
    const across = Math.abs((point.x - plant.x) * dy - (point.y - plant.y) * dx);
    if (along < 0 || along > 5 || across > 2) continue;
    shelter += (1 - along / 6) * (1 - across / 3) * plant.growth * plant.vitality * 0.5;
  }
  const strength = (0.22 + ((h >>> 8) % 100) / 500) * (world.weather === 'rain' ? 1.35 : 1);
  return { dx, dy, strength: strength * (1 - clamp(shelter, 0, 0.85)), shelter: clamp(shelter) };
}

/** 一つの成熟した種房につき有限の種。受粉の利得にも根の蓄えを使う。 */
export function releaseFlowerSeeds(world, flower) {
  if (world.simulationVersion < 40 || flower.phase !== 'seed') return 0;
  const count = Math.min(2 + Math.floor(clamp(flower.pollination ?? 0) * 1.01),
    MAX_FLOWER_SEEDS - world.flowerSeeds.length - carriedSeeds(world), Math.floor(flower.reserve / 0.008));
  for (let index = 0; index < count; index++) {
    const id = world.nextFlowerSeedId++;
    const seed = { id, x: flower.x, y: flower.y, kind: flower.kind, age: 0,
      flight: FLOWER_SEED_FLIGHT - (id % 3) * ENVIRONMENT_INTERVAL * 2 };
    if (world.simulationVersion >= 44 && flower.heritage && world.progress) {
      Object.assign(seed, flowerOffspring(world, flower));
      if (world.progress.wind !== null) seed.wind = world.progress.wind;
      // 系統に残す一粒も種房の蓄えから支払う。
      if (index === 0 && flower.reserve >= (count + 1) * 0.008 && preserveSeed(world, seed)) {
        flower.reserve -= 0.008;
      }
    } else if (flower.heritage) seed.heritage = inheritHeritage(world, flower);
    world.flowerSeeds.push(seed);
  }
  if (count > 0 && world.progress) {
    world.progress.wind = null;
    delete flower.pollen;
  }
  flower.reserve = Math.max(0, flower.reserve - count * 0.008);
  flower.pollination = 0;
  world.stats.windSeedsReleased += count;
  return count;
}

/** 前回までの種を移送し、着地した適地だけに新しい株を返す。出生時の形質は再抽選しない。 */
export function updateFlowerSeeds(world, siteQuality, season) {
  if (world.simulationVersion < 40) return [];
  const newborn = [];
  const retained = [];
  const occupied = new Set(world.flowers.map(flower => flower.y * world.width + flower.x));
  for (const item of world.ornaments ?? []) occupied.add(item.y * world.width + item.x);
  const firstSeed = world.flowerSeeds.find(seed => seed.firstGift);
  if (firstSeed) occupied.add(firstSeed.y * world.width + firstSeed.x);
  for (const seed of world.flowerSeeds) {
    if (seed.firstGift) { retained.push(seed); continue; }
    seed.age += ENVIRONMENT_INTERVAL;
    if (seed.age >= FLOWER_SEED_LIFETIME) continue;
    if (seed.flight > 0) {
      const wind = windAt(world, seed, seed.wind);
      // 同じ株の種も完全には重ならない。横ずれはIDから決まり乱数列を消費しない。
      const cross = (seed.id % 3 - 1) * 0.075;
      seed.x += wind.dx * wind.strength - wind.dy * cross;
      seed.y += wind.dy * wind.strength + wind.dx * cross;
      seed.flight = Math.max(0, seed.flight - ENVIRONMENT_INTERVAL);
      if (seed.x < 0 || seed.y < 0 || seed.x > world.width - 1 || seed.y > world.height - 1) continue;
      const below = tileAt(world, Math.round(seed.x), Math.round(seed.y));
      if (wind.shelter > 0.4 || (seed.age >= 80 && below?.moisture > 0.7)) seed.flight = 0;
      if (seed.flight === 0) { seed.x = Math.round(seed.x); seed.y = Math.round(seed.y); }
    }
    if (seed.flight > 0) { retained.push(seed); continue; }
    const tile = tileAt(world, seed.x, seed.y);
    // 水面へ落ちた種は失われる。冠水した陸地の種は水が引くまで残る。
    if (tile?.terrain !== 'land') continue;
    const key = seed.y * world.width + seed.x;
    const warm = clamp((season.temperature - (5 + seed.kind * 2)) / 9);
    const suitable = !occupied.has(key) && distanceToHome(world, seed) >= 2
      && tile.wear < 0.5 && tile.fertility >= 0.2 && tile.shade <= 0.75 && tile.moisture >= 0.18
      && (tile.shallow ?? 0) < 0.35
      && warm > 0.35 && siteQuality(tile, seed.kind, seed.heritage, world.simulationVersion) > 0.18;
    if (seed.age >= 240 && suitable && world.flowers.length + newborn.length < MAX_FLOWERS - (firstSeed ? 1 : 0)) {
      newborn.push({ id: world.nextFlowerId++, x: seed.x, y: seed.y, kind: seed.kind,
        phase: 'sprout', progress: 0, vitality: 0.5, reserve: 0.4, lightReserve: seed.lightReserve ?? 0, pollination: 0,
        ...(world.simulationVersion >= 44 ? { originSeedId: seed.id, parents: seed.parents ?? [],
          plantedBy: seed.plantedBy ?? 'wild', playerCare: !!seed.playerCare } : {}),
        ...(seed.heritage ? { heritage: { ...seed.heritage } } : {}) });
      occupied.add(key);
      world.stats.flowersSeeded += 1;
    } else retained.push(seed);
  }
  world.flowerSeeds = retained;
  return newborn;
}
