import { assertLegacyFieldsEqual, withNeutralGenerations } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

function garden(stage = 'gathering') {
  const world = createWorld({ seed: '厚い葉と花の途中保存', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .52, fertility: .8, grass: .6, shade: 0, wear: 0, visits: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  world.trees = []; world.seeds = []; world.bushes = []; world.deadwood = [];
  world.flowers = ['sprout', 'bud', 'bloom', 'seed', 'dormant'].map((phase, id) => ({
    lightReserve: 0, id, x: 12 + id, y: 10, kind: 1, phase, progress: [.37, .61, .28, .79, .43][id],
    vitality: .58 + id * .01, reserve: .63 + id * .02,
  }));
  world.nextFlowerId = 5;
  for (const [id, litter] of [1, .3, .71, .48, .9].entries()) tileAt(world, 12 + id, 10).litter = litter;
  Object.assign(world.nest, { x: 10, y: 10, leaves: 0, twigs: 2.4, repairs: 9, dampExposure: .12 });
  world.abandonedNests = [{ x: 26, y: 20, leaves: .7, twigs: .9 }];
  Object.assign(world.stats, { leafHeaps: 8, materialsGathered: 11, flowersBloomed: 17, flowersSeeded: 5, flowersWithered: 3 });
  Object.assign(world.character, { x: 12, y: 10, previousX: 12, previousY: 10,
    action: 'gather', intent: 'gather', target: { x: 12, y: 10 }, path: [], actionTicks: 11,
    hunger: 15, energy: 90, light: 90, wetness: .2, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: 'leaf', gatherSource: null, cutTarget: null,
    inspectKind: null, inspectFlowerId: null, memory: [], lastLeisureTick: world.tick, lastBuildTick: world.tick,
    experiences: [], sunbathGain: 0, sunbathRecorded: false });
  updateNestComfort(world);
  if (stage === 'carrying') {
    stepWorld(world);
    assert.equal(world.character.carrying, 'leaf');
    assert.equal(world.character.intent, 'build');
    assert.ok(world.character.path.length > 0);
    assert.equal(tileAt(world, 12, 10).litter, .84);
  }
  assert.deepEqual(validateWorld(world), { ok: true });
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

test('旧25の厚い葉・5段階の花・採取/運搬途中は主/予備の全状態と原文を保つ（CHECK-08/57）', () => {
  for (const stage of ['gathering', 'carrying']) {
    const current = garden(stage), previous = { ...structuredClone(current), simulationVersion: 25 };
    const raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 25);
      assertLegacyFieldsEqual(loaded.world, current, '版以外の葉量・株ID/蓄え/進行・経路・所持・履歴・乱数を保持');
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assertLegacyFieldsEqual(loadWorld(storage).world, current, '読込だけで適性や花の進行を再計算しない');
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw, '最初の保存で旧25原文を保持する');
      const firstCurrent = storage.getItem(SAVE_KEY), expected = withNeutralGenerations(current);
      stepWorld(expected, 180); stepWorld(loaded.world, 180);
      assert.deepEqual(loaded.world, expected, '移行後は現行規則で花・採取・運搬の続きが一致');
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), firstCurrent);
    }
  }
});

test('葉の一束採取・花の次更新・運搬/組込みをまたぐ保存再開は処理を重複しない（CHECK-57）', () => {
  const initial = garden(), control = structuredClone(initial);
  stepWorld(control);
  assert.equal(tileAt(control, 12, 10).litter, .84);
  assert.equal(control.stats.materialsGathered, initial.stats.materialsGathered + 1);
  assert.equal(control.character.carrying, 'leaf');
  assert.deepEqual(control.character.carryingFrom, { x: 12, y: 10 });
  assert.deepEqual(control.flowers, initial.flowers, '採取したtickでは花の更新時刻ではない');
  stepWorld(control, 179);
  assert.equal(control.stats.materialsGathered, initial.stats.materialsGathered + 1);
  assert.equal(control.stats.nestBuilds, initial.stats.nestBuilds + 1);
  assert.ok(control.flowers[0].progress > initial.flowers[0].progress, '採取後に実花更新が進む');
  assert.ok(tileAt(control, 12, 10).litter < .84, '採取後の自然分解も進む');
  for (const checkpoint of [0, 1, 18, 19, 40]) {
    const world = structuredClone(initial); stepWorld(world, checkpoint);
    const continued = resume(world); stepWorld(continued, 180 - checkpoint);
    assert.deepEqual(continued, control, `採取前から${checkpoint}tick後の全状態一致`);
    assert.deepEqual(validateWorld(continued), { ok: true });
  }
});

test('破損した旧25の葉・花の蓄え/進行・運搬経路を補正せず、正常予備と原文を守る', () => {
  const previous = { ...garden('carrying'), simulationVersion: 25 }, backup = JSON.stringify(previous, null, 1);
  for (const mutate of [
    w => { tileAt(w, 12, 10).litter = 1.01; },
    w => { w.flowers[0].progress = 1.01; },
    w => { delete w.flowers[0].reserve; },
    w => { w.character.path = [{ x: 3, y: 3 }]; },
  ]) {
    const broken = structuredClone(previous); mutate(broken); const raw = JSON.stringify(broken);
    assert.equal(loadWorld(memoryStorage({ [SAVE_KEY]: raw })).world, null);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup }), loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 25);
    assertLegacyFieldsEqual(loaded.world, { ...previous, simulationVersion: SIMULATION_VERSION });
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), backup, '破損主保存を正常予備へ写さない');
  }
});

test('未来版主保存は旧25の予備へ復旧しても上書きしない', () => {
  const previous = { ...garden(), simulationVersion: 25 }, backup = JSON.stringify(previous);
  for (const field of ['version', 'simulationVersion']) {
    const future = garden(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 25);
    assertLegacyFieldsEqual(loaded.world, { ...previous, simulationVersion: SIMULATION_VERSION });
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
