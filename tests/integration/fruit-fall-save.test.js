import test from 'node:test';
import assert from 'node:assert/strict';

import { stepWorld } from '../../src/simulation/world.js';
import { loadWorld, saveWorld, validateWorld } from '../../src/persistence/storage.js';
import { fruitFallGarden as garden, FRUIT_FALL_RNG as falling } from '../support/fruit-fall-fixtures.js';

import { memoryStorage as memory } from './memory-storage.js';

test('落下の前/直後/種の待ちから保存再開し、実環境と生活が全状態一致する（CHECK-08/74）', () => {
  const w = garden();
  for (const tile of w.tiles) tile.litter = 0;
  w.rngState = falling.initial; w.tick = 619;
  const states = [structuredClone(w)]; stepWorld(w); states.push(structuredClone(w));
  stepWorld(w, 119); states.push(structuredClone(w));
  for (const state of states) {
    const direct = structuredClone(state); stepWorld(direct, 800);
    const s = memory(); assert.deepEqual(saveWorld(state, s), { ok: true }); const loaded = loadWorld(s);
    assert.deepEqual(loaded.world, state); stepWorld(loaded.world, 800); assert.deepEqual(loaded.world, direct);
    assert.deepEqual(validateWorld(direct), { ok: true });
  }
});
