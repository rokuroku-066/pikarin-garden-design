import test from 'node:test';
import assert from 'node:assert/strict';
import { nestCarePlan, NEST_WORK_INTERVAL } from '../../src/character/nest-care.js';
import { NEST_WORK_TICKS } from '../../src/simulation/nest-furnishing.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { describeAction } from '../../src/ui/narrative.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { furnishingWorld, atNestWork, advanceCharacter } from '../support/nest-furnishing-fixtures.js';

test('改装の計画は近隣・生活の余裕・実経路・間隔を満たす時だけ作り、参照は純粋', () => {
  const world = furnishingWorld(), before = structuredClone(world);
  const plan = nestCarePlan(world);
  assert.ok(plan && plan.path.length > 0);
  assert.deepEqual(world, before);
  for (const mutate of [
    w => { w.simulationVersion = 36; }, w => { w.character.hunger = 36; },
    w => { w.character.energy = 59.9; }, w => { w.character.light = 59.9; },
    w => { w.weather = 'rain'; }, w => { w.tick = 1800; },
    w => { w.character.carrying = 'leaf'; }, w => { w.character.x = 17; },
    w => { w.character.lastNestWorkTick = w.tick - NEST_WORK_INTERVAL + 1; },
    w => { for (const [dx, dy] of [[-1,0],[1,0],[0,-1],[0,1]]) {
      tileAt(w, w.character.x + dx, w.character.y + dy).terrain = 'water';
    } },
  ]) {
    const sample = structuredClone(world); mutate(sample);
    assert.equal(nestCarePlan(sample), null);
  }
  world.character.lastNestWorkTick = world.tick - NEST_WORK_INTERVAL;
  assert.ok(nestCarePlan(world), 'ちょうど間隔を満たした時は計画できる');
});

test('自律的に縁まで歩き、24tickを完了した時だけ一部分を作る', () => {
  const world = furnishingWorld(), initial = structuredClone(world.nest.furnishings);
  const total = [world.nest.leaves, world.nest.twigs];
  advanceCharacter(world);
  assert.equal(world.character.intent, 'nestWork');
  assert.equal(world.character.action, 'walk');
  const task = world.character.nestTask;
  assert.match(describeAction(world), /寝床を整えに/);
  for (let i = 0; i < 40 && world.character.path.length; i++) {
    assert.deepEqual(world.nest.furnishings, initial);
    advanceCharacter(world);
  }
  assert.equal(world.character.action, 'nestWork');
  assert.equal(world.character.facing, 'front');
  assert.equal(world.character.actionTicks, 0);
  advanceCharacter(world, NEST_WORK_TICKS - 1);
  assert.deepEqual(world.nest.furnishings, initial);
  assert.equal(validateWorld(world).ok, true);
  advanceCharacter(world);
  assert.ok(world.nest.furnishings[task] > initial[task]);
  assert.deepEqual([world.nest.leaves, world.nest.twigs], total);
  assert.equal(world.stats.nestFurnishings, 1);
  assert.equal(world.character.nestTask, null);
  advanceCharacter(world);
  assert.equal(world.stats.nestFurnishings, 1);
});

test('全7工程は到着後の実作業と事実の表示に対応する', () => {
  const words = { pillow: /枕/, mat: /入口/, frame: /枝/, decor: /飾/, fluff: /ふかふか/,
    align: /並び/, reclaim: /戻/ };
  for (const task of Object.keys(words)) {
    const world = furnishingWorld();
    Object.assign(world.nest.furnishings, { pillow: .2, mat: .16, frame: .3, loft: .8, order: .8 });
    if (task === 'fluff') world.nest.furnishings.loft = .1;
    if (task === 'align') world.nest.furnishings.order = .2;
    if (task === 'reclaim') Object.assign(world.nest.furnishings, { decor: .16, order: .1 });
    atNestWork(world, task, NEST_WORK_TICKS - 1);
    assert.match(describeAction(world), words[task]);
    const before = structuredClone(world.nest.furnishings);
    advanceCharacter(world);
    assert.notDeepEqual(world.nest.furnishings, before, task);
    assert.equal(world.stats.nestFurnishings + world.stats.nestTendings, 1, task);
    assert.equal(world.character.nestTask, null);
    assert.equal(validateWorld(world).ok, true, task);
  }
});

test('空腹・疲労・受光不足・雨・夜の中断では完成直前でも部位を増やさない', () => {
  for (const mutate of [
    w => { w.character.hunger = 48; }, w => { w.character.energy = 24; },
    w => { w.character.light = 40; }, w => { w.weather = 'rain'; },
    w => { w.tick = 1800; },
  ]) {
    const world = atNestWork(furnishingWorld(), 'pillow', NEST_WORK_TICKS - 1);
    mutate(world); const initial = structuredClone(world.nest.furnishings);
    advanceCharacter(world);
    assert.deepEqual(world.nest.furnishings, initial);
    assert.equal(world.stats.nestFurnishings, 0);
    assert.equal(world.character.nestTask, null);
    assert.notEqual(world.character.intent, 'nestWork');
  }
});

test('到着後の材料不足・足場の変化で中断し、寝床から離れた場所では完成しない', () => {
  for (const mutate of [
    w => { w.nest.leaves = .1; },
    w => { tileAt(w, w.nest.x, w.nest.y).terrain = 'water'; },
    w => { w.character.x++; },
  ]) {
    const world = atNestWork(furnishingWorld(), 'pillow', NEST_WORK_TICKS - 1);
    mutate(world); const before = structuredClone(world.nest.furnishings);
    advanceCharacter(world);
    assert.deepEqual(world.nest.furnishings, before);
    assert.equal(world.character.nestTask, null);
    assert.equal(world.stats.nestFurnishings, 0);
  }
});

test('寝床での実睡眠だけが葉をつぶし、材料は減らさない', () => {
  for (const away of [false, true]) {
    const world = furnishingWorld();
    Object.assign(world.character, { x: world.nest.x + Number(away), y: world.nest.y,
      action: 'sleep', intent: 'sleep', energy: 40,
      target: { x: world.nest.x + Number(away), y: world.nest.y }, path: [] });
    const before = world.nest.furnishings.loft, total = world.nest.leaves;
    advanceCharacter(world, 24);
    assert.equal(world.nest.leaves, total);
    assert.equal(world.nest.furnishings.loft < before, !away);
  }
});
