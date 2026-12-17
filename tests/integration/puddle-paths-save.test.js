import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';

import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function walking(climate = 'mild') {
  const world = createWorld({ seed: `puddle-path-save-${climate}`, climate });
  world.tick = 601; world.weather = 'cloudy';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.3, wear: 0, moisture: 0.5, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  Object.assign(world.nest, { x: 16, y: 10, dampExposure: 0.71, leaves: 0.41, twigs: 0.32 });
  world.abandonedNests = [{ x: 2, y: 2, leaves: 0.25, twigs: 0.43 }];
  world.stats.nestMoves = 1;
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    action: 'walk', intent: 'sleep', target: { x: 16, y: 10 }, path: [],
    moveCooldown: 0, actionTicks: 0, hunger: 10, energy: 20, light: 70, wetness: 0.23,
    carrying: null, carryingFrom: null, materialKind: null, inspectKind: null,
    memory: [], experiences: [], lastDecisionTick: 601, lastLeisureTick: 601, lastBuildTick: 601 });
  world.character.path = Array.from({ length: 6 }, (_, i) => ({ x: 11 + i, y: 10 }));
  for (const point of world.character.path) tileAt(world, point.x, point.y).puddle = 1;
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('新しく計画した迂回も途中保存で維持し、水が乾いても次の計画まで経路を差し替えない', () => {
  const initial = walking();
  initial.character.path = findPath(initial, initial.character, initial.character.target);
  const planned = structuredClone(initial.character.path);
  assert.equal(planned.length, 8);
  for (const tile of initial.tiles) tile.puddle = 0;
  assert.equal(findPath(initial, initial.character, initial.character.target).length, 6);
  assert.deepEqual(initial.character.path, planned);
  const control = structuredClone(initial);
  stepWorld(control, 80);
  for (const checkpoint of [0, 4, 16]) {
    const world = structuredClone(initial);
    stepWorld(world, checkpoint);
    const currentPath = structuredClone(world.character.path), continued = resume(world);
    assert.deepEqual(continued.character.path, currentPath);
    stepWorld(continued, 80 - checkpoint);
    assert.deepEqual(continued, control, `途中${checkpoint}tick`);
    assert.deepEqual(validateWorld(continued), { ok: true });
  }
});

test('破損した状態を拒否して正常な予備を保護する', () => {
  const valid = walking(), backup = JSON.stringify(valid);
  for (const mutate of [
    world => { tileAt(world, 11, 10).puddle = -0.01; },
    world => { tileAt(world, 11, 10).puddle = 1.01; },
    world => { delete tileAt(world, 11, 10).puddle; },
    world => { world.character.path[0] = { x: 13, y: 10 }; },
    world => { tileAt(world, 11, 10).terrain = 'water'; },
  ]) {
    const broken = structuredClone(valid); mutate(broken);
    const raw = JSON.stringify(broken), withoutBackup = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(withoutBackup).world, null, `${mutate}`);
    assert.equal(withoutBackup.getItem(SAVE_KEY), raw);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    assert.equal(saveWorld(broken, storage).ok, false);
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup');
    assert.deepEqual(loaded.world, valid);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
