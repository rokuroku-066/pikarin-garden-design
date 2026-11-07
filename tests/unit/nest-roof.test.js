import test from 'node:test';
import assert from 'node:assert/strict';
import { tileAt } from '../../src/simulation/spatial.js';
import { completeRelocation, updateNestComfort } from '../../src/simulation/homes.js';
import { FURNISHING_CAPACITY, NEST_WORK_TICKS, baseNestMaterials, furnishingsOf,
  canDoNestTask, nextNestTask, completeNestTask, nestRoofProtection,
  removeNestMaterial, weatherNest, flattenNest } from '../../src/simulation/nest-furnishing.js';
import { describeAction } from '../../src/ui/narrative.js';
import { furnishingWorld, atNestWork, advanceCharacter } from '../support/nest-furnishing-fixtures.js';

const close = (actual, expected, label = '') => assert.ok(Math.abs(actual - expected) < 1e-10,
  `${label}: ${actual} ≈ ${expected}`);
function garden() {
  const world = furnishingWorld();
  world.simulationVersion = 38;
  world.nest.leaves = world.nest.twigs = 2.4;
  Object.assign(world.nest.furnishings, FURNISHING_CAPACITY, { roof: 0, loft: .8, order: .8 });
  return world;
}
function covered() {
  const world = garden();
  world.nest.furnishings.roof = .48;
  return world;
}

test('CHECK-89: 骨組みと敷面の実材を残す時だけ屋根を葺き、微量不足では再作業しない', () => {
  const world = garden();
  assert.equal(canDoNestTask(world, 'roof'), true);
  world.nest.furnishings.frame = .239;
  assert.equal(canDoNestTask(world, 'roof'), false);
  world.nest.furnishings.frame = .24;
  assert.equal(canDoNestTask(world, 'roof'), true);
  const f = world.nest.furnishings;
  world.nest.leaves = f.pillow + f.decor + .55;
  assert.equal(canDoNestTask(world, 'roof'), false);
  world.nest.leaves += .01;
  assert.equal(canDoNestTask(world, 'roof'), true);
  world.nest.twigs = f.frame + f.mat + .239;
  assert.equal(canDoNestTask(world, 'roof'), false);
  world.nest.twigs += .001;
  assert.equal(canDoNestTask(world, 'roof'), true);
  world.nest.leaves = 2.4;
  f.roof = .441;
  assert.equal(canDoNestTask(world, 'roof'), false);
  f.roof = .44;
  assert.equal(canDoNestTask(world, 'roof'), true);
});

test('CHECK-89: 基本部位の後に屋根を6回で作り、総材・敷面・乱数・ふくらみを増やさない', () => {
  const world = garden(), amounts = [world.nest.leaves, world.nest.twigs], rng = world.rngState;
  const f = world.nest.furnishings;
  f.pillow = .16;
  assert.equal(nextNestTask(world), 'pillow');
  f.pillow = .32; f.decor = 0; f.loft = .1; f.order = .2;
  for (let i = 0; i < 6; i++) {
    assert.equal(nextNestTask(world), 'roof');
    assert.equal(completeNestTask(world, 'roof'), true);
    assert.deepEqual([world.nest.leaves, world.nest.twigs], amounts);
    assert.ok(baseNestMaterials(world.nest).leaves >= .48);
    close(f.loft, .1);
  }
  close(f.roof, .48);
  assert.equal(canDoNestTask(world, 'roof'), false);
  assert.equal(nextNestTask(world), 'decor');
  assert.equal(world.stats.nestFurnishings, 6);
  assert.match(world.diary.at(-1).text, /葉の屋根/);
  assert.equal(world.rngState, rng);
});

test('CHECK-89: 屋根作りは縁まで実歩行し、到着から24tickを終えた時だけ配分する', () => {
  const world = garden();
  advanceCharacter(world);
  assert.equal(world.character.nestTask, 'roof');
  assert.equal(world.character.action, 'walk');
  for (let i = 0; i < 50 && world.character.path.length; i++) {
    assert.equal(world.nest.furnishings.roof, 0);
    advanceCharacter(world);
  }
  assert.equal(world.character.action, 'nestWork');
  assert.equal(world.character.actionTicks, 0);
  assert.match(describeAction(world), /屋根を葺いて/);
  advanceCharacter(world, NEST_WORK_TICKS - 1);
  assert.equal(world.nest.furnishings.roof, 0);
  advanceCharacter(world);
  close(world.nest.furnishings.roof, .08);
  assert.equal(world.character.nestTask, null);
  assert.equal(world.stats.nestFurnishings, 1);
});

test('CHECK-89: 屋根は完成直前の雨・空腹・疲労・光不足・夜・骨組み/材料不足で増えない', () => {
  for (const mutate of [
    w => { w.weather = 'rain'; }, w => { w.character.hunger = 48; },
    w => { w.character.energy = 24; }, w => { w.character.light = 40; },
    w => { w.tick = 1800; }, w => { w.nest.furnishings.frame = .23; },
    w => { w.nest.leaves = .5; },
    w => { tileAt(w, w.nest.x, w.nest.y).terrain = 'water'; },
  ]) {
    const world = atNestWork(garden(), 'roof', NEST_WORK_TICKS - 1);
    mutate(world);
    advanceCharacter(world);
    assert.equal(world.nest.furnishings.roof, 0);
    assert.equal(world.stats.nestFurnishings, 0);
    assert.equal(world.character.nestTask, null);
  }
});

test('CHECK-89: 覆いと支えの実量から最大60%の防雨率を純粋に求め、旧37は使わない', () => {
  const world = covered(), before = structuredClone(world);
  close(nestRoofProtection(world), .6);
  assert.deepEqual(world, before);
  world.nest.furnishings.roof = .24;
  close(nestRoofProtection(world), .3);
  world.nest.furnishings.frame = .12;
  close(nestRoofProtection(world), .15);
  world.nest.furnishings.frame = 0;
  assert.equal(nestRoofProtection(world), 0);
  world.nest.furnishings.frame = .48;
  world.nest.leaves = 0;
  assert.equal(nestRoofProtection(world), 0);
  const legacy = covered(); legacy.simulationVersion = 37;
  assert.equal(nestRoofProtection(legacy), 0);
  assert.equal(canDoNestTask(legacy, 'roof'), false);
  assert.equal(furnishingsOf(legacy.nest, 37).roof, 0);
});

test('CHECK-89: 屋根は内部の雨追加風化だけを抑え、屋根/外飾りの損失と土還元を二重に数えない', () => {
  for (const weather of ['sunny', 'rain']) {
    const world = covered(); world.weather = weather;
    const nest = world.nest, before = structuredClone(nest), base = baseNestMaterials(nest);
    const tile = tileAt(world, nest.x, nest.y), soil = tile.fertility, rng = world.rngState;
    tile.puddle = .8;
    const leafRate = weather === 'rain' ? .00055 : .00016;
    const innerLeaf = weather === 'rain' ? .00016 + (.00055 - .00016) * .4 : .00016;
    const innerTwig = weather === 'rain' ? .00005 + (.00015 - .00005) * .4 : .00005;
    const leafLoss = (innerLeaf * (base.leaves + .32 * 1.1) + leafRate * (.16 * 1.3 + .48 * 1.5)) / 2.4;
    const twigLoss = innerTwig * (base.twigs + .24 * .6 + .48 * .25) / 2.4;
    weatherNest(world, nest);
    close(before.leaves - nest.leaves, leafLoss);
    close(before.twigs - nest.twigs, twigLoss);
    close(nest.furnishings.roof, .48 - leafRate * .48 / 2.4 * 1.5);
    close(nest.furnishings.decor, .16 - leafRate * .16 / 2.4 * 1.3);
    close(nest.furnishings.loft, .8 - (weather === 'rain' ? .004 * .4 : 0));
    close(nest.furnishings.order, .8 - (weather === 'rain' ? .003 * .4 : 0));
    close(tile.fertility - soil, (leafLoss + twigLoss) * .06);
    assert.equal(tile.puddle, .8);
    assert.equal(nest.dampExposure, before.dampExposure);
    assert.equal(world.rngState, rng);
    assert.ok(innerLeaf >= .00016 && innerTwig >= .00005);
  }
});

test('CHECK-89: 屋根に配分した葉は敷き葉の快適さや手入れの対象へ二重加算しない', () => {
  const world = garden();
  world.nest.leaves = .8; world.nest.twigs = .8;
  world.nest.furnishings.decor = 0;
  updateNestComfort(world); const bare = world.nest.comfort;
  world.nest.leaves += .48; world.nest.furnishings.roof = .48;
  updateNestComfort(world); close(world.nest.comfort, bare);
  world.nest.leaves = .48;
  Object.assign(world.nest.furnishings, { pillow: 0, roof: .48, loft: .8 });
  assert.equal(canDoNestTask(world, 'fluff'), false);
  Object.assign(world.character, { x: world.nest.x, y: world.nest.y, action: 'sleep' });
  flattenNest(world);
  close(world.nest.furnishings.loft, .8);
});

test('CHECK-89: 屋根の下だけ雨による身体の濡れを抑え、雨以外の乾燥は変えない', () => {
  for (const weather of ['rain', 'sunny']) for (const away of [false, true]) {
    const world = covered(); world.weather = weather;
    Object.assign(world.character, { x: world.nest.x + Number(away), y: world.nest.y,
      action: 'sleep', intent: 'sleep', target: { x: world.nest.x + Number(away), y: world.nest.y },
      actionTicks: 3, energy: 40, wetness: .5, path: [] });
    const comparison = structuredClone(world);
    comparison.nest.furnishings.roof = 0;
    advanceCharacter(world); advanceCharacter(comparison);
    const expected = weather === 'rain' && !away ? .0003 * .6 : 0;
    close(comparison.character.wetness - world.character.wetness, expected);
  }
});

test('CHECK-89: 近い使える屋根を雨宿り先に選び、薄い/遠い/到達不能な屋根と食事は区別する', () => {
  for (const kind of ['covered', 'thin', 'far', 'blocked', 'hungry']) {
    const world = covered(); world.weather = 'rain';
    world.trees = [{ id: 1, x: 13, y: 10, growth: 1, vitality: 1, fruit: 2 }];
    if (kind === 'thin') world.nest.furnishings.roof = .23;
    if (kind === 'far') world.character.x = 17;
    if (kind === 'blocked') for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      tileAt(world, world.nest.x + dx, world.nest.y + dy).terrain = 'water';
    }
    if (kind === 'hungry') world.character.hunger = 50;
    advanceCharacter(world);
    if (kind === 'hungry') {
      assert.equal(world.character.intent, 'forage');
      assert.equal(world.character.target.x, 13);
    } else {
      assert.equal(world.character.intent, 'shelter');
      assert.equal(world.character.target.x, kind === 'covered' ? 10 : 13, kind);
    }
  }
});

test('CHECK-89: 移転で屋根を旧居へ残し、実在する旧居再利用/回収だけで材料が移る', () => {
  const world = covered(), original = structuredClone(world.nest.furnishings);
  world.nest.dampExposure = .8;
  Object.assign(world.character, { x: 14, y: 10, path: [], intent: 'relocate', target: { x: 14, y: 10 } });
  assert.equal(completeRelocation(world), true);
  const old = world.abandonedNests[0];
  assert.deepEqual(old.furnishings, original);
  assert.equal(world.nest.furnishings.roof, 0);
  close(removeNestMaterial(old, 'leaf', .16), .16);
  close(old.furnishings.roof, .48 * 2.24 / 2.4);
  close(removeNestMaterial(old, 'twig', 2.4), 2.4);
  assert.equal(nestRoofProtection(world, old), 0);
  world.nest.dampExposure = .8;
  Object.assign(world.character, { x: old.x, y: old.y, target: { x: old.x, y: old.y } });
  const reclaimed = structuredClone(old);
  assert.equal(completeRelocation(world), true);
  assert.deepEqual(world.nest.furnishings, reclaimed.furnishings);
  assert.notEqual(world.nest.furnishings, old.furnishings);
  close(removeNestMaterial(world.nest, 'leaf', 3), 2.24);
  assert.equal(world.nest.furnishings.roof, 0);
  assert.equal(world.nest.leaves, 0);
});
