import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { completeRelocation, updateNestComfort, updateAbandonedNests } from '../../src/simulation/homes.js';
import { FURNISHING_CAPACITY, emptyFurnishings, furnishingsOf, baseNestMaterials,
  initializeFurnishings, canDoNestTask, nextNestTask, completeNestTask,
  removeNestMaterial, weatherNest, flattenNest } from '../../src/simulation/nest-furnishing.js';

// 計算37の既存契約を固定する。38で追加した屋根は別試験で確認する。
const LEGACY_CAPACITY = Object.fromEntries(Object.entries(FURNISHING_CAPACITY).filter(([key]) => key !== 'roof'));

const close = (actual, expected, label = '') => assert.ok(Math.abs(actual - expected) < 1e-10,
  `${label}: ${actual} ≈ ${expected}`);
function garden() {
  const world = createWorld({ seed: '部位と手入れの有限な材料', season: 'spring' });
  world.simulationVersion = 37;
  initializeFurnishings(world);
  world.tick = 600;
  world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', grass: 0.6, shade: 0,
    moisture: 0.4, fertility: 0.3, puddle: 0, wear: 0, litter: 0, twigs: 0 });
  world.trees = []; world.flowers = []; world.bushes = [];
  Object.assign(world.nest, { x: 10, y: 10, leaves: 2.4, twigs: 2.4, dampExposure: 0 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    hunger: 10, energy: 90, light: 90, carrying: null, path: [] });
  return world;
}
function equipped(world) {
  Object.assign(world.nest.furnishings, LEGACY_CAPACITY, { roof: 0, loft: 0.8, order: 0.8 });
  return world.nest;
}
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

test('CHECK-85: 中立初期化は過去の部位を推測せず、既存量/形/乱数を保持する', () => {
  const world = garden(); equipped(world);
  world.abandonedNests = [{ x: 3, y: 4, leaves: 1, twigs: 1,
    furnishings: { arbitrary: '旧版の未信頼な同名値' } }];
  world.character.nestTask = 'frame'; world.character.lastNestWorkTick = 500;
  world.stats.nestFurnishings = 50; world.stats.nestTendings = 70;
  const expected = structuredClone(world);
  expected.nest.furnishings = emptyFurnishings();
  delete expected.abandonedNests[0].furnishings;
  expected.character.nestTask = null; expected.character.lastNestWorkTick = 0;
  expected.stats.nestFurnishings = expected.stats.nestTendings = 0;
  initializeFurnishings(world, { legacy: true });
  assert.deepEqual(world, expected);
  initializeFurnishings(world);
  assert.deepEqual(world, expected, '通常の再初期化は既存状態と疎な旧居を保持');
});

test('CHECK-85: 描画用の内訳参照は凍結状態を変えず、総量0に部位を残さない', () => {
  const world = garden(); equipped(world);
  const before = structuredClone(world);
  freeze(world);
  assert.deepEqual(furnishingsOf(world.nest), world.nest.furnishings);
  const base = baseNestMaterials(world.nest);
  close(base.leaves + world.nest.furnishings.pillow + world.nest.furnishings.decor, world.nest.leaves);
  close(base.twigs + world.nest.furnishings.mat + world.nest.furnishings.frame, world.nest.twigs);
  assert.deepEqual(world, before);
  const diagnostic = { ...world.nest, leaves: 0, twigs: 0 };
  assert.deepEqual(baseNestMaterials(diagnostic), { leaves: 0, twigs: 0 });
  const empty = furnishingsOf(diagnostic);
  for (const key of Object.keys(FURNISHING_CAPACITY)) assert.equal(empty[key], 0);
  assert.deepEqual(furnishingsOf({ leaves: 1, twigs: 1 }), emptyFurnishings());
});

test('CHECK-85: 部位と仕上げは実材料を配分し、有限な完成後は次の不足を待つ', () => {
  const world = garden();
  const rng = world.rngState, before = [world.nest.leaves, world.nest.twigs];
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    const task = nextNestTask(world);
    if (!task) break;
    seen.add(task);
    assert.equal(completeNestTask(world, task), true);
    assert.deepEqual([world.nest.leaves, world.nest.twigs], before, '組み直しで総量を増やさない');
    const base = baseNestMaterials(world.nest);
    assert.ok(base.leaves >= 0.48 && base.twigs >= 0.24);
  }
  assert.deepEqual([...seen].sort(), ['decor', 'frame', 'mat', 'pillow'].sort());
  for (const [part, capacity] of Object.entries(LEGACY_CAPACITY)) close(world.nest.furnishings[part], capacity);
  assert.equal(nextNestTask(world), null);
  assert.equal(world.stats.nestFurnishings, 15);
  assert.equal(world.stats.nestTendings, 0, '使っていない敷面を余分に手入れしない');
  assert.equal(world.rngState, rng);
  world.nest.furnishings.frame -= 0.001;
  assert.equal(canDoNestTask(world, 'frame'), false, '微小な風化で同じ部位を作り続けない');
  world.nest.furnishings.frame -= 0.04;
  assert.equal(canDoNestTask(world, 'frame'), true);
});

test('CHECK-85: 毎回の睡眠でふくらみが失われても部位を先に育て、完成後に手入れする', () => {
  const world = garden(), amounts = [world.nest.leaves, world.nest.twigs], tasks = [];
  world.character.action = 'sleep';
  for (let work = 0; work < 15; work++) {
    // 改装できる機会が1睡眠に1回だけの条件でも、fluffで使い切らない。
    for (let tick = 0; tick < 1600; tick++) flattenNest(world);
    const task = nextNestTask(world);
    assert.notEqual(task, 'fluff');
    assert.equal(completeNestTask(world, task), true);
    tasks.push(task);
  }
  assert.deepEqual([...new Set(tasks)].sort(), ['decor', 'frame', 'mat', 'pillow'].sort());
  for (const [key, value] of Object.entries(LEGACY_CAPACITY)) close(world.nest.furnishings[key], value);
  assert.deepEqual([world.nest.leaves, world.nest.twigs], amounts);
  assert.equal(nextNestTask(world), 'fluff');
  assert.equal(completeNestTask(world, 'fluff'), true);
  world.nest.furnishings.order = 0.2;
  assert.equal(nextNestTask(world), 'align', '部位が揃った後は並びの手入れにも機会を残す');
  assert.equal(completeNestTask(world, 'align'), true);
  assert.ok(world.nest.furnishings.order >= 0.45);
  assert.deepEqual([world.nest.leaves, world.nest.twigs], amounts);
});

test('CHECK-85: 敷面を取り崩さず、飾りは他部位と整い具合が足りる時だけ作る', () => {
  const world = garden();
  world.nest.leaves = 0.55;
  assert.equal(canDoNestTask(world, 'pillow'), false);
  world.nest.leaves = 0.56; world.nest.twigs = 0.24;
  assert.equal(canDoNestTask(world, 'pillow'), true);
  assert.equal(canDoNestTask(world, 'mat'), false);
  assert.equal(canDoNestTask(world, 'decor'), false);
  world.nest.leaves = world.nest.twigs = 2.4;
  Object.assign(world.nest.furnishings, { pillow: 0.16, mat: 0.12, frame: 0.24, order: 0.45 });
  assert.equal(canDoNestTask(world, 'decor'), true);
  for (const key of ['pillow', 'mat', 'frame', 'order']) {
    const original = world.nest.furnishings[key];
    world.nest.furnishings[key] = original - 0.01;
    assert.equal(canDoNestTask(world, 'decor'), false, key);
    world.nest.furnishings[key] = original;
  }
  const before = structuredClone(world);
  assert.equal(completeNestTask(world, 'unknown'), false);
  assert.deepEqual(world, before);
});

test('CHECK-85: 傷んだ飾りをほどくと実葉が敷面へ戻り、総量は変わらない', () => {
  const world = garden(); const nest = equipped(world);
  nest.furnishings.order = 0.1;
  const total = nest.leaves, base = baseNestMaterials(nest).leaves;
  assert.equal(nextNestTask(world), 'reclaim');
  assert.equal(completeNestTask(world, 'reclaim'), true);
  close(nest.furnishings.decor, 0.08);
  close(baseNestMaterials(nest).leaves, base + 0.08);
  assert.equal(nest.leaves, total);
  assert.equal(completeNestTask(world, 'reclaim'), true);
  assert.equal(nest.furnishings.decor, 0);
  assert.equal(canDoNestTask(world, 'reclaim'), false);
  assert.equal(world.stats.nestTendings, 2);
});

test('CHECK-85: 骨組みと敷物の遅い風化、葉の実損失、土への還元を一致させる', () => {
  for (const weather of ['sunny', 'rain']) {
    const world = garden(); world.weather = weather;
    const nest = equipped(world), tile = tileAt(world, 10, 10);
    const leaf = weather === 'rain' ? 0.00055 : 0.00016;
    const twig = weather === 'rain' ? 0.00015 : 0.00005;
    const before = structuredClone(nest), soil = tile.fertility, rng = world.rngState;
    const base = baseNestMaterials(nest);
    const expectedLeafLoss = leaf * (base.leaves + 0.32 * 1.1 + 0.16 * 1.3) / 2.4;
    const expectedTwigLoss = twig * (base.twigs + 0.24 * 0.6 + 0.48 * 0.25) / 2.4;
    weatherNest(world, nest);
    close(before.leaves - nest.leaves, expectedLeafLoss);
    close(before.twigs - nest.twigs, expectedTwigLoss);
    assert.ok(expectedTwigLoss < twig);
    assert.ok(expectedLeafLoss > leaf);
    close(nest.furnishings.frame, 0.48 - twig * 0.48 / 2.4 * 0.25);
    close(tile.fertility - soil, (expectedLeafLoss + expectedTwigLoss) * 0.06);
    assert.equal(world.rngState, rng);
    assert.ok(baseNestMaterials(nest).leaves >= 0 && baseNestMaterials(nest).twigs >= 0);
    close(nest.furnishings.loft, weather === 'rain' ? 0.796 : 0.8);
    close(nest.furnishings.order, weather === 'rain' ? 0.797 : 0.8);
  }
});

test('CHECK-85: 部位のない材料は旧量で風化し、微量と旧居も二重に失わない', () => {
  const world = garden();
  const initial = [world.nest.leaves, world.nest.twigs];
  weatherNest(world, world.nest);
  close(world.nest.leaves, initial[0] - 0.00016);
  close(world.nest.twigs, initial[1] - 0.00005);
  world.abandonedNests = [{ x: 3, y: 3, leaves: 0.00001, twigs: 0.00002,
    furnishings: { pillow: 0.00001, mat: 0, frame: 0.00002, decor: 0, loft: 0.9, order: 0.9 } }];
  const tile = tileAt(world, 3, 3), soil = tile.fertility;
  for (let i = 0; i < 2; i++) updateAbandonedNests(world);
  assert.deepEqual(world.abandonedNests, []);
  close(tile.fertility - soil, 0.00003 * 0.06);
});

test('CHECK-85: 旧居の一束回収は内訳と総量を比例して減らし、空になれば部位も消える', () => {
  const world = garden(); const nest = equipped(world);
  const before = structuredClone(nest), rng = world.rngState;
  close(removeNestMaterial(nest, 'leaf', 0.16), 0.16);
  close(nest.leaves, 2.24); assert.equal(nest.twigs, before.twigs);
  close(nest.furnishings.pillow, 0.32 * 2.24 / 2.4);
  close(nest.furnishings.decor, 0.16 * 2.24 / 2.4);
  assert.equal(nest.furnishings.frame, before.furnishings.frame);
  close(removeNestMaterial(nest, 'twig', 5), 2.4);
  assert.equal(nest.furnishings.frame, 0); assert.equal(nest.furnishings.mat, 0);
  close(removeNestMaterial(nest, 'leaf', 5), 2.24);
  assert.deepEqual(nest.furnishings, emptyFurnishings());
  assert.equal(removeNestMaterial(nest, 'leaf', 0.16), 0);
  assert.equal(world.rngState, rng);
});

test('CHECK-85: 寝床で実際に眠るとふくらみが下がり、手入れで戻る', () => {
  const world = garden(); const nest = equipped(world);
  const amounts = [nest.leaves, nest.twigs];
  world.character.action = 'sleep';
  for (let i = 0; i < 600; i++) flattenNest(world);
  close(nest.furnishings.loft, 0.41);
  assert.equal(nextNestTask(world), 'fluff');
  completeNestTask(world, 'fluff');
  close(nest.furnishings.loft, 0.76);
  assert.deepEqual([nest.leaves, nest.twigs], amounts);
  for (const [action, x] of [['sleep', 11], ['explore', 10]]) {
    Object.assign(world.character, { action, x });
    const before = nest.furnishings.loft; flattenNest(world);
    assert.equal(nest.furnishings.loft, before);
  }
});

test('CHECK-85: 移転は家具を旧居へ残し、現地の旧居を再利用した時だけ部位を使う', () => {
  for (const reuse of [false, true]) {
    const world = garden(); equipped(world); world.nest.dampExposure = 0.8;
    const original = structuredClone(world.nest.furnishings);
    const found = { x: 14, y: 10, leaves: 0.8, twigs: 0.8,
      furnishings: { pillow: 0.1, mat: 0.1, frame: 0.2, decor: 0, loft: 0.2, order: 0.3 } };
    world.abandonedNests = reuse ? [found] : [];
    Object.assign(world.character, { x: 14, y: 10, intent: 'relocate', target: { x: 14, y: 10 } });
    assert.equal(completeRelocation(world), true);
    assert.deepEqual(world.abandonedNests[0].furnishings, original);
    assert.deepEqual(world.nest.furnishings, reuse ? found.furnishings : emptyFurnishings());
    assert.notEqual(world.nest.furnishings, found.furnishings);
    world.nest.furnishings.loft = 1;
    assert.deepEqual(world.abandonedNests[0].furnishings, original, '新旧の参照を共有しない');
    assert.equal(world.nest.leaves, reuse ? 0.8 : 0);
  }
});

test('CHECK-85: 飾りの実量は回復に加えず、手入れしても快適さの上限を守る', () => {
  const world = garden();
  world.nest.leaves = 0.7; world.nest.twigs = 0.4;
  updateNestComfort(world); const bare = world.nest.comfort;
  world.nest.leaves += 0.16; world.nest.furnishings.decor = 0.16;
  updateNestComfort(world); close(world.nest.comfort, bare);
  world.nest.furnishings.loft = 1;
  updateNestComfort(world); assert.ok(world.nest.comfort > bare);
  world.nest.leaves = world.nest.twigs = 2.4;
  equipped(world); updateNestComfort(world); assert.equal(world.nest.comfort, 1);
  world.nest.leaves = world.nest.twigs = 0;
  updateNestComfort(world); assert.equal(world.nest.comfort, 0);
});

test('CHECK-85: 旧36の世界は新部位の作業と睡眠による変化を始めない', () => {
  const world = garden(); equipped(world); world.simulationVersion = 36;
  world.character.action = 'sleep';
  const before = structuredClone(world);
  assert.equal(nextNestTask(world), null);
  assert.equal(completeNestTask(world, 'fluff'), false);
  flattenNest(world);
  assert.deepEqual(world, before);
});
