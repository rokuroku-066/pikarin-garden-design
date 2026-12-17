import test from 'node:test';
import assert from 'node:assert/strict';

import { stepWorld } from '../../src/simulation/world.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY } from '../../src/persistence/storage.js';
import { flowerLightGarden } from '../support/flower-light-fixtures.js';
import { memoryStorage } from '../support/memory-storage.js';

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
  assert.deepEqual(loaded.world, world);
  assert.equal(storage.getItem(SAVE_KEY), raw);
  return loaded.world;
}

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
