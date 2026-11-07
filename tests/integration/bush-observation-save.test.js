import { assertLegacyFieldsEqual, withoutGenerations } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

function asVersion8(world) {
  const previous = structuredClone(world);
  delete previous.deadwood;
  return { ...previous, simulationVersion: 8 };
}

function withHomeHistory(climate = 'mild') {
  const world = createWorld({ seed: `bush-observation-migration-${climate}`, climate });
  world.tick = 720;
  world.nest.dampExposure = 0.73;
  world.stats.nestMoves = 3;
  world.abandonedNests = world.tiles.flatMap((tile, index) => tile.terrain === 'land'
    && (index % world.width !== world.nest.x || Math.floor(index / world.width) !== world.nest.y)
    ? [{ x: index % world.width, y: Math.floor(index / world.width), leaves: 0.32, twigs: 0.48 }] : []).slice(0, 3);
  return world;
}

function observing(arrived = false) {
  const world = createWorld({ seed: 'bush-observation-resume' });
  world.tick = 600; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.seeds = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: 0.7,
    moisture: 0.52, fertility: 0.8, wear: 0, shade: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  Object.assign(world.nest, { x: 30, y: 20, leaves: 1, twigs: 1, comfort: 1, dampExposure: 0 });
  world.bushes = [{ id: 0, x: 15, y: 10, shape: 5417, kind: 1, growth: 0.8,
    vitality: 0.8, reserve: 0.8, phase: 'bloom', progress: 0.2 }];
  world.nextBushId = 1;
  Object.assign(world.character, { x: 12, y: arrived ? 10 : 12, previousX: 12, previousY: arrived ? 10 : 12,
    facing: 'back', action: arrived ? 'inspect' : 'walk', intent: 'inspect', inspectKind: 'bush',
    target: { x: 12, y: 10 }, path: [], actionTicks: arrived ? 19 : 0, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, hunger: 10, energy: 90, light: 90, wetness: 0,
    memory: [], experiences: [], lastDecisionTick: 600, lastLeisureTick: 600, lastBuildTick: 600 });
  world.character.path = findPath(world, world.character, world.character.target);
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('版8の主/予備を現行版へ移行し、移転経験を含む全状態・原文・初回予備を保つ（CHECK-08/21）', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const previous = asVersion8(withHomeHistory(climate)), raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source);
      assert.equal(loaded.migratedFrom, 8);
      assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
      assertLegacyFieldsEqual(asVersion8(loaded.world), previous, '版以外の全フィールドを変更/追加しない');
      assert.deepEqual(validateWorld(loaded.world), { ok: true });
      assert.deepEqual(loadWorld(storage).world, loaded.world);
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw);
      assert.equal(loadWorld(storage).migratedFrom, undefined);
      const continuous = structuredClone(loaded.world);
      stepWorld(continuous, 2400);
      stepWorld(loaded.world, 1100);
      const continued = resume(loaded.world);
      stepWorld(continued, 1300);
      assert.deepEqual(continued, continuous);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

test('版8の正式な寝床状態の破損を移行時の初期化で隠さない', () => {
  for (const mutate of [
    w => { delete w.nest.dampExposure; },
    w => { w.nest.dampExposure = 2; },
    w => { w.abandonedNests = 'unknown'; },
    w => { w.abandonedNests[0].leaves = -0.1; },
    w => { w.abandonedNests[0] = { x: w.nest.x, y: w.nest.y, leaves: 0.3, twigs: 0.3 }; },
    w => { w.stats.nestMoves = -1; },
    w => { w.character.path = [{ x: -1, y: 0 }]; },
  ]) {
    const previous = asVersion8(withHomeHistory()); mutate(previous);
    const raw = JSON.stringify(previous), storage = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(storage).world, null, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), null);
  }
});

test('茂み観察は版9以降で受け入れ、旧版1〜8の新しい観察種別を拒否する', () => {
  const current = observing();
  assert.deepEqual(validateWorld(current), { ok: true });
  assert.deepEqual(resume(current), current);
  for (let version = 1; version <= 8; version++) {
    const previous = version <= 6 ? createWorld({}, { legacySize: true }) : createWorld();
    previous.simulationVersion = version;
    Object.assign(previous.character, { action: 'inspect', intent: 'inspect', inspectKind: 'bush',
      target: { x: previous.character.x, y: previous.character.y }, path: [] });
    const raw = JSON.stringify(previous), storage = memoryStorage({ [SAVE_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.world, null, `版${version}の茂み観察を拒否`);
    assert.match(loaded.error, version < 4 ? /行動/ : /観察する対象/);
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
});

test('観察対象・目標・経路が壊れた現行版を保存せず、正常予備を復元する', () => {
  const valid = observing(), backup = JSON.stringify(valid);
  for (const mutate of [
    w => { w.character.inspectKind = 'butterfly'; },
    w => { w.character.inspectKind = null; },
    w => { w.character.target = null; },
    w => { w.character.target = { x: 11, y: 10 }; },
    w => { w.character.path[0] = { x: 20, y: 20 }; },
  ]) {
    const broken = structuredClone(valid); mutate(broken);
    const raw = JSON.stringify(broken), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    assert.equal(validateWorld(broken).ok, false, String(mutate));
    assert.equal(saveWorld(broken, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), backup);
    const recovered = loadWorld(storage);
    assert.equal(recovered.source, 'backup');
    assert.deepEqual(recovered.world, valid);
  }
});

test('茂みへの実歩行・到着・観察途中を再開し、完了を一度だけ数える', () => {
  const initial = observing(), continuous = structuredClone(initial);
  stepWorld(continuous, 40);
  assert.equal(continuous.stats.inspections, 1);
  assert.ok(continuous.stats.steps >= 2);
  for (const checkpoint of [0, 1, 2, 4, 11, 23, 24]) {
    const interrupted = structuredClone(initial);
    stepWorld(interrupted, checkpoint);
    const continued = resume(interrupted);
    stepWorld(continued, 40 - checkpoint);
    assert.deepEqual(continued, continuous, `tick ${checkpoint}で再開`);
  }
  const atCompletion = observing(true), continued = resume(atCompletion);
  stepWorld(continued, 1);
  assert.equal(continued.stats.inspections, atCompletion.stats.inspections + 1);
  const again = resume(continued);
  stepWorld(continued, 10); stepWorld(again, 10);
  assert.deepEqual(again, continued);
  assert.equal(again.stats.inspections, 1, '完了直後の保存で再加算しない');
});

test('保存後に対象が消失・衰弱・種へ移った観察を同じように中断する', () => {
  for (const mutate of [
    w => { w.bushes = []; },
    w => { w.bushes[0].vitality = 0.1; },
    w => { w.bushes[0].phase = 'seed'; },
    w => { w.character.hunger = 60; },
  ]) {
    const original = observing(true); mutate(original);
    const continued = resume(original);
    stepWorld(original, 1); stepWorld(continued, 1);
    assert.deepEqual(continued, original);
    assert.equal(continued.stats.inspections, 0);
    assert.notEqual(continued.character.inspectKind, 'bush');
  }
});

test('版8の移転定着途中を移行しても濡れ経験と旧居を失わず完了する', () => {
  const previous = asVersion8(observing(true));
  previous.bushes = [];
  Object.assign(previous.nest, { x: 8, y: 10, dampExposure: 0.8 });
  tileAt(previous, 8, 10).puddle = 1;
  previous.abandonedNests = [{ x: 4, y: 4, leaves: 0.4, twigs: 0.2 }];
  previous.stats.nestMoves = 2;
  Object.assign(previous.character, { action: 'relocate', intent: 'relocate', inspectKind: null, actionTicks: 31 });
  const storage = memoryStorage({ [SAVE_KEY]: JSON.stringify(previous) });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, 8);
  assertLegacyFieldsEqual(asVersion8(loaded.world), previous);
  const continued = resume(loaded.world);
  stepWorld(loaded.world, 1); stepWorld(continued, 1);
  assert.deepEqual(continued, loaded.world);
  assert.deepEqual([continued.nest.x, continued.nest.y], [12, 10]);
  assert.equal(continued.stats.nestMoves, 3);
  assert.deepEqual(withoutGenerations(continued).abandonedNests[0], withoutGenerations(previous).abandonedNests[0]);
  assert.equal(continued.abandonedNests.length, 2);
});

test('未来版の主保存を保護し、版8の予備から移行しても上書きしない', () => {
  const previous = asVersion8(withHomeHistory());
  const future = { ...structuredClone(previous), simulationVersion: SIMULATION_VERSION + 1 };
  const raw = JSON.stringify(future), backup = JSON.stringify(previous);
  const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
  const loaded = loadWorld(storage);
  assert.equal(loaded.source, 'backup');
  assert.equal(loaded.migratedFrom, 8);
  assertLegacyFieldsEqual(asVersion8(loaded.world), previous);
  assert.equal(saveWorld(loaded.world, storage).ok, false);
  assert.equal(storage.getItem(SAVE_KEY), raw);
  assert.equal(storage.getItem(BACKUP_KEY), backup);
});
