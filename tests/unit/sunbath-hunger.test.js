import test from 'node:test';
import assert from 'node:assert/strict';
import { stepCharacter } from '../../src/character/behavior.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { hungrySunbath } from '../support/sunbath-hunger-fixtures.js';

const advance = (world, count = 1) => {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
};
const fresh = overrides => hungrySunbath({ action: 'explore', intent: 'explore', target: null,
  path: [], actionTicks: 0, ...overrides });

test('空腹で日光浴を終えたら既知の実へ歩き、採取・食事の後に光回復へ戻れる（CHECK-79）', () => {
  const world = hungrySunbath();
  assert.deepEqual(validateWorld(world), { ok: true });
  advance(world);
  assert.equal(world.character.intent, 'forage');
  assert.deepEqual(world.character.target, { x: 11, y: 10 });
  assert.equal(world.character.path.length, 1);
  const firstDecision = world.character.lastDecisionTick;
  advance(world);
  assert.equal(world.character.lastDecisionTick, firstDecision, '毎tickの同じ再計画をしない');
  let ate = false, collectedAfterMeal = false;
  for (let i = 0; i < 1600; i++) {
    const previousLight = world.character.light;
    advance(world);
    if (world.stats.meals > 0) ate = true;
    if (ate && world.character.action === 'sunbathe' && world.character.light > previousLight) collectedAfterMeal = true;
  }
  assert.ok(ate && world.stats.fruitHarvested >= 1);
  assert.ok(collectedAfterMeal, '採食後に身体条件に応じて受光できる');
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('同tickの身体更新後の空腹83と光28で、新規日光浴と採食を切り替える', () => {
  for (const [hunger, light, intent] of [
    [82.96, 20, 'sunbathe'], [82.98, 20, 'forage'],
    [82, 28.01, 'sunbathe'], [82, 28.03, 'forage'],
  ]) {
    const world = fresh({ hunger, light }); advance(world);
    assert.equal(world.character.intent, intent, `入力hunger=${hunger},light=${light}`);
    assert.equal(world.character.hunger >= 83, hunger >= 82.98);
  }
  const ending = hungrySunbath({ hunger: 82.99 }); advance(ending);
  assert.ok(ending.character.hunger >= 83);
  assert.equal(ending.character.intent, 'forage');
});

test('実が不明・到達不能なら探索し、果実所持と緊急睡眠は先に扱う', () => {
  for (const blocked of [false, true]) {
    const world = hungrySunbath();
    if (blocked) {
      world.trees[0].x = 12;
      for (const [x, y] of [[11, 10], [13, 10], [12, 9], [12, 11]]) {
        world.tiles[y * world.width + x].terrain = 'water';
      }
    } else world.trees[0].fruit = 0;
    assert.deepEqual(validateWorld(world), { ok: true });
    advance(world);
    assert.equal(world.character.intent, 'explore');
  }
  const fruit = fresh({ carrying: 'fruit', carryingFrom: { x: 11, y: 10 } });
  advance(fruit); assert.equal(fruit.character.intent, 'carry');
  const tired = fresh({ energy: 24 }); advance(tired);
  assert.equal(tired.character.intent, 'sleep');
  const night = fresh({ energy: 70 }); night.tick = 1800; advance(night);
  assert.equal(night.character.intent, 'sleep');
});

test('計算34以下では強い空腹時の旧選択を維持し、計算35の変更境界以外は旧新が一致する', () => {
  const old = hungrySunbath(); old.simulationVersion = 34;
  advance(old, 8);
  assert.equal(old.character.intent, 'sunbathe');
  assert.equal(old.character.lastDecisionTick, old.tick);
  for (const overrides of [{ hunger: 20 }, { light: 40 }, { hunger: 20, light: 80 }]) {
    const current = fresh(overrides), previous = structuredClone(current);
    current.simulationVersion = 35;
    previous.simulationVersion = 34;
    advance(current, 40); advance(previous, 40);
    previous.simulationVersion = current.simulationVersion;
    assert.deepEqual(current, previous);
  }
});
