import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { nextRandom } from '../../src/core/random.js';
import { tileAt, distance } from '../../src/simulation/spatial.js';
import { describeAction } from '../../src/ui/narrative.js';

function garden() {
  const world = createWorld({ seed: '咲く茂みへ寄り道', season: 'spring' });
  world.tick = 600; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: 0.7,
    shade: 0, moisture: 0.5, wear: 0, visits: 0, puddle: 0, litter: 0, twigs: 0 });
  world.trees = []; world.flowers = []; world.seeds = [];
  world.bushes = [{ id: 0, x: 12, y: 10, shape: 431, kind: 1, growth: 0.8, vitality: 0.9,
    reserve: 0.8, phase: 'bloom', progress: 0.4 }];
  world.nextBushId = 1;
  Object.assign(world.nest, { x: 30, y: 22, leaves: 1, twigs: 1, dampExposure: 0 });
  Object.assign(world.character, { x: 8, y: 10, previousX: 8, previousY: 10,
    energy: 90, hunger: 10, light: 90, wetness: 0, action: 'explore', intent: 'explore',
    target: null, path: [], memory: [], experiences: [], carrying: null, carryingFrom: null,
    inspectKind: null, materialKind: null, actionTicks: 0, moveCooldown: 0,
    lastLeisureTick: 0, lastBuildTick: 600 });
  return world;
}

function advance(world, count = 1) {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
}

function arrive(world) {
  for (let i = 0; i < 80 && world.character.path.length; i++) advance(world);
  assert.equal(world.character.path.length, 0);
  assert.equal(world.character.action, 'inspect');
}

test('茂みまで実際に歩き、向いて20tick眺めてから一度だけ観察を数える', () => {
  for (const [x, y, target, facing] of [[8, 10, { x: 9, y: 10 }, 'right'],
    [16, 10, { x: 15, y: 10 }, 'left'], [12, 6, { x: 12, y: 7 }, 'front']]) {
    const world = garden(); Object.assign(world.character, { x, y, previousX: x, previousY: y });
    const plant = structuredClone(world.bushes[0]), count = world.stats.inspections, steps = world.stats.steps;
    advance(world);
    assert.equal(world.character.inspectKind, 'bush');
    assert.deepEqual(world.character.target, target);
    assert.equal(describeAction(world), '花の茂みのそばへ寄り道');
    assert.equal(world.stats.inspections, count);
    arrive(world); advance(world, 19);
    assert.equal(world.character.facing, facing);
    assert.equal(describeAction(world), '花の茂みを眺めています');
    assert.equal(world.stats.inspections, count);
    assert.equal(world.stats.steps, steps + 1);
    assert.equal(tileAt(world, target.x, target.y).visits, 1);
    assert.ok(tileAt(world, target.x, target.y).wear > 0);
    assert.equal(tileAt(world, plant.x, plant.y).visits, 0);
    assert.deepEqual(world.bushes[0], plant, '観察だけで生育や材料を変えない');
    advance(world);
    assert.equal(world.stats.inspections, count + 1);
    assert.notEqual(world.character.inspectKind, 'bush', '寄り道の間隔を共有する');
  }
});

test('つぼみ/開花と成長・健全さの境界で対象を選び、見えない株は選ばない', () => {
  for (const phase of ['bud', 'bloom']) {
    const world = garden(); Object.assign(world.bushes[0], { phase, growth: 0.45, vitality: 0.2, reserve: 0.001 });
    advance(world); assert.equal(world.character.inspectKind, 'bush', phase);
  }
  for (const x of [13, 14]) {
    const world = garden(); world.bushes[0].x = x;
    advance(world); assert.equal(world.character.inspectKind, 'bush', '大きい株は視界6以内で認知する');
    assert.ok(distance(world.character, world.character.target) <= 4, '立ち位置への寄り道は近距離に保つ');
  }
  for (const change of [{ phase: 'sprout' }, { phase: 'seed' }, { phase: 'dormant' },
    { growth: 0.4499 }, { vitality: 0.1999 }, { reserve: 0 }, { x: 15 }]) {
    const world = garden(); Object.assign(world.bushes[0], change);
    const empty = structuredClone(world); empty.bushes = [];
    advance(world); advance(empty);
    assert.notEqual(world.character.inspectKind, 'bush', JSON.stringify(change));
    assert.deepEqual(world.character, empty.character);
    assert.equal(world.rngState, empty.rngState, '候補なしでは乱数を余分に使わない');
  }
});

test('視界外の低ID株が共有地点を通して見える株の候補を妨げない', () => {
  const world = garden(); Object.assign(world.character, { x: 9, y: 10 });
  Object.assign(world.bushes[0], { id: 1, x: 10 });
  world.bushes.push({ ...world.bushes[0], id: 0, x: 16 });
  for (const [id, x, y] of [[0, 7, 10], [1, 10, 7]])
    world.trees.push({ id, x, y, fruit: 0, growth: 1, vitality: 1 });
  const visibleOnly = structuredClone(world); visibleOnly.bushes.pop();
  advance(world); advance(visibleOnly);
  assert.equal(world.character.inspectKind, 'bush');
  assert.deepEqual(world.character.target, { x: 13, y: 10 });
  assert.deepEqual(world.character, visibleOnly.character);
  assert.equal(world.rngState, visibleOnly.rngState, '見えない株のための抽選は行わない');
  arrive(world); advance(world);
  assert.equal(world.character.facing, 'right', '到着後はその場から見える最小IDへ向く');
});

test('観察地点が複数あっても、株ごとの選択用乱数は一回だけ', () => {
  for (const x of [8, 12]) {
    const world = garden(); world.character.x = x;
    const expected = structuredClone(world); nextRandom(expected);
    advance(world);
    assert.equal(world.character.inspectKind, 'bush');
    assert.equal(world.rngState, expected.rngState);
    assert.ok(distance(world.character.target, world.bushes[0]) === 3);
    assert.ok(world.character.target.y <= world.bushes[0].y);
  }
});

test('水面・植物の根元・別株の葉塊では立ち止まらず、近い地点がなければ探索する', () => {
  for (const obstacle of ['water', 'flower', 'tree', 'bush']) {
    const world = garden();
    if (obstacle === 'water') tileAt(world, 9, 10).terrain = 'water';
    if (obstacle === 'flower') world.flowers.push({ id: 0, x: 9, y: 10, phase: 'dormant' });
    if (obstacle === 'tree') world.trees.push({ id: 0, x: 9, y: 10, fruit: 0, growth: 1, vitality: 1 });
    if (obstacle === 'bush') world.bushes.push({ ...world.bushes[0], id: 1, x: 9, phase: 'dormant' });
    advance(world); assert.notEqual(world.character.inspectKind, 'bush', obstacle);
  }
  const south = garden(); Object.assign(south.character, { x: 12, y: 14 });
  advance(south); assert.notEqual(south.character.inspectKind, 'bush', '遠くまで回り込まない');
});

test('近い観察地点が到達不能なら、到達できる別地点を使う', () => {
  // 囲いの水面も有効な寄り道対象なので、固定した複数の乱数から茂みを選ぶ例を確かめる。
  let reached = false;
  for (let rng = 1; rng <= 100 && !reached; rng++) {
    const world = garden(); Object.assign(world.character, { x: 10, y: 9 }); world.rngState = rng;
    for (const [x, y] of [[8, 10], [10, 10], [9, 9], [9, 11]]) tileAt(world, x, y).terrain = 'water';
    advance(world);
    if (world.character.inspectKind !== 'bush') continue;
    assert.deepEqual(world.character.target, { x: 12, y: 7 });
    arrive(world); reached = true;
  }
  assert.ok(reached, '近い孤立地点だけで諦めず、到達可能な北側から眺める');
});

test('移動中も観察中も、株や立ち位置の状態が変わると空振りを記録せず終了する', () => {
  for (const walking of [true, false]) for (const change of ['gone', 'seed', 'weak', 'small', 'ground']) {
    const world = garden(); advance(world); if (!walking) { arrive(world); advance(world, 3); }
    const count = world.stats.inspections;
    if (change === 'gone') world.bushes = [];
    if (change === 'seed') world.bushes[0].phase = 'seed';
    if (change === 'weak') world.bushes[0].vitality = 0.19;
    if (change === 'small') world.bushes[0].growth = 0.44;
    if (change === 'ground') world.flowers.push({ id: 0, x: 9, y: 10, phase: 'dormant' });
    advance(world);
    assert.notEqual(world.character.inspectKind, 'bush', `${walking}/${change}`);
    assert.equal(world.stats.inspections, count);
  }
});

test('空腹・疲労・光不足・雨・夜の睡眠を寄り道より優先し、途中でも戻る', () => {
  for (const during of [false, true]) for (const need of ['hunger', 'energy', 'light', 'rain', 'night']) {
    const world = garden();
    if (during) { advance(world); arrive(world); }
    if (need === 'hunger') world.character.hunger = 60;
    if (need === 'energy') world.character.energy = 20;
    if (need === 'light') world.character.light = 20;
    if (need === 'rain') world.weather = 'rain';
    if (need === 'night') { world.tick = 1800; world.character.energy = 90; }
    const count = world.stats.inspections;
    advance(world);
    assert.notEqual(world.character.inspectKind, 'bush', `${during}/${need}`);
    assert.equal(world.stats.inspections, count);
  }
});

test('同じ立ち位置で複数株が見える時はID順に向き、適格株がなくなると終了する', () => {
  const world = garden(); world.bushes.push({ ...world.bushes[0], id: 1, x: 6 });
  advance(world); arrive(world); advance(world);
  assert.equal(world.character.facing, 'right');
  world.bushes.shift(); advance(world);
  assert.equal(world.character.facing, 'left');
  assert.equal(world.character.inspectKind, 'bush');
  world.bushes = []; advance(world);
  assert.notEqual(world.character.inspectKind, 'bush');
  assert.equal(world.stats.inspections, 0);
});
