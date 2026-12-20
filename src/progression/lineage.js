import { distanceToHome } from '../simulation/actors.js';
import { MAX_FLOWERS, MAX_TREES } from '../core/config.js';
import { FLOWER_COLORS, seedColor } from '../core/color.js';
import { hashString, nextRandom } from '../core/random.js';
import { distance, neighbors, ornamentAt, tileAt } from '../simulation/spatial.js';
import { HERITAGE_FIELDS, flowerMoistureGap, inheritHeritage, initialHeritage } from '../simulation/heritage.js';
import { recordEvent } from '../simulation/events.js';

export const TRAITS = [...HERITAGE_FIELDS, 'color', 'bloomTime', 'retention'];
const COLORS = Object.keys(FLOWER_COLORS);

export function completeTraits(heritage) {
  const family = heritage.family;
  heritage.color ??= COLORS[family % COLORS.length];
  heritage.bloomTime ??= family % 7 === 0 ? 'night' : family % 3 === 0 ? 'day' : 'any';
  heritage.retention ??= 0.25 + (family % 51) / 100;
  return heritage;
}

export function registerFamily(world, plant) {
  const family = plant.heritage.family;
  const first = Number.isInteger(plant.x) ? { x: plant.x, y: plant.y } : null;
  const entry = world.progress.families[family] ??= {
    name: '小花 ' + (Object.keys(world.progress.families).length + 1),
    first, parents: plant.parents ?? [], blooms: 0, cycles: '0', trait: null,
    achievements: [], generation: plant.heritage.generation, history: [],
  };
  entry.first ??= first;
  return entry;
}

export function addToBox(world, seed, kind = 'flower') {
  const progress = world.progress;
  const item = {
    id: progress.nextSeed++, kind, species: seed.kind ?? 0, heritage: { ...seed.heritage },
    parents: [...(seed.parents ?? [])],
  };
  if (kind === 'flower') {
    completeTraits(item.heritage);
    registerFamily(world, seed);
  }
  progress.seeds.push(item);
  return item;
}

export function stockWildSeed(world, season = 0) {
  const species = season % 3;
  const heritage = completeTraits(initialHeritage(world, { id: species, x: 0, y: 0 }, 'wild'));
  if (species === 0) heritage.bloomTime = 'any';
  const stock = world.progress.seeds;
  // 季節の補充分は使われた分だけ届ける。
  if (stock.filter(item => item.heritage.family === heritage.family).length < 3) {
    if (season === 0 && !world.progress.families[heritage.family]) {
      registerFamily(world, { heritage }).name = '早咲きの小花';
    }
    addToBox(world, { heritage, kind: species });
  }
}

export function canPlant(world, point, kind = 'flower') {
  const room = kind === 'tree' ? world.trees.length < MAX_TREES : world.flowers.length < MAX_FLOWERS;
  return room && openPlantingSite(world, point, kind);
}

// 落ちる種は庭全体の株数にかかわらず、この場所の空きだけを見る。
export function openPlantingSite(world, point, kind = 'flower') {
  const { x, y } = point;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  const tile = tileAt(world, x, y);
  if (tile?.terrain !== 'land' || distanceToHome(world, point) < 2 || tile.shallow >= 0.35 || ornamentAt(world, point)) return false;
  if (world.trees.some(tree => distance(tree, point) < (kind === 'tree' ? 4 : 1))) return false;
  if (world.bushes.some(plant => distance(plant, point) === 0)
    || world.flowers.some(plant => distance(plant, point) === 0)) return false;
  if (kind === 'tree') return !world.seeds.some(seed => !distance(point, seed));
  return !world.flowerSeeds.some(seed => !seed.flight && !distance(point, seed));
}

export function plantingSite(world) {
  const near = world.character ?? world.nest;
  const candidates = [];
  for (let index = 0; index < world.tiles.length; index++) {
    const tile = world.tiles[index];
    if (tile.terrain !== 'land') continue;
    const point = { x: index % world.width, y: Math.floor(index / world.width) };
    if (!canPlant(world, point)) continue;
    const range = distance(near, point);
    const score = Math.abs(range - 4) + tile.shade * 4 + tile.wear * 5 + tile.puddle * 2 - tile.fertility;
    candidates.push({ ...point, score });
  }
  candidates.sort((a, b) => a.score - b.score);
  if (!candidates.length) return null;
  const { x, y } = candidates[0];
  return { x, y };
}

// 交配が確定するのは種の形成時だけ。花粉は親株が失われても由来を保つ。
export function flowerOffspring(world, mother) {
  const father = mother.pollen;
  const heritage = inheritHeritage(world, mother);
  const original = completeTraits({ ...mother.heritage });
  for (const key of ['color', 'bloomTime', 'retention']) heritage[key] = original[key];
  let colorRatio = 0;
  const cross = father && father.heritage.family !== original.family;
  if (cross) {
    const other = completeTraits({ ...father.heritage });
    for (const key of TRAITS) {
      const choice = nextRandom(world);
      if (key === 'color') colorRatio = choice;
      heritage[key] = choice < 0.5 ? original[key] : other[key];
    }
  } else {
    const mutation = hashString([world.config.seed, mother.id, world.nextFlowerSeedId].join('/'));
    if (father) colorRatio = mutation / 4294967296;
    if (mutation % 17 === 0) heritage.color = COLORS[(mutation >>> 4) % COLORS.length];
    if (mutation % 23 === 0) heritage.bloomTime = ['day', 'night', 'any'][(mutation >>> 8) % 3];
    if (mutation % 13 === 0) heritage.retention = Math.max(0, Math.min(1, original.retention + (mutation % 2 ? 0.08 : -0.08)));
  }
  const family = world.progress.families[original.family];
  // 元の抽選値を混色の割合に使う。同系統では突然変異した色も次の世代に残る。
  if (world.simulationVersion >= 53 && family?.trait !== 'color') {
    const { x, y, kind } = mother;
    const soil = tileAt(world, x, y);
    const glows = [mother, ...neighbors(world, x, y)]
      .map(point => tileAt(world, point.x, point.y).flowerGlow).filter(Boolean);
    const gap = flowerMoistureGap(original, kind, soil.moisture);
    heritage.color = seedColor(cross ? original.color : heritage.color, father?.heritage.color, colorRatio, gap, glows);
  }
  if (family?.trait) heritage[family.trait] = family.fixed;
  return { heritage, parents: father ? [mother.id, father.id] : [mother.id] };
}

export function preserveSeed(world, seed) {
  const stock = world.progress.seeds;
  const saved = stock.find(item => item.representative && item.heritage.family === seed.heritage.family);
  if (saved) return false;
  const item = addToBox(world, seed);
  item.representative = true;
  return true;
}

export function inheritFlower(world, flower, trait) {
  const family = registerFamily(world, flower);
  const seed = flowerOffspring(world, flower);
  seed.heritage[trait] = flower.heritage[trait];
  const token = addToBox(world, { ...seed, kind: flower.kind });
  token.commemorative = true;
  family.trait = trait;
  family.fixed = flower.heritage[trait];
  family.cycles = String(BigInt(family.cycles) + 1n);
  family.history.push({ tick: world.tick, flowerId: flower.id, trait, value: family.fixed,
    parents: seed.parents, generation: seed.heritage.generation, achievements: family.achievements });
  family.achievements = [];
  family.blooms = 0;
  world.progress.cycles = String(BigInt(world.progress.cycles) + 1n);
  world.flowers.splice(world.flowers.indexOf(flower), 1);
  world.progress.saveTick = world.tick;
  recordEvent(world, 'inherit', family.name + 'の特徴を受け継ぐ記念の種を残した。', {
    x: flower.x, y: flower.y, flowerId: flower.id, parents: seed.parents, important: true,
  });
}
