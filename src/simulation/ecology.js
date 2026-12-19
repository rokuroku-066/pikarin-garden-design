import { clamp, MAX_FLOWERS, WIDTH, LEGACY_WIDTH, LEGACY_HEIGHT,
  FLOWER_LIGHT_DECAY, FLOWER_LIGHT_USE, FLOWER_LIGHT_GAIN } from '../core/config.js';
import { hashString, randomInt } from '../core/random.js';
import { distance, tileAt } from './spatial.js';
import { daylight, seasonInfo } from './time.js';
import { structureBlend, treeLitterCoefficients } from './tree-structure.js';
import { recordEventAt, recordFact } from './events.js';
import { homes, distanceToHome } from './actors.js';
import { initializeBushes, updateBushes } from './bushes.js';
import { updateNestComfort, updateAbandonedNests, nestMaterialCapacity } from './homes.js';
import { applyLeafDrift } from './leaf-drift.js';
import { inheritHeritage, heritageWater, heritageGrowthFactor, addGroundMaterial, traitValue } from './heritage.js';
import { weatherNest } from './nest-furnishing.js';
import { FLOWER_UPKEEP, flowerRootCounts, releaseFlowerSeeds, updateFlowerSeeds } from './dispersal.js';
import { fadeFlowerGlow } from './flower-glow.js';
export { updateNestComfort } from './homes.js';

const GARDEN_STATS = ['flowersBloomed', 'flowersSeeded', 'flowersWithered', 'materialsGathered', 'nestBuilds', 'inspections', 'shakes'];
const FLOWER_PHASES = ['sprout', 'bud', 'bloom', 'seed'];

function placeInitialFlowers(world) {
  const candidates = [];
  for (let index = 0; index < world.tiles.length; index += 1) {
    const tile = world.tiles[index];
    const point = { x: index % world.width, y: Math.floor(index / world.width) };
    if (tile.terrain !== 'land' || distance(point, world.nest) < 2 || tile.shade > 0.65) continue;
    const hash = hashString(`${world.config.seed}:flower:${index}`);
    // 近所にも花を置き、遠方はシードから決まる分布を保つ。
    candidates.push({ ...point, hash, score: hash / 4294967296 + (distance(point, world.nest) <= 5 ? 0.5 : 0) });
  }
  candidates.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
  const count = { sparse: 16, balanced: 22, lush: 28 }[world.config.richness] ?? 22;
  const flowers = [];
  for (const candidate of candidates) {
    if (flowers.some(flower => distance(flower, candidate) < 2)) continue;
    const order = flowers.length;
    flowers.push({ id: order, x: candidate.x, y: candidate.y, kind: candidate.hash % 3,
      phase: FLOWER_PHASES[order % FLOWER_PHASES.length],
      progress: 0.35 + (candidate.hash % 600) / 1000, vitality: 0.75 });
    if (flowers.length >= count) break;
  }
  return flowers;
}

// 旧世界にも使う。新項目以外と世界用乱数に触れず、同じ地形から同じ補完結果を作る。
export function initializeGarden(world) {
  world.config.season ??= 'spring';
  for (let index = 0; index < world.tiles.length; index += 1) {
    const tile = world.tiles[index];
    const point = { x: index % world.width, y: Math.floor(index / world.width) };
    const proximity = tile.terrain === 'land'
      ? Math.max(0, ...world.trees.map(tree => 1 - distance(point, tree) / 3)) : 0;
    tile.puddle ??= 0;
    tile.footprints ??= 0;
    tile.litter ??= world.simulationVersion >= 39 ? 0 : proximity * 0.42;
    tile.twigs ??= proximity * 0.33;
  }
  world.flowers ??= placeInitialFlowers(world);
  for (const flower of world.flowers) flower.reserve ??= 0.65;
  world.nextFlowerId ??= Math.max(-1, ...world.flowers.map(flower => flower.id)) + 1;
  world.nest.leaves ??= 0.16;
  world.nest.twigs ??= 0.12;
  world.nest.repairs ??= 0;
  if (world.nest.comfort === undefined) updateNestComfort(world);
  for (const key of GARDEN_STATS) world.stats[key] ??= 0;
  world.character.materialKind ??= null;
  world.character.inspectKind ??= null;
  world.character.lastLeisureTick ??= 0;
  world.character.lastBuildTick ??= 0;
  world.character.wetness ??= 0;
  initializeBushes(world);
  return world;
}

function updateGround(world, light, season) {
  const rain = world.weather === 'rain';
  const recovering = world.characters?.length === 0 && world.population.samples.some(sample => !sample.dry);
  for (let index = 0; index < world.tiles.length; index += 1) {
    const tile = world.tiles[index];
    if (tile.terrain !== 'land') continue;
    // 配列の行幅を広げても、旧地域の排水特性を同じ座標に保つ。
    const x = index % world.width, y = Math.floor(index / world.width);
    const fixedIndex = x < LEGACY_WIDTH && y < LEGACY_HEIGHT ? y * LEGACY_WIDTH + x
      : LEGACY_WIDTH * LEGACY_HEIGHT + y * WIDTH + x;
    const retention = 0.35 + ((Math.imul(fixedIndex + 1, 1103515245) >>> 0) % 1000) / 1540;
    // 通行や寝床で踏まれた場所には雨水が溜まりやすい。
    const rainRetention = retention + 0.20 * tile.wear * (1 - retention);
    // 樹冠が雨と日射を遮る。地面固有の排水は保ち、木陰でも無雨なら乾く。
    const shade = clamp(tile.shade);
    const added = rain ? 0.015 * rainRetention * (0.4 + tile.moisture) * (1 - 0.65 * shade) : 0;
    const drainage = 0.0025 * (1.25 - retention)
      + light * 0.004 * (0.5 + season.temperature / 28) * (1 - 0.7 * shade);
    // 無人で乾いた住みかを失った庭では、踏まれなくなった水はけの良い土から回復する。
    const infiltration = recovering && !tile.shore && tile.wear < 0.1 ? Math.max(0, 0.39 - retention) * 0.2 : 0;
    tile.puddle = clamp(tile.puddle + added - drainage - infiltration);
    if (tile.flowerGlow) fadeFlowerGlow(tile, rain);
    tile.footprints = clamp(tile.footprints - (rain ? 0.025 : 0.005 + light * 0.006));
    const decomposed = world.simulationVersion >= 39 ? 0 : Math.min(tile.litter, 0.00012 + tile.moisture * 0.00018);
    tile.litter = clamp(tile.litter - decomposed);
    tile.twigs = clamp(tile.twigs - 0.00004 - tile.moisture * 0.00004);
    tile.fertility = clamp(tile.fertility + decomposed * 0.06);
  }

  for (const tree of world.trees) {
    const amount = tree.growth * (0.35 + tree.vitality * 0.65);
    const drift = tree.shape % 4;
    const litter = world.simulationVersion >= 29 && structureBlend(tree) > 0 ? treeLitterCoefficients(tree) : null;
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const tile = tileAt(world, tree.x + dx, tree.y + dy);
      if (tile?.terrain !== 'land') continue;
      const center = dx === 0 && dy === 0;
      if (!litter) addGroundMaterial(world, tile, 'leaf', amount * (0.00035 + season.leafFall * 0.0022) * (center ? 1 : 0.6), tree);
      if (center || (drift === 0 && dx === -1) || (drift === 1 && dx === 1)
        || (drift === 2 && dy === -1) || (drift === 3 && dy === 1)) {
        addGroundMaterial(world, tile, 'twig', amount * (rain ? 0.0005 : 0.00022), tree);
      }
    }
    // 小枝は旧十字のまま。地図外/水へ落ちる葉は他の陸地へ回さない。
    if (litter) for (const { dx, dy, coefficient } of litter) {
      const tile = tileAt(world, tree.x + dx, tree.y + dy);
      if (tile?.terrain !== 'land') continue;
      addGroundMaterial(world, tile, 'leaf', amount * (0.00035 + season.leafFall * 0.0022) * coefficient, tree);
    }
  }
  if (world.simulationVersion >= 34 && world.simulationVersion < 39) applyLeafDrift(world);
  if (world.simulationVersion >= 37) {
    for (const nest of homes(world)) {
      weatherNest(world, nest);
      updateNestComfort({ ...world, nest });
    }
  } else {
    const capacity = nestMaterialCapacity(world);
    world.nest.leaves = clamp(world.nest.leaves - (rain ? 0.00055 : 0.00016), 0, capacity);
    world.nest.twigs = clamp(world.nest.twigs - (rain ? 0.00015 : 0.00005), 0, capacity);
    updateNestComfort(world);
  }
  updateAbandonedNests(world);
}

// 寒さや夜だけでは地下の蓄えを消耗しない。土地と株の適性を全段階で共有する。
export function flowerSiteQuality(tile, kind, heritage = null, simulationVersion = 38) {
  const idealMoisture = [0.34, 0.52, 0.68][kind];
  const water = heritageWater(heritage, tile.moisture, idealMoisture, 2.4) * clamp(tile.moisture / 0.18);
  return water * (0.4 + tile.fertility * 0.6) * (1 - tile.shade * 0.8)
    * (1 - tile.wear) ** 2 * (1 - tile.puddle * 0.55)
    * (simulationVersion >= 39 ? 1 : (1 - 0.30 * clamp(((tile.litter ?? 0) - 0.30) / 0.70)))
    * (simulationVersion >= 40 ? 1 - (tile.shallow ?? 0) * 0.35 : 1)
    * heritageGrowthFactor(heritage, tile.shade);
}

export function flowerWarmth(kind, season) {
  return clamp((season.temperature - (5 + kind * 2)) / 9);
}

export function flowerCanUseLight(flower, quality, warmth) {
  return ['sprout', 'bud'].includes(flower.phase) && flower.vitality > 0.14 && flower.reserve > 0
    && quality > 0.18 && warmth > 0.35;
}

function spreadFlower(world, flower, occupied, newborn) {
  if (world.simulationVersion >= 40) {
    releaseFlowerSeeds(world, flower);
    return;
  }
  if (world.flowers.length + newborn.length >= MAX_FLOWERS) return;
  const attempts = world.simulationVersion >= 36 ? 8 + Math.round((traitValue(flower, 'flowerCluster') - 0.5) * 4) : 8;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const x = flower.x + randomInt(world, 7) - 3;
    const y = flower.y + randomInt(world, 7) - 3;
    const tile = tileAt(world, x, y);
    const key = y * world.width + x;
    if (tile?.terrain !== 'land' || occupied.has(key) || tile.wear >= 0.5
      || tile.fertility < 0.2 || tile.shade > 0.75 || tile.moisture < 0.18
      || distanceToHome(world, { x, y }) < 2 || flowerSiteQuality(tile, flower.kind, null, world.simulationVersion) <= 0.18) continue;
    newborn.push({ id: world.nextFlowerId++, x, y, kind: flower.kind,
      phase: 'sprout', progress: 0, vitality: 0.5, reserve: 0.4,
      ...(world.simulationVersion >= 30 ? { lightReserve: 0 } : {}),
      ...(world.simulationVersion >= 36 && flower.heritage ? { heritage: inheritHeritage(world, flower) } : {}) });
    occupied.add(key);
    world.stats.flowersSeeded += 1;
    return;
  }
}

export function updateFlowers(world, light = daylight(world), season = seasonInfo(world)) {
  // 今回成熟する種は次の環境更新から飛ぶ。既存の種から生まれた株も今回は二重更新しない。
  const roots = flowerRootCounts(world);
  const windBorn = world.simulationVersion >= 40 ? updateFlowerSeeds(world, flowerSiteQuality, season, roots) : [];
  const growing = [];
  const withered = [];
  for (const flower of world.flowers) {
    const decay = FLOWER_LIGHT_DECAY * (1.5 - (flower.heritage?.retention ?? 0.5));
    if (world.simulationVersion >= 30) flower.lightReserve = Math.max(0, flower.lightReserve - decay);
    const tile = tileAt(world, flower.x, flower.y);
    const quality = flowerSiteQuality(tile, flower.kind, world.simulationVersion >= 36 ? flower.heritage : null, world.simulationVersion);
    const warmth = flowerWarmth(flower.kind, season);
    const capacity = quality * (0.2 + warmth * 0.8);
    flower.vitality = clamp(flower.vitality + (capacity - flower.vitality) * 0.035);
    const count = roots ? roots[flower.y * world.width + flower.x] : 1;
    flower.reserve = clamp(flower.reserve + (quality / count - FLOWER_UPKEEP) * 0.002);
    if (flower.protected && flower.reserve === 0) {
      flower.phase = 'dormant';
      flower.progress = 0;
    }
    if (flower.reserve === 0 && !flower.protected && !flower.early) withered.push(flower);
    else growing.push({ flower, quality, warmth });
  }

  // 全株の衰弱を先に確定し、配列の後方にある枯株の場所も同じ更新から使える。
  if (withered.length) {
    world.flowers = growing.map(({ flower }) => flower);
    for (const flower of withered) {
      const tile = tileAt(world, flower.x, flower.y);
      addGroundMaterial(world, tile, 'leaf', 0.04, flower);
    }
    world.stats.flowersWithered += withered.length;
    const first = withered[0];
    const remains = world.simulationVersion >= 39 ? '土へ還った' : '落ち葉が残った';
    recordEventAt(world, 'flower-wither', withered.length === 1
      ? `花が枯れ、${remains}（${first.x + 1}, ${first.y + 1}）。`
      : `${withered.length}株の花が枯れ、${remains}。`, withered.length === 1 ? first : null, { flowerId: first.id });
  }

  const occupied = new Set(world.flowers.map(flower => flower.y * world.width + flower.x));
  const newborn = windBorn;
  const blossomed = [];
  for (const { flower, quality, warmth } of growing) {
    if (flower.early) {
      flower.vitality = Math.max(0.6, flower.vitality);
      flower.reserve = Math.max(0.4, flower.reserve);
      flower.progress = Math.min(1, flower.progress + 0.2);
    }
    if (flower.phase === 'dormant') {
      if (warmth > 0.35 && quality > 0.18 && flower.vitality > 0.14) {
        flower.progress = clamp(flower.progress + 0.018 * quality * season.growthFactor);
        if (flower.progress >= 1) {
          flower.phase = 'sprout';
          flower.progress = 0;
        }
      } else if (quality < 0.1) flower.progress = clamp(flower.progress - 0.001);
      continue;
    }
    if (flower.vitality < 0.13) {
      flower.phase = 'dormant';
      flower.progress = 0;
      continue;
    }
    const pace = flower.phase === 'bloom' ? 0.018 : flower.phase === 'seed' ? 0.025 : 0.052;
    const illumination = flower.phase === 'seed' ? 0.35 + light * 0.65 : light;
    flower.progress = clamp(flower.progress + pace * quality * warmth * season.growthFactor * illumination);
    // 通常成長の残りだけへ、実際に受け取った光を土地・季節に応じて使う。
    if (world.simulationVersion >= 30 && light > 0 && flower.lightReserve > 0
      && tileAt(world, flower.x, flower.y)?.terrain === 'land' && flowerCanUseLight(flower, quality, warmth)) {
      const factor = FLOWER_LIGHT_GAIN * quality * warmth * season.growthFactor;
      const consumed = factor > 0
        ? Math.min(flower.lightReserve, FLOWER_LIGHT_USE * light, (1 - flower.progress) / factor) : 0;
      if (consumed > 0) {
        const before = flower.progress;
        flower.progress = Math.min(1, before + consumed * factor);
        // 浮動小数の丸めで進まなかった分や、段階上限で切り捨てる分は使ったことにしない。
        const used = Math.min(consumed, (flower.progress - before) / factor);
        flower.lightReserve = Math.max(0, flower.lightReserve - used);
      }
    }
    if (flower.progress < 1) continue;
    if (flower.phase === 'bud' && !flower.early && world.simulationVersion >= 44) {
      const period = flower.heritage?.bloomTime;
      if ((period === 'night' && light > 0) || (period === 'day' && !light)) continue;
    }
    flower.progress = 0;
    if (flower.phase === 'sprout') flower.phase = 'bud';
    else if (flower.phase === 'bud') {
      flower.phase = 'bloom';
      if (flower.early) delete flower.early;
      if (world.simulationVersion >= 44) recordFact(world, 'bloom', { flowerId: flower.id });
      if (world.simulationVersion >= 40) flower.pollination = 0;
      world.stats.flowersBloomed += 1;
      blossomed.push(flower);
    } else if (flower.phase === 'bloom') flower.phase = 'seed';
    else {
      spreadFlower(world, flower, occupied, newborn);
      flower.phase = 'dormant';
    }
  }
  world.flowers.push(...newborn);
  if (blossomed.length) {
    const first = blossomed[0];
    recordEventAt(world, 'flower', blossomed.length === 1
      ? `花が咲いた（${first.x + 1}, ${first.y + 1}）。`
      : `${blossomed.length}株の花が咲いた。`, blossomed.length === 1 ? first : null, { flowerId: first.id });
  }
}

export function updateGarden(world) {
  const light = daylight(world);
  const season = seasonInfo(world);
  updateGround(world, light, season);
  updateFlowers(world, light, season);
  updateBushes(world, light, season);
}
