import { distanceToHome } from '../simulation/actors.js';
import { soilLights } from '../simulation/living-light.js';
import { MAX_FLOWERS, MAX_TREES } from '../core/config.js';
import { FLOWER_COLORS, seedColor } from '../core/color.js';
import { hashString, nextRandom } from '../core/random.js';
import { distance, neighbors, fixtureAt, tileAt } from '../simulation/spatial.js';
import { HERITAGE_FIELDS, flowerMoistureGap, inheritHeritage } from '../simulation/heritage.js';

const TRAITS = [...HERITAGE_FIELDS, 'color', 'bloomTime', 'retention'];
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
  return world.progress.families[family] ??= {
    name: '小花 ' + (Object.keys(world.progress.families).length + 1),
    first: { x: plant.x, y: plant.y }, parents: plant.parents ?? [], blooms: 0,
    achievements: [], generation: plant.heritage.generation,
  };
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
  if (tile?.terrain !== 'land' || distanceToHome(world, point) < 2 || tile.shallow >= 0.35 || fixtureAt(world, point)) return false;
  if (world.trees.some(tree => distance(tree, point) < (kind === 'tree' ? 4 : 1))) return false;
  if (world.bushes.some(plant => distance(plant, point) === 0)
    || world.flowers.some(plant => distance(plant, point) === 0)) return false;
  if (kind === 'tree') return !world.seeds.some(seed => !distance(point, seed));
  return !world.flowerSeeds.some(seed => !seed.flight && !distance(point, seed));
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
  // 元の抽選値を混色の割合に使う。同系統では突然変異した色も次の世代に残る。
  if (world.simulationVersion >= 53) {
    const { x, y, kind } = mother;
    const soil = tileAt(world, x, y);
    const roots = [mother, ...neighbors(world, x, y)];
    const glows = roots
      .map(point => tileAt(world, point.x, point.y).flowerGlow).filter(Boolean);
    if (world.simulationVersion >= 64) soilLights(world, roots, glows);
    const gap = flowerMoistureGap(original, kind, soil.moisture);
    heritage.color = seedColor(cross ? original.color : heritage.color, father?.heritage.color, colorRatio, gap, glows);
  }
  return { heritage, parents: father ? [mother.id, father.id] : [mother.id] };
}
