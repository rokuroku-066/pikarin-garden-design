import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { saveWorld, loadWorld, validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

test('採集や移動中に保存再開しても通し実行と全状態が一致する（CHECK-08）', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const config = { seed: `継続-${climate}`, climate, terrain: 'waterside', richness: 'sparse' };
    const uninterrupted = createWorld(config);
    let resumed = createWorld(config);
    const storage = memoryStorage();
    const chunks = [1, 7, 139, 900, TICKS_PER_DAY, 3107];
    for (const ticks of chunks) {
      stepWorld(uninterrupted, ticks);
      stepWorld(resumed, ticks);
      assert.deepEqual(validateWorld(resumed), { ok: true });
      assert.equal(saveWorld(resumed, storage).ok, true);
      const loaded = loadWorld(storage);
      assert.equal(loaded.error, null);
      resumed = loaded.world;
      assert.deepEqual(resumed, uninterrupted, `${climate} / tick ${uninterrupted.tick}`);
    }
  }
});

test('同じ初期値とtickなら刻みのまとめ方に依存せず再現する（CHECK-07）', () => {
  const config = { seed: '固定刻み', terrain: 'grove', climate: 'wet', personality: 'curious' };
  const together = createWorld(config);
  const individually = createWorld(config);
  stepWorld(together, 2000);
  for (let i = 0; i < 2000; i++) stepWorld(individually);
  assert.deepEqual(individually, together);
});
