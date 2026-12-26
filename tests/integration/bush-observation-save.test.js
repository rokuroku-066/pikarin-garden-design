import { neutralHeritage } from '../../src/simulation/heritage.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { findPath } from '../../src/simulation/spatial.js';

import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function observing(arrived = false) {
  const world = createWorld({ seed: 'bush-observation-resume' });
  world.tick = 600; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.seeds = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: 0.7,
    moisture: 0.52, fertility: 0.8, wear: 0, shade: 0, puddle: 0, footprints: 0, twigs: 0 });
  Object.assign(world.nest, { x: 30, y: 20, leaves: 1, twigs: 1, comfort: 1, dampExposure: 0 });
  world.bushes = [{ heritage: neutralHeritage(), id: 0, x: 15, y: 10, shape: 5417, kind: 1, growth: 0.8,
    vitality: 0.8, reserve: 0.8, phase: 'bloom', progress: 0.2 }];
  world.nextBushId = 1;
  Object.assign(world.character, { x: 12, y: arrived ? 10 : 12, previousX: 12, previousY: arrived ? 10 : 12,
    facing: 'back', action: arrived ? 'inspect' : 'walk', intent: 'inspect', inspectKind: 'bush',
    target: { x: 12, y: 10 }, path: [], actionTicks: arrived ? 19 : 0, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, hunger: 10, energy: 90, light: 90, wetness: 0,
    memory: [], experiences: [], lastDecisionTick: 600, lastLeisureTick: 600, lastBuildTick: 600 });
  world.character.path = findPath(world, world.character, world.character.target);
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('観察対象・目標・経路が壊れた現行版を保存せず、正常予備を復元する', () => {
  const valid = observing(), backup = JSON.stringify(valid);
  for (const mutate of [
    w => { w.character.inspectKind = 'butterfly'; },
    w => { w.character.inspectKind = null; },
    w => { w.character.target = null; },
    w => { w.character.target = { x: 11, y: 10 }; },
    w => { w.character.path[0] = { x: 20, y: 20 }; },
  ]) {
    const broken = structuredClone(valid); mutate(broken);
    const raw = JSON.stringify(broken), storage = memoryStorage({ primary: raw, backup });
    assert.equal(validateWorld(broken).ok, false, String(mutate));
    assert.equal(saveWorld(broken, storage).ok, false);
    assert.equal(storage.primary, raw);
    assert.equal(storage.backup, backup);
    const recovered = loadWorld(storage);
    assert.equal(recovered.source, 'backup');
    assert.deepEqual(recovered.world, valid);
  }
});

test('茂みへの実歩行・到着・観察途中を再開し、完了を一度だけ数える', () => {
  const initial = observing(), continuous = structuredClone(initial);
  stepWorld(continuous, 40);
  assert.equal(continuous.stats.inspections, 1);
  assert.ok(continuous.stats.steps >= 2);
  for (const checkpoint of [0, 1, 2, 4, 11, 23, 24]) {
    const interrupted = structuredClone(initial);
    stepWorld(interrupted, checkpoint);
    const continued = resume(interrupted);
    stepWorld(continued, 40 - checkpoint);
    assert.deepEqual(continued, continuous, `tick ${checkpoint}で再開`);
  }
  const atCompletion = observing(true), continued = resume(atCompletion);
  stepWorld(continued, 1);
  assert.equal(continued.stats.inspections, atCompletion.stats.inspections + 1);
  const again = resume(continued);
  stepWorld(continued, 10); stepWorld(again, 10);
  assert.deepEqual(again, continued);
  assert.equal(again.stats.inspections, 1, '完了直後の保存で再加算しない');
});

test('保存後に対象が消失・衰弱・種へ移った観察を同じように中断する', () => {
  for (const mutate of [
    w => { w.bushes = []; },
    w => { w.bushes[0].vitality = 0.1; },
    w => { w.bushes[0].phase = 'seed'; },
    w => { w.character.hunger = 60; },
  ]) {
    const original = observing(true); mutate(original);
    const continued = resume(original);
    stepWorld(original, 1); stepWorld(continued, 1);
    assert.deepEqual(continued, original);
    assert.equal(continued.stats.inspections, 0);
    assert.notEqual(continued.character.inspectKind, 'bush');
  }
});
