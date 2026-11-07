import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateFlowers } from '../../src/simulation/ecology.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';
import { legacyArea } from './legacy-world.js';

function version4(world) {
  const legacy = legacyArea(world);
  delete legacy.stats.leafHeaps;
  delete legacy.character.inspectFlowerId;
  delete legacy.character.gatherSource;
  delete legacy.character.cutTarget;
  delete legacy.stats.treesFelled;
  delete legacy.deadwood;
  delete legacy.nest.dampExposure;
  delete legacy.abandonedNests;
  delete legacy.stats.nestMoves;
  delete legacy.bushes;
  delete legacy.nextBushId;
  for (const key of ['bushesBloomed', 'bushesSeeded', 'bushesWithered']) delete legacy.stats[key];
  legacy.simulationVersion = 4;
  for (const flower of legacy.flowers) delete flower.reserve;
  delete legacy.stats.flowersWithered;
  return legacy;
}

test('v4の花・雨・材料・経路を維持して蓄えだけを補い、旧原文を予備へ残す', () => {
  const original = createWorld({ seed: '花の引き継ぎ', season: 'autumn' }, { legacySize: true });
  stepWorld(original, 5321);
  original.diary = original.diary.filter(entry => !entry.type.startsWith('bush'));
  const legacy = version4(original), raw = JSON.stringify(legacy);
  for (const source of ['primary', 'backup']) {
    const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
      : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, source);
    assert.equal(loaded.migratedFrom, 4);
    assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
    assertLegacyFieldsEqual(version4(loaded.world), legacy);
    assert.ok(loaded.world.flowers.every(flower => flower.reserve === 0.65));
    assert.equal(loaded.world.stats.flowersWithered, 0);
    assert.deepEqual(loadWorld(storage).world, loaded.world);
    assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
    assert.equal(saveWorld(loaded.world, storage).ok, true);
    assert.equal(storage.getItem(BACKUP_KEY), raw);
    assert.equal(loadWorld(storage).migratedFrom, undefined);
  }
});

test('壊れたv4とv5の花を移行で正常扱いせず、対応外の版も保護する', () => {
  for (const mutate of [
    w => { delete w.flowers[0].vitality; },
    w => { w.flowers[0].phase = 'missing'; },
    w => { w.flowers[0].progress = 2; },
    w => { w.flowers.push({ ...w.flowers[0] }); },
  ]) {
    const legacy = version4(createWorld({}, { legacySize: true }));
    mutate(legacy);
    const raw = JSON.stringify(legacy), storage = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(storage).world, null);
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
  for (const mutate of [
    w => { delete w.flowers[0].reserve; },
    w => { w.flowers[0].reserve = -0.01; },
    w => { w.flowers[0].reserve = 1.01; },
    w => { delete w.stats.flowersWithered; },
    w => { w.stats.flowersWithered = 0.5; },
  ]) {
    const world = createWorld(), storage = memoryStorage();
    assert.equal(saveWorld(world, storage).ok, true);
    const raw = storage.getItem(SAVE_KEY);
    mutate(world);
    assert.equal(validateWorld(world).ok, false);
    assert.equal(saveWorld(world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
  const future = createWorld();
  future.simulationVersion = SIMULATION_VERSION + 1;
  const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw });
  assert.equal(loadWorld(storage).world, null);
  assert.equal(saveWorld(createWorld(), storage).ok, false);
  assert.equal(storage.getItem(SAVE_KEY), raw);
});

test('蓄えの消耗・枯死・再定着を保存再開しても株と乱数と記録が一致する', () => {
  const world = createWorld({ seed: '衰弱途中の保存' });
  const flower = world.flowers[0];
  Object.assign(flower, { reserve: 0.001, phase: 'dormant', progress: 0 });
  Object.assign(world.tiles[flower.y * world.width + flower.x], { wear: 1, moisture: 0 });
  const storage = memoryStorage();
  assert.equal(saveWorld(world, storage).ok, true);
  const resumed = loadWorld(storage).world;
  for (let i = 0; i < 6; i++) {
    updateFlowers(world, 1);
    updateFlowers(resumed, 1);
  }
  assert.equal(world.flowers.some(item => item.id === flower.id), false);
  assert.equal(world.stats.flowersWithered, 1);
  assert.deepEqual(resumed, world);
  stepWorld(world, 24000);
  stepWorld(resumed, 24000);
  assert.deepEqual(resumed, world);
  assert.deepEqual(validateWorld(world), { ok: true });
});
