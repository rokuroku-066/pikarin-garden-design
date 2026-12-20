import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';

import { SIMULATION_VERSION } from '../../src/core/config.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

test('CHECK-105: 旧式のマス別積雪と未来版を拒否し、庭の積雪量を復元できる', () => {
  const good = createWorld({ seed: '冬も雨の保存', season: 'winter' });
  good.weather = 'rain'; stepWorld(good, 220);
  assert.ok(good.seasons.snow > 0);
  assert(good.tiles.every(tile => !Object.hasOwn(tile, 'snow')));
  assert.deepEqual(validateWorld(good), { ok: true });
  const goodRaw = JSON.stringify(good);
  for (const snow of [0, .4, 1, null, 'unknown']) {
    const bad = structuredClone(good); bad.tiles[0].snow = snow;
    const badRaw = JSON.stringify(bad);
    const storage = memoryStorage({ [SAVE_KEY]: badRaw, [BACKUP_KEY]: goodRaw });
    assert.equal(validateWorld(bad).ok, false);
    assert.equal(saveWorld(bad, storage).ok, false);
    assert.deepEqual(loadWorld(storage).world, good);
    assert.equal(storage.getItem(SAVE_KEY), badRaw);
    assert.equal(storage.getItem(BACKUP_KEY), goodRaw);
  }
  const future = structuredClone(good); future.simulationVersion = SIMULATION_VERSION + 1;
  const futureRaw = JSON.stringify(future);
  const protectedStorage = memoryStorage({ [SAVE_KEY]: futureRaw, [BACKUP_KEY]: goodRaw });
  assert.deepEqual(loadWorld(protectedStorage).world, good);
  assert.equal(saveWorld(good, protectedStorage).ok, false);
  assert.equal(protectedStorage.getItem(SAVE_KEY), futureRaw);
  assert.equal(protectedStorage.getItem(BACKUP_KEY), goodRaw);
});
