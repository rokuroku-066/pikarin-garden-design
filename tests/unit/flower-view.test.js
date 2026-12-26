import { flowerTraits } from '../support/garden-traits.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { validateWorld } from '../../src/persistence/storage.js';

function garden(x = 12, y = 12) {
  const world = createWorld({ seed: '花を見つめる距離', season: 'spring' });
  world.tick = 600; world.weather = 'sunny';
  // 花の認知と対象継続を単独で確認し、初期落葉による別の寄り道候補を混ぜない。
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    shade: 0, puddle: 0, grass: .5, visits: 0, wear: 0, footprints: 0 });
  world.trees = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  world.flowers = [{ ...flowerTraits(), id: 0, x: 16, y: 12, kind: 0, phase: 'bloom', progress: .4, vitality: 1, reserve: .65 }];
  world.nextFlowerId = 1;
  Object.assign(world.nest, { x: 2, y: 2, leaves: 1, twigs: 1, dampExposure: 0 });
  Object.assign(world.character, { x, y, previousX: x, previousY: y, facing: 'front',
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0,
    lastLeisureTick: 0, lastDecisionTick: 0, lastBuildTick: 600, moveCooldown: 0,
    // 観察の契約を検査する。生活余裕48以上、光分与の出発70未満。
    hunger: 15, energy: 90, light: 65, wetness: 0, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, inspectFlowerId: null, memory: [], experiences: [] });
  return world;
}
function advance(world, count = 1) {
  for (let n = 0; n < count; n++) { world.tick++; stepCharacter(world); }
}
function arrive(world) {
  advance(world); assert.equal(world.character.inspectKind, 'flower');
  for (let n = 0; world.character.path.length && n < 40; n++) advance(world);
  assert.equal(world.character.action, 'inspect');
}

test('つぼみと花の北1/東西3セルへ実際に歩き、同じ株へ向いて20tick眺める', () => {
  for (const phase of ['bud', 'bloom']) for (const [start, target, facing] of [
    [[16, 10], [16, 11], 'front'], [[12, 12], [13, 12], 'right'], [[20, 12], [19, 12], 'left'],
  ]) {
    const w = garden(...start); w.flowers[0].phase = phase;
    arrive(w);
    assert.deepEqual(w.character.target, { x: target[0], y: target[1] });
    assert.equal(w.character.inspectFlowerId, 0, 'ID 0も実対象として保持');
    advance(w); assert.equal(w.character.facing, facing);
    assert.ok(tileAt(w, ...target).visits > 0 && tileAt(w, ...target).wear > 0);
    advance(w, 18); assert.equal(w.stats.inspections, 0);
    advance(w); assert.equal(w.stats.inspections, 1);
    assert.equal(w.character.inspectFlowerId, null);
    assert.deepEqual(validateWorld(w), { ok: true });
  }
});

test('横から見る地点が近くても花を5セルより遠くから発見しない', () => {
  for (const distance of [5, 6, 7]) {
    const w = garden(16 - distance, 12); advance(w);
    assert.equal(w.character.inspectKind === 'flower', distance === 5, `認知距離${distance}`);
    if (distance === 5) assert.deepEqual(w.character.target, { x: 13, y: 12 });
  }
});

test('近い南側へ立たず、4セル以内に北/横の足場がない時は小花の観察を選ばない', () => {
  const w = garden(16, 16); advance(w);
  assert.notEqual(w.character.inspectKind, 'flower');
  for (const obstacle of ['water', 'flower']) {
    const world = garden();
    if (obstacle === 'water') tileAt(world, 13, 12).terrain = 'water';
    else {
      world.flowers.push({ ...world.flowers[0], id: 1, x: 13, phase: 'dormant' });
      world.nextFlowerId = 2;
    }
    advance(world); assert.notEqual(world.character.inspectKind, 'flower', obstacle);
  }
});

test('新たな近傍花が配列先頭へ加わっても選んだ花のIDと向きを保つ', () => {
  const w = garden(); arrive(w);
  w.flowers.unshift({ ...w.flowers[0], id: 1, x: 10 }); w.nextFlowerId = 2;
  advance(w, 7);
  assert.equal(w.character.inspectFlowerId, 0);
  assert.equal(w.character.facing, 'right', '同じ立ち位置から見える左の別株へ切り替えない');
  assert.equal(w.stats.inspections, 0);
  advance(w, 13); assert.equal(w.stats.inspections, 1);
});

test('選んだ花の消失/花後では別株へすり替えず中断し、身体の必要も優先する', () => {
  for (const walking of [true, false]) for (const cause of ['gone', 'seed', 'dormant', 'hunger', 'energy', 'light']) {
    const w = garden(11, 12); advance(w);
    assert.equal(w.character.inspectFlowerId, 0);
    if (!walking) for (let n = 0; w.character.path.length && n < 30; n++) advance(w);
    w.flowers.unshift({ ...w.flowers[0], id: 1, x: 10 }); w.nextFlowerId = 2;
    const chosen = w.flowers.find(f => f.id === 0);
    if (cause === 'gone') w.flowers = w.flowers.filter(f => f.id !== 0);
    else if (cause === 'seed' || cause === 'dormant') chosen.phase = cause;
    else w.character[cause] = cause === 'hunger' ? 48 : cause === 'energy' ? 24 : 47;
    advance(w);
    assert.notEqual(w.character.intent, 'inspect', `${walking}/${cause}`);
    assert.equal(w.character.inspectFlowerId, null);
    assert.equal(w.stats.inspections, 0);
  }
});

test('つぼみが咲いても同じ株の観察を続け、対象IDを失うと中断する', () => {
  const w = garden(); w.flowers[0].phase = 'bud'; arrive(w);
  w.flowers[0].phase = 'bloom'; advance(w, 7);
  assert.equal(w.character.inspectFlowerId, 0); assert.equal(w.character.intent, 'inspect');
  const missing = structuredClone(w); missing.character.inspectFlowerId = null;
  advance(missing); assert.notEqual(missing.character.intent, 'inspect');
  assert.equal(missing.stats.inspections, 0);
});
