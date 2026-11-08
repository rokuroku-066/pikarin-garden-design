import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { furnishingWorld } from '../support/nest-furnishing-fixtures.js';
import { memoryStorage } from './memory-storage.js';
import { withNeutralEmergence } from '../support/emergence-fixtures.js';

function oldWorld() {
  const world = furnishingWorld();
  world.simulationVersion = 38;
  delete world.character.gatherTarget;
  world.tiles[0].litter = .8;
  world.tiles[0].fertility = .4;
  world.tiles[1].litter = 1;
  world.tiles[1].fertility = .99;
  Object.assign(world.nest.furnishings, { frame: .4, roof: .32 });
  world.stats.leafHeaps = 17;
  world.extra = { keep: '以前の世界の情報' };
  return world;
}

function expectedMigration(old) {
  const expected = structuredClone(old);
  expected.simulationVersion = SIMULATION_VERSION;
  expected.character.gatherTarget = null;
  for (const tile of expected.tiles) {
    if (tile.terrain === 'land') tile.fertility = Math.min(1, tile.fertility + tile.litter * .06);
    tile.litter = 0;
  }
  return withNeutralEmergence(expected);
}

function plantWork({ ticks = 0, walking = false } = {}) {
  const world = furnishingWorld();
  const tree = structuredClone(createWorld().trees[0]);
  Object.assign(tree, { x: 12, y: 10, growth: 1, vitality: 1, exhaustion: .1, fruit: 2 });
  initializeTreeStructure(tree, { overwrite: true });
  world.trees = [tree]; world.nextTreeId = Math.max(world.nextTreeId, tree.id + 1);
  world.tick = 601;
  Object.assign(world.character, { x: walking ? 10 : 11, y: 10, previousX: walking ? 10 : 11,
    previousY: 10, action: walking ? 'walk' : 'gather', intent: 'gather', facing: 'right',
    target: { x: 11, y: 10 }, path: walking ? [{ x: 11, y: 10 }] : [], actionTicks: ticks,
    materialKind: 'leaf', gatherSource: 'tree', gatherTarget: { id: tree.id, x: 12, y: 10 },
    inspectKind: null, inspectFlowerId: null, lastBuildTick: 600 });
  return world;
}

function resume(world, count = 800) {
  const store = memoryStorage();
  assert.deepEqual(saveWorld(world, store), { ok: true });
  const loaded = loadWorld(store);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  const expected = structuredClone(world);
  stepWorld(expected, count); stepWorld(loaded.world, count);
  assert.deepEqual(loaded.world, expected);
  assert.deepEqual(validateWorld(expected), { ok: true });
  assert(expected.tiles.every(tile => tile.litter === 0));
  return expected;
}

test('CHECK-93: 旧38の地上葉だけを有限還元し、屋根/枝/乱数と原文を主/予備で保持する', () => {
  const old = oldWorld(), expected = expectedMigration(old), raw = JSON.stringify(old, null, 1);
  for (const source of ['primary', 'backup']) {
    const store = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
      : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(store);
    assert.equal(loaded.migratedFrom, 38); assert.equal(loaded.source, source);
    assert.deepEqual(loaded.world, expected);
    assert.equal(loaded.world.tiles[1].fertility, 1, '還元は土の上限内');
    assert.equal(store.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, store), { ok: true });
    assert.equal(store.getItem(BACKUP_KEY), raw);
    assert.deepEqual(loadWorld(store).world, expected, '再読み込みで二重還元しない');
  }
});

test('CHECK-93: 旧葉寄せと地上葉採取を解除し、運搬済みの葉は寝床へ使える', () => {
  for (const intent of ['rake', 'heap', 'gather']) {
    for (const walking of [false, true]) {
      const old = oldWorld(), c = old.character;
      Object.assign(c, { action: walking ? 'walk' : intent, intent, actionTicks: 5,
        target: { x: walking ? c.x + 1 : c.x, y: c.y },
        path: walking ? [{ x: c.x + 1, y: c.y }] : [], materialKind: 'leaf',
        carrying: intent === 'heap' ? 'leaf' : null,
        carryingFrom: intent === 'heap' ? { x: 11, y: 10 } : null,
        carriedTraits: intent === 'heap' ? { leafWidth: .8, branchSpread: .3 } : null,
        inspectKind: null, inspectFlowerId: null });
      const store = memoryStorage({ [SAVE_KEY]: JSON.stringify(old) });
      const result = loadWorld(store);
      assert(result.world, result.error);
      assert.equal(result.world.character.intent, 'explore');
      assert.deepEqual(result.world.character.path, []);
      assert.equal(result.world.character.carrying, old.character.carrying);
      assert.deepEqual(result.world.character.carriedTraits, old.character.carriedTraits);
      const next = resume(result.world, 100);
      assert.equal(next.stats.leafHeaps, old.stats.leafHeaps);
      if (intent === 'heap') assert(next.stats.nestBuilds > old.stats.nestBuilds, '持ち葉を寝床に組み込む');
    }
  }
});

test('CHECK-93: 採葉の歩行/作業/完了境界/運搬から再開し、実量と全状態が一致する', () => {
  resume(plantWork({ walking: true }));
  for (const ticks of [0, 5, 11]) {
    const world = plantWork({ ticks });
    const done = resume(world, 12 - ticks);
    assert.equal(done.stats.materialsGathered, world.stats.materialsGathered + 1);
    assert(done.trees[0].vitality < world.trees[0].vitality);
    assert.equal(done.character.carrying, 'leaf');
    assert.deepEqual(done.character.carriedTraits, {
      leafWidth: world.trees[0].heritage.leafWidth, branchSpread: world.trees[0].heritage.branchSpread,
    });
    resume(done);
  }
});

test('CHECK-93: 保存済みの採葉対象が消失しても、別個体から葉を取得しない', () => {
  const world = plantWork({ ticks: 11 });
  world.trees[0].id = world.nextTreeId++;
  const done = resume(world, 1);
  assert.equal(done.stats.materialsGathered, world.stats.materialsGathered);
  assert.equal(done.character.carrying, null);
  assert.equal(done.trees[0].vitality, world.trees[0].vitality);
});

test('CHECK-93: 地上葉/廃止行動/採葉の破損を拒否し、未来版と旧38の破損原文を保護する', () => {
  const invalid = [
    w => { w.tiles[0].litter = .1; },
    w => { delete w.character.gatherTarget; },
    w => { w.character.gatherTarget.id = w.nextTreeId; },
    w => { w.character.gatherTarget.x = 20; },
    w => { w.character.gatherSource = null; },
    w => { w.character.materialKind = 'twig'; },
    w => { w.character.intent = 'rake'; },
    w => { w.character.carrying = 'leaf'; },
  ];
  for (const mutate of invalid) {
    const world = plantWork(); mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
    const store = memoryStorage({ [SAVE_KEY]: 'keep', [BACKUP_KEY]: 'backup' });
    assert.equal(saveWorld(world, store).ok, false);
    assert.equal(store.getItem(SAVE_KEY), 'keep');
  }
  const broken = oldWorld(); broken.tiles[0].litter = -1;
  const raw = JSON.stringify(broken), store = memoryStorage({ [SAVE_KEY]: raw });
  assert.equal(loadWorld(store).world, null); assert.equal(store.getItem(SAVE_KEY), raw);
  const future = plantWork(); future.simulationVersion++;
  store.setItem(SAVE_KEY, JSON.stringify(future));
  assert.equal(loadWorld(store).world, null);
  assert.equal(saveWorld(plantWork(), store).ok, false);
});
