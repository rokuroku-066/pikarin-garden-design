import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { updateNestComfort } from '../../src/simulation/ecology.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

function walking({ weather = 'rain', puddle = 0.68 } = {}) {
  const world = createWorld({ seed: '踏まれた庭の保存', climate: 'wet' });
  world.tick = 19; world.weather = weather;
  Object.assign(world.nest, { dampExposure: 0.71, leaves: 0.41, twigs: 0.32 });
  world.abandonedNests = [{ x: 2, y: 2, leaves: 0.25, twigs: 0.43 }];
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

function asVersion11(world) {
  const previous = structuredClone(world);
  delete previous.deadwood;
  return { ...previous, simulationVersion: 11 };
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('版11の主/予備は過去の水を足さず版以外の全状態を移行し、原文と初回予備を保つ（CHECK-08/28）', () => {
  for (const puddle of [0, 0.68]) {
    // 版11と12で項目は同じ。雨中でも移行時に踏圧から過去の水を推測しない。
    const previous = asVersion11(walking({ puddle })), raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 11);
      assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
      assertLegacyFieldsEqual(asVersion11(loaded.world), previous, '植物・水・道・旧居・経路・乱数・履歴を保持');
      assert.deepEqual(validateWorld(loaded.world), { ok: true });
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(loadWorld(storage).world, loaded.world, '再読込で水や経路を変えない');
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw);
      const expectedFirstStep = previous.character.path[0];
      stepWorld(loaded.world);
      assert.equal(loaded.world.character.x, expectedFirstStep.x);
      assert.equal(loaded.world.character.y, expectedFirstStep.y);
      assert.deepEqual(loaded.world.character.path, previous.character.path.slice(1),
        '次の実環境更新で雨が溜まっても、保存済み経路を引き直さない');
      assert.ok(tileAt(loaded.world, 39, 29).puddle > puddle, '新規則は次の実更新から作用');
      assert.deepEqual(validateWorld(loaded.world), { ok: true });
    }
  }
});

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

test('壊れた版11の踏圧・水量・経路は移行で補正せず拒否し、正常予備と原文を守る', () => {
  const previous = asVersion11(walking()), backup = JSON.stringify(previous);
  for (const mutate of [
    world => { tileAt(world, 12, 14).wear = 1.01; },
    world => { tileAt(world, 12, 14).puddle = -0.01; },
    world => { delete tileAt(world, 12, 14).puddle; },
    world => { world.character.path[0] = { x: 14, y: 14 }; },
  ]) {
    const broken = structuredClone(previous); mutate(broken);
    const raw = JSON.stringify(broken), alone = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(alone).world, null);
    assert.equal(alone.getItem(SAVE_KEY), raw);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 11);
    assertLegacyFieldsEqual(asVersion11(loaded.world), previous);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), backup);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), backup, '破損原文で正常予備を置き換えない');
  }
});

test('未来版の主保存は、版11の予備から再開できても上書きしない', () => {
  const previous = asVersion11(walking()), backup = JSON.stringify(previous);
  for (const field of ['version', 'simulationVersion']) {
    const future = walking(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 11);
    assertLegacyFieldsEqual(asVersion11(loaded.world), previous);
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
