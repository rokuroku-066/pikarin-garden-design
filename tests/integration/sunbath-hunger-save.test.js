import test from 'node:test';
import assert from 'node:assert/strict';
import { stepWorld } from '../../src/simulation/world.js';
import { loadWorld, saveWorld, validateWorld } from '../../src/persistence/storage.js';

import { hungrySunbath } from '../support/sunbath-hunger-fixtures.js';
import { memoryStorage } from '../support/memory-storage.js';

test('再選択前・採食歩行・採取・運搬・食事中の保存再開が全状態と乱数まで一致する', () => {
  const world = hungrySunbath(), states = new Map([['before', structuredClone(world)]]);
  for (let i = 0; i < 400; i++) {
    stepWorld(world);
    const c = world.character, key = `${c.intent}/${c.action}`;
    if (['forage/walk', 'forage/forage', 'carry/carry', 'carry/eat'].includes(key) && !states.has(key)) {
      states.set(key, structuredClone(world));
    }
  }
  assert.ok(world.stats.meals > 0);
  assert.equal(states.size, 5, '実際の採取・運搬・食事の工程を通る');
  for (const [key, state] of states) {
    assert.deepEqual(validateWorld(state), { ok: true }, key);
    const store = memoryStorage(); assert.ok(saveWorld(state, store).ok);
    const resumed = loadWorld(store).world;
    assert.deepEqual(resumed, state);
    stepWorld(state, 240); stepWorld(resumed, 240);
    assert.deepEqual(resumed, state, key);
  }
});
