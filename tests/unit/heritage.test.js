import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateEnvironment } from '../../src/simulation/environment.js';
import { updateFlowers } from '../../src/simulation/ecology.js';
import { updateBushes } from '../../src/simulation/bushes.js';
import { applyLeafDrift, leafDriftDirection } from '../../src/simulation/leaf-drift.js';
import { leaveDeadwood, updateDeadwood } from '../../src/simulation/deadwood.js';
import { branchSegments, prepareTreeCrown } from '../../src/simulation/tree-structure.js';
import { HERITAGE_FIELDS, neutralHeritage, initialHeritage, inheritHeritage, materialProfile,
  addGroundMaterial, initializeHeritage, heritageWater, heritageGrowthFactor } from '../../src/simulation/heritage.js';

const traits = (changes = {}) => ({ ...neutralHeritage(), family: 71, generation: 3, ...changes });
const summer = { temperature: 24, foliage: 1, growthFactor: 1, leafFall: 0 };

function clearing() {
  const w = createWorld({ seed: 'heritage-test' });
  w.tick = 600; w.weather = 'sunny'; w.trees = []; w.flowers = []; w.bushes = []; w.seeds = []; w.deadwood = [];
  for (const t of w.tiles) Object.assign(t, { terrain: 'land', moisture: .52, fertility: .9, shade: 0,
    grass: .3, wear: 0, litter: 0, twigs: 0, puddle: 0, shore: false });
  return w;
}

test('初期系統は個体とseedから再現し、世界乱数を使わない（CHECK-82）', () => {
  const a = createWorld({ seed: 'lineage-a' }), b = createWorld({ seed: 'lineage-a' });
  assert.deepEqual(a, b);
  const before = a.rngState, tree = a.trees[0], h = initialHeritage(a, tree, 'tree');
  assert.deepEqual(h, tree.heritage);
  assert.equal(a.rngState, before);
  assert.notDeepEqual(h, a.trees[1].heritage);
  assert.equal(h.generation, 0);
  assert.ok(HERITAGE_FIELDS.every(key => h[key] >= .15 && h[key] < .85));
});

test('出生は系統と大部分の形質を保ち、最大一項目だけ有界に変わる（CHECK-82）', () => {
  const w = { rngState: 19 }, parent = traits({ leafWidth: 0, height: 1 }), original = structuredClone(parent);
  let mutations = 0;
  for (let i = 0; i < 500; i++) {
    const child = inheritHeritage(w, parent);
    assert.equal(child.family, parent.family); assert.equal(child.generation, parent.generation + 1);
    const changed = HERITAGE_FIELDS.filter(key => child[key] !== parent[key]);
    assert.ok(changed.length <= 1); mutations += changed.length;
    for (const key of HERITAGE_FIELDS) {
      assert.ok(child[key] >= 0 && child[key] <= 1);
      assert.ok(Math.abs(child[key] - parent[key]) <= .12000000001);
    }
  }
  assert.ok(mutations > 30 && mutations < 160);
  assert.deepEqual(parent, original);
});

test('形質は乾湿と木陰で有利不利が入れ替わり、枝と日陰の形にも接続する（CHECK-82）', () => {
  const narrow = traits({ leafWidth: 0, height: 0, branchSpread: 0 });
  const broad = traits({ leafWidth: 1, height: 1, branchSpread: 1 });
  assert.ok(heritageWater(narrow, .3, .58, 1.6) > heritageWater(broad, .3, .58, 1.6));
  assert.ok(heritageWater(broad, .8, .58, 1.6) > heritageWater(narrow, .8, .58, 1.6));
  assert.ok(heritageGrowthFactor(narrow, 0) > heritageGrowthFactor(broad, 0));
  assert.ok(heritageGrowthFactor(broad, 1) > heritageGrowthFactor(narrow, 1));
  const tree = { growth: 1, vitality: 1, x: 4, y: 4 };
  const low = { ...tree, heritage: narrow }, high = { ...tree, heritage: broad };
  assert.ok(branchSegments(high)[0].from.z > branchSegments(low)[0].from.z);
  assert.ok(Math.abs(branchSegments(high)[0].to.x) > Math.abs(branchSegments(low)[0].to.x));
  assert.ok(prepareTreeCrown(high).legacyRadius > prepareTreeCrown(low).legacyRadius);
});

test('種からの発芽は出生済み形質をそのまま引き継ぎ二重に世代を増やさない（CHECK-82）', () => {
  const w = clearing(), h = traits();
  w.seeds.push({ x: 25, y: 20, age: 240, heritage: h });
  for (let i = 0; i < 200 && !w.trees.length; i++) updateEnvironment(w);
  assert.equal(w.trees.length, 1);
  assert.deepEqual(w.trees[0].heritage, h);
  assert.notEqual(w.trees[0].heritage, h);
});

test('小花と茂みは散種先へ親の系統を残し、季節の段階で親の形質を変更しない（CHECK-82）', () => {
  for (const version of [39, 40]) for (const type of ['flower', 'bush']) {
    const w = clearing(), collection = type === 'flower' ? w.flowers : w.bushes;
    w.simulationVersion = version;
    const parent = { id: 0, x: 25, y: 20, kind: 1, shape: 3, growth: 1, vitality: .9,
      reserve: .9, phase: 'seed', progress: .999999, lightReserve: 0, heritage: traits() };
    collection.push(parent);
    const original = structuredClone(parent.heritage);
    if (type === 'flower') { w.nextFlowerId = 1; updateFlowers(w, 1, summer); }
    else { w.nextBushId = 1; updateBushes(w, 1, summer); }
    if (type === 'flower' && version >= 40) {
      assert.equal(w.flowers.length, 1, '種から即時には新株を作らない');
      assert.ok(w.flowerSeeds.every(seed => seed.heritage.family === parent.heritage.family
        && seed.heritage.generation === 4));
      for (let step = 0; step < 30 && w.flowers.length === 1; step++) {
        w.tick += 20;
        updateFlowers(w, 1, summer);
      }
    }
    const child = (type === 'flower' ? w.flowers : w.bushes).find(p => p.id !== parent.id);
    assert.ok(child, `${type}が実際に散種する`);
    assert.equal(child.heritage.family, parent.heritage.family);
    assert.equal(child.heritage.generation, 4);
    assert.deepEqual(parent.heritage, original);
  }
});

test('材料は満杯までの実受入量で混ざり、葉と枝の特徴を混同しない（CHECK-83）', () => {
  const w = { simulationVersion: 36 }, tile = { litter: .9, twigs: .2,
    materialTraits: { leafWidth: .2, branchSpread: .8 } };
  addGroundMaterial(w, tile, 'leaf', .4, { heritage: traits({ leafWidth: 1, branchSpread: 0 }) });
  assert.equal(tile.litter, 1);
  assert.ok(Math.abs(tile.materialTraits.leafWidth - .28) < 1e-12);
  assert.equal(tile.materialTraits.branchSpread, .8);
  addGroundMaterial(w, tile, 'twig', .2, { heritage: traits({ leafWidth: 1, branchSpread: 0 }) });
  assert.ok(Math.abs(tile.materialTraits.branchSpread - .4) < 1e-12);
  assert.ok(Math.abs(tile.materialTraits.leafWidth - .28) < 1e-12);
  const full = structuredClone(tile);
  addGroundMaterial(w, tile, 'leaf', .9, { heritage: traits({ leafWidth: 0 }) });
  assert.deepEqual(tile, full);
});

test('同時の葉移送は流出後の在庫へ混ぜ、内部輸送の特徴量も保存する（CHECK-83）', () => {
  let seed = 0; while (leafDriftDirection(String(seed)).name !== 'east') seed++;
  const w = { simulationVersion: 36, width: 4, height: 1, config: { seed: String(seed) }, weather: 'sunny',
    tiles: [0, 1, 2, 3].map(i => ({ terrain: i === 3 ? 'water' : 'land', litter: i === 3 ? 0 : .2 + i * .2,
      moisture: 0, puddle: 0, grass: 0, shade: 0, materialTraits: { leafWidth: i / 3, branchSpread: .8 } })) };
  const moment = () => w.tiles.reduce((sum, tile) => sum + tile.litter * tile.materialTraits.leafWidth, 0);
  const before = moment(), first = w.tiles[1].materialTraits.leafWidth;
  const plan = applyLeafDrift(w);
  assert.equal(plan.exportedTotal, 0);
  assert.ok(Math.abs(moment() - before) < 1e-12);
  assert.ok(w.tiles[1].materialTraits.leafWidth < first);
  assert.ok(w.tiles.every(tile => tile.materialTraits.branchSpread === .8));
});

test('四方向の外部流出も含め、葉量と葉幅の重み付き量の収支を保つ（CHECK-83）', () => {
  for (const direction of ['east', 'west', 'north', 'south']) {
    let seed = 0; while (leafDriftDirection(String(seed)).name !== direction) seed++;
    const w = { simulationVersion: 36, width: 3, height: 3, config: { seed: String(seed) }, weather: 'sunny',
      tiles: Array.from({ length: 9 }, (_, i) => ({ terrain: 'land', litter: .2 + i * .08,
        moisture: 0, puddle: 0, grass: 0, shade: 0, materialTraits: { leafWidth: i / 8, branchSpread: .6 } })) };
    const quantity = () => w.tiles.reduce((sum, tile) => sum + tile.litter, 0);
    const moment = () => w.tiles.reduce((sum, tile) => sum + tile.litter * tile.materialTraits.leafWidth, 0);
    const beforeQuantity = quantity(), beforeMoment = moment(), profiles = w.tiles.map(tile => materialProfile(tile));
    const plan = applyLeafDrift(w);
    const exportedMoment = plan.flows.filter(flow => flow.to === null)
      .reduce((sum, flow) => sum + flow.amount * profiles[flow.from].leafWidth, 0);
    assert.ok(plan.exportedTotal > 0, direction);
    assert.ok(Math.abs(beforeQuantity - quantity() - plan.exportedTotal) < 1e-12, direction);
    assert.ok(Math.abs(beforeMoment - moment() - exportedMoment) < 1e-12, direction);
    assert.ok(w.tiles.every(tile => tile.materialTraits.branchSpread === .6));
  }
});

test('倒木は元木の系統を保持し、風化した小枝へ同じ特徴を渡す（CHECK-83）', () => {
  const w = clearing(), tree = { id: 22, x: 25, y: 20, shape: 3, growth: 1, heritage: traits({ branchSpread: .9 }) };
  const wood = leaveDeadwood(w, tree);
  assert.deepEqual(wood.heritage, tree.heritage); assert.notEqual(wood.heritage, tree.heritage);
  updateDeadwood(w, summer);
  const tile = w.tiles[20 * w.width + 25];
  assert.ok(tile.twigs > 0);
  assert.ok(Math.abs(tile.materialTraits.branchSpread - .9) < 1e-12);
});

test('旧版補完は未知の同名項目を中立へ置換し、旧量・乱数・運搬を維持する（CHECK-84）', () => {
  const w = createWorld(), previousRng = w.rngState, previousAmounts = w.tiles.map(t => [t.litter, t.twigs]);
  w.simulationVersion = 35; w.character.carrying = 'leaf';
  w.trees[0].heritage = 'untrusted'; w.tiles[0].materialTraits = 'untrusted';
  initializeHeritage(w, { legacy: true });
  assert.deepEqual(w.trees[0].heritage, neutralHeritage());
  assert.deepEqual(w.tiles[0].materialTraits, materialProfile(null));
  assert.deepEqual(w.character.carriedTraits, materialProfile(null));
  assert.equal(w.character.fruitHeritage, null);
  assert.equal(w.character.carrying, 'leaf'); assert.equal(w.rngState, previousRng);
  assert.deepEqual(w.tiles.map(t => [t.litter, t.twigs]), previousAmounts);
});
