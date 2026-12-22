import test from 'node:test';
import assert from 'node:assert/strict';

import { stepWorld } from '../../src/simulation/world.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { materialTripGarden, advanceMaterialCharacter as advance } from '../support/material-trip-fixtures.js';

import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function checkpoints(kind) {
  const world = materialTripGarden({ kind, hunger: 5 }), result = [];
  for (let i = 0; i < 90; i++) {
    advance(world); const c = world.character;
    const label = c.intent === 'gather' ? (c.path.length ? '往路' : '採取')
      : c.intent === 'build' ? (c.path.length ? '運搬' : '組込み') : null;
    if (label && !result.some(item => item.label === label)) result.push({ label, world: structuredClone(world) });
  }
  assert.deepEqual(result.map(item => item.label), ['往路', '採取', '運搬', '組込み']);
  return result;
}

test('地上の小枝を集める各工程で保存再開が実環境更新をまたいで一致する（CHECK-08/70）', () => {
  for (const { world: initial } of checkpoints('twig')) {
    const direct = structuredClone(initial); stepWorld(direct, 140);
    stepWorld(initial, 45); const storage = memoryStorage();
    assert.deepEqual(saveWorld(initial, storage), { ok: true });
    const resumed = loadWorld(storage);
    stepWorld(resumed.world, 95); assert.deepEqual(resumed.world, direct);
    assert.deepEqual(validateWorld(direct), { ok: true });
  }
});
