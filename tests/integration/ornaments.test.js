import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { ornamentPlan } from '../../src/simulation/ornaments.js';
import { LEAF_BUNDLE } from '../../src/character/leaf-piles.js';
import { PLANT_LEAF_BUNDLE, plantLeafStock } from '../../src/character/plant-leaves.js';
import { applyOperations, enqueueOperation, previewOperation } from '../../src/progression/operations.js';
import { loadWorld, saveWorld, validateWorld } from '../../src/persistence/storage.js';
import { drawOrnament } from '../../src/rendering/ornaments.js';
import { memoryStorage } from '../support/memory-storage.js';

function resume(world) {
  const storage = memoryStorage();
  const saved = saveWorld(world, storage);
  assert.ok(saved.ok, saved.error);
  return loadWorld(storage).world;
}

test('風車とモビールは予告した採取元から各一束だけ使い、形質と予約を保存する', () => {
  for (const type of ['pinwheel', 'mobile']) {
    const world = createWorld();
    const op = { type, x: 12, y: 13 };
    const tile = tileAt(world, op.x, op.y);
    tile.materialTraits.branchSpread = 0.92;
    const before = structuredClone(world);
    const preview = previewOperation(world, op);
    assert.ok(preview.ok);
    assert.deepEqual(world, before);
    const { leaf, twig } = preview.materials;
    assert.deepEqual(twig, { x: op.x, y: op.y });
    assert.ok(enqueueOperation(world, op).ok);
    assert.ok(enqueueOperation(world, op).ok);
    const saved = resume(world);
    world.tick++;
    saved.tick++;
    const { plant, capacity } = plantLeafStock(world, leaf.source, leaf);
    const vitality = plant.vitality;
    applyOperations(world);
    applyOperations(saved);
    assert.deepEqual(saved, world);
    assert.equal(world.progress.lastResult.ok, false);
    assert.equal(tile.twigs, tileAt(before, op.x, op.y).twigs - LEAF_BUNDLE);
    assert.equal(plant.vitality, vitality - PLANT_LEAF_BUNDLE / capacity);
    assert.equal(world.progress.balance, before.progress.balance);
    assert.deepEqual(world.ornaments, [{ kind: type, x: op.x, y: op.y, leafWidth: plant.heritage.leafWidth,
      branchSpread: 0.92, lastVisit: null, extraLeaf: null }]);
    assert.deepEqual(resume(world), world);
    world.ornaments[0].leafWidth = 2;
    assert.equal(validateWorld(world).ok, false);
  }
});

test('設置までに小枝が無くなったときも、葉が採れなくなったときも他の材料を消費しない', () => {
  for (const missing of ['twig', 'leaf']) {
    const world = createWorld();
    const op = { type: 'mobile', x: 12, y: 13 };
    const { materials } = enqueueOperation(world, op);
    const { twig, leaf } = materials;
    if (missing === 'twig') tileAt(world, twig.x, twig.y).twigs = 0;
    else plantLeafStock(world, leaf.source, leaf).plant.vitality = 0.4;
    assert.equal(previewOperation(world, op).ok, true);
    assert.equal(previewOperation(world, { ...op, materials }).ok, false);
    const before = structuredClone(world);
    world.tick++;
    applyOperations(world);
    assert.equal(world.progress.lastResult.ok, false);
    for (const key of ['ornaments', 'trees', 'bushes', 'tiles', 'diary', 'rngState']) {
      assert.deepEqual(world[key], before[key]);
    }
  }
});

test('余暇に立ち寄り、近くの葉を飾り足す。空腹での中断と採葉できない時は葉を消費しない', () => {
  const world = createWorld();
  world.tick = 600;
  world.bushes = [];
  world.flowers = [];
  Object.assign(world.character, { lastBuildTick: world.tick, lastNestWorkTick: world.tick });
  assert.ok(enqueueOperation(world, { type: 'pinwheel', x: 14, y: 13 }).ok);
  stepWorld(world);
  assert.equal(world.social.task?.kind, 'ornament');
  const hungry = structuredClone(world);
  hungry.character.hunger = 70;
  stepWorld(hungry);
  assert.equal(hungry.ornaments[0].lastVisit, null);
  assert.equal(hungry.trees[0].vitality, world.trees[0].vitality);
  const saved = resume(world);
  const bare = structuredClone(world);
  bare.trees[0].vitality = 0.4;
  for (const garden of [world, saved, bare]) {
    for (let i = 0; i < 60 && !garden.ornaments[0].lastVisit; i++) stepWorld(garden);
    assert.ok(garden.ornaments[0].lastVisit);
    assert.equal(ornamentPlan(garden), null);
    assert.deepEqual(validateWorld(garden), { ok: true });
  }
  assert.deepEqual(world, saved);
  assert.equal(world.ornaments[0].extraLeaf, world.trees[0].heritage.leafWidth);
  assert.equal(world.diary.filter(entry => entry.type === 'ornament-leaf').length, 1);
  assert.equal(bare.ornaments[0].extraLeaf, null);
  assert.equal(bare.diary.filter(entry => entry.type === 'ornament-visit').length, 1);
  assert.deepEqual(resume(world), world);
});

test('庭の飾りは同じ時刻・形質で再描画でき、風と追加の葉が見た目に反映される', () => {
  for (const kind of ['pinwheel', 'mobile']) {
    const item = Object.freeze({ kind, x: 0, y: 0, leafWidth: 0.5, branchSpread: 0.35, extraLeaf: null });
    for (const tile of [8, 12]) {
      function frame(ornament, time) {
        const marks = [];
        const ctx = { fillRect(...args) { marks.push([this.fillStyle, ...args]); } };
        drawOrnament(ctx, ornament, tile, time);
        return marks;
      }
      const first = frame(item, 0);
      assert.notDeepEqual(frame(item, 810), first);
      assert.notDeepEqual(frame({ ...item, extraLeaf: 0.2 }, 0), first);
      assert.notDeepEqual(frame({ ...item, leafWidth: 1 }, 0), first);
      assert.deepEqual(frame(item, 0), first);
    }
  }
});
