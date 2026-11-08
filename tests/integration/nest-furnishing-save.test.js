import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { FURNISHING_TASKS } from '../../src/simulation/nest-furnishing.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';
import { withRetiredGroundLeaves } from '../support/generation-fixtures.js';
import { withoutEmergence, withNeutralEmergence } from '../support/emergence-fixtures.js';

const empty = () => ({ pillow: 0, mat: 0, frame: 0, decor: 0, roof: 0, loft: 0, order: 0 });

// 計算36の全フィールドを残す独立した投影。家系・材料・組み方も比較対象とする。
function withoutFurnishings(world) {
  const result = withoutEmergence(world);
  for (const nest of [result.nest, ...result.abandonedNests]) delete nest.furnishings;
  delete result.character.nestTask; delete result.character.lastNestWorkTick;
  delete result.stats.nestFurnishings; delete result.stats.nestTendings;
  return result;
}

function roundTrip(world) {
  const store = memoryStorage();
  assert.deepEqual(saveWorld(world, store), { ok: true });
  const result = loadWorld(store);
  assert.equal(result.migratedFrom, undefined);
  assert.deepEqual(result.world, world);
  return result.world;
}

function furnished() {
  const world = createWorld({ seed: '寝床の仕立て保存', richness: 'lush' });
  world.tick = 601; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: .8,
    moisture: .5, fertility: .4, shade: 0, wear: 0, visits: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  Object.assign(world.nest, { x: 14, y: 10, leaves: 2, twigs: 2, repairs: 3, dampExposure: 0,
    furnishings: { pillow: .16, mat: .12, frame: .24, decor: .08, roof: 0, loft: .2, order: .2 } });
  Object.assign(world.character, { x: 14, y: 9, previousX: 14, previousY: 9,
    action: 'nestWork', intent: 'nestWork', target: { x: 14, y: 9 }, path: [], actionTicks: 0, moveCooldown: 0,
    nestTask: 'pillow', lastNestWorkTick: 0, hunger: 10, energy: 90, light: 90, wetness: 0,
    carrying: null, carryingFrom: null, fruitHeritage: null, carriedTraits: null,
    materialKind: null, gatherSource: null, cutTarget: null, lightTarget: null,
    inspectKind: null, inspectFlowerId: null, lastDecisionTick: 601, lastBuildTick: 601, lastLeisureTick: 601,
    memory: [], experiences: [] });
  updateNestComfort(world);
  return world;
}

test('旧36の主/予備から家系・材料・組み方・進行中の全状態を保ち、仕立てだけを中立移行する（CHECK-87）', () => {
  for (const carrying of [null, 'fruit', 'leaf', 'twig']) {
    const previous = withoutFurnishings(createWorld({ seed: `旧36寝床${carrying}` }));
    previous.simulationVersion = 36;
    stepWorld(previous, 90);
    Object.assign(previous.character, { action: 'explore', intent: 'explore', target: null, path: [],
      carrying, carryingFrom: carrying ? { x: previous.nest.x, y: previous.nest.y } : null,
      materialKind: null, gatherSource: null, cutTarget: null, lightTarget: null, inspectKind: null, inspectFlowerId: null,
      fruitHeritage: carrying === 'fruit' ? structuredClone(previous.trees[0].heritage) : null,
      carriedTraits: ['leaf', 'twig'].includes(carrying) ? { leafWidth: .9, branchSpread: .1 } : null });
    // 保存済みの実経路・作業時計を移行時に再計画しない。中心作業も従来の合法な足場。
    const { x, y } = previous.nest;
    Object.assign(previous.character, { x: x - 2, y, previousX: x - 2, previousY: y,
      action: 'walk', intent: ['leaf', 'twig'].includes(carrying) ? 'build' : carrying === 'fruit' ? 'carry' : 'explore',
      target: { x, y }, path: [{ x: x - 1, y }, { x, y }], actionTicks: 7, moveCooldown: 2,
      materialKind: ['leaf', 'twig'].includes(carrying) ? carrying : null });
    Object.assign(previous.nest.architecture, { generation: 4, rim: [.2, .3, .4, .5], weave: .8, aspect: .2 });
    previous.abandonedNests = [{ x: 2, y: 2, leaves: .3, twigs: .6,
      architecture: structuredClone(previous.nest.architecture), materialTraits: { leafWidth: .8, branchSpread: .2 } }];
    // 旧版の同名追加項目は新機能の実績ではない。無関係な未知項目はそのまま残す。
    previous.nest.furnishings = { unknown: '旧追加値' };
    previous.abandonedNests[0].furnishings = ['旧追加値'];
    previous.character.nestTask = '旧作業'; previous.character.lastNestWorkTick = 9000;
    previous.stats.nestFurnishings = -2; previous.stats.nestTendings = 800;
    previous.extra = { retained: [36, carrying] };
    const raw = JSON.stringify(previous, null, 1), expected = withNeutralEmergence(withRetiredGroundLeaves(withoutFurnishings(previous)));
    expected.simulationVersion = SIMULATION_VERSION;
    expected.nest.furnishings = empty();
    expected.character.nestTask = null; expected.character.lastNestWorkTick = 0;
    expected.stats.nestFurnishings = 0; expected.stats.nestTendings = 0;
    for (const source of ['primary', 'backup']) {
      const store = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw } : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(store);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 36);
      assert.deepEqual(loaded.world, expected);
      assert.deepEqual(withoutFurnishings(loaded.world), { ...withRetiredGroundLeaves(withoutFurnishings(previous)), simulationVersion: SIMULATION_VERSION });
      assert.equal(store.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(saveWorld(loaded.world, store), { ok: true });
      assert.equal(store.getItem(BACKUP_KEY), raw);
      assert.deepEqual(loadWorld(store).world, expected);
    }
  }
});

test('仕立ての欠落・過量・総量を超える内訳と矛盾する作業を拒否し、保存を変更しない（CHECK-87）', () => {
  const invalid = [
    w => { delete w.nest.furnishings; },
    w => { w.nest.furnishings = null; },
    w => { delete w.nest.furnishings.order; },
    w => { w.nest.furnishings.pillow = .32001; },
    w => { w.nest.furnishings.mat = .24001; },
    w => { w.nest.furnishings.frame = .48001; },
    w => { w.nest.furnishings.decor = .16001; },
    w => { w.nest.furnishings.loft = 1.01; },
    w => { w.nest.furnishings.order = -.01; },
    w => { w.nest.furnishings.decor = NaN; },
    w => { w.nest.leaves = .16; },
    w => { w.nest.twigs = .24; },
    w => { w.abandonedNests = [{ x: 1, y: 1, leaves: .1, twigs: .1, furnishings: { ...empty(), pillow: .11 } }]; },
    w => { w.abandonedNests = [{ x: 1, y: 1, leaves: .1, twigs: .1, furnishings: { pillow: 0 } }]; },
    w => { delete w.character.nestTask; },
    w => { w.character.nestTask = 'levelUp'; },
    w => { w.character.nestTask = null; },
    w => { w.character.intent = 'explore'; },
    w => { w.character.action = 'rest'; },
    w => { w.character.carrying = 'leaf'; },
    w => { w.character.materialKind = 'leaf'; },
    w => { w.character.inspectKind = 'nest'; },
    w => { w.character.target = { x: 13, y: 9 }; },
    w => { w.character.lastNestWorkTick = w.tick + 1; },
    w => { delete w.character.lastNestWorkTick; },
    w => { w.stats.nestFurnishings = -1; },
    w => { delete w.stats.nestTendings; },
  ];
  for (const mutate of invalid) {
    const world = furnished(); mutate(world);
    const store = memoryStorage({ [SAVE_KEY]: 'preserve', [BACKUP_KEY]: 'backup' });
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, store).ok, false, String(mutate));
    assert.equal(store.getItem(SAVE_KEY), 'preserve'); assert.equal(store.getItem(BACKUP_KEY), 'backup');
  }
  const sparse = furnished();
  sparse.abandonedNests = [{ x: 1, y: 1, leaves: .1, twigs: .1 }];
  const before = JSON.stringify(sparse); roundTrip(sparse);
  assert.equal(JSON.stringify(sparse), before, '旧居の未整備状態は読込時に書き換えない');
});

test('作業へ歩く途中・各作業の途中・完了境界から全状態を一致して再開する（CHECK-87）', () => {
  for (const task of FURNISHING_TASKS) for (const actionTicks of [0, 11, 23]) {
    const world = furnished(); world.character.nestTask = task; world.character.actionTicks = actionTicks;
    world.character.lastNestWorkTick = world.tick - actionTicks;
    if (task === 'decor') Object.assign(world.nest.furnishings, { pillow: .24, mat: .2, frame: .32, order: .6 });
    if (task === 'roof') world.nest.furnishings.frame = .32;
    if (task === 'reclaim') world.nest.furnishings.order = .1;
    const initial = structuredClone(world.nest.furnishings);
    const restarted = roundTrip(world);
    stepWorld(world, 24 - actionTicks); stepWorld(restarted, 24 - actionTicks);
    assert.deepEqual(restarted, world, `${task}/${actionTicks}`);
    const counted = ['pillow', 'mat', 'frame', 'decor', 'roof'].includes(task) ? 'nestFurnishings' : 'nestTendings';
    assert.equal(world.stats[counted], 1, `${task}/${actionTicks}は実完了を1回だけ記録`);
    if (task === 'reclaim') assert.ok(world.nest.furnishings.decor < initial.decor);
    else {
      const field = task === 'fluff' ? 'loft' : task === 'align' ? 'order' : task;
      assert.ok(world.nest.furnishings[field] > initial[field], `${task}の実状態が変わる`);
    }
    roundTrip(world);
    stepWorld(world, 40); stepWorld(restarted, 40);
    assert.deepEqual(restarted, world, `${task}/${actionTicks}の完了後`);
  }
  const walking = furnished();
  Object.assign(walking.character, { x: 12, y: 9, previousX: 12, previousY: 9, action: 'walk',
    path: [{ x: 13, y: 9 }, { x: 14, y: 9 }] });
  const restarted = roundTrip(walking);
  stepWorld(walking, 60); stepWorld(restarted, 60);
  assert.deepEqual(restarted, walking); roundTrip(walking);
});

test('破損した旧36の組み方を新仕立てで隠さず拒否し、未来版と原文を保護する（CHECK-87）', () => {
  const malformed = withoutFurnishings(createWorld()); malformed.simulationVersion = 36;
  malformed.nest.architecture.rim = [0, 0, 2, 0];
  const raw = JSON.stringify(malformed), store = memoryStorage({ [SAVE_KEY]: raw });
  assert.equal(loadWorld(store).world, null); assert.equal(store.getItem(SAVE_KEY), raw);
  const future = furnished(); future.simulationVersion = SIMULATION_VERSION + 1;
  const futureRaw = JSON.stringify(future), futureStore = memoryStorage({ [SAVE_KEY]: futureRaw });
  assert.equal(loadWorld(futureStore).world, null);
  assert.equal(saveWorld(furnished(), futureStore).ok, false);
  assert.equal(futureStore.getItem(SAVE_KEY), futureRaw);
});
