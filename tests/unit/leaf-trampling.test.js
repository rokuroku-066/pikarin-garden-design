import test from 'node:test';
import assert from 'node:assert/strict';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { nestBuildingPlan } from '../../src/character/nest-work.js';
import { leafGatheringCandidate } from '../../src/character/leaf-piles.js';
import { describeAction } from '../../src/ui/narrative.js';
import { loadWorld, SAVE_KEY } from '../../src/persistence/storage.js';
import { tramplingGarden as legacyGarden, advanceTramplingCharacter as advance,
  clearTramplingPlan as clearPlan } from '../support/leaf-trampling-fixtures.js';

// 地上葉の廃止前の計算を明示版で検証する。
const garden = (options = {}) => legacyGarden({ version: 38, ...options });
const loadLegacy = raw => loadWorld({ getItem: key => key === SAVE_KEY ? raw : null });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} ≈ ${b}`);

test('実一歩で移動先の葉だけを最大.02減らし、実減少を同じ土へ上限内で還元する（CHECK-73）', () => {
  for (const litter of [0, .005, .02, .021, .16, 1]) for (const fertility of [0, .4, .9999, 1]) {
    const world = garden({ litter, fertility }), old = structuredClone(world); old.simulationVersion = 31;
    advance(world); advance(old);
    const loss = Math.min(.02, litter), expected = { ...structuredClone(old), simulationVersion: world.simulationVersion };
    Object.assign(tileAt(expected, 11, 10), { litter: litter - loss, fertility: Math.min(1, fertility + loss * .06) });
    assert.deepEqual(world, expected, '身体・乱数・草/踏圧・他セル・小枝を同時に変えない');
    assert.equal(world.stats.steps, 1); assert.equal(loadLegacy(JSON.stringify(world)).error, null);
  }
});

test('葉0と旧31は旧結果を保ち、停止・移動待ち・計画と表示参照は葉を減らさない（CHECK-73）', () => {
  const empty = garden({ litter: 0 }), old = garden({ litter: 0, version: 31 });
  advance(empty); advance(old); assert.deepEqual(empty, { ...old, simulationVersion: empty.simulationVersion });
  const waiting = garden(); waiting.character.moveCooldown = 2; const tiles = structuredClone(waiting.tiles);
  advance(waiting); assert.deepEqual(waiting.tiles, tiles); assert.equal(waiting.stats.steps, 0);
  const planning = clearPlan(garden()), before = structuredClone(planning);
  findPath(planning, planning.character, { x: 11, y: 10 }); nestBuildingPlan(planning); describeAction(planning);
  assert.deepEqual(planning, before); advance(planning); assert.equal(planning.character.intent, 'gather');
  assert.deepEqual(planning.tiles, before.tiles); assert.equal(planning.stats.steps, 0);
});

test('繰り返しの実通行は有限な残量まで使い、立ち止まった後は還元を重複しない（CHECK-73）', () => {
  const world = garden({ litter: .035 }); tileAt(world, 10, 10).litter = .005;
  for (let i = 0; i < 8; i++) {
    const target = { x: i % 2 ? 10 : 11, y: 10 };
    Object.assign(world.character, { action: 'walk', intent: 'explore', target, path: [target], moveCooldown: 0 });
    advance(world);
  }
  close(tileAt(world, 10, 10).litter, 0); close(tileAt(world, 11, 10).litter, 0);
  close(tileAt(world, 10, 10).fertility, .4 + .005 * .06); close(tileAt(world, 11, 10).fertility, .4 + .035 * .06);
  const before = structuredClone(world.tiles);
  Object.assign(world.character, { action: 'sunbathe', intent: 'sunbathe', path: [], target: { x: world.character.x, y: world.character.y } });
  advance(world); assert.deepEqual(world.tiles, before); assert.equal(world.stats.steps, 8);
});

test('新規地上葉は遠方.18/足元.16の境界を使い、旧31の選択は保つ（CHECK-73）', () => {
  for (const version of [31, 32]) for (const atSource of [false, true]) for (const amount of [.1599999999, .16, .1799999999, .18, .1800000001]) {
    const world = clearPlan(garden({ litter: amount, version }), atSource), before = structuredClone(world.tiles);
    advance(world); const threshold = version === 32 && !atSource ? .18 : .16;
    assert.equal(world.character.intent === 'gather', amount >= threshold, `${version}/${atSource}/${amount}`);
    assert.deepEqual(world.tiles, before);
    if (amount >= threshold) assert.deepEqual(world.character.target, { x: 11, y: 10 });
    else assert.equal(world.character.lastBuildTick, 0);
  }
  const foot = clearPlan(garden({ litter: .16 }), true); advance(foot, 13);
  assert.equal(foot.stats.materialsGathered, 1); assert.equal(foot.character.carrying, 'leaf');
});

test('落葉寄せも到着の一歩分を見積もり、候補参照では葉・土・乱数を変えない（CHECK-73）', () => {
  for (const atSource of [false, true]) for (const amount of [.1599999999, .16, .1799999999, .18]) {
    const world = clearPlan(garden({ litter: amount }), atSource); tileAt(world, 12, 10).litter = .6;
    const before = structuredClone(world), plan = leafGatheringCandidate(world);
    assert.equal(!!plan, amount >= (atSource ? .16 : .18));
    if (plan) assert.deepEqual({ x: plan.x, y: plan.y }, { x: 11, y: 10 });
    assert.deepEqual(world, before);
  }
});

test('小枝と旧居在庫は減算予測せず、選択後の地面の不足は既存判定で中断する（CHECK-73）', () => {
  const twig = clearPlan(garden({ litter: 0 })); twig.nest.leaves = 2.4; twig.nest.twigs = 0;
  tileAt(twig, 11, 10).twigs = .16; advance(twig);
  assert.equal(twig.character.intent, 'gather'); assert.equal(twig.character.materialKind, 'twig');
  const old = clearPlan(garden({ litter: .16 })); old.abandonedNests = [{ x: 11, y: 10, leaves: .16, twigs: 0 }];
  advance(old); assert.equal(old.character.gatherSource, 'abandonedNest'); advance(old, 13);
  assert.equal(old.stats.materialsGathered, 1); assert.equal(old.character.carrying, 'leaf'); close(tileAt(old, 11, 10).litter, .14);
  const changing = clearPlan(garden({ litter: .18 })); advance(changing); assert.equal(changing.character.intent, 'gather');
  tileAt(changing, 11, 10).litter -= .001; advance(changing, 2);
  assert.notEqual(changing.character.intent, 'gather'); assert.equal(changing.stats.materialsGathered, 0);
});
