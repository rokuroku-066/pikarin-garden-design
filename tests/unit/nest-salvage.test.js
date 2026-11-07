import test from 'node:test';
import assert from 'node:assert/strict';
import { NEST_MATERIAL_CAPACITY } from '../../src/core/config.js';
import { createWorld } from '../../src/simulation/world.js';
import { updateAbandonedNests, updateNestComfort } from '../../src/simulation/homes.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { distance, findPath, tileAt } from '../../src/simulation/spatial.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { describeAction } from '../../src/ui/narrative.js';

const fields = kind => kind === 'leaf' ? ['leaves', 'litter'] : ['twigs', 'twigs'];
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≈ ${expected}`);

function garden(kind = 'leaf', amount = .48) {
  const world = createWorld({ seed: '旧居材の有限な往復', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  // 旧居回収の実行程を検査する間は新しい仕立てを開始しない。
  world.character.lastNestWorkTick = world.tick;
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .8, fertility: .4, shade: 0, grass: .6, wear: 0, visits: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  Object.assign(world.nest, { x: 10, y: 10, leaves: kind === 'leaf' ? 0 : NEST_MATERIAL_CAPACITY,
    twigs: kind === 'twig' ? 0 : NEST_MATERIAL_CAPACITY, repairs: 0, dampExposure: 0 });
  world.abandonedNests = [{ x: 12, y: 10, leaves: kind === 'leaf' ? amount : 0, twigs: kind === 'twig' ? amount : 0 }];
  updateNestComfort(world);
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    hunger: 15, energy: 90, light: 90, wetness: 0, action: 'explore', intent: 'explore',
    target: null, path: [], memory: [], actionTicks: 0, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null,
    inspectKind: null, inspectFlowerId: null, lastLeisureTick: world.tick, lastBuildTick: 0 });
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function advance(world, count = 1) {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
}
function until(world, predicate, limit = 180) {
  for (let i = 0; i < limit && !predicate(); i++) advance(world);
  assert.ok(predicate(), `${limit}tick以内の実行程`);
}
function arrived(world, source = 'abandonedNest') {
  const c = world.character;
  Object.assign(c, { x: 12, y: 10, previousX: 12, previousY: 10,
    action: 'gather', intent: 'gather', target: { x: 12, y: 10 }, path: [],
    materialKind: world.nest.leaves === 0 ? 'leaf' : 'twig', gatherSource: source,
    actionTicks: 11, lastBuildTick: world.tick });
  assert.deepEqual(validateWorld(world), { ok: true });
}

test('旧居の葉/枝を実歩行で訪ね、到着後12tickで一束だけ採り、24tickかけて新居へ組み込む（CHECK-49）', () => {
  for (const kind of ['leaf', 'twig']) {
    const world = garden(kind), [stockField, groundField] = fields(kind), old = world.abandonedNests[0];
    const rng = world.rngState, ground = tileAt(world, old.x, old.y);
    advance(world);
    assert.equal(world.character.intent, 'gather'); assert.equal(world.character.gatherSource, 'abandonedNest');
    assert.deepEqual(world.character.target, { x: 12, y: 10 });
    assert.equal(world.character.path.length, 2); assert.equal(world.rngState, rng);
    assert.match(describeAction(world), /古い寝床/);
    until(world, () => world.character.action === 'gather');
    assert.equal(world.character.actionTicks, 0); assert.equal(world.stats.steps, 2);
    assert.equal(old[stockField], .48); assert.equal(world.character.carrying, null);
    assert.ok(ground.wear > 0 && ground.footprints > 0, '実際の通行が地面に残る');
    advance(world, 11);
    assert.equal(old[stockField], .48); assert.equal(world.stats.materialsGathered, 0);
    advance(world);
    close(old[stockField], .32); assert.equal(ground[groundField], 0); assert.equal(ground.fertility, .4);
    assert.equal(world.character.carrying, kind); assert.equal(world.character.gatherSource, null);
    assert.deepEqual(world.character.carryingFrom, { x: 12, y: 10 });
    assert.equal(world.character.intent, 'build'); assert.equal(world.stats.materialsGathered, 1);
    assert.equal(world.diary.filter(event => event.type === 'nest-reuse').length, 1);
    until(world, () => world.character.action === 'build');
    assert.equal(world.stats.steps, 5, '旧居へ二歩、北の組み込み足場へ三歩');
    assert.deepEqual({ x: world.character.x, y: world.character.y }, { x: 10, y: 9 });
    assert.equal(world.character.actionTicks, 0);
    advance(world, 23); assert.equal(world.nest[stockField], 0);
    advance(world); close(world.nest[stockField], .16);
    assert.equal(world.character.carrying, null); assert.equal(world.stats.nestBuilds, 1);
    close(old[stockField] + ground[groundField] + world.nest[stockField], .48);
    advance(world, 10); assert.equal(world.stats.materialsGathered, 1); assert.equal(world.stats.nestBuilds, 1);
    assert.deepEqual(validateWorld(world), { ok: true });
  }
});

test('同セルの地上材は同点で先に選ばれ、旧居指定では旧居だけを減らす。不足分は合算しない', () => {
  const groundFirst = garden(); tileAt(groundFirst, 12, 10).litter = .48;
  advance(groundFirst); assert.equal(groundFirst.character.gatherSource, null);
  until(groundFirst, () => groundFirst.character.carrying === 'leaf');
  close(tileAt(groundFirst, 12, 10).litter, .30); assert.equal(groundFirst.abandonedNests[0].leaves, .48);

  const oldOnly = garden(); tileAt(oldOnly, 12, 10).litter = .48; arrived(oldOnly);
  advance(oldOnly); close(oldOnly.abandonedNests[0].leaves, .32);
  assert.equal(tileAt(oldOnly, 12, 10).litter, .48);

  const partial = garden('leaf', .08); tileAt(partial, 12, 10).litter = .08;
  advance(partial); assert.notEqual(partial.character.intent, 'gather');
  assert.equal(partial.stats.materialsGathered, 0); assert.equal(partial.abandonedNests[0].leaves, .08);
});

test('選択後の実風化・消失・満床は地上材へ替えず中断し、最後の一束を取った空の旧居だけを除く', () => {
  for (const change of ['weathered', 'gone', 'full']) {
    const world = garden('leaf', .16); arrived(world); tileAt(world, 12, 10).litter = .48;
    if (change === 'weathered') {
      updateAbandonedNests(world);
      assert.ok(world.abandonedNests[0].leaves < .16); assert.ok(tileAt(world, 12, 10).fertility > .4);
    } else if (change === 'gone') world.abandonedNests = [];
    else world.nest.leaves = NEST_MATERIAL_CAPACITY;
    const stock = structuredClone(world.abandonedNests);
    advance(world);
    assert.equal(world.character.gatherSource, null); assert.notEqual(world.character.intent, 'gather');
    assert.equal(world.character.carrying, null); assert.equal(world.stats.materialsGathered, 0);
    assert.equal(tileAt(world, 12, 10).litter, .48); assert.deepEqual(world.abandonedNests, stock);
  }
  for (const otherAmount of [0, .08]) {
    const world = garden('leaf', .16); world.abandonedNests[0].twigs = otherAmount; arrived(world);
    advance(world);
    assert.equal(world.character.carrying, 'leaf'); assert.equal(world.stats.materialsGathered, 1);
    assert.equal(world.abandonedNests.length, otherAmount ? 1 : 0);
    if (otherAmount) assert.deepEqual(world.abandonedNests[0], { x: 12, y: 10, leaves: 0, twigs: .08 });
  }
});

test('空腹・疲労・光不足・雨は採取前も所持後も優先され、実際に持つ一束だけを足元へ一度返す', () => {
  for (const reason of ['hunger', 'energy', 'light', 'rain']) for (const carrying of [false, true]) {
    const world = garden(); arrived(world);
    if (carrying) advance(world);
    const old = world.abandonedNests[0].leaves, foot = tileAt(world, 12, 10);
    foot.litter = carrying ? .95 : 0;
    if (reason === 'rain') world.weather = 'rain';
    else world.character[reason] = reason === 'hunger' ? 60 : 10;
    advance(world);
    assert.equal(world.character.carrying, null); assert.equal(world.character.gatherSource, null);
    assert.equal(world.abandonedNests[0].leaves, old); assert.equal(world.stats.nestBuilds, 0);
    assert.equal(world.stats.materialsGathered, carrying ? 1 : 0);
    assert.equal(foot.litter, carrying ? 1 : 0);
    close(foot.fertility, .4 + (carrying ? .11 * .06 : 0));
    const fertility = foot.fertility; advance(world);
    assert.equal(foot.fertility, fertility, '既に返した束を二重返却しない');
  }
});

test('認知6セル・寝床から12セル・作業間隔120tickと一束分の空きを守り、旧居を遠隔優先しない', () => {
  const near = garden(); near.abandonedNests[0].x = 16; advance(near);
  assert.equal(near.character.gatherSource, 'abandonedNest');
  const far = garden(); far.abandonedNests[0].x = 17;
  const absent = structuredClone(far); absent.abandonedNests = [];
  advance(far); advance(absent);
  assert.deepEqual(far.character, absent.character); assert.equal(far.rngState, absent.rngState);
  for (const condition of ['home-far', 'too-soon', 'no-room']) {
    const world = garden();
    if (condition === 'home-far') world.nest.x = 23;
    if (condition === 'too-soon') world.character.lastBuildTick = world.tick - 118;
    if (condition === 'no-room') world.nest.leaves = NEST_MATERIAL_CAPACITY - .15;
    advance(world); assert.notEqual(world.character.gatherSource, 'abandonedNest', condition);
    assert.equal(world.abandonedNests[0].leaves, .48);
  }
  const boundary = garden(); boundary.character.lastBuildTick = boundary.tick - 119;
  advance(boundary); assert.equal(boundary.character.gatherSource, 'abandonedNest');
  for (const version of [31, 32]) for (const amount of [.16, .18]) {
    const closerGround = garden(); closerGround.simulationVersion = version;
    tileAt(closerGround, 11, 10).litter = amount; advance(closerGround);
    const usesGround = version === 31 || amount >= .18;
    assert.equal(closerGround.character.gatherSource, usesGround ? null : 'abandonedNest');
    assert.deepEqual(closerGround.character.target, { x: usesGround ? 11 : 12, y: 10 },
      '32は一歩後も一束残る地上材だけを優先し、不足時は実在する旧居在庫を使う');
  }
});

test('旧居への往路だけでなく新居への帰路も必要。水たまりの陸地は既存経路で通れる', () => {
  for (const blocked of ['outward', 'return']) {
    const world = garden(), wallX = blocked === 'outward' ? 11 : 9;
    if (blocked === 'return') world.nest.x = 8;
    for (let y = 0; y < world.height; y++) tileAt(world, wallX, y).terrain = 'water';
    assert.deepEqual(validateWorld(world), { ok: true });
    assert.equal(findPath(world, blocked === 'outward' ? world.character : world.abandonedNests[0],
      blocked === 'outward' ? world.abandonedNests[0] : world.nest), null);
    advance(world); assert.notEqual(world.character.gatherSource, 'abandonedNest');
    assert.equal(world.abandonedNests[0].leaves, .48);
  }
  const wet = garden(); tileAt(wet, 11, 10).puddle = 1; tileAt(wet, 12, 10).puddle = 1;
  advance(wet); assert.equal(wet.character.gatherSource, 'abandonedNest');
  until(wet, () => wet.character.carrying === 'leaf'); assert.equal(wet.stats.materialsGathered, 1);
});

test('実迂回で6セル超へ離れた間は旧居消失を先読みせず、視界へ戻ってから中断する', () => {
  const world = garden();
  for (let y = 4; y <= 16; y++) tileAt(world, 11, y).terrain = 'water';
  advance(world);
  assert.equal(world.character.gatherSource, 'abandonedNest'); assert.ok(world.character.path.length > 12);
  until(world, () => distance(world.character, world.character.target) > 6);
  world.abandonedNests = [];
  advance(world); assert.equal(world.character.gatherSource, 'abandonedNest');
  until(world, () => distance(world.character, { x: 12, y: 10 }) <= 6);
  advance(world); assert.equal(world.character.gatherSource, null);
  assert.equal(world.stats.materialsGathered, 0); assert.equal(world.character.carrying, null);
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('旧居回収は出発時の空腹余裕が48に達する境界で見送り、直前の余裕なら実際に組み込みまで終える', () => {
  // 往路2歩・北の足場への帰路3歩。判断前の身体更新後46.215は、51tickの見積もりでちょうど48。
  // 身体更新の丸めで境界がずれないよう、更新後の値から設定する。
  for (const offset of [-.0001, 0, .0001]) {
    const world = garden(); world.character.hunger = 46.215 - .035 + offset;
    const old = structuredClone(world.abandonedNests), beforeGround = structuredClone(world.tiles);
    advance(world);
    if (offset < 0) {
      assert.equal(world.character.gatherSource, 'abandonedNest');
      assert.equal(world.character.path.length, 2);
      until(world, () => world.stats.nestBuilds === 1);
      assert.ok(world.character.hunger < 48, '空腹中断より前に実際の組み込みを終える');
      assert.equal(world.stats.materialsGathered, 1); assert.equal(world.character.carrying, null);
      close(world.nest.leaves, .16); close(world.abandonedNests[0].leaves, .32);
      assert.equal(tileAt(world, 12, 10).litter, 0, '中断返却ではなく寝床へ運び切った');
    } else {
      if (offset === 0) assert.equal(world.character.hunger, 46.215);
      assert.notEqual(world.character.intent, 'gather'); assert.equal(world.character.gatherSource, null);
      assert.equal(world.character.lastBuildTick, 0, '見送りでは作業間隔を消費しない');
      assert.equal(world.stats.materialsGathered, 0); assert.equal(world.stats.nestBuilds, 0);
      assert.equal(world.character.carrying, null);
      assert.deepEqual(world.abandonedNests, old); assert.deepEqual(world.tiles, beforeGround);
    }
    assert.deepEqual(validateWorld(world), { ok: true });
  }
});

test('同じ空腹と直線距離でも、実迂回と残った移動待ちを含むと旧居への出発を控える', () => {
  for (const condition of ['direct', 'cooldown', 'detour']) {
    const world = garden(); world.character.hunger = 46.145;
    if (condition === 'cooldown') world.character.moveCooldown = 2;
    if (condition === 'detour') for (let y = 9; y <= 11; y++) tileAt(world, 11, y).terrain = 'water';
    assert.equal(distance(world.character, world.abandonedNests[0]), 2);
    const path = findPath(world, world.character, world.abandonedNests[0]);
    assert.ok(path); assert.equal(path.length > 2, condition === 'detour');
    advance(world);
    if (condition === 'direct') {
      assert.equal(world.character.gatherSource, 'abandonedNest');
      assert.deepEqual(world.character.path, path, '余裕を見積もった実経路で出発する');
      until(world, () => world.stats.nestBuilds === 1);
      assert.ok(world.character.hunger < 48);
    } else {
      assert.notEqual(world.character.gatherSource, 'abandonedNest');
      assert.equal(world.abandonedNests[0].leaves, .48); assert.equal(world.stats.materialsGathered, 0);
    }
    assert.deepEqual(validateWorld(world), { ok: true });
  }
});

test('上位旧居を見送って次候補へ進み、地上材の出発境界と既存採取計画を版に従って保つ', () => {
  const shorter = garden(); shorter.character.hunger = 45;
  // 直線距離では最初の旧居が上位だが、そちらへは大回りが必要。
  for (let y = 4; y <= 16; y++) tileAt(shorter, 11, y).terrain = 'water';
  shorter.abandonedNests.push({ x: 8, y: 11, leaves: .48, twigs: 0 });
  const longPath = findPath(shorter, shorter.character, shorter.abandonedNests[0]);
  const shortPath = findPath(shorter, shorter.character, shorter.abandonedNests[1]);
  assert.ok(longPath.length > shortPath.length);
  assert.ok(distance(shorter.character, shorter.abandonedNests[0]) < distance(shorter.character, shorter.abandonedNests[1]));
  advance(shorter);
  assert.equal(shorter.character.gatherSource, 'abandonedNest');
  assert.deepEqual(shorter.character.target, { x: 8, y: 11 }); assert.deepEqual(shorter.character.path, shortPath);
  until(shorter, () => shorter.stats.nestBuilds === 1);
  assert.equal(shorter.abandonedNests[0].leaves, .48); close(shorter.abandonedNests[1].leaves, .32);
  assert.ok(shorter.character.hunger < 48); assert.equal(shorter.stats.materialsGathered, 1);

  for (const version of [30, 31]) {
    const ground = garden(); ground.simulationVersion = version; ground.character.hunger = 47.5;
    tileAt(ground, 13, 10).litter = .48;
    const noOld = structuredClone(ground); noOld.abandonedNests = [];
    advance(ground); advance(noOld);
    if (version === 30) {
      assert.equal(ground.character.intent, 'gather');
      assert.deepEqual(ground.character.target, { x: 13, y: 10 });
    } else {
      assert.notEqual(ground.character.intent, 'gather', '31は同じ空腹境界を地上材にも適用する');
      assert.equal(ground.character.lastBuildTick, 0);
    }
    assert.equal(ground.character.gatherSource, null);
    assert.deepEqual(ground.character, noOld.character); assert.equal(ground.rngState, noOld.rngState);
    assert.equal(ground.abandonedNests[0].leaves, .48);
    assert.equal(tileAt(ground, 13, 10).litter, .48);
  }

  const underway = garden(); arrived(underway); underway.character.hunger = 47.9;
  advance(underway);
  assert.equal(underway.character.carrying, 'leaf'); close(underway.abandonedNests[0].leaves, .32);
  assert.equal(underway.character.gatherSource, null, '保存済み等の採取途中は従来の必要性判定で継続する');
  until(underway, () => underway.character.carrying === null);
  assert.equal(underway.stats.nestBuilds, 0); assert.equal(underway.stats.materialsGathered, 1);
  close(underway.tiles.reduce((sum, tile) => sum + tile.litter, 0), .16);
  assert.deepEqual(validateWorld(underway), { ok: true });
});
