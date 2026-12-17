import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';

import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { furnishingWorld } from '../support/nest-furnishing-fixtures.js';
import { memoryStorage } from '../support/memory-storage.js';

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
  assert.deepEqual(loaded.world, world);
  const expected = structuredClone(world);
  stepWorld(expected, count); stepWorld(loaded.world, count);
  assert.deepEqual(loaded.world, expected);
  assert.deepEqual(validateWorld(expected), { ok: true });
  assert(expected.tiles.every(tile => tile.litter === 0));
  return expected;
}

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

test('地上葉と採葉の破損を拒否する', () => {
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
});
