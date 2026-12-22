import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateFlowers } from '../../src/simulation/ecology.js';

import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

test('蓄えの消耗・枯死・再定着を保存再開しても株と乱数と記録が一致する', () => {
  const world = createWorld({ seed: '衰弱途中の保存' });
  const flower = world.flowers[0];
  Object.assign(flower, { reserve: 0.001, phase: 'dormant', progress: 0 });
  Object.assign(world.tiles[flower.y * world.width + flower.x], { wear: 1, moisture: 0 });
  const storage = memoryStorage();
  assert.equal(saveWorld(world, storage).ok, true);
  const resumed = loadWorld(storage).world;
  for (let i = 0; i < 6; i++) {
    updateFlowers(world, 1);
    updateFlowers(resumed, 1);
  }
  assert.equal(world.flowers.some(item => item.id === flower.id), false);
  assert.equal(world.stats.flowersWithered, 1);
  assert.deepEqual(resumed, world);
  stepWorld(world, 24000);
  stepWorld(resumed, 24000);
  assert.deepEqual(resumed, world);
  assert.deepEqual(validateWorld(world), { ok: true });
});
