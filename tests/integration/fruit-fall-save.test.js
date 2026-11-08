import { assertLegacyFieldsEqual, withNeutralGenerations, withRetiredGroundLeaves } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { stepWorld } from '../../src/simulation/world.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { fruitFallGarden as garden, FRUIT_FALL_RNG as falling } from '../support/fruit-fall-fixtures.js';
import { materialTripGarden, advanceMaterialCharacter } from '../support/material-trip-fixtures.js';
import { flowerLightGarden, arriveToShareLight } from '../support/flower-light-fixtures.js';
import { memoryStorage as memory } from './memory-storage.js';

test('旧32の満実・受取光・未知項目を版以外保ち、主/予備の原文を残す（CHECK-08/74）', () => {
  const w = garden(); w.simulationVersion = 32; w.rngState = falling.initial;
  w.flowers = [{ id: 0, x: 30, y: 20, kind: 0, phase: 'bud', progress: .2, vitality: .8, reserve: .7, lightReserve: .09 }];
  w.stats.lightGifts = 7; w.extra = { retained: '旧32の未知項目' };
  const raw = JSON.stringify(w, null, 1), expected = withNeutralGenerations({ ...structuredClone(w), simulationVersion: SIMULATION_VERSION });
  for (const source of ['primary', 'backup']) {
    const s = memory(source === 'primary' ? { [SAVE_KEY]: raw } : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(s); assert.equal(loaded.migratedFrom, 32); assert.equal(loaded.source, source);
    assert.deepEqual(loaded.world, expected); assert.equal(s.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, s), { ok: true }); assert.equal(s.getItem(BACKUP_KEY), raw);
  }
});

test('旧32の実採取4工程・重複種と年齢・非nullの光渡し対象を保持して再開する（CHECK-08/74）', () => {
  const material = materialTripGarden({ version: 32 }), stages = new Map();
  for (let i = 0; i < 100 && stages.size < 4; i++) {
    advanceMaterialCharacter(material);
    const c = material.character;
    const stage = c.action === 'walk' && c.intent === 'gather' ? 'to-source'
      : c.action === 'gather' ? 'gathering' : c.action === 'walk' && c.carrying === 'leaf' ? 'carrying'
        : c.action === 'build' ? 'building' : null;
    if (stage && !stages.has(stage)) stages.set(stage, structuredClone(material));
  }
  assert.deepEqual([...stages.keys()], ['to-source', 'gathering', 'carrying', 'building']);
  const light = arriveToShareLight(flowerLightGarden({ bank: .09 })); light.simulationVersion = 32;
  assert.ok(light.character.lightTarget); stages.set('sharing-light', light);
  for (const [stage, w] of stages) {
    w.trees = structuredClone(garden().trees); w.nextTreeId = 1;
    w.seeds = [{ x: 2, y: 2, age: 37 }, { x: 2, y: 2, age: 20200 }, { x: 31, y: 20, age: 28780 }];
    w.extra = { stage };
    assert.deepEqual(validateWorld(withRetiredGroundLeaves({ ...w, simulationVersion: SIMULATION_VERSION })), { ok: true });
    const raw = JSON.stringify(w, null, 1), expected = withNeutralGenerations({ ...structuredClone(w), simulationVersion: SIMULATION_VERSION });
    for (const source of ['primary', 'backup']) {
      const s = memory(source === 'primary' ? { [SAVE_KEY]: raw } : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(s); assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 32);
      assert.deepEqual(loaded.world, expected); assert.deepEqual(saveWorld(loaded.world, s), { ok: true }); assert.equal(s.getItem(BACKUP_KEY), raw);
      const direct = structuredClone(expected); stepWorld(direct, 200); stepWorld(loaded.world, 200);
      assert.deepEqual(loaded.world, direct); assert.deepEqual(validateWorld(direct), { ok: true });
    }
  }
});

test('落下の前/直後/種の待ちから保存再開し、実環境と生活が全状態一致する（CHECK-08/74）', () => {
  const w = withRetiredGroundLeaves(garden()); w.rngState = falling.initial; w.tick = 619;
  const states = [structuredClone(w)]; stepWorld(w); states.push(structuredClone(w));
  stepWorld(w, 119); states.push(structuredClone(w));
  for (const state of states) {
    const direct = structuredClone(state); stepWorld(direct, 800);
    const s = memory(); assert.deepEqual(saveWorld(state, s), { ok: true }); const loaded = loadWorld(s);
    assert.deepEqual(loaded.world, state); stepWorld(loaded.world, 800); assert.deepEqual(loaded.world, direct);
    assert.deepEqual(validateWorld(direct), { ok: true });
  }
});

test('旧32の破損と未来版を補正せず、正常予備と元原文を保護する（CHECK-08/74）', () => {
  const w = garden(); w.simulationVersion = 32; const raw = JSON.stringify(w), backup = raw;
  for (const mutate of [x => { x.trees[0].fruit = 4.01; }, x => { x.seeds = [{ x: -1, y: 1, age: 0 }]; }]) {
    const bad = structuredClone(w); mutate(bad); const invalid = JSON.stringify(bad), s = memory({ [SAVE_KEY]: invalid, [BACKUP_KEY]: backup });
    const loaded = loadWorld(s); assert.equal(loaded.source, 'backup'); assert.equal(s.getItem(SAVE_KEY), invalid);
    assertLegacyFieldsEqual(loaded.world, { ...w, simulationVersion: SIMULATION_VERSION });
  }
  const future = JSON.stringify({ ...w, simulationVersion: SIMULATION_VERSION + 1 }), s = memory({ [SAVE_KEY]: future, [BACKUP_KEY]: backup });
  const loaded = loadWorld(s); assert.ok(loaded.world); assert.equal(saveWorld(loaded.world, s).ok, false); assert.equal(s.getItem(SAVE_KEY), future);
});
