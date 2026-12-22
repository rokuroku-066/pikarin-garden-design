import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

test('季節の途中で保存した庭と通しで進めた庭は乱数・状態・記録が一致する', () => {
  for (const [season, climate] of [['winter', 'wet'], ['autumn', 'dry'], ['spring', 'mild']]) {
    const world = createWorld({ season, climate });
    world.weather = 'rain';
    stepWorld(world, 380);
    world.weather = 'rain';
    stepWorld(world, 19);
    if (season === 'winter') assert.ok(world.seasons.snow > .3);
    if (season === 'autumn') assert.ok(world.tiles.some(t => t.leafCover > .1));
    stepWorld(world);
    world.weather = 'rain';
    stepWorld(world, 360);
    if (season !== 'winter') assert.ok(world.tiles.some(t => !t.shore && t.shallow > 0));
    const storage = memoryStorage();
    assert.deepEqual(saveWorld(world, storage), { ok: true });
    const resumed = loadWorld(storage).world;
    assert.deepEqual(resumed, world);
    stepWorld(world, 610);
    stepWorld(resumed, 610);
    assert.deepEqual(validateWorld(resumed), { ok: true });
    assert.deepEqual(resumed, world);
  }
});

test('季節の履歴、時刻、開花順、積雪・落葉の量や浸水が不正なら再開しない', () => {
  const base = createWorld();
  for (const breakState of [
    w => { delete w.seasons; }, w => { w.seasons.snow = 2; }, w => { w.seasons.runoff = -1; },
    w => { w.seasons.rainbow = w.tick + 1; }, w => { w.seasons.wave = { ids: [0, 1, 0], start: 0 }; },
    w => { w.seasons.wave = { ids: [0, 1, w.nextFlowerId], start: 0 }; },
    w => { w.trees[0].giant = -1; }, w => { w.tiles[0].shallow = .5; },
    w => { w.tiles[0].leafCover = 2; }, w => { w.tiles[0].leafStep = w.tick + 1; },
    w => { w.tiles[0].snowStep = -1; },
  ]) {
    const w = structuredClone(base);
    breakState(w);
    assert.equal(validateWorld(w).ok, false, String(breakState));
  }
});
