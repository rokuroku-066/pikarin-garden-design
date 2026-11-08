import { assertLegacyFieldsEqual, withNeutralGenerations } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { stepWorld } from '../../src/simulation/world.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { materialTripGarden, advanceMaterialCharacter as advance } from '../support/material-trip-fixtures.js';
import { flowerLightGarden, arriveToShareLight } from '../support/flower-light-fixtures.js';
import { memoryStorage } from './memory-storage.js';

const upgraded = world => withNeutralGenerations({ ...structuredClone(world), simulationVersion: SIMULATION_VERSION });
function checkpoints(kind) {
  const world = materialTripGarden({ kind, version: 30, hunger: 44 }), result = [];
  for (let i = 0; i < 90; i++) {
    advance(world); const c = world.character;
    const label = c.intent === 'gather' ? (c.path.length ? '往路' : '採取')
      : c.intent === 'build' ? (c.path.length ? '運搬' : '組込み') : null;
    if (label && !result.some(item => item.label === label)) result.push({ label, world: structuredClone(world) });
  }
  assert.deepEqual(result.map(item => item.label), ['往路', '採取', '運搬', '組込み']);
  return result;
}

test('旧30の葉/枝の4工程を版以外保持し、主/予備の原文と計画を引き継ぐ（CHECK-08/70）', () => {
  for (const kind of ['leaf', 'twig']) for (const { label, world: previous } of checkpoints(kind)) {
    previous.extra = { kept: label };
    const raw = JSON.stringify(previous, null, 1), expected = upgraded(previous);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 30);
      assert.deepEqual(loaded.world, expected, '経路・所持・進捗・乱数・全既存項目を保持');
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw);
      if (kind === 'leaf' && ['往路', '採取'].includes(label)) {
        assert.equal(loaded.world.character.intent, 'explore', '廃止した地上葉採取だけ解除');
        assert.equal(loaded.world.character.carrying, null);
        continue;
      }
      const oldContinuation = structuredClone(previous), newContinuation = structuredClone(loaded.world);
      for (let i = 0; i < 90 && newContinuation.stats.nestBuilds === previous.stats.nestBuilds; i++) {
        advance(oldContinuation); advance(newContinuation);
        const projected = upgraded(oldContinuation);
        // 32の実通行で変わる葉/土はCHECK-73で検査し、ここでは旧計画と他の全状態を照合する。
        for (let index = 0; index < projected.tiles.length; index++) {
          projected.tiles[index].litter = newContinuation.tiles[index].litter;
          projected.tiles[index].fertility = newContinuation.tiles[index].fertility;
        }
        // 計算36の実補修による縁と居心地は世代試験で検査し、旧計画の継続を比較する。
        projected.nest.comfort = newContinuation.nest.comfort;
        for (const entry of projected.diary) if (entry.tick > previous.tick && entry.type === 'nest-build') {
          entry.text = entry.text.replace('落ち葉を運び', '葉を運び');
        }
        assertLegacyFieldsEqual(newContinuation, projected, '既存計画へ新しい出発判定をかけ直さない');
      }
      assert.equal(newContinuation.stats.nestBuilds, previous.stats.nestBuilds + 1);
    }
  }
});

test('移行前の各工程と現行の保存再開が実環境更新をまたいで一致する（CHECK-08/70）', () => {
  for (const kind of ['leaf', 'twig']) for (const { world: previous } of checkpoints(kind)) {
    const initial = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(previous) })).world;
    const direct = structuredClone(initial); stepWorld(direct, 140);
    stepWorld(initial, 45); const storage = memoryStorage();
    assert.deepEqual(saveWorld(initial, storage), { ok: true });
    const resumed = loadWorld(storage); assert.equal(resumed.migratedFrom, undefined);
    stepWorld(resumed.world, 95); assert.deepEqual(resumed.world, direct);
    assert.deepEqual(validateWorld(direct), { ok: true });
  }
});

function oldLight(working = false) {
  const world = flowerLightGarden({ bank: .09 }); world.simulationVersion = 30; world.stats.lightGifts = 7;
  if (working) arriveToShareLight(world);
  else Object.assign(world.character, { x: 8, y: 10, previousX: 8, previousY: 10,
    action: 'walk', intent: 'shareLight', target: { x: 11, y: 10 },
    path: [9, 10, 11].map(x => ({ x, y: 10 })), lightTarget: { id: 0, x: 14, y: 10 } });
  return world;
}

test('旧30の非0受取光・光渡し対象・実績を主/予備から初期化せず移行する（CHECK-08/70）', () => {
  for (const working of [false, true]) for (const source of ['primary', 'backup']) {
    const previous = oldLight(working), raw = JSON.stringify(previous), expected = upgraded(previous);
    const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
      : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(storage); assert.equal(loaded.migratedFrom, 30);
    assert.deepEqual(loaded.world, expected); assert.equal(loaded.world.flowers[0].lightReserve, .09);
    assert.equal(loaded.world.stats.lightGifts, 7); assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), raw);
    const direct = structuredClone(expected); stepWorld(direct, 100);
    const resumed = loadWorld(storage); stepWorld(resumed.world, 100); assert.deepEqual(resumed.world, direct);
  }
});

test('破損旧30の正式な光を補正せず拒否し、正常予備と未来版の原文を保護する（CHECK-08/70）', () => {
  const previous = oldLight(), backup = JSON.stringify(previous), expected = upgraded(previous);
  for (const mutate of [
    w => { delete w.flowers[0].lightReserve; }, w => { w.flowers[0].lightReserve = .17; },
    w => { delete w.character.lightTarget; }, w => { w.stats.lightGifts = -1; },
  ]) {
    const broken = structuredClone(previous); mutate(broken); const raw = JSON.stringify(broken);
    assert.equal(loadWorld(memoryStorage({ [SAVE_KEY]: raw })).world, null);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup }), loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.deepEqual(loaded.world, expected);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true }); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
  const future = { ...previous, simulationVersion: SIMULATION_VERSION + 1 }, raw = JSON.stringify(future);
  const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
  const loaded = loadWorld(storage); assert.equal(loaded.source, 'backup'); assert.deepEqual(loaded.world, expected);
  assert.equal(saveWorld(loaded.world, storage).ok, false); assert.equal(storage.getItem(SAVE_KEY), raw);
  assert.equal(storage.getItem(BACKUP_KEY), backup);
});
