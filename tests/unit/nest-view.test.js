import { neutralHeritage } from '../../src/simulation/heritage.js';
import { flowerTraits } from '../support/garden-traits.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { nextRandom } from '../../src/core/random.js';
import { distance, findPath, tileAt } from '../../src/simulation/spatial.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { describeAction } from '../../src/ui/narrative.js';

function garden(x = 12, y = 12) {
  const world = createWorld({ seed: '寝床から離れて眺める', season: 'spring' });
  world.tick = 600; world.weather = 'sunny';
  // 観察の抽選と足場を検査する間は新しい仕立てを開始しない。
  world.character.lastNestWorkTick = world.tick;
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: .6, moisture: .75, shade: 0, wear: 0, visits: 0, puddle: 0,
    footprints: 0, twigs: 0 });
  // 寝床への寄り道を単独で確かめ、落葉寄せや他の観察対象を混ぜない。
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  world.abandonedNests = [];
  Object.assign(world.nest, { x: 16, y: 12, leaves: 2.4, twigs: 2.4, dampExposure: 0 });
  Object.assign(world.character, { x, y, previousX: x, previousY: y, facing: 'back',
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0,
    lastDecisionTick: 0, lastLeisureTick: 0, lastBuildTick: world.tick, moveCooldown: 0,
    hunger: 15, energy: 90, light: 90, wetness: 0, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, inspectFlowerId: null, memory: [], experiences: [] });
  return world;
}

function advance(world, count = 1) {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
}

function arrive(world) {
  for (let i = 0; world.character.path.length && i < 100; i++) advance(world);
  assert.equal(world.character.path.length, 0);
  assert.equal(world.character.action, 'inspect');
  assert.equal(world.character.inspectKind, 'nest');
  assert.equal(world.character.actionTicks, 0);
}

function plant(world, kind, point) {
  if (kind === 'tree') {
    world.trees.push({ heritage: neutralHeritage(), id: world.nextTreeId++, ...point,
      shape: 123, growth: 1, vitality: 1, exhaustion: 0, fruit: 0 });
    initializeTreeStructure(world.trees.at(-1));
  }
  if (kind === 'flower') world.flowers.push({ ...flowerTraits(), id: world.nextFlowerId++, ...point,
    kind: 0, phase: 'dormant', progress: 0, vitality: 1, reserve: 1 });
  if (kind === 'bush') world.bushes.push({ heritage: neutralHeritage(), id: world.nextBushId++, ...point,
    shape: 123, kind: 0, phase: 'dormant', progress: 0, growth: 1, vitality: 1, reserve: 1 });
}

test('空床も満床も北2/左右5へ実際に歩き、寝床へ向いて20tickだけ眺める（CHECK-44）', () => {
  for (const amount of [0, 2.4]) for (const [start, target, facing] of [
    [[16, 9], { x: 16, y: 10 }, 'front'],
    [[12, 12], { x: 11, y: 12 }, 'right'],
    [[20, 12], { x: 21, y: 12 }, 'left'],
  ]) {
    const world = garden(...start); Object.assign(world.nest, { leaves: amount, twigs: amount });
    const nest = structuredClone(world.nest), inspections = world.stats.inspections, steps = world.stats.steps;
    advance(world);
    assert.equal(world.character.inspectKind, 'nest');
    assert.deepEqual(world.character.target, target);
    assert.equal(world.character.inspectFlowerId, null);
    assert.equal(describeAction(world), '寝床のそばへ寄り道');
    assert.deepEqual({ x: world.character.x, y: world.character.y }, { x: start[0], y: start[1] }, '選択しただけでは瞬間移動しない');
    arrive(world);
    assert.equal(world.stats.steps, steps + 1);
    const foot = tileAt(world, target.x, target.y);
    assert.equal(foot.visits, 1); assert.ok(foot.wear > 0 && foot.grass < .6 && foot.footprints > 0);
    advance(world, 19);
    assert.equal(world.character.facing, facing);
    assert.equal(describeAction(world), '寝床を眺めています');
    assert.equal(world.stats.inspections, inspections);
    assert.deepEqual(world.nest, nest, '眺めるだけでは材料・補修を増減しない');
    advance(world);
    assert.equal(world.stats.inspections, inspections + 1);
    assert.notEqual(world.character.inspectKind, 'nest', '既存の寄り道間隔内に再観察しない');
    assert.deepEqual(validateWorld(world), { ok: true });
  }
});

test('寝床の認知5セルと立ち位置まで4セルを別に制限し、端や隣接地点へ補正しない', () => {
  for (const [x, y, expected] of [[11, 12, true], [10, 12, false], [16, 14, true], [16, 15, false]]) {
    const world = garden(x, y); advance(world);
    assert.equal(world.character.inspectKind === 'nest', expected, `${x},${y}`);
    if (expected) {
      assert.ok(distance({ x, y }, world.character.target) <= 4);
      assert.ok(distance(world.character.target, world.nest) > 1, '根元や隣接地点を避ける');
    }
  }
  const edge = garden(0, 0); Object.assign(edge.nest, { x: 0, y: 0 }); advance(edge);
  assert.notEqual(edge.character.inspectKind, 'nest', '北/西は地図外、東5は寄り道範囲外');
  const reachable = garden(1, 0); Object.assign(reachable.nest, { x: 0, y: 0 }); advance(reachable);
  assert.equal(reachable.character.inspectKind, 'nest');
  assert.deepEqual(reachable.character.target, { x: 5, y: 0 });
  for (const elapsed of [118, 119]) {
    const waiting = garden(); waiting.character.lastLeisureTick = waiting.tick - elapsed;
    advance(waiting);
    assert.equal(waiting.character.inspectKind === 'nest', elapsed === 119, '119tickでは待ち、120tickから候補へ戻る');
  }
});

test('新しい足場は水面を避け、木/花の根元や茂みへは普段どおり歩ける', () => {
  for (const obstacle of ['water', 'tree', 'flower', 'bush']) {
    const world = garden(), target = { x: 11, y: 12 };
    if (obstacle === 'water') tileAt(world, target.x, target.y).terrain = 'water';
    else plant(world, obstacle, target);
    advance(world);
    if (obstacle === 'water') assert.notEqual(world.character.inspectKind, 'nest');
    else {
      assert.equal(world.character.inspectKind, 'nest', obstacle);
      assert.deepEqual(world.character.target, target);
      const steps = world.stats.steps, count = world.stats.inspections;
      arrive(world); advance(world, 20);
      assert.equal(world.stats.steps, steps + 1, `${obstacle}: 植物の根元まで実歩行する`);
      assert.equal(world.stats.inspections, count + 1);
      assert.deepEqual(validateWorld(world), { ok: true });
    }
  }
});

test('候補地点が複数でも寝床の興味は一回だけ抽選し、同状態から選択と進行が一致する', () => {
  for (const [x, y, target] of [[12, 12, { x: 11, y: 12 }], [13, 11, { x: 11, y: 12 }]]) {
    const world = garden(x, y), expected = structuredClone(world), repeated = structuredClone(world);
    nextRandom(expected);
    advance(world); advance(repeated);
    assert.equal(world.character.inspectKind, 'nest');
    assert.deepEqual(world.character.target, target, '同じ興味では近い足場を選ぶ');
    assert.equal(world.rngState, expected.rngState);
    assert.deepEqual(world, repeated);
    advance(world, 45); advance(repeated, 45);
    assert.deepEqual(world, repeated);
  }
});

test('晴天の迂回は4歩に切らず、孤立した近い足場の次も到達性を調べる', () => {
  // 水辺自体も観察候補なので、決めた小範囲のRNGから寝床を選ぶ実例を確認する。
  for (const mode of ['detour', 'fallback']) {
    let selected = null;
    for (let rng = 1; rng <= 64 && !selected; rng++) {
      const world = mode === 'detour' ? garden(13, 12) : garden(13, 11);
      world.rngState = rng;
      if (mode === 'detour') for (let y = 10; y <= 14; y++) tileAt(world, 12, y).terrain = 'water';
      else for (const [x, y] of [[10, 12], [12, 12], [11, 11], [11, 13]]) tileAt(world, x, y).terrain = 'water';
      const west = findPath(world, world.character, { x: 11, y: 12 });
      if (mode === 'detour') assert.ok(west.length > 4, '直線2セルでも長い実経路がある');
      else assert.equal(west, null, '西の足場は実際に到達不能');
      advance(world);
      if (world.character.inspectKind === 'nest') selected = world;
    }
    assert.ok(selected, `${mode}: 到達できる寝床観察の実選択`);
    const path = structuredClone(selected.character.path), steps = selected.stats.steps;
    assert.deepEqual(selected.character.target, mode === 'detour' ? { x: 11, y: 12 } : { x: 16, y: 10 });
    if (mode === 'detour') assert.ok(path.length > 4);
    arrive(selected);
    assert.equal(selected.stats.steps, steps + path.length);
    assert.ok(path.every(point => tileAt(selected, point.x, point.y).visits > 0));
  }
});

test('材料の消耗や植物の発生では続け、水で足場を失うか寝床が移転すると中断する', () => {
  for (const walking of [true, false]) for (const change of ['empty', 'tree', 'flower', 'bush', 'water', 'moved']) {
    // 水上へ本体を置く無効世界は作らず、歩行中の目的地だけを水面にする。
    if (!walking && change === 'water') continue;
    const world = garden(); advance(world);
    if (!walking) { arrive(world); advance(world, 3); }
    const count = world.stats.inspections;
    if (change === 'empty') Object.assign(world.nest, { leaves: 0, twigs: 0 });
    if (['tree', 'flower', 'bush'].includes(change)) plant(world, change, world.character.target);
    if (change === 'water') tileAt(world, world.character.target.x, world.character.target.y).terrain = 'water';
    if (change === 'moved') Object.assign(world.nest, { x: 30, y: 22 });
    advance(world);
    const continues = !['water', 'moved'].includes(change);
    assert.equal(world.character.inspectKind === 'nest', continues, `${walking}/${change}`);
    assert.equal(world.stats.inspections, count);
    if (continues) {
      for (let n = 0; n < 50 && world.stats.inspections === count; n++) advance(world);
      assert.equal(world.stats.inspections, count + 1);
    }
    assert.deepEqual(validateWorld(world), { ok: true });
  }
});

test('選択前・歩行中・観察中とも食事/睡眠/光/降雨を優先し、雨の例外で続けない', () => {
  for (const stage of ['before', 'walking', 'observing']) for (const need of ['hunger', 'energy', 'light', 'rain', 'night']) {
    const world = garden();
    if (stage !== 'before') advance(world);
    if (stage === 'observing') { arrive(world); advance(world, 3); }
    if (need === 'hunger') world.character.hunger = 60;
    if (need === 'energy') world.character.energy = 20;
    if (need === 'light') world.character.light = 20;
    if (need === 'rain') { world.weather = 'rain'; for (const tile of world.tiles) tile.shade = .8; }
    if (need === 'night') { world.tick = 1800; world.character.energy = 90; }
    const count = world.stats.inspections;
    advance(world);
    assert.notEqual(world.character.inspectKind, 'nest', `${stage}/${need}`);
    assert.equal(world.stats.inspections, count);
  }
});
