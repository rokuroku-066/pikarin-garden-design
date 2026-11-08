import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { updateEnvironment } from '../../src/simulation/environment.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { nextRandom, randomInt } from '../../src/core/random.js';
import { tileAt as tile } from '../../src/simulation/spatial.js';
import { loadWorld, SAVE_KEY } from '../../src/persistence/storage.js';
import { fruitFallGarden, findFruitFallRng as findRng, FRUIT_FALL_RNG as falling } from '../support/fruit-fall-fixtures.js';

// 落果だけを計算36/旧32で比較し、37の寝床分解による土の還元は混ぜない。
// 双方の地表を湿らせて別規則の葉移送も止める。
const COMPARISON_VERSION = 36;
function garden() {
  const world = fruitFallGarden();
  world.simulationVersion = COMPARISON_VERSION;
  for (const tile of world.tiles) if (tile.terrain === 'land') tile.puddle = 1;
  return world;
}

// 同じ現行環境の旧32分岐を基準に、落果による有限差だけを組み立てる。
function oldResult(w) { const old = structuredClone(w); old.simulationVersion = 32; updateEnvironment(old); return old; }
function expectedFall(w, retained) {
  const result = oldResult(w), t = result.trees[0]; t.fruit -= 1; result.simulationVersion = COMPARISON_VERSION;
  const p = { x: t.x + falling.dx, y: t.y + falling.dy };
  if (retained) result.seeds.push({ ...p, age: 20 });
  result.rngState = falling.final;
  if (retained) result.diary.push({ tick: w.tick, type: 'fruit-fall', text: `熟した実が木から落ちた（${t.x + 1}, ${t.y + 1}）。`
    + `種が残った（${p.x + 1}, ${p.y + 1}）。` });
  return result;
}

test('満実の実在1個だけが近隣へ落ち、他の資源・身体・消耗を直接変えない（CHECK-74）', () => {
  const w = garden(); w.rngState = falling.initial; const expected = expectedFall(w, true);
  updateEnvironment(w); assert.deepEqual(w, expected); assert.equal(w.trees[0].fruit, 3);
  assert.equal(w.stats.seedsDropped, 0); assert.equal(w.stats.meals, 0); assert.equal(loadWorld({ getItem: key => key === SAVE_KEY ? JSON.stringify(w) : null }).error, null);
});

test('実4未満・同じ更新で満実・成木未満では旧32の全結果と乱数を保つ（CHECK-74）', () => {
  for (const [growth, fruit] of [[1, 0], [1, 2], [1, 3], [1, 3.999], [.79, 4], [.7999, 4]]) {
    const w = garden(); w.trees[0].growth = growth; w.trees[0].fruit = fruit; w.rngState = falling.initial;
    const old = oldResult(w); updateEnvironment(w); assert.deepEqual(w, { ...old, simulationVersion: COMPARISON_VERSION });
  }
});

test('確率は雨で2倍、候補不成立は1抽選だけで位置用の乱数を消費しない（CHECK-74）', () => {
  const r = findRng(x => x.chance >= .003 && x.chance < .006);
  for (const weather of ['sunny', 'cloudy', 'rain']) {
    const w = garden(); w.weather = weather; w.rngState = r.initial; updateEnvironment(w);
    assert.equal(w.trees[0].fruit, weather === 'rain' ? 3 : 4);
    const expected = { rngState: r.initial }; nextRandom(expected);
    if (weather === 'rain') { randomInt(expected, 7); randomInt(expected, 7); }
    assert.equal(w.rngState, expected.rngState);
  }
});

test('水・地図外へは1回だけ落ち、適地への再配送や種補充をしない（CHECK-74）', () => {
  for (const sink of ['water', 'edge']) {
    const w = garden(); w.rngState = falling.initial;
    if (sink === 'water') tile(w, 21, 16).terrain = 'water';
    else Object.assign(w.trees[0], { x: 39, y: 29 });
    const expected = expectedFall(w, false); updateEnvironment(w); assert.deepEqual(w, expected);
    assert.equal(w.seeds.length, 0); assert.equal(w.trees[0].fruit, 3);
  }
});

test('自然種は48未満だけを記録し、重複や96上限でも落下する実は1個だけ（CHECK-74）', () => {
  for (const count of [47, 48, 95, 96]) {
    const w = garden(); w.rngState = falling.initial; w.seeds = Array.from({ length: count }, () => ({ x: 2, y: 2, age: 0 }));
    const expected = expectedFall(w, count < 48); updateEnvironment(w); assert.deepEqual(w, expected);
    assert.equal(w.seeds.length, count + (count < 48 ? 1 : 0));
  }
  const w = garden(); w.rngState = falling.initial; w.seeds = [{ x: 21, y: 16, age: 0 }];
  const expected = expectedFall(w, false); updateEnvironment(w); assert.deepEqual(w, expected);
});

test('自然落果で47から48へ達した後も、実採取と食事で49粒目の種を残せる（CHECK-74）', () => {
  const w = garden(); w.rngState = falling.initial; w.seeds = Array.from({ length: 47 }, () => ({ x: 2, y: 2, age: 0 }));
  updateEnvironment(w); assert.equal(w.seeds.length, 48); assert.equal(w.trees[0].fruit, 3);
  Object.assign(w.character, { x: 18, y: 14, previousX: 18, previousY: 14, action: 'forage', intent: 'forage',
    target: { x: 18, y: 14 }, path: [], actionTicks: 11, carrying: null, carryingFrom: null,
    hunger: 40, energy: 90, light: 90, materialKind: null, gatherSource: null, cutTarget: null, lightTarget: null });
  w.tick++; stepCharacter(w); assert.equal(w.character.carrying, 'fruit'); assert.equal(w.trees[0].fruit, 2);
  Object.assign(w.character, { action: 'eat', intent: 'carry', target: { x: 18, y: 14 }, path: [], actionTicks: 23 });
  w.tick++; stepCharacter(w); assert.equal(w.stats.meals, 1); assert.equal(w.stats.seedsDropped, 1);
  assert.equal(w.seeds.length, 49);
  const { heritage, ...position } = w.seeds.at(-1);
  assert.deepEqual(position, { x: 18, y: 14, age: 0 });
  assert.equal(heritage.family, 0, '由来不明の制御用果実から家系を推測しない');
  assert.equal(heritage.generation, 1);
  assert.equal(loadWorld({ getItem: key => key === SAVE_KEY ? JSON.stringify(w) : null }).error, null);
});

test('同更新で期限切れになる重複種を先読みして補充せず、実は落ちても記録を増やさない（CHECK-74）', () => {
  const w = garden(); w.rngState = falling.initial; w.seeds = [{ x: 21, y: 16, age: 28780 }];
  // 寿命整理の順序を調べる条件。発芽の抽選と追加乱数による分岐を混ぜない。
  tile(w, 21, 16).wear = .8;
  const expected = expectedFall(w, false); updateEnvironment(w); assert.deepEqual(w, expected);
  assert.equal(w.seeds.length, 0); assert.equal(w.trees[0].fruit, 3); assert.equal(w.diary.length, 0);
});

test('複数の満実木が同更新で落ちても種48を超えず、記録した事実だけを日記80枠へ残す（CHECK-74）', () => {
  let initial, final;
  for (let value = 0; value < 2_000_000; value++) {
    const rng = { rngState: value }, a = nextRandom(rng); randomInt(rng, 7); randomInt(rng, 7);
    const b = nextRandom(rng); randomInt(rng, 7); randomInt(rng, 7);
    if (a < .003 && b < .003) { initial = value; final = rng.rngState; break; }
  }
  assert.notEqual(initial, undefined);
  const w = garden(); w.rngState = initial;
  w.trees.push({ ...structuredClone(w.trees[0]), id: 1, x: 28 }); w.nextTreeId = 2;
  w.seeds = Array.from({ length: 47 }, () => ({ x: 2, y: 2, age: 0 }));
  w.diary = Array.from({ length: 80 }, (_, i) => ({ tick: i, type: 'existing', text: `既存の事実${i}` }));
  updateEnvironment(w); assert.deepEqual(w.trees.map(t => t.fruit), [3, 3]); assert.equal(w.seeds.length, 48);
  assert.equal(w.rngState, final); assert.equal(w.diary.length, 80); assert.equal(w.diary.filter(e => e.type === 'fruit-fall').length, 1);
  assert.equal(w.diary[0].tick, 1); assert.match(w.diary.at(-1).text, /種が残った/); assert.equal(loadWorld({ getItem: key => key === SAVE_KEY ? JSON.stringify(w) : null }).error, null);
});

test('落下先の陰・踏圧・寝床・他木を避けて配送し直さず、既存の発芽条件に任せる（CHECK-74）', () => {
  for (const changed of [w => { tile(w, 21, 16).wear = .8; }, w => { w.nest.x = 21; w.nest.y = 16; },
    w => { tile(w, 21, 16).fertility = .01; }, w => { tile(w, 21, 16).shade = .9; }, w => {
      w.trees.push({ id: 1, x: 21, y: 16, growth: .1, fruit: 0, vitality: .85, exhaustion: 0, shape: 2 });
      initializeTreeStructure(w.trees[1]); w.nextTreeId = 2;
    }]) {
    const w = garden(); w.rngState = falling.initial; changed(w); updateEnvironment(w);
    assert.equal(w.seeds.length, 1); assert.deepEqual(w.seeds[0], { x: 21, y: 16, age: 20 });
  }
});

test('枯死時は既存の残実だけが落ち、同じ木から余剰実を二重に落とさない（CHECK-74）', () => {
  const w = garden(); w.rngState = falling.initial; w.trees[0].vitality = 0; w.trees[0].exhaustion = 1;
  const old = oldResult(w); updateEnvironment(w); assert.deepEqual(w, { ...old, simulationVersion: COMPARISON_VERSION });
  assert.equal(w.trees.length, 0); assert.equal(w.stats.withered, 1); assert.equal(w.diary.some(x => x.type === 'fruit-fall'), false);
});
