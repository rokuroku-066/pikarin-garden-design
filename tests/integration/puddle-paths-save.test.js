import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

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
  // 版10で選び得た最短経路を保存し、移行で新版の迂回路に引き直さないことを確かめる。
  world.character.path = Array.from({ length: 6 }, (_, i) => ({ x: 11 + i, y: 10 }));
  for (const point of world.character.path) tileAt(world, point.x, point.y).puddle = 1;
  return world;
}

function asVersion10(world) {
  const previous = structuredClone(world);
  delete previous.deadwood;
  return { ...previous, simulationVersion: 10 };
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('版10の主/予備を全状態・原文・初回予備を保持して移行し、計画済みの濡れた経路を歩く（CHECK-08/26）', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const previous = asVersion10(walking(climate)), raw = JSON.stringify(previous, null, 1);
    assert.notDeepEqual(findPath(previous, previous.character, previous.character.target), previous.character.path);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source);
      assert.equal(loaded.migratedFrom, 10);
      assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
      assertLegacyFieldsEqual(asVersion10(loaded.world), previous, '道・雨・旧居・経路・乱数を含め版以外の全状態を保持');
      assert.deepEqual(validateWorld(loaded.world), { ok: true });
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(loadWorld(storage).world, loaded.world, '読み込みのたびに計画を変えない');
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw);
      const control = structuredClone(loaded.world);
      stepWorld(loaded.world);
      assert.equal(loaded.world.character.x, 11);
      assert.equal(loaded.world.character.y, 10, '再開直後に乾いた横道へ飛ばない');
      stepWorld(loaded.world, 6);
      const continued = resume(loaded.world);
      stepWorld(continued, 233); stepWorld(control, 240);
      assert.deepEqual(continued, control);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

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

test('旧版と現行版の壊れた水量・経路を補正で隠さず、正常予備と保存原文を守る', () => {
  for (const version of [10, SIMULATION_VERSION]) {
    const valid = { ...walking(), simulationVersion: version }, backup = JSON.stringify(valid);
    for (const mutate of [
      world => { tileAt(world, 11, 10).puddle = -0.01; },
      world => { tileAt(world, 11, 10).puddle = 1.01; },
      world => { delete tileAt(world, 11, 10).puddle; },
      world => { world.character.path[0] = { x: 13, y: 10 }; },
      world => { tileAt(world, 11, 10).terrain = 'water'; },
    ]) {
      const broken = structuredClone(valid); mutate(broken);
      const raw = JSON.stringify(broken), withoutBackup = memoryStorage({ [SAVE_KEY]: raw });
      assert.equal(loadWorld(withoutBackup).world, null, `${version}: ${mutate}`);
      assert.equal(withoutBackup.getItem(SAVE_KEY), raw);
      const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
      assert.equal(saveWorld(broken, storage).ok, false);
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, 'backup');
      assertLegacyFieldsEqual(asVersion10(loaded.world), asVersion10(valid));
      assert.equal(storage.getItem(SAVE_KEY), raw);
      assert.equal(storage.getItem(BACKUP_KEY), backup);
    }
  }
});

test('未来版の主保存を版10の予備で上書きせず、旧版の正常経路だけを復元する', () => {
  const previous = asVersion10(walking()), backup = JSON.stringify(previous);
  for (const field of ['version', 'simulationVersion']) {
    const future = walking(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup');
    assert.equal(loaded.migratedFrom, 10);
    assertLegacyFieldsEqual(asVersion10(loaded.world), previous);
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
