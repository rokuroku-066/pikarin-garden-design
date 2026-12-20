import { clamp, WIDTH, PREVIOUS_WIDTH, PREVIOUS_HEIGHT, INITIAL_WIDTH, INITIAL_HEIGHT,
  FLOWER_LIGHT_DECAY, FLOWER_LIGHT_USE, FLOWER_LIGHT_GAIN } from '../core/config.js';
import { hashString } from '../core/random.js';
import { distance, tileAt } from './spatial.js';
import { daylight, seasonInfo } from './time.js';
import { structureBlend, treeLitterCoefficients } from './tree-structure.js';
import { recordEventAt, recordFact } from './events.js';
import { homes } from './actors.js';
import { initializeBushes, updateBushes } from './bushes.js';
import { updateNestComfort, updateAbandonedNests } from './homes.js';
import { flowerMoistureGap, heritageGrowthFactor, addGroundMaterial } from './heritage.js';
import { weatherNest } from './nest-furnishing.js';
import { FLOWER_UPKEEP, flowerRootCounts, releaseFlowerSeeds, updateFlowerSeeds } from './dispersal.js';
import { fadeFlowerGlow } from './flower-glow.js';
import { autumnLeafCover, fadeSeasonGround, bloomWave, applyBloomWave } from './seasons.js';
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
      progress: 0.35 + (candidate.hash % 600) / 1000, vitality: 0.75, reserve: 0.65 });
    if (flowers.length >= count) break;
  }
  return flowers;
}

// 庭の初期配置は世界用乱数を進めず、地形とシードから求める。
export function initializeGarden(world) {
  for (let index = 0; index < world.tiles.length; index += 1) {
    const tile = world.tiles[index];
    const point = { x: index % world.width, y: Math.floor(index / world.width) };
    const proximity = tile.terrain === 'land'
      ? Math.max(0, ...world.trees.map(tree => 1 - distance(point, tree) / 3)) : 0;
    tile.puddle = 0;
    tile.footprints = 0;
    tile.litter = 0;
    tile.twigs = proximity * 0.33;
  }
  world.flowers = placeInitialFlowers(world);
  world.nextFlowerId = world.flowers.length;
  world.nest.leaves = 0.16;
  world.nest.twigs = 0.12;
  world.nest.repairs = 0;
  updateNestComfort(world);
  for (const key of GARDEN_STATS) world.stats[key] = 0;
  world.character.materialKind = null;
  world.character.inspectKind = null;
  world.character.lastLeisureTick = 0;
  world.character.lastBuildTick = 0;
  world.character.wetness = 0;
  initializeBushes(world);
}

function updateGround(world, light, season) {
  const rain = world.weather === 'rain';
  const autumn = world.simulationVersion >= 57 && season.key === 'autumn';
  const rainfall = 0.015;
  const recovering = world.characters?.length === 0 && world.population.samples.some(sample => !sample.dry);
  for (let index = 0; index < world.tiles.length; index += 1) {
    const tile = world.tiles[index];
    if (tile.terrain !== 'land') continue;
    // 地図を広げても同じ土地の水はけを保つため、追加時の幅を使う。
    const x = index % world.width, y = Math.floor(index / world.width);
    const fixedIndex = x < INITIAL_WIDTH && y < INITIAL_HEIGHT ? y * INITIAL_WIDTH + x
      : INITIAL_WIDTH * INITIAL_HEIGHT + (x < PREVIOUS_WIDTH && y < PREVIOUS_HEIGHT
        ? y * PREVIOUS_WIDTH + x : PREVIOUS_WIDTH * PREVIOUS_HEIGHT + y * WIDTH + x);
    const retention = 0.35 + ((Math.imul(fixedIndex + 1, 1103515245) >>> 0) % 1000) / 1540;
    // 通行や寝床で踏まれた場所には雨水が溜まりやすい。
    const rainRetention = retention + 0.20 * tile.wear * (1 - retention);
    // 樹冠が雨と日射を遮る。地面固有の排水は保ち、木陰でも無雨なら乾く。
    const shade = clamp(tile.shade);
    const added = rain ? rainfall * rainRetention * (0.4 + tile.moisture) * (1 - 0.65 * shade) : 0;
    const drainage = 0.0025 * (1.25 - retention)
      + light * 0.004 * (0.5 + season.temperature / 28) * (1 - 0.7 * shade);
    // 無人で乾いた住みかを失った庭では、踏まれなくなった水はけの良い土から回復する。
    const infiltration = recovering && !tile.shore && tile.wear < 0.1 ? Math.max(0, 0.39 - retention) * 0.2 : 0;
    tile.puddle = clamp(tile.puddle + added - drainage - infiltration);
    if (tile.flowerGlow) fadeFlowerGlow(tile, rain);
    tile.footprints = clamp(tile.footprints - (rain ? 0.025 : 0.005 + light * 0.006));
    tile.twigs = clamp(tile.twigs - 0.00004 - tile.moisture * 0.00004);
    if (tile.leafCover || tile.snowStep !== undefined || tile.leafStep !== undefined) {
      fadeSeasonGround(tile, world.tick, autumn, rain);
    }
  }

  for (const tree of world.trees) {
    const amount = tree.growth * (0.35 + tree.vitality * 0.65);
    const drift = tree.shape % 4;
    const litter = structureBlend(tree) > 0 ? treeLitterCoefficients(tree) : null;
    const fall = (tile, coefficient) => {
      const loss = amount * (0.00035 + season.leafFall * 0.0022) * coefficient;
      addGroundMaterial(tile, 'leaf', loss, tree);
      if (autumn) autumnLeafCover(tile, loss);
    };
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const tile = tileAt(world, tree.x + dx, tree.y + dy);
      if (tile?.terrain !== 'land') continue;
      // 根に沿う排水はたまった雨水だけに働く。大きく健全な木の周りに乾いた足場が残る。
      if (world.simulationVersion >= 56 && tree.growth >= 0.8 && !tree.dormant && tile.shade > 0) {
        tile.puddle -= tile.puddle * rainfall * tree.growth * tree.vitality;
      }
      const center = dx === 0 && dy === 0;
      if (!litter) fall(tile, center ? 1 : 0.6);
      if (center || (drift === 0 && dx === -1) || (drift === 1 && dx === 1)
        || (drift === 2 && dy === -1) || (drift === 3 && dy === 1)) {
        addGroundMaterial(tile, 'twig', amount * (rain ? 0.0005 : 0.00022), tree);
      }
    }
    // 小枝は根元とその隣へ落とす。地図外/水へ落ちる葉は他の陸地へ回さない。
    if (litter) for (const { dx, dy, coefficient } of litter) {
      const tile = tileAt(world, tree.x + dx, tree.y + dy);
      if (tile?.terrain !== 'land') continue;
      fall(tile, coefficient);
    }
  }
  for (const nest of homes(world)) {
    weatherNest(world, nest);
    updateNestComfort({ ...world, nest });
  }
  updateAbandonedNests(world);
}

// 寒さや夜だけでは地下の蓄えを消耗しない。土地と株の適性を全段階で共有する。
export function flowerSiteQuality(tile, kind, heritage = null) {
  const gap = flowerMoistureGap(heritage, kind, tile.moisture);
  const water = clamp(1 - Math.abs(gap) * 2.4) * clamp(tile.moisture / 0.18);
  return water * (0.4 + tile.fertility * 0.6) * (1 - tile.shade * 0.8)
    * (1 - tile.wear) ** 2 * (1 - tile.puddle * 0.55)
    * (1 - (tile.shallow ?? 0) * 0.35)
    * heritageGrowthFactor(heritage, tile.shade);
}

export function flowerWarmth(kind, season) {
  return clamp((season.temperature - (5 + kind * 2)) / 9);
}

export function flowerCanUseLight(flower, quality, warmth) {
  return ['sprout', 'bud'].includes(flower.phase) && flower.vitality > 0.14 && flower.reserve > 0
    && quality > 0.18 && warmth > 0.35;
}

export function updateFlowers(world, light = daylight(world), season = seasonInfo(world)) {
  // 今回成熟する種は次の環境更新から飛ぶ。既存の種から生まれた株も今回は二重更新しない。
  const roots = flowerRootCounts(world);
  const newborn = updateFlowerSeeds(world, flowerSiteQuality, season, roots);
  const growing = [];
  const withered = [];
  for (const flower of world.flowers) {
    const decay = FLOWER_LIGHT_DECAY * (1.5 - (flower.heritage?.retention ?? 0.5));
    flower.lightReserve = Math.max(0, flower.lightReserve - decay);
    const tile = tileAt(world, flower.x, flower.y);
    const quality = flowerSiteQuality(tile, flower.kind, flower.heritage);
    const warmth = flowerWarmth(flower.kind, season);
    const capacity = quality * (0.2 + warmth * 0.8);
    flower.vitality = clamp(flower.vitality + (capacity - flower.vitality) * 0.035);
    const count = roots[flower.y * world.width + flower.x];
    flower.reserve = clamp(flower.reserve + (quality / count - FLOWER_UPKEEP) * 0.002);
    if (flower.protected && flower.reserve === 0) {
      flower.phase = 'dormant';
      flower.progress = 0;
    }
    if (flower.reserve === 0 && !flower.protected && !flower.early) withered.push(flower);
    else growing.push({ flower, quality, warmth });
  }

  // 枯れた株の場所は次の環境更新から種の着地点になる。
  if (withered.length) {
    world.flowers = growing.map(({ flower }) => flower);
    for (const flower of withered) {
      const tile = tileAt(world, flower.x, flower.y);
      addGroundMaterial(tile, 'leaf', 0.04, flower);
    }
    world.stats.flowersWithered += withered.length;
    const first = withered[0];
    recordEventAt(world, 'flower-wither', withered.length === 1
      ? `花が枯れ、土へ還った（${first.x + 1}, ${first.y + 1}）。`
      : `${withered.length}株の花が枯れ、土へ還った。`, withered.length === 1 ? first : null, { flowerId: first.id });
  }

  const blossomed = [];
  const wave = bloomWave(world, growing, light);
  for (const current of growing) {
    const { flower, quality, warmth } = current;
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
    if (light > 0 && flower.lightReserve > 0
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
    if (wave && flower.phase === 'bud' && applyBloomWave(wave, world.tick, current, light)) continue;
    if (flower.progress < 1) continue;
    if (flower.phase === 'bud' && !flower.early) {
      const period = flower.heritage?.bloomTime;
      if ((period === 'night' && light > 0) || (period === 'day' && !light)) continue;
    }
    flower.progress = 0;
    if (flower.phase === 'sprout') flower.phase = 'bud';
    else if (flower.phase === 'bud') {
      flower.phase = 'bloom';
      if (flower.early) delete flower.early;
      recordFact(world, 'bloom', { flowerId: flower.id });
      flower.pollination = 0;
      world.stats.flowersBloomed += 1;
      blossomed.push(flower);
    } else if (flower.phase === 'bloom') flower.phase = 'seed';
    else {
      releaseFlowerSeeds(world, flower);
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
