import { clamp, ENVIRONMENT_INTERVAL, MAX_TREES, MAX_FRUIT, MAX_SEEDS, TICKS_PER_DAY } from '../core/config.js';
import { nextRandom, randomInt } from '../core/random.js';
import { recordEvent, recordEventAt } from './events.js';
import { daylight, seasonInfo } from './time.js';
import { distance, ornamentAt, reachableIndices, tileAt, tileIndex } from './spatial.js';
import { updateGarden } from './ecology.js';
import { initialHeritage, inheritHeritage, heritageWater, traitValue, addGroundMaterial } from './heritage.js';
import { bushCoverAt, bushCrowdsPoint } from './bushes.js';
import { leaveDeadwood, updateDeadwood } from './deadwood.js';
import { distanceToHome, residents } from './actors.js';
import { initializeTreeStructure, prepareTreeCrown, treeShadeAt, growTreeBranches } from './tree-structure.js';
import { prepareTreeSpace, treeGrowthSpace, seedHasTreeSpace } from './tree-spacing.js';
import { updateHydrology } from './hydrology.js';

export function updateShade(world) {
  const seasonalFoliage = seasonInfo(world).foliage;
  for (const tile of world.tiles) tile.shade = 0;
  for (const tree of world.trees) {
    const crown = prepareTreeCrown(tree, seasonalFoliage);
    const bounds = crown.bounds;
    for (let dy = -bounds; dy <= bounds; dy += 1) {
      for (let dx = -bounds; dx <= bounds; dx += 1) {
        const tile = tileAt(world, tree.x + dx, tree.y + dy);
        if (tile) tile.shade = clamp(tile.shade + treeShadeAt(tree, tree.x + dx, tree.y + dy, seasonalFoliage, crown));
      }
    }
  }
}

function dropRemainingFruit(world, tree) {
  let dropped = 0;
  // 最初の実は根元に、残りは近隣へ落ちる。実のない木から種を補充しない。
  for (let fruit = 0; fruit < Math.floor(tree.fruit) && world.seeds.length < MAX_SEEDS; fruit += 1) {
    const point = fruit === 0 ? tree : { x: tree.x + randomInt(world, 7) - 3,
      y: tree.y + randomInt(world, 7) - 3 };
    const tile = tileAt(world, point.x, point.y);
    if (tile?.terrain !== 'land') continue;
    world.seeds.push({ x: point.x, y: point.y, age: 0,
      ...(world.simulationVersion >= 44 ? { fruit: true, parents: [tree.id] } : {}),
      ...(world.simulationVersion >= 36 && tree.heritage ? { heritage: inheritHeritage(world, tree) } : {}) });
    dropped += 1;
  }
  return dropped;
}

function dropSurplusFruit(world, tree) {
  if (nextRandom(world) >= 0.003 * (world.weather === 'rain' ? 2 : 1)) return;
  tree.fruit -= 1;
  const point = { x: tree.x + randomInt(world, 7) - 3, y: tree.y + randomInt(world, 7) - 3 };
  const tile = tileAt(world, point.x, point.y);
  const retained = tile?.terrain === 'land' && world.seeds.length < MAX_SEEDS / 2
    && !world.seeds.some(seed => seed.x === point.x && seed.y === point.y);
  if (retained) world.seeds.push({ x: point.x, y: point.y, age: 0,
      ...(world.simulationVersion >= 44 ? { fruit: true, parents: [tree.id] } : {}),
      ...(world.simulationVersion >= 36 && tree.heritage ? { heritage: inheritHeritage(world, tree) } : {}) });
  if (retained) recordEventAt(world, 'fruit-fall', `熟した実が木から落ちた（${tree.x + 1}, ${tree.y + 1}）。`
    + `種が残った（${point.x + 1}, ${point.y + 1}）。`, point, { treeId: tree.id });
}

export function changeWeather(world) {
  const chance = nextRandom(world);
  const rain = { mild: 0.28, dry: 0.12, wet: 0.5 }[world.config.climate] * seasonInfo(world).rainFactor;
  const sun = Math.min(1 - rain, { mild: 0.48, dry: 0.7, wet: 0.25 }[world.config.climate]);
  const weather = chance < rain ? 'rain' : chance < rain + sun ? 'sunny' : 'cloudy';
  if (world.weather !== weather) {
    world.weather = weather;
    recordEvent(world, 'weather', { rain: '雨が降りはじめた。',
      sunny: '空が晴れた。', cloudy: '雲が広がった。' }[weather]);
  }
}

// 飢えが続き、歩いて採れる実も次の食料源もない場合だけ、近くの陸地に野生種が届く。
function restoreFoodSource(world) {
  if (world.tick % 400 || world.seeds.length >= MAX_SEEDS || world.trees.length >= MAX_TREES) return;
  const hungry = residents(world).find(({ character: c }) => c.hunger >= 80 && c.carrying !== 'fruit');
  if (!hungry && world.character) return;
  const reachable = reachableIndices(world, hungry?.character ?? world.nest);
  const nearby = item => reachable.has(tileIndex(world, item.x, item.y));
  if (world.foodCaches.some(cache => cache.fruits.length && nearby(cache))
    || world.trees.some(tree => nearby(tree) && !tree.dormant && (tree.fruit >= 1 || tree.growth < 0.8))
    || world.seeds.some(seed => seed.wild && nearby(seed))) return;
  for (const index of reachable) {
    const point = { x: index % world.width, y: Math.floor(index / world.width) };
    const tile = world.tiles[index];
    if (distanceToHome(world, point) < 2 || tile.wear >= 0.3 || tile.shallow >= 0.55 || tile.shade >= 0.7
      || tile.fertility < 0.24 || bushCrowdsPoint(world, point) || ornamentAt(world, point)
      || world.trees.some(tree => distance(point, tree) < 4)
      || world.seeds.some(seed => !distance(seed, point))) continue;
    world.seeds.push({ ...point, wild: true, age: 0, heritage: initialHeritage(world, point, 'wild-tree') });
    recordEvent(world, 'wild-tree', '風に乗って野生の果樹の種が届いた。', point);
    return;
  }
}

export function updateEnvironment(world) {
  if (world.simulationVersion >= 40) updateHydrology(world);
  const light = daylight(world);
  const season = seasonInfo(world);
  for (const [index, tile] of world.tiles.entries()) {
    if (tile.terrain === 'water') continue;
    const baseline = { mild: 0.42, dry: 0.23, wet: 0.59 }[world.config.climate];
    const target = clamp(baseline + (tile.shore ? 0.22 : 0) + (world.weather === 'rain'
      ? 0.29 : 0)
      + (world.simulationVersion >= 40 ? tile.shallow * 0.2 : 0)
      + tile.shade * 0.06 + tile.puddle * 0.08 - light * 0.07 - (season.temperature - 17) * 0.002);
    tile.moisture = clamp(tile.moisture + (target - tile.moisture) * 0.035);
    tile.wear = clamp(tile.wear - 0.0008 * (0.4 + tile.moisture));
    const cover = bushCoverAt(world, index % world.width, Math.floor(index / world.width));
    // 39では地上葉を廃止。旧保存の検証用世界だけ従来の被覆を評価する。
    const leafCover = world.simulationVersion >= 39 ? 1 : 1 - clamp((tile.litter - 0.16) / 0.84) * 0.55;
    const capacity = clamp((0.25 + tile.fertility * 0.75) * (1 - tile.shade * 0.7) * (1 - tile.wear)
      * (1 - cover * 0.35) * leafCover * (world.simulationVersion >= 40 ? 1 - tile.shallow * 0.75 : 1));
    tile.grass = clamp(tile.grass + (capacity * (0.65 + season.foliage * 0.35) - tile.grass)
      * 0.012 * tile.moisture * season.growthFactor);
    tile.fertility = clamp(tile.fertility + 0.000015 * tile.moisture);
  }

  // 新しい水分で既存の倒木だけを風化させる。この後の枯木は次回から減る。
  updateDeadwood(world, season);

  // 同じ更新内の配列順に競合が左右されないよう、更新前の樹冠を参照する。
  const canopies = world.trees.map(tree => ({ ...tree,
    ...(tree.branches ? { branches: tree.branches.map(branch => ({ ...branch })) } : {}) }));
  const branchCanopies = canopies.map(tree => ({ tree, crown: prepareTreeCrown(tree, season.foliage) }));
  const treeSpace = world.simulationVersion >= 39 ? prepareTreeSpace(canopies) : null;
  const fullAtStart = world.simulationVersion >= 33
    ? new Set(world.trees.filter(tree => tree.growth >= 0.8 && tree.fruit === MAX_FRUIT).map(tree => tree.id)) : null;
  const withered = [];
  for (const tree of world.trees) {
    const tile = tileAt(world, tree.x, tree.y);
    const competition = canopies.reduce((sum, other) => other.id === tree.id ? sum
      : sum + Math.max(0, 1 - distance(tree, other) / 5) * other.growth * other.vitality, 0);
    const inherited = world.simulationVersion >= 36 ? tree.heritage : null;
    const water = inherited ? heritageWater(inherited, tile.moisture, 0.58, 1.6, 0.1)
      : clamp(1 - Math.abs(tile.moisture - 0.58) * 1.6, 0.1, 1);
    if (tree.dormant) {
      if (water < 0.45 || tile.fertility < 0.25 || !light) continue;
      tree.exhaustion = clamp(tree.exhaustion - 0.01);
      if (tree.exhaustion > 0.48) continue;
      tree.vitality = 0.25;
      tree.dormant = false;
    }
    const leaf = traitValue(inherited, 'leafWidth') - 0.5;
    const room = 1 / (1 + competition * 0.75);
    const assimilation = light * water * (0.45 + tile.fertility * 0.7) * room * (1 + leaf * 0.12);
    // 完全消耗時は光・水・土が最大でも回復目標を0にし、古木の更新余地を残す。
    const capacity = clamp(0.3 + water * 0.45 + tile.fertility * 0.3 + assimilation * 0.5
      - competition * 0.1 - Math.max(0, tree.exhaustion - 0.35) * 2.6);
    tree.vitality = clamp(tree.vitality + (capacity - tree.vitality) * 0.003);
    const before = tree.growth;
    const space = treeSpace ? treeGrowthSpace(tree, treeSpace) : null;
    const growth = 0.0016 * water * (0.4 + tile.fertility) * room
      * (0.25 + light) * tree.vitality * season.growthFactor
      * (world.simulationVersion >= 40 ? (1 - tile.shallow * 0.8) : 1);
    // 既存の木部は縮めず、若木の今後の成長だけを実際に空いている広さへ制限する。
    tree.growth = space ? tree.growth + Math.min(Math.max(0, space.limit - tree.growth), growth * space.rate)
      : clamp(tree.growth + growth);
    if (before < 0.8 && tree.growth >= 0.8) {
      world.stats.matured += 1;
      recordEventAt(world, 'growth', `若木が育ち、実をつけられる大きさになった（${tree.x + 1}, ${tree.y + 1}）。`, tree, { treeId: tree.id });
    }
    if (tree.growth >= 0.8 && light > 0 && tile.moisture > 0.15 && tile.fertility > 0.12) {
      const gained = Math.min(MAX_FRUIT - tree.fruit,
        0.026 * light * water * room * (0.4 + tile.fertility) * tree.vitality
          * (0.65 + season.growthFactor * 0.35));
      tree.fruit += gained;
      tile.fertility = clamp(tile.fertility - gained * 0.0005);
      tree.exhaustion = clamp(tree.exhaustion + gained * 0.0006);
    }
    // 消耗は成長・結実・代謝の積算。日付に達しただけでは枯れない。
    tree.exhaustion = clamp(tree.exhaustion + 0.00011 * tree.growth * (0.2 + assimilation)
      + (tree.growth - before) * 0.015 * (1 + leaf * 0.2));
    if (world.simulationVersion >= 27) growTreeBranches(world, tree,
      { assimilation: space ? assimilation * space.branchRate : assimilation, season, canopies: branchCanopies });
    if (tree.vitality < 0.035) {
      if (tree.protected) tree.dormant = true;
      else withered.push(tree);
    }
  }

  if (withered.length) {
    const ids = new Set(withered.map(tree => tree.id));
    world.trees = world.trees.filter(tree => !ids.has(tree.id));
    for (const tree of withered) {
      const root = tileAt(world, tree.x, tree.y);
      root.fertility = clamp(root.fertility + 0.04);
      addGroundMaterial(world, root, 'leaf', tree.growth * 0.3, tree);
      leaveDeadwood(world, tree);
      const dropped = dropRemainingFruit(world, tree);
      world.stats.withered += 1;
      recordEventAt(world, 'wither', `木が枯れた（${tree.x + 1}, ${tree.y + 1}）。`
        + (dropped ? `残っていた実から${dropped}粒の種が落ちた。` : ''), tree, { treeId: tree.id });
    }
    updateShade(world);
  }

  if (fullAtStart) for (const tree of world.trees) {
    if (fullAtStart.has(tree.id)) dropSurplusFruit(world, tree);
  }

  const survivors = [];
  // 枯死で空いた空間を含む。新しい芽の占有も後続の候補へ反映する。
  let seedSpace = treeSpace ? prepareTreeSpace(world.trees) : null;
  for (const seed of world.seeds) {
    seed.age += ENVIRONMENT_INTERVAL;
    const tile = world.tiles[tileIndex(world, seed.x, seed.y)];
    const suitable = tile.terrain === 'land' && tile.moisture >= (seed.wild ? 0.12 : 0.24) && tile.moisture <= 0.88
      && tile.fertility > 0.24 && tile.wear < 0.48 && tile.shade < 0.7
      && (world.simulationVersion < 40 || tile.shallow < 0.55)
      && distanceToHome(world, seed) > 1
      && !bushCrowdsPoint(world, seed) && !ornamentAt(world, seed)
      && world.trees.every(tree => distance(tree, seed) >= 4)
      && (!seedSpace || seedHasTreeSpace(seed, tile, seedSpace));
    if (seed.age >= 240 && suitable && world.trees.length < MAX_TREES
      && nextRandom(world) < 0.06 * season.growthFactor) {
      world.trees.push({ id: world.nextTreeId++, x: seed.x, y: seed.y, growth: 0.06, fruit: 0,
        ...(world.simulationVersion >= 44 ? { parents: seed.parents ?? [], plantedBy: seed.plantedBy ?? 'wild' } : {}),
        shape: Math.floor(nextRandom(world) * 4294967296) >>> 0, vitality: 0.85, exhaustion: 0,
        ...(world.simulationVersion >= 36 && seed.heritage ? { heritage: { ...seed.heritage } } : {}) });
      if (world.simulationVersion >= 27) initializeTreeStructure(world.trees.at(-1));
      if (seedSpace) seedSpace = prepareTreeSpace(world.trees);
      world.stats.germinations += 1;
      tile.fertility = clamp(tile.fertility - 0.02);
      recordEventAt(world, 'sprout', `種から芽が出た（${seed.x + 1}, ${seed.y + 1}）。`, seed, { treeId: world.trees.at(-1).id });
    } else if (seed.age < TICKS_PER_DAY * 12) {
      survivors.push(seed);
    }
  }
  world.seeds = survivors;
  if (world.simulationVersion >= 44) restoreFoodSource(world);
  updateShade(world);
  updateGarden(world);
}
