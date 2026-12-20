import test from 'node:test';
import assert from 'node:assert/strict';
import { mealPose } from '../../src/character/meal-pose.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { saveWorld, loadWorld, validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function meal() {
  const world = createWorld({ seed: 'meal-pose-boundaries' });
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, puddle: 0 });
  world.tick = 601; world.weather = 'sunny';
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 11,
    action: 'eat', intent: 'carry', facing: 'back', target: { x: 10, y: 10 }, path: [],
    actionTicks: 0, moveCooldown: 0, carrying: 'fruit', carryingFrom: { x: 12, y: 11 },
    materialKind: null, gatherSource: null, cutTarget: null, inspectKind: null, inspectFlowerId: null,
    hunger: 50, energy: 90, light: 90, wetness: 0, lastDecisionTick: 601 });
  return world;
}

function relocate(world, x, y) {
  Object.assign(world.character, { x, y, target: { x, y } });
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}

test('到着した背面の実食事0〜23tickだけ横顔を返す（CHECK-64）', () => {
  for (const facing of ['front', 'right', 'back', 'left']) for (const actionTicks of [0, 1, 23]) {
    const world = meal(); Object.assign(world.character, { facing, actionTicks });
    const before = structuredClone(world);
    assert.deepEqual(mealPose(world), facing === 'back' ? { facing: 'right' } : null);
    assert.deepEqual(world, before);
  }
  for (const change of [
    { action: 'carry' }, { action: 'forage' }, { intent: 'forage' }, { carrying: null }, { carrying: 'leaf' },
    { target: null }, { target: { x: 10, y: 11 } }, { path: [{ x: 10, y: 10 }] },
    { path: undefined }, { path: {} },
    ...[-1, 24, 25, 0.5, NaN, Infinity, undefined, null, '0'].map(actionTicks => ({ actionTicks })),
  ]) {
    const world = meal(); Object.assign(world.character, change);
    assert.equal(mealPose(freeze(world)), null, JSON.stringify(change));
  }
  for (const world of [undefined, null, {}, { character: null }]) assert.equal(mealPose(world), null);
});

test('左右2セルの連続陸地を使い、岸・端・同点では安定した側へ向く', () => {
  const cases = [
    ['右1セルが水', world => { tileAt(world, 11, 10).terrain = 'water'; }, 'left'],
    ['左1セルが水', world => { tileAt(world, 9, 10).terrain = 'water'; }, 'right'],
    ['右2セル目が水', world => { tileAt(world, 12, 10).terrain = 'water'; }, 'left'],
    ['左2セル目が水', world => { tileAt(world, 8, 10).terrain = 'water'; }, 'right'],
    ['左3セル目は範囲外', world => { tileAt(world, 7, 10).terrain = 'water'; }, 'right'],
    ['両1セル目が水なら先を数えない', world => {
      tileAt(world, 9, 10).terrain = 'water'; tileAt(world, 11, 10).terrain = 'water';
      tileAt(world, 12, 10).terrain = 'water';
    }, 'right'],
    ['左端', world => relocate(world, 0, 10), 'right'],
    ['右端', world => relocate(world, world.width - 1, 10), 'left'],
    ['上端の左半分', world => relocate(world, 8, 0), 'right'],
    ['下端の右半分', world => relocate(world, 30, world.height - 1), 'left'],
    ['中央の左セル', world => relocate(world, world.width / 2 - 1, 10), 'right'],
    ['中央の右セル', world => relocate(world, world.width / 2, 10), 'left'],
  ];
  for (const [name, change, facing] of cases) {
    const world = meal(); change(world);
    assert.deepEqual(mealPose(freeze(world)), { facing }, name);
  }
  // 奇数幅の中央同点を明示した、描画姿勢だけの小地図。
  const central = { width: 5, height: 3, tiles: Array.from({ length: 15 }, () => ({ terrain: 'land' })),
    character: { ...meal().character, x: 2, y: 1, target: { x: 2, y: 1 } } };
  assert.deepEqual(mealPose(freeze(central)), { facing: 'right' });
});

test('植物・水量・天候・食事内の時刻が変わっても向きを再選択せず入力を変えない', () => {
  const source = meal(); tileAt(source, 12, 10).terrain = 'water';
  const before = JSON.stringify(source); freeze(source);
  for (let i = 0; i < 8; i++) assert.deepEqual(mealPose(source), { facing: 'left' });
  assert.equal(JSON.stringify(source), before);
  for (const actionTicks of [0, 1, 12, 23]) {
    const world = structuredClone(source); world.tick += actionTicks;
    world.character.actionTicks = actionTicks; world.weather = 'rain';
    world.trees = []; world.bushes = []; world.flowers = [];
    for (const tile of world.tiles) Object.assign(tile, { shade: 1, puddle: 1, grass: 0 });
    assert.deepEqual(mealPose(freeze(world)), { facing: 'left' });
  }
});

test('食事途中の保存再開で同じ向きを復元し、別世界の向きを持ち越さない', () => {
  for (const actionTicks of [0, 12, 23]) {
    const world = meal(); world.tick += actionTicks; world.character.actionTicks = actionTicks;
    assert.deepEqual(validateWorld(world), { ok: true });
    const before = structuredClone(world), storage = memoryStorage();
    assert.equal(saveWorld(world, storage).ok, true);
    const restored = loadWorld(storage).world;
    assert.deepEqual(restored, before); assert.deepEqual(world, before);
    assert.deepEqual(mealPose(restored), mealPose(world));
    const other = meal(); relocate(other, 30, 10);
    assert.deepEqual(mealPose(other), { facing: 'left' });
    assert.deepEqual(mealPose(restored), { facing: 'right' });
    for (let i = 0; i < 30; i++) {
      stepWorld(world); stepWorld(restored);
      mealPose(restored);
      assert.deepEqual(restored, world, `${actionTicks}tickからの再開 ${i + 1}`);
    }
  }
});

test('姿勢を毎tick繰り返し求めても24tickで一度食べ、同じ場所に種を残す', () => {
  const control = meal(), viewed = structuredClone(control);
  const meals = control.stats.meals, seeds = control.stats.seedsDropped;
  for (let tick = 0; tick < 24; tick++) {
    assert.equal(viewed.character.carrying, 'fruit');
    assert.equal(viewed.stats.meals, meals);
    for (let redraw = 0; redraw < 6; redraw++) assert.ok(mealPose(viewed));
    stepWorld(control); stepWorld(viewed);
    assert.deepEqual(viewed, control, `食事 ${tick + 1}tick`);
  }
  assert.equal(viewed.character.carrying, null);
  assert.equal(mealPose(viewed), null);
  assert.equal(viewed.stats.meals, meals + 1);
  assert.equal(viewed.stats.seedsDropped, seeds + 1);
  assert.deepEqual({ x: viewed.seeds.at(-1).x, y: viewed.seeds.at(-1).y }, { x: 10, y: 10 });
});
