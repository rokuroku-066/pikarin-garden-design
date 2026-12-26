import { distanceToHome } from './actors.js';
import { clamp, MAX_BUSHES } from '../core/config.js';
import { hashString, randomInt } from '../core/random.js';
import { distance, fixtureAt, tileAt, tileIndex } from './spatial.js';
import { daylight, seasonInfo } from './time.js';
import { recordEventAt } from './events.js';
import { BUSH_ROOTS, rootDeficit } from './landscape.js';
import { plantKind } from './vegetation.js';
import { inheritHeritage, heritageWater, heritageGrowthFactor, addGroundMaterial, traitValue } from './heritage.js';

const BUSH_STATS = ['bushesBloomed', 'bushesSeeded', 'bushesWithered'];
const INITIAL_PHASES = ['bloom', 'bud', 'sprout', 'dormant', 'seed'];
const INITIAL_GROWTH = [0.82, 0.62, 0.35, 0.72, 0.5];

// 地上部の葉量を既存状態から読む。回復して増えた葉も、後の衰えで土や暮らしへ戻る。
const leafMass = bush => bush.growth * (0.12 + 0.88 * bush.vitality);

// 株の形から南縁の落下先を固定する。水際でも乱数は使わない。
function returnLeaves(world, bush, amount) {
  if (amount <= 0) return;
  let ground = tileAt(world, bush.x, bush.y);
  for (let offset = 0; offset < 3; offset++) {
    const tile = tileAt(world, bush.x + (bush.shape % 3 + offset) % 3 - 1, bush.y + 1);
    if (tile?.terrain !== 'land') continue;
    ground = tile;
    break;
  }
  addGroundMaterial(ground, 'leaf', amount, bush);
}

function siteQuality(tile, kind, heritage = null) {
  const water = heritageWater(heritage, tile.moisture, [0.34, 0.52, 0.68][kind], 2.4)
    * clamp(tile.moisture / 0.18);
  return water * (0.55 + tile.fertility * 0.45) * (1 - tile.shade * 0.7)
    * (1 - tile.wear) ** 2 * (1 - tile.puddle * 0.4) * heritageGrowthFactor(heritage, tile.shade);
}

function hasRoom(world, point, bushes) {
  return point.x >= 2 && point.y >= 2 && point.x < world.width - 2 && point.y < world.height - 2
    && tileAt(world, point.x, point.y)?.terrain === 'land'
    && distanceToHome(world, point) >= 3 && !fixtureAt(world, point)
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
      const kind = plantKind(tile.moisture);
      const quality = siteQuality(tile, kind);
      if (tile.wear >= 0.35 || quality <= 0.16) continue;
      const edge = world.trees.some(tree => distance(point, tree) <= 4);
      candidates.push({ ...point, shape, kind, score: quality + (edge ? .3 : 0)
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

/** 茂みの配置は世界用乱数を進めない。 */
export function initializeBushes(world) {
  world.bushes ??= initialBushes(world);
  world.nextBushId ??= Math.max(-1, ...world.bushes.map(bush => bush.id)) + 1;
  for (const key of BUSH_STATS) world.stats[key] ??= 0;
  return world;
}

/** 下草への競合量。株の順に届く範囲だけを足し、今回の環境更新で使い切る。 */
export function bushCoverMap(world) {
  const cover = new Float64Array(world.tiles.length);
  for (const bush of world.bushes ?? []) {
    if (bush.reserve <= 0) continue;
    const extent = 1 + bush.growth * 1.5;
    const radius = Math.floor(extent);
    for (let y = Math.max(0, bush.y - radius); y <= Math.min(world.height - 1, bush.y + radius); y++) {
      for (let x = Math.max(0, bush.x - radius); x <= Math.min(world.width - 1, bush.x + radius); x++) {
        const d = distance(bush, { x, y });
        if (d >= extent) continue;
        const index = tileIndex(world, x, y);
        cover[index] = clamp(cover[index] + (1 - d / extent) * bush.growth * bush.vitality);
      }
    }
  }
  return cover;
}

/** 葉塊が衰えると木の発芽余地が戻る。根元の既存植物や道は移動しない。 */
export function bushCrowdsPoint(world, point) {
  return (world.bushes ?? []).some(bush => bush.reserve > 0 && bush.growth > 0
    && distance(point, bush) < 1 + 2 * bush.growth * bush.vitality);
}

function spreadBush(world, bush, survivors, newborn) {
  if (survivors.length + newborn.length >= MAX_BUSHES || bush.growth < 0.45 || bush.reserve < 0.25) return;
  const attempts = 16 + Math.round((traitValue(bush, 'flowerCluster') - 0.5) * 8);
  for (let attempt = 0; attempt < attempts; attempt++) {
    const point = { x: bush.x + randomInt(world, 13) - 6, y: bush.y + randomInt(world, 13) - 6 };
    const range = distance(point, bush);
    if (range < 4 || range > 6 || !hasRoom(world, point, [...survivors, ...newborn])) continue;
    const tile = tileAt(world, point.x, point.y);
    if ((tile.shallow ?? 0) >= 0.35) continue;
    if (tile.wear >= 0.4 || siteQuality(tile, bush.kind) * (1 - rootDeficit(world, point, BUSH_ROOTS) * .35) <= 0.16) continue;
    const id = world.nextBushId++;
    newborn.push({ id, ...point, kind: bush.kind,
      shape: hashString(`${world.config.seed}:bush-child:${id}:${point.x}:${point.y}`),
      growth: 0.12, vitality: 0.55, reserve: 0.45, phase: 'sprout', progress: 0,
      heritage: inheritHeritage(world, bush) });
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
    const quality = siteQuality(tile, bush.kind, bush.heritage) * (1 - (tile.shallow ?? 0) * 0.25)
      / (1 + pressure * 0.45) * (1 - rootDeficit(world, bush, BUSH_ROOTS) * .35);
    const warmth = clamp((season.temperature - (5 + bush.kind * 2)) / 9);
    const capacity = quality * (0.3 + warmth * 0.7);
    bush.vitality = clamp(bush.vitality + (capacity - bush.vitality) * 0.01);
    bush.reserve = clamp(bush.reserve + (quality - 0.16) * 0.0007);
    const change = quality > 0.16
      ? 0.0012 * (quality - 0.16) * season.growthFactor * (0.25 + light * 0.75)
        * (1 - bush.growth) * bush.vitality
      : -(0.16 - quality) * 0.0008;
    bush.growth = clamp(bush.growth + change);
    // 成長量だけでなく、季節や土地条件で薄くなった葉も実減少分だけ返す。
    returnLeaves(world, bush, Math.max(0, leavesBefore - leafMass(bush)));
    if (bush.reserve === 0) withered.push(bush);
    else growing.push({ bush, quality, warmth });
  }

  if (withered.length) {
    world.bushes = growing.map(({ bush }) => bush);
    for (const bush of withered) {
      returnLeaves(world, bush, leafMass(bush));
    }
    world.stats.bushesWithered += withered.length;
    const first = withered[0];
    recordEventAt(world, 'bush-wither', withered.length === 1
      ? `花の茂みが枯れ、土へ還った（${first.x + 1}, ${first.y + 1}）。`
      : `${withered.length}株の花の茂みが枯れ、土へ還った。`, withered.length === 1 ? first : null);
  }
  const newborn = [];
  const blossomed = [];
  for (const { bush, quality, warmth } of growing) {
    if (bush.phase === 'dormant') {
      if (warmth > 0.3 && quality > 0.16 && bush.vitality > 0.16 && bush.reserve > 0.25) {
        bush.progress = clamp(bush.progress + 0.004 * quality * season.growthFactor);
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
    bush.progress = clamp(bush.progress + pace * quality * warmth * season.growthFactor * illumination);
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
    recordEventAt(world, 'bush-bloom', blossomed.length === 1
      ? `花の茂みが咲いた（${first.x + 1}, ${first.y + 1}）。`
      : `${blossomed.length}株の花の茂みが咲いた。`, blossomed.length === 1 ? first : null);
  }
}
