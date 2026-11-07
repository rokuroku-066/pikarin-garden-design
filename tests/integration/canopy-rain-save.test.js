import { assertLegacyFieldsEqual, withNeutralGenerations } from '../support/generation-fixtures.js';
import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

function garden(weather = 'sunny') {
  const world = createWorld({ seed: '樹冠の雨と保存再開', climate: 'wet', season: 'spring' });
  world.tick = 601; world.weather = weather;
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .7, fertility: .6, grass: .6, wear: 0, visits: 0, puddle: .4,
    footprints: 0, litter: 0, twigs: 0 });
  world.trees = [
    { id: 0, x: 14, y: 10, shape: 5, growth: .9, fruit: 0, vitality: .9, exhaustion: .2 },
    { id: 1, x: 12, y: 8, shape: 8, growth: 1, fruit: 4, vitality: 1, exhaustion: .1 },
    { id: 2, x: 12, y: 12, shape: 9, growth: 1, fruit: 4, vitality: 1, exhaustion: .1 },
  ];
  world.nextTreeId = 8;
  world.flowers = []; world.bushes = []; world.seeds = [];
  world.deadwood = [{ id: 7, x: 5, y: 5, shape: 3, growth: .8, remaining: .4 }];
  Object.assign(world.nest, { x: 10, y: 10, leaves: 2.4, twigs: 0, repairs: 9, dampExposure: .12 });
  world.abandonedNests = [{ x: 27, y: 20, leaves: 2.1, twigs: 2.3 }];
  Object.assign(world.stats, { nestMoves: 3, leafHeaps: 8, treesFelled: 4 });
  Object.assign(world.character, { x: 8, y: 10, previousX: 8, previousY: 10,
    action: 'walk', intent: 'sleep', target: { x: 10, y: 10 },
    path: [{ x: 9, y: 10 }, { x: 10, y: 10 }], actionTicks: 5,
    hunger: 15, energy: 20, light: 90, wetness: .2, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, cutTarget: null,
    inspectKind: null, inspectFlowerId: null, memory: [], lastLeisureTick: world.tick, lastBuildTick: 0,
    experiences: [{ kind: 'sunbathe', x: 9, y: 10, strength: .4, successes: 2, lastUsed: 580, announced: false }],
    sunbathGain: 8.2, sunbathRecorded: true });
  updateShade(world); updateNestComfort(world);
  initializeFixtureBranches(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function cutting() {
  const world = garden(), c = world.character;
  Object.assign(c, { x: 11, y: 10, previousX: 11, previousY: 10,
    action: 'chop', intent: 'chop', target: { x: 11, y: 10 }, path: [],
    facing: 'right', actionTicks: 47, energy: 90, materialKind: 'twig',
    cutTarget: { id: 0, x: 14, y: 10 }, lastBuildTick: world.tick });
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

test('旧24の濡れた経路・乾燥・3セル伐採・所持は主/予備の全状態と原文を保つ（CHECK-08/55）', () => {
  const carrying = cutting(); stepWorld(carrying);
  assert.equal(carrying.character.carrying, 'twig');
  for (const current of [garden('rain'), garden('sunny'), cutting(), carrying]) {
    const previous = { ...structuredClone(current), simulationVersion: 24 };
    const raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 24);
      assertLegacyFieldsEqual(loaded.world, current, '版以外の水・shade・経路・所持・履歴・乱数を保持');
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assertLegacyFieldsEqual(loadWorld(storage).world, current, '再読込でも水を再計算しない');
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw, '最初の保存に旧24原文を残す');
      const firstCurrent = storage.getItem(SAVE_KEY), expected = withNeutralGenerations(current);
      stepWorld(expected, 180); stepWorld(loaded.world, 180);
      assert.deepEqual(loaded.world, expected, '移行後の環境・歩行・作業の続きが一致');
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), firstCurrent);
    }
  }
});

test('樹冠下に雨が溜まる途中と晴天で乾く途中は保存再開しても全状態が一致する（CHECK-55）', () => {
  for (const weather of ['rain', 'sunny']) {
    const initial = garden(weather), control = structuredClone(initial);
    const point = { x: 14, y: 10 }, before = tileAt(initial, point.x, point.y).puddle;
    assert.ok(tileAt(initial, point.x, point.y).shade > .25);
    stepWorld(control, 180); // tick800の天候抽選前まで、同じ雨/晴れを実更新する。
    const after = tileAt(control, point.x, point.y).puddle;
    assert.ok(weather === 'rain' ? after > before : after < before);
    for (const checkpoint of [19, 87]) {
      const world = structuredClone(initial); stepWorld(world, checkpoint);
      const continued = resume(world); stepWorld(continued, 180 - checkpoint);
      assert.deepEqual(continued, control, `${weather}/${checkpoint}: 水・木陰・生活・乱数の一致`);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

test('3セル伐採前後・枝の運搬・寝床への組込みをまたぐ再開は樹冠と材料を重複処理しない（CHECK-52/55）', () => {
  const initial = cutting(), control = structuredClone(initial);
  const beforeShade = tileAt(initial, 14, 10).shade;
  stepWorld(control);
  assert.equal(control.stats.treesFelled, initial.stats.treesFelled + 1);
  assert.equal(control.character.carrying, 'twig');
  assert.equal(control.trees.some(tree => tree.id === 0), false);
  assert.ok(tileAt(control, 14, 10).shade < beforeShade);
  stepWorld(control, 179);
  assert.equal(control.stats.nestBuilds, initial.stats.nestBuilds + 1);
  for (const checkpoint of [0, 1, 20, 40]) {
    const world = structuredClone(initial); stepWorld(world, checkpoint);
    const continued = resume(world); stepWorld(continued, 180 - checkpoint);
    assert.deepEqual(continued, control, `伐採前から${checkpoint}tick後の再開`);
    assert.deepEqual(validateWorld(continued), { ok: true });
  }
});

test('壊れた旧24の水・shade・経路・3セル足場を補正せず、正常予備と原文を守る', () => {
  const previous = { ...cutting(), simulationVersion: 24 }, backup = JSON.stringify(previous, null, 1);
  for (const mutate of [
    w => { tileAt(w, 14, 10).puddle = 1.01; },
    w => { tileAt(w, 14, 10).shade = -0.01; },
    w => { delete tileAt(w, 14, 10).puddle; },
    w => { w.character.path = [{ x: 9, y: 10 }]; },
    w => { w.character.cutTarget.x = 13; },
  ]) {
    const broken = structuredClone(previous); mutate(broken); const raw = JSON.stringify(broken);
    assert.equal(loadWorld(memoryStorage({ [SAVE_KEY]: raw })).world, null);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup }), loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 24);
    assertLegacyFieldsEqual(loaded.world, { ...previous, simulationVersion: SIMULATION_VERSION });
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), backup, '破損主保存を正常予備へ写さない');
  }
});

test('未来版主保存は旧24予備へ復旧しても上書きせず、読書き失敗を成功にしない', () => {
  const previous = { ...garden(), simulationVersion: 24 }, backup = JSON.stringify(previous);
  for (const field of ['version', 'simulationVersion']) {
    const future = garden(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 24);
    assertLegacyFieldsEqual(loaded.world, { ...previous, simulationVersion: SIMULATION_VERSION });
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
  const storage = memoryStorage({ [SAVE_KEY]: backup });
  storage.failRead = true; assert.equal(loadWorld(storage).world, null);
  storage.failRead = false; const loaded = loadWorld(storage);
  storage.failWriteKey = BACKUP_KEY; assert.equal(saveWorld(loaded.world, storage).ok, false);
  assert.equal(storage.getItem(SAVE_KEY), backup);
});
