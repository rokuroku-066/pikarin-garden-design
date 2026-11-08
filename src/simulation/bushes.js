import { clamp, MAX_BUSHES } from '../core/config.js';
import { hashString, randomInt } from '../core/random.js';
import { distance, tileAt } from './spatial.js';
import { daylight, seasonInfo } from './time.js';
import { recordEvent } from './events.js';
import { inheritHeritage, heritageWater, heritageGrowthFactor, addGroundMaterial, traitValue } from './heritage.js';
import { snowGrowthFactor } from './hydrology.js';

const BUSH_STATS = ['bushesBloomed', 'bushesSeeded', 'bushesWithered'];
const INITIAL_PHASES = ['bloom', 'bud', 'sprout', 'dormant', 'seed'];
const INITIAL_GROWTH = [0.82, 0.62, 0.35, 0.72, 0.5];

// 地上部の葉量を既存状態から読む。回復して増えた葉も、後の衰えで土や暮らしへ戻る。
const leafMass = bush => bush.growth * (0.12 + 0.88 * bush.vitality);

// 株の形から南縁の落下先を固定する。水際でも既存の落葉や乱数は動かさない。
function returnLeaves(world, bush, amount) {
  if (amount <= 0) return;
  let ground = tileAt(world, bush.x, bush.y);
  for (let offset = 0; offset < 3; offset++) {
    const tile = tileAt(world, bush.x + (bush.shape % 3 + offset) % 3 - 1, bush.y + 1);
    if (tile?.terrain !== 'land') continue;
    ground = tile;
    break;
  }
  addGroundMaterial(world, ground, 'leaf', amount, bush);
}

function siteQuality(tile, kind, heritage = null, simulationVersion = 39) {
  const water = heritageWater(heritage, tile.moisture, [0.34, 0.52, 0.68][kind], 2.4)
    * clamp(tile.moisture / 0.18);
  return water * (0.55 + tile.fertility * 0.45) * (1 - tile.shade * 0.7)
    * (1 - tile.wear) ** 2 * (1 - tile.puddle * 0.4) * heritageGrowthFactor(heritage, tile.shade)
    * (simulationVersion >= 40 ? 1 - (tile.shallow ?? 0) * 0.25 : 1);
}

function hasRoom(world, point, bushes) {
  return point.x >= 2 && point.y >= 2 && point.x < world.width - 2 && point.y < world.height - 2
    && tileAt(world, point.x, point.y)?.terrain === 'land'
    && distance(point, world.nest) >= 3
    && world.trees.every(tree => distance(point, tree) >= 3)
    && bushes.every(bush => distance(point, bush) >= 4)
    && world.flowers.every(flower => distance(point, flower) !== 0);
}

function initialBushes(world) {
  const candidates = [];
  for (let y = 2; y < world.height - 2; y++) {
    for (let x = 2; x < world.width - 2; x++) {
      const point = { x, y };
      if (!hasRoom(world, point, [])) continue;
      const tile = tileAt(world, x, y);
      const shape = hashString(`${world.config.seed}:bush:${x}:${y}`);
      const kind = (shape >>> 12) % 3;
      const quality = siteQuality(tile, kind);
      if (tile.wear >= 0.35 || quality <= 0.16) continue;
      candidates.push({ ...point, shape, kind, score: shape / 4294967296 * 0.7 + quality * 0.8
        + (distance(point, world.nest) <= 8 ? 0.2 : 0) });
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
  const count = Math.min(MAX_BUSHES, { sparse: 3, balanced: 4, lush: 5 }[world.config.richness] ?? 4);
  const bushes = [];
  for (const point of candidates) {
    if (!hasRoom(world, point, bushes)) continue;
    const order = bushes.length;
    bushes.push({ id: order, x: point.x, y: point.y, shape: point.shape, kind: point.kind,
      growth: INITIAL_GROWTH[order], vitality: 0.8, reserve: 0.65,
      phase: INITIAL_PHASES[order], progress: 0.15 + point.shape % 500 / 1000 });
    if (bushes.length >= count) break;
  }
  return bushes;
}

/** 新項目だけを初期化する。過去の活動や消耗は推測せず、世界用乱数を進めない。 */
export function initializeBushes(world) {
  world.bushes ??= initialBushes(world);
  world.nextBushId ??= Math.max(-1, ...world.bushes.map(bush => bush.id)) + 1;
  for (const key of BUSH_STATS) world.stats[key] ??= 0;
  return world;
}

/** 下草への競合量。木陰・地形・通行可能性を書き換えない導出値。 */
export function bushCoverAt(world, x, y) {
  let cover = 0;
  for (const bush of world.bushes ?? []) {
    if (bush.reserve <= 0) continue;
    const extent = 1 + bush.growth * 1.5;
    cover += Math.max(0, 1 - distance(bush, { x, y }) / extent) * bush.growth * bush.vitality;
  }
  return clamp(cover);
}

/** 葉塊が衰えると木の発芽余地が戻る。根元の既存植物や道は移動しない。 */
export function bushCrowdsPoint(world, point) {
  return (world.bushes ?? []).some(bush => bush.reserve > 0 && bush.growth > 0
    && distance(point, bush) < 1 + 2 * bush.growth * bush.vitality);
}

function spreadBush(world, bush, survivors, newborn) {
  if (survivors.length + newborn.length >= MAX_BUSHES || bush.growth < 0.45 || bush.reserve < 0.25) return;
  const attempts = world.simulationVersion >= 36 ? 16 + Math.round((traitValue(bush, 'flowerCluster') - 0.5) * 8) : 16;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const point = { x: bush.x + randomInt(world, 13) - 6, y: bush.y + randomInt(world, 13) - 6 };
    const range = distance(point, bush);
    if (range < 4 || range > 6 || !hasRoom(world, point, [...survivors, ...newborn])) continue;
    const tile = tileAt(world, point.x, point.y);
    if (world.simulationVersion >= 40 && ((tile.snow ?? 0) >= 0.12 || (tile.shallow ?? 0) >= 0.35)) continue;
    if (tile.wear >= 0.4 || siteQuality(tile, bush.kind) <= 0.16) continue;
    const id = world.nextBushId++;
    newborn.push({ id, ...point, kind: bush.kind,
      shape: hashString(`${world.config.seed}:bush-child:${id}:${point.x}:${point.y}`),
      growth: 0.12, vitality: 0.55, reserve: 0.45, phase: 'sprout', progress: 0,
      ...(world.simulationVersion >= 36 && bush.heritage ? { heritage: inheritHeritage(world, bush) } : {}) });
    world.stats.bushesSeeded += 1;
    return;
  }
}

export function updateBushes(world, light = daylight(world), season = seasonInfo(world)) {
  const growing = [];
  const withered = [];
  // 同じ更新内の先後で競合が変わらないよう、更新前の生体量を使う。
  const previous = world.bushes.map(bush => ({ ...bush }));
  for (const bush of world.bushes) {
    const tile = tileAt(world, bush.x, bush.y);
    const leavesBefore = leafMass(bush);
    const pressure = world.trees.reduce((sum, tree) => sum
      + Math.max(0, 1 - distance(bush, tree) / 4) * tree.growth * tree.vitality, 0)
      + previous.reduce((sum, other) => other.id === bush.id ? sum : sum
        + Math.max(0, 1 - distance(bush, other) / 4) * other.growth * other.vitality, 0);
    const quality = siteQuality(tile, bush.kind, world.simulationVersion >= 36 ? bush.heritage : null,
      world.simulationVersion) / (1 + pressure * 0.45);
    const snow = world.simulationVersion >= 40 ? snowGrowthFactor(tile) : 1;
    const warmth = clamp((season.temperature - (5 + bush.kind * 2)) / 9);
    const capacity = quality * (0.3 + warmth * 0.7);
    bush.vitality = clamp(bush.vitality + (capacity - bush.vitality) * 0.01);
    bush.reserve = clamp(bush.reserve + (quality - 0.16) * 0.0007);
    const change = quality > 0.16
      ? 0.0012 * (quality - 0.16) * season.growthFactor * (0.25 + light * 0.75)
        * (1 - bush.growth) * bush.vitality
      : -(0.16 - quality) * 0.0008;
    bush.growth = clamp(bush.growth + (change > 0 ? change * snow : change));
    // 成長量だけでなく、季節や土地条件で薄くなった葉も実減少分だけ返す。
    returnLeaves(world, bush, Math.max(0, leavesBefore - leafMass(bush)));
    if (bush.reserve === 0) withered.push(bush);
    else growing.push({ bush, quality, warmth, snow });
  }

  if (withered.length) {
    world.bushes = growing.map(({ bush }) => bush);
    for (const bush of withered) {
      returnLeaves(world, bush, leafMass(bush));
    }
    world.stats.bushesWithered += withered.length;
    const first = withered[0];
    const remains = world.simulationVersion >= 39 ? '土へ還った' : '落ち葉が残った';
    recordEvent(world, 'bush-wither', withered.length === 1
      ? `花の茂みが枯れ、${remains}（${first.x + 1}, ${first.y + 1}）。`
      : `${withered.length}株の花の茂みが枯れ、${remains}。`);
  }
  const newborn = [];
  const blossomed = [];
  for (const { bush, quality, warmth, snow } of growing) {
    if (bush.phase === 'dormant') {
      if (warmth > 0.3 && quality > 0.16 && bush.vitality > 0.16 && bush.reserve > 0.25) {
        bush.progress = clamp(bush.progress + 0.004 * quality * season.growthFactor * snow);
        if (bush.progress >= 1) {
          bush.phase = 'sprout';
          bush.progress = 0;
        }
      } else if (quality < 0.08) bush.progress = clamp(bush.progress - 0.0003);
      continue;
    }
    // 遅い生育の蓄積を冬ごとに消さず、土地の不適性か蓄え不足で休眠する。
    if ((bush.vitality < 0.12 && quality < 0.16) || bush.reserve < 0.12) {
      bush.phase = 'dormant';
      bush.progress = 0;
      continue;
    }
    if ((bush.phase === 'sprout' || bush.phase === 'bud') && (bush.growth < 0.45 || bush.reserve < 0.25)) continue;
    const pace = bush.phase === 'bloom' ? 0.006 : bush.phase === 'seed' ? 0.008 : 0.018;
    const illumination = bush.phase === 'seed' ? 0.35 + light * 0.65 : light;
    bush.progress = clamp(bush.progress + pace * quality * warmth * season.growthFactor * illumination * snow);
    if (bush.progress < 1) continue;
    bush.progress = 0;
    if (bush.phase === 'sprout') bush.phase = 'bud';
    else if (bush.phase === 'bud') {
      bush.phase = 'bloom';
      world.stats.bushesBloomed += 1;
      blossomed.push(bush);
    } else if (bush.phase === 'bloom') bush.phase = 'seed';
    else {
      spreadBush(world, bush, world.bushes, newborn);
      bush.phase = 'dormant';
    }
  }
  world.bushes.push(...newborn);
  if (blossomed.length) {
    const first = blossomed[0];
    recordEvent(world, 'bush-bloom', blossomed.length === 1
      ? `花の茂みが咲いた（${first.x + 1}, ${first.y + 1}）。`
      : `${blossomed.length}株の花の茂みが咲いた。`);
  }
}
