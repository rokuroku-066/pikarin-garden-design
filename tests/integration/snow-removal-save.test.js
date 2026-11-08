import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateFireflies } from '../../src/simulation/fireflies.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';
import { withoutSnow, withLegacySnow } from '../support/snow-fixtures.js';

function snowyLegacy(version = 42) {
  const world = createWorld({ seed: '雪だけを除く保存', season: 'summer', terrain: 'waterside' });
  stepWorld(world, 1700);
  world.weather = 'cloudy';
  world.fireflyTraffic.nextArrivalTick = world.tick;
  updateFireflies(world);
  assert(world.fireflies.length > 0);
  const c = world.character;
  world.butterflyTraffic = { nextArrivalTick: world.tick + 500, nextId: 1 };
  world.butterflies = [{ id: 0, x: c.x, y: c.y, targetFlowerId: null,
    lastFlowerId: null, visitTicks: 0, phase: 'wander', remainingTicks: 500,
    roamTicks: 80, destination: { x: world.nest.x, y: world.nest.y } }];
  world.hydrology.level = .72;
  withLegacySnow(world);
  for (const tile of world.tiles) if (tile.terrain === 'land') {
    tile.snow = tile.shade > .2 ? .85 : .4;
    tile.moisture = .63; tile.puddle = .23; tile.footprints = .31;
    if (tile.shore) tile.shallow = .45;
  }
  world.diary.push({ tick: world.tick, type: 'weather', text: '雪が降りはじめた。' });
  world.simulationVersion = version;
  if (version === 40) {
    delete world.butterflyTraffic;
    for (const butterfly of world.butterflies) {
      for (const key of ['phase', 'remainingTicks', 'roamTicks', 'destination']) delete butterfly[key];
    }
  }
  return world;
}

test('CHECK-105: 旧42の積雪だけを除き、水/足跡/生活/蝶/蛍/日記/乱数と原文を保つ', () => {
  const old = snowyLegacy();
  const expected = withoutSnow(old); expected.simulationVersion = SIMULATION_VERSION;
  for (const key of [SAVE_KEY, BACKUP_KEY]) {
    const raw = JSON.stringify(old), storage = memoryStorage({ [key]: raw });
    const loaded = loadWorld(storage);
    assert(loaded.world, loaded.error);
    assert.equal(loaded.migratedFrom, 42);
    assert.deepEqual(loaded.world, expected, '雪を水へ変えず、他の全状態を維持する');
    assert(loaded.world.tiles.every(tile => !Object.hasOwn(tile, 'snow')));
    assert.deepEqual(validateWorld(loaded.world), { ok: true });
    assert.equal(storage.getItem(key), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), raw, '旧原文を最初の予備へ保持する');
    const restored = loadWorld(storage).world;
    stepWorld(restored, 1400); stepWorld(loaded.world, 1400);
    assert.deepEqual(restored, loaded.world);
    assert.deepEqual(validateWorld(restored), { ok: true });
    assert(restored.tiles.every(tile => !Object.hasOwn(tile, 'snow')));
  }
});

test('CHECK-105: 旧1〜42は旧版で検証し、正式/未知の雪だけを残さず移行する', () => {
  for (let version = 1; version <= 42; version++) {
    const old = version >= 40 ? snowyLegacy(version)
      : createWorld({ seed: `雪廃止への旧${version}` }, { legacySize: version <= 6 });
    old.simulationVersion = version;
    if (version < 40) old.tiles[0].snow = { unknown: '正式導入前の値' };
    const raw = JSON.stringify(old), storage = memoryStorage({ [SAVE_KEY]: raw });
    const loaded = loadWorld(storage);
    assert(loaded.world, `旧${version}: ${loaded.error}`);
    assert.equal(loaded.migratedFrom, version);
    assert.equal(loaded.world.rngState, old.rngState);
    assert.equal(loaded.world.tick, old.tick);
    assert(loaded.world.tiles.every(tile => !Object.hasOwn(tile, 'snow')));
    assert.deepEqual(validateWorld(loaded.world), { ok: true });
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
});

test('CHECK-105: 旧40〜42の不正な雪を廃止移行で隠さず、主/予備原文を保護する', () => {
  const good = createWorld(), backup = JSON.stringify(good);
  const mutations = [
    w => { delete w.tiles[0].snow; }, w => { w.tiles[0].snow = -0.01; },
    w => { w.tiles[0].snow = 1.01; }, w => { w.tiles[0].snow = null; },
    w => { w.tiles[0].snow = '0'; },
    w => { w.tiles.find(tile => tile.terrain === 'water').snow = .1; },
  ];
  for (const version of [40, 41, 42]) for (const mutate of mutations) {
    const old = snowyLegacy(version); mutate(old);
    const raw = JSON.stringify(old);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup', `旧${version}: ${mutate}`);
    assert.deepEqual(loaded.world, good);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), backup);
    const badOnly = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: raw });
    assert.equal(loadWorld(badOnly).world, null);
    assert.equal(badOnly.getItem(SAVE_KEY), raw);
    assert.equal(badOnly.getItem(BACKUP_KEY), raw);
  }
});

test('CHECK-105: 現行の雪残存と未来版を拒否し、冬の新規世界と再開には雪項目がない', () => {
  const good = createWorld({ seed: '冬も雨の保存', season: 'winter' });
  good.weather = 'rain'; stepWorld(good, 220);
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
