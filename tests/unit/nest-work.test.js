import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { nestBuildingPlan, isNestBuildingPoint } from '../../src/character/nest-work.js';
import { woodcuttingPlan } from '../../src/character/woodcutting.js';

const HOME = { x: 10, y: 10 }, NORTH = { x: 10, y: 9 }, BUNDLE = .16;
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≈ ${expected}`);
const materialFields = kind => kind === 'leaf' ? ['leaves', 'litter'] : ['twigs', 'twigs'];

function garden(version = 28) {
  const world = createWorld({ seed: '寝床の縁で組み込む', season: 'spring' });
  world.simulationVersion = version; world.tick = 601; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: .5, moisture: .5, fertility: .4, shade: 0, wear: 0, visits: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  world.trees = []; world.deadwood = []; world.bushes = []; world.flowers = []; world.seeds = [];
  world.abandonedNests = [];
  Object.assign(world.nest, HOME, { leaves: 0, twigs: 2.4, repairs: 0, dampExposure: 0 });
  Object.assign(world.character, HOME, { previousX: HOME.x, previousY: HOME.y, facing: 'back',
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, cutTarget: null,
    hunger: 15, energy: 95, light: 95, wetness: 0, memory: [], experiences: [],
    inspectKind: null, inspectFlowerId: null, lastBuildTick: 0, lastLeisureTick: world.tick });
  updateNestComfort(world);
  return world;
}

function advance(world, count = 1) {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
}
function until(world, condition, limit = 160) {
  for (let i = 0; i < limit && !condition(); i++) advance(world);
  assert.ok(condition(), `${limit}tick以内に実工程が進む`);
}
function carrying(world, point = NORTH) {
  Object.assign(world.character, point, { previousX: point.x, previousY: point.y,
    action: 'build', intent: 'build', target: { ...point }, path: [], actionTicks: 23,
    carrying: 'leaf', materialKind: 'leaf', carryingFrom: { x: 12, y: 10 } });
}

test('計算28の新規組み込みは実経路で北を優先し、旧27は中心を保つ（CHECK-61）', () => {
  for (const version of [27, 28]) {
    const world = garden(version), before = structuredClone(world);
    const target = version >= 28 ? NORTH : HOME;
    assert.deepEqual(nestBuildingPlan(world), { target, path: findPath(world, world.character, target) });
    assert.equal(isNestBuildingPoint(world, HOME), true);
    assert.equal(isNestBuildingPoint(world, NORTH), version >= 28);
    for (const point of [{ x: 9, y: 10 }, { x: 11, y: 10 }, { x: 10, y: 11 }, { x: 10, y: 8 }]) {
      assert.equal(isNestBuildingPoint(world, point), false);
    }
    assert.deepEqual(world, before, '計画の参照は世界・乱数を変えない');
  }
  const already = garden(); Object.assign(already.character, NORTH);
  assert.deepEqual(nestBuildingPlan(already), { target: NORTH, path: [] });
});

test('北が水/地図外なら中心へ戻り、寝床が水または到達不能なら計画しない', () => {
  const water = garden(); tileAt(water, NORTH.x, NORTH.y).terrain = 'water';
  assert.deepEqual(nestBuildingPlan(water), { target: HOME, path: [] });
  assert.equal(isNestBuildingPoint(water, NORTH), false);
  const edge = garden(); edge.nest.y = 0;
  const plan = nestBuildingPlan(edge);
  assert.deepEqual(plan.target, { x: HOME.x, y: 0 }); assert.deepEqual(plan.path.at(-1), plan.target);
  const invalid = garden(); tileAt(invalid, HOME.x, HOME.y).terrain = 'water';
  assert.equal(nestBuildingPlan(invalid, NORTH), null);
  assert.equal(isNestBuildingPoint(invalid, NORTH), false, '水の寝床へ隣から遠隔で組み込まない');
  const isolated = garden(); Object.assign(isolated.character, { x: 8, y: 10 });
  for (let y = 0; y < isolated.height; y++) tileAt(isolated, 9, y).terrain = 'water';
  assert.equal(nestBuildingPlan(isolated), null);
  Object.assign(isolated.character, { carrying: 'leaf', materialKind: 'leaf', carryingFrom: { x: 8, y: 9 } });
  advance(isolated);
  assert.equal(isolated.character.carrying, null); assert.equal(isolated.stats.nestBuilds, 0);
  close(tileAt(isolated, 8, 10).litter, BUNDLE); assert.equal(isolated.nest.leaves, 0);
});

test('実採取した葉/枝を四方向から北へ運び、到着後だけ前を向いて24tickで一束を移す', () => {
  for (const kind of ['leaf', 'twig']) for (const source of [
    { x: 10, y: 8 }, { x: 11, y: 9 }, { x: 9, y: 9 }, HOME,
  ]) {
    const world = garden(), [nestField, groundField] = materialFields(kind);
    world.nest.leaves = world.nest.twigs = 2.4; world.nest[nestField] = 0;
    tileAt(world, source.x, source.y)[groundField] = .32;
    advance(world); assert.equal(world.character.intent, 'gather');
    until(world, () => world.character.carrying === kind);
    close(tileAt(world, source.x, source.y)[groundField], .16);
    assert.deepEqual(world.character.carryingFrom, source);
    assert.equal(world.character.intent, 'build'); assert.deepEqual(world.character.target, NORTH);
    assert.deepEqual(world.character.path, [NORTH]);
    assert.equal(world.nest[nestField], 0, '所持中は寝床を増やさない');
    until(world, () => world.character.action === 'build');
    assert.deepEqual({ x: world.character.x, y: world.character.y }, NORTH);
    assert.equal(world.character.facing, 'front'); assert.equal(world.character.actionTicks, 0);
    assert.ok(tileAt(world, NORTH.x, NORTH.y).visits > 0, '描画補正ではなく実際に歩く');
    advance(world, 23); assert.equal(world.nest[nestField], 0); assert.equal(world.character.carrying, kind);
    advance(world); close(world.nest[nestField], BUNDLE);
    assert.equal(world.character.carrying, null); assert.equal(world.stats.nestBuilds, 1);
    assert.equal(world.stats.materialsGathered, 1);
    close(world.nest[nestField] + tileAt(world, source.x, source.y)[groundField], .32);
  }
});

test('旧中心への歩行/作業計画を北へ替えず、中心の向きと経過を保って完了する', () => {
  const walking = garden(); carrying(walking, { x: 11, y: 10 });
  Object.assign(walking.character, { action: 'walk', target: { ...HOME }, path: [{ ...HOME }], actionTicks: 0 });
  advance(walking);
  assert.deepEqual(walking.character.target, HOME); assert.equal(walking.character.path.length, 0);
  assert.equal(walking.character.facing, 'left'); assert.equal(walking.character.actionTicks, 0);
  advance(walking, 24); close(walking.nest.leaves, BUNDLE); assert.equal(walking.character.facing, 'left');
  for (const version of [27, 28]) {
    const working = garden(version); carrying(working, HOME);
    Object.assign(working.character, { actionTicks: 11, facing: 'back' });
    advance(working, 12); assert.equal(working.nest.leaves, 0); assert.equal(working.character.actionTicks, 23);
    advance(working); close(working.nest.leaves, BUNDLE); assert.equal(working.character.facing, 'back');
  }
  const old = garden(27); carrying(old, { x: 11, y: 10 });
  Object.assign(old.character, { action: 'explore', intent: 'explore', target: null, actionTicks: 0 });
  advance(old); assert.deepEqual(old.character.target, HOME);
});

test('北での空腹/雨/満床は足元へ一度だけ返し、一束分の空きと実所持を守る', () => {
  for (const reason of ['hunger', 'rain', 'full', 'water-home']) {
    const world = garden(); carrying(world);
    if (reason === 'hunger') world.character.hunger = 48;
    if (reason === 'rain') world.weather = 'rain';
    if (reason === 'full') world.nest.leaves = 2.4;
    if (reason === 'water-home') tileAt(world, HOME.x, HOME.y).terrain = 'water';
    const amount = world.nest.leaves;
    advance(world);
    assert.equal(world.stats.nestBuilds, 0); assert.equal(world.nest.leaves, amount);
    assert.equal(world.character.carrying, null); close(tileAt(world, NORTH.x, NORTH.y).litter, BUNDLE);
    assert.equal(tileAt(world, HOME.x, HOME.y).litter, 0);
    advance(world); close(tileAt(world, NORTH.x, NORTH.y).litter, BUNDLE);
  }
  const exact = garden(); carrying(exact); exact.nest.leaves = 2.24;
  advance(exact); assert.equal(exact.nest.leaves, 2.4); assert.equal(exact.stats.nestBuilds, 1);
  const empty = garden(); carrying(empty); empty.character.carrying = null;
  advance(empty); assert.equal(empty.nest.leaves, 0); assert.equal(empty.stats.nestBuilds, 0);
  const far = garden(); carrying(far, { x: 10, y: 8 });
  advance(far); assert.equal(far.nest.leaves, 0); assert.equal(far.stats.nestBuilds, 0);
  assert.equal(far.character.carrying, 'leaf'); assert.deepEqual(far.character.target, NORTH);
});

test('旧居回収は北までの帰路を空腹予算へ含め、旧27と中心への代替は従来の予算を保つ', () => {
  for (const mode of ['north', 'legacy', 'water']) {
    const world = garden(mode === 'legacy' ? 27 : 28);
    world.abandonedNests = [{ x: 12, y: 10, leaves: .32, twigs: 0 }];
    world.character.hunger = 46.25;
    if (mode === 'water') tileAt(world, NORTH.x, NORTH.y).terrain = 'water';
    advance(world);
    if (mode === 'north') {
      assert.notEqual(world.character.intent, 'gather'); assert.equal(world.stats.materialsGathered, 0);
    } else {
      assert.equal(world.character.gatherSource, 'abandonedNest');
      until(world, () => world.stats.nestBuilds === 1);
      assert.ok(world.character.hunger < 48); close(world.nest.leaves, BUNDLE);
    }
  }
});

function cuttingGarden(version = 28) {
  const world = garden(version); world.nest.leaves = .8; world.nest.twigs = 0;
  world.trees = [
    { id: 100, x: 15, y: 10, growth: .6, fruit: 0, shape: 127, vitality: .7, exhaustion: .6 },
    { id: 101, x: 12, y: 8, growth: 1, fruit: 2, shape: 23, vitality: 1, exhaustion: .1 },
    { id: 102, x: 12, y: 12, growth: 1, fruit: 2, shape: 49, vitality: 1, exhaustion: .1 },
  ];
  for (const tree of world.trees) initializeTreeStructure(tree);
  world.nextTreeId = 103;
  return world;
}

test('伐採と既存枝の比較は同じ北帰路を使い、伐採後も有限な一束を北で組み込む', () => {
  for (const source of ['ground', 'abandonedNest']) {
    const world = cuttingGarden();
    // 往路は双方2歩。中心帰路では同点だが、北の既存枝は北足場へ1歩で戻れる。
    if (source === 'ground') tileAt(world, 10, 8).twigs = BUNDLE;
    else world.abandonedNests = [{ x: 10, y: 8, leaves: 0, twigs: BUNDLE }];
    assert.equal(woodcuttingPlan(world), null);
    advance(world); assert.equal(world.character.intent, 'gather');
    assert.deepEqual(world.character.target, { x: 10, y: 8 });
  }
  const legacy = cuttingGarden(27), north = cuttingGarden();
  legacy.character.hunger = north.character.hunger = 45.01;
  assert.ok(woodcuttingPlan(legacy)); assert.equal(woodcuttingPlan(north), null, '北までの追加帰路を見積もる');
  const world = cuttingGarden(); advance(world);
  assert.equal(world.character.intent, 'chop');
  until(world, () => world.character.action === 'chop');
  advance(world, 48);
  assert.equal(world.stats.treesFelled, 1); assert.equal(world.character.carrying, 'twig');
  assert.deepEqual(world.character.target, NORTH); assert.equal(world.nest.twigs, 0);
  until(world, () => world.character.action === 'build');
  assert.equal(world.character.facing, 'front'); advance(world, 24);
  close(world.nest.twigs, BUNDLE); assert.equal(world.stats.nestBuilds, 1);
  close(world.nest.twigs + world.deadwood[0].remaining * world.deadwood[0].growth * .45, .6 * .45);
});
