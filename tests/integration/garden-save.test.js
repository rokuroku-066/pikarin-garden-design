import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEST_MATERIAL_CAPACITY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';
import { legacyArea } from './legacy-world.js';

function toVersion3(world) {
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
  delete legacy.stats.flowersWithered;
  legacy.simulationVersion = 3;
  delete legacy.config.season;
  delete legacy.flowers;
  delete legacy.nextFlowerId;
  for (const tile of legacy.tiles) for (const key of ['puddle', 'footprints', 'litter', 'twigs']) delete tile[key];
  for (const key of ['leaves', 'twigs', 'comfort', 'repairs']) delete legacy.nest[key];
  for (const key of ['materialKind', 'inspectKind', 'lastLeisureTick', 'lastBuildTick', 'wetness']) delete legacy.character[key];
  for (const key of ['flowersBloomed', 'flowersSeeded', 'materialsGathered', 'nestBuilds', 'inspections', 'shakes']) delete legacy.stats[key];
  return legacy;
}

test('v3の経験・日光浴途中・旧データを保持し、新しい庭の初期化が決定的（CHECK-08）', () => {
  const world = createWorld({ seed: '旧庭の継続' }, { legacySize: true });
  world.tick = 43210;
  Object.assign(world.character, { action: 'sunbathe', intent: 'sunbathe',
    target: { x: world.nest.x, y: world.nest.y }, path: [], sunbathGain: 7.5, sunbathRecorded: false });
  world.character.experiences = [{ kind: 'sunbathe', x: world.nest.x, y: world.nest.y,
    strength: 0.8, successes: 5, lastUsed: 42000, announced: true }];
  const legacy = toVersion3(world), raw = JSON.stringify(legacy);
  const storage = memoryStorage({ [SAVE_KEY]: raw });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, 3);
  assert.equal(loaded.error, null);
  assertLegacyFieldsEqual(toVersion3(loaded.world), legacy, '旧フィールドと履歴を変えない');
  assert.deepEqual(loadWorld(storage).world, loaded.world, '移行で世界乱数を消費しない');
  assert.equal(storage.getItem(SAVE_KEY), raw);
  assert.equal(saveWorld(loaded.world, storage).ok, true);
  assert.equal(storage.getItem(BACKUP_KEY), raw);
  const uninterrupted = structuredClone(loaded.world);
  stepWorld(uninterrupted, 600);
  const resumed = loadWorld(storage).world;
  stepWorld(resumed, 600);
  assert.deepEqual(resumed, uninterrupted);
});

test('花・雨・寝床・寄り道の壊れた保存を拒否し、正常データを守る', () => {
  for (const mutate of [
    w => { w.config.season = 'unknown'; },
    w => { delete w.flowers; },
    w => { w.flowers[0].phase = 'unknown'; },
    w => { w.flowers[0].progress = 1.1; },
    w => { w.flowers[0].vitality = -1; },
    w => { w.flowers.push({ ...w.flowers[0] }); },
    w => { w.flowers[0].id = w.nextFlowerId; },
    w => { w.tiles[0].puddle = -1; },
    w => { delete w.tiles[0].footprints; },
    w => { w.tiles[0].litter = NaN; },
    w => { w.nest.leaves = NEST_MATERIAL_CAPACITY + 0.1; },
    w => { w.nest.repairs = 0.5; },
    w => { w.character.materialKind = 'stone'; },
    w => { w.character.inspectKind = 'butterfly'; },
    w => { w.character.lastLeisureTick = w.tick + 1; },
    w => { w.character.wetness = 2; },
    w => { delete w.stats.nestBuilds; },
  ]) {
    const world = createWorld({ seed: '追加状態の保存検査' });
    const storage = memoryStorage();
    assert.equal(saveWorld(world, storage).ok, true);
    const raw = storage.getItem(SAVE_KEY);
    mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
});

test('材料運搬・補修・寄り道・水滴振払の途中再開が通し実行と一致する', () => {
  for (const intent of ['gather', 'build', 'inspect', 'shake']) {
    const world = createWorld({ seed: '途中再開', season: 'autumn' });
    world.tick = 601;
    Object.assign(world.character, { action: intent, intent, target: { x: world.nest.x, y: world.nest.y },
      path: [], actionTicks: 5, materialKind: intent === 'gather' ? 'twig' : intent === 'build' ? 'leaf' : null,
      carrying: intent === 'build' ? 'leaf' : null, inspectKind: intent === 'inspect' ? 'nest' : null,
      wetness: 0.7, hunger: 25, energy: 80, light: 75 });
    world.tiles[world.nest.y * world.width + world.nest.x].twigs = 0.5;
    const storage = memoryStorage();
    assert.equal(saveWorld(world, storage).ok, true);
    const resumed = loadWorld(storage).world;
    stepWorld(world, 240);
    stepWorld(resumed, 240);
    assert.deepEqual(resumed, world, intent);
    assert.deepEqual(validateWorld(resumed), { ok: true });
  }
});
