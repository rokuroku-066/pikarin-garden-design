import { nestStructure } from '../support/garden-traits.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { updateNestComfort } from '../../src/simulation/homes.js';

import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function walking({ weather = 'rain', puddle = 0.68 } = {}) {
  const world = createWorld({ seed: '踏まれた庭の保存', climate: 'wet' });
  world.tick = 19; world.weather = weather;
  Object.assign(world.nest, { dampExposure: 0.71, leaves: 0.41, twigs: 0.32 });
  world.abandonedNests = [{ ...nestStructure(), x: 2, y: 2, leaves: 0.25, twigs: 0.43 }];
  world.stats.nestMoves = 1;
  Object.assign(world.character, { x: 11, y: 14, previousX: 11, previousY: 14,
    action: 'walk', intent: 'sleep', target: { x: 15, y: 14 },
    path: Array.from({ length: 4 }, (_, i) => ({ x: 12 + i, y: 14 })),
    moveCooldown: 0, actionTicks: 0, hunger: 10, energy: 20, light: 70, wetness: 0.23,
    carrying: null, carryingFrom: null, materialKind: null, inspectKind: null,
    lastDecisionTick: 19, lastLeisureTick: 19, lastBuildTick: 19 });
  for (const point of [world.character, ...world.character.path, { x: 2, y: 2 }, { x: 39, y: 29 }])
    Object.assign(tileAt(world, point.x, point.y), { terrain: 'land', wear: 1, moisture: 0.5, puddle });
  updateNestComfort(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('実際に雨が溜まる途中と乾く途中で保存しても、歩行と世界の続きが連続実行に一致する', () => {
  for (const weather of ['rain', 'sunny']) {
    const initial = walking({ weather, puddle: weather === 'rain' ? 0.2 : 0.68 });
    const control = structuredClone(initial);
    stepWorld(control, 180); // 次の天候抽選tick400より手前で、選んだ雨/乾燥を実計算する。
    const beforeWater = tileAt(initial, 39, 29).puddle, afterWater = tileAt(control, 39, 29).puddle;
    assert.ok(weather === 'rain' ? afterWater > beforeWater : afterWater < beforeWater);
    for (const checkpoint of [1, 67]) {
      const world = structuredClone(initial);
      stepWorld(world, checkpoint);
      const continued = resume(world);
      assert.deepEqual(continued.character.path, world.character.path);
      stepWorld(continued, 180 - checkpoint);
      assert.deepEqual(continued, control, `${weather}: ${checkpoint}tickで再開`);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});
