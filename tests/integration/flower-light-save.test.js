import { assertLegacyFieldsEqual, withNeutralGenerations } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { flowerLightGarden } from '../support/flower-light-fixtures.js';
import { memoryStorage } from './memory-storage.js';

function walking() {
  const world = flowerLightGarden();
  Object.assign(world.character, { x: 8, y: 10, previousX: 8, previousY: 10, facing: 'right',
    action: 'walk', intent: 'shareLight', target: { x: 11, y: 10 },
    path: [9, 10, 11].map(x => ({ x, y: 10 })), actionTicks: 0, moveCooldown: 0,
    lightTarget: { id: 0, x: 14, y: 10 }, lastDecisionTick: world.tick, lastLeisureTick: world.tick });
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const raw = storage.getItem(SAVE_KEY), loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  assert.equal(storage.getItem(SAVE_KEY), raw);
  return loaded.world;
}

function neutralExpected(previous) {
  const expected = structuredClone(previous);
  expected.simulationVersion = SIMULATION_VERSION;
  for (const flower of expected.flowers) flower.lightReserve = 0;
  expected.character.lightTarget = null;
  expected.stats.lightGifts = 0;
  return withNeutralGenerations(expected);
}

function oldInspection() {
  const world = walking();
  world.simulationVersion = 29;
  Object.assign(world.character, { intent: 'inspect', inspectKind: 'flower', inspectFlowerId: 0 });
  // 旧観察の途中経路と、非中立の生木/倒木枝も丸ごと引き継ぐ。
  const branches = [{ parent: -1, direction: 4, length: 1 }, { parent: -1, direction: 0, length: 1 },
    { parent: 0, direction: 6, length: .4 }, { parent: 1, direction: 2, length: .7 }];
  world.trees = [{ id: 0, x: 30, y: 24, shape: 123, growth: 1, vitality: .7,
    exhaustion: .2, fruit: 1.2, branches: structuredClone(branches) }];
  world.deadwood = [{ id: 1, x: 29, y: 24, shape: 456, growth: 1,
    remaining: .37, branches: structuredClone(branches) }];
  world.nextTreeId = 2;
  delete world.character.lightTarget;
  delete world.stats.lightGifts;
  for (const flower of world.flowers) delete flower.lightReserve;
  return world;
}

test('旧1〜29へ光を捏造せず補い、旧29の主/予備・枝・観察経路・原文を保つ（CHECK-08/67）', () => {
  // 旧版固有の拡張/初期化は既存の移行試験が全旧項目を検査する。
  // ここでは新3項目の補完が全受入版で通り、未知の同名項目を採用しないことを確認する。
  for (let version = 1; version <= 29; version++) {
    const previous = createWorld({ seed: `光のない旧版${version}` }, { legacySize: version <= 6 });
    previous.simulationVersion = version;
    previous.character.lightTarget = { untrusted: true };
    previous.stats.lightGifts = { untrusted: 9 };
    for (const flower of previous.flowers) flower.lightReserve = { untrusted: .16 };
    previous.extra = { retained: '既存の未知項目は保持する' };
    const raw = JSON.stringify(previous), storage = memoryStorage({ [SAVE_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.ok(loaded.world, `旧${version}: ${loaded.error}`);
    assert.equal(loaded.migratedFrom, version);
    assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
    assert.equal(loaded.world.character.lightTarget, null);
    assert.equal(loaded.world.stats.lightGifts, 0);
    assert.ok(loaded.world.flowers.every(f => f.lightReserve === 0));
    assert.deepEqual(loaded.world.extra, previous.extra);
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
  for (const unknown of [false, true]) for (const source of ['primary', 'backup']) {
    const previous = oldInspection();
    if (unknown) {
      previous.character.lightTarget = { id: 999, x: 1, y: 1 };
      previous.stats.lightGifts = 999;
      previous.flowers[0].lightReserve = .13;
    }
    const raw = JSON.stringify(previous, null, 1), expected = neutralExpected(previous);
    const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
      : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 29);
    assert.deepEqual(loaded.world, expected, '新3項目と版以外の全状態・乱数・枝・経路を保持');
    assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), raw);
    const restarted = loadWorld(storage);
    assert.equal(restarted.migratedFrom, undefined); assert.deepEqual(restarted.world, expected);
    stepWorld(restarted.world, 60); stepWorld(expected, 60);
    assert.deepEqual(restarted.world, expected, '移行後も保存済みの観察計画を同じように続ける');
    assert.equal(restarted.world.stats.lightGifts, 0);
  }
});

test('受取上限・対象・手ぶら・横3足場・経路・実績の破損を保存で拒否する（CHECK-67）', () => {
  for (const amount of [0, .16]) { const good = walking(); good.flowers[0].lightReserve = amount; resume(good); }
  const malformed = [
    ['受取量なし', w => { delete w.flowers[0].lightReserve; }],
    ...[-.000001, .1600001, NaN, Infinity, '0', null].map(value => ['受取量', w => { w.flowers[0].lightReserve = value; }]),
    ['対象なし', w => { delete w.character.lightTarget; }], ['対象null', w => { w.character.lightTarget = null; }],
    ['対象形式', w => { w.character.lightTarget = []; }],
    ...[-1, .5, '0', 1].map(value => ['対象ID', w => { w.character.lightTarget.id = value; }]),
    ['横1足場', w => { w.character.lightTarget.x = 12; }], ['縦ずれ', w => { w.character.lightTarget.y = 11; }],
    ['経路終点', w => { w.character.target.x = 12; }], ['経路ありの作業', w => { w.character.action = 'shareLight'; }],
    ['空経路のwalk', w => { w.character.x = 11; w.character.path = []; }],
    ['別目的', w => { w.character.intent = 'explore'; }], ['実を所持', w => { w.character.carrying = 'fruit'; }],
    ['採取元', w => { w.character.carryingFrom = { x: 8, y: 10 }; }],
    ['材料', w => { w.character.materialKind = 'leaf'; }], ['旧居材', w => { w.character.gatherSource = 'abandonedNest'; }],
    ['伐採', w => { w.character.cutTarget = { id: 0, x: 14, y: 10 }; }],
    ['観察種別', w => { w.character.inspectKind = 'flower'; }], ['観察ID', w => { w.character.inspectFlowerId = 0; }],
    ['回数なし', w => { delete w.stats.lightGifts; }],
    ...[-1, .5, '1', NaN].map(value => ['回数', w => { w.stats.lightGifts = value; }]),
  ];
  for (const [label, mutate] of malformed) {
    const bad = walking(); mutate(bad);
    assert.equal(validateWorld(bad).ok, false, label);
    const storage = memoryStorage({ [SAVE_KEY]: 'preserve' });
    assert.equal(saveWorld(bad, storage).ok, false, label); assert.equal(storage.getItem(SAVE_KEY), 'preserve');
  }
  const oldAction = walking(); oldAction.simulationVersion = 29;
  assert.equal(loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(oldAction) })).world, null, '旧29の検証中にshareLightを拒否する');
});

test('実歩行・到着32tick・移転/吸収途中の再開で重複せず、対象失効は再開後に中断する（CHECK-67）', () => {
  const world = walking(), checkpoints = [{ label: '歩行中', world: structuredClone(world) }];
  let giftAmount = null, absorbed = false;
  for (let i = 0; i < 160; i++) {
    stepWorld(world);
    const c = world.character;
    if (c.action === 'shareLight' && c.actionTicks === 0) checkpoints.push({ label: '到着', world: structuredClone(world) });
    if (c.action === 'shareLight' && c.actionTicks === 31) checkpoints.push({ label: '移転直前', world: structuredClone(world) });
    if (giftAmount === null && world.stats.lightGifts === 1) {
      giftAmount = world.flowers[0].lightReserve;
      assert.equal(giftAmount, .16);
      checkpoints.push({ label: '移転直後', world: structuredClone(world) });
    } else if (giftAmount !== null && !absorbed && world.flowers[0].lightReserve < giftAmount - .0001) {
      absorbed = true; checkpoints.push({ label: '吸収途中', world: structuredClone(world) });
    }
  }
  assert.deepEqual(checkpoints.map(c => c.label), ['歩行中', '到着', '移転直前', '移転直後', '吸収途中']);
  assert.equal(checkpoints[3].world.tick - checkpoints[1].world.tick, 32);
  assert.equal(world.stats.lightGifts, 1); assert.equal(world.diary.filter(e => e.type === 'light-gift').length, 1);
  for (const checkpoint of checkpoints) {
    const restarted = resume(checkpoint.world);
    stepWorld(restarted, world.tick - restarted.tick);
    assert.deepEqual(restarted, world, checkpoint.label);
  }
  for (const [label, change] of [
    ['消失', w => { w.flowers = []; }], ['移動', w => { w.flowers[0].x++; }],
    ['開花', w => { w.flowers[0].phase = 'bloom'; }],
    ['適性喪失', w => { w.tiles[10 * w.width + 14].wear = 1; }], ['雨', w => { w.weather = 'rain'; }],
  ]) {
    const changed = structuredClone(checkpoints[2].world); change(changed);
    const restarted = resume(changed); stepWorld(changed); stepWorld(restarted);
    assert.deepEqual(restarted, changed, label);
    assert.equal(restarted.stats.lightGifts, 0); assert.equal(restarted.character.lightTarget, null);
    assert.equal(restarted.diary.some(e => e.type === 'light-gift'), false);
  }
});

test('破損旧29/現行の正常予備を保持し、未来版の主原文を上書きしない（CHECK-08/67）', () => {
  const old = oldInspection(), rawOld = JSON.stringify(old, null, 1), expected = neutralExpected(old);
  const brokenOld = structuredClone(old); brokenOld.flowers[0].reserve = 2;
  const brokenNew = walking(); brokenNew.flowers[0].lightReserve = .17;
  for (const broken of [JSON.stringify(brokenOld), JSON.stringify(brokenNew), '{broken']) {
    const storage = memoryStorage({ [SAVE_KEY]: broken, [BACKUP_KEY]: rawOld });
    assert.equal(loadWorld(memoryStorage({ [SAVE_KEY]: broken })).world, null);
    const loaded = loadWorld(storage); assert.equal(loaded.source, 'backup'); assert.deepEqual(loaded.world, expected);
    assert.equal(storage.getItem(SAVE_KEY), broken);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true }); assert.equal(storage.getItem(BACKUP_KEY), rawOld);
  }
  for (const field of ['simulationVersion', 'version']) {
    const future = structuredClone(expected); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: rawOld });
    assert.deepEqual(loadWorld(storage).world, expected);
    assert.equal(saveWorld(expected, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), rawOld);
  }
});
