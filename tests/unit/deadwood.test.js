import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { leaveDeadwood, updateDeadwood } from '../../src/simulation/deadwood.js';
import { updateEnvironment, updateShade } from '../../src/simulation/environment.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { nextRandom } from '../../src/core/random.js';
import { MAX_DEADWOOD } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';

function clearing() {
  const world = createWorld({ seed: '倒木の局所循環', season: 'spring' });
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: 0.55, fertility: 0.5, shade: 0, wear: 0, grass: 0.5,
    puddle: 0, litter: 0, twigs: 0, footprints: 0 });
  world.trees = []; world.seeds = []; world.flowers = []; world.bushes = [];
  world.deadwood = [];
  world.nextTreeId = 1000;
  world.tick = 600;
  world.weather = 'sunny';
  Object.assign(world.nest, { x: 2, y: 2 });
  return world;
}

const oldTree = (id = 100, x = 12, y = 10, growth = 1) => {
  const tree = { id, x, y, growth, shape: 123456789 + id, vitality: 0.001, exhaustion: 1, fruit: 0 };
  initializeTreeStructure(tree);
  return tree;
};
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-11,
  `${message}: ${actual} / ${expected}`);

test('倒木は元の形を複製し、生成時の小枝・乱数・履歴を増やさない', () => {
  const world = clearing(), tree = oldTree(100, 12, 10, 0.6);
  const before = structuredClone(world), originalTree = structuredClone(tree);
  leaveDeadwood(world, tree);
  assert.deepEqual(world.deadwood, [{ id: tree.id, x: tree.x, y: tree.y,
    shape: tree.shape, growth: tree.growth, remaining: 1, branches: tree.branches }]);
  assert.deepEqual({ ...world, deadwood: [] }, before);
  assert.deepEqual(tree, originalTree);
  const once = structuredClone(world);
  leaveDeadwood(world, tree);
  leaveDeadwood(world, oldTree(101, 13, 10, 0));
  assert.deepEqual(world, once, '同じ死亡と成長量0から追加供給しない');
  tree.shape = 0;
  assert.equal(world.deadwood[0].shape, originalTree.shape, '生木への参照を保持しない');
});

test('湿りと暖かさで風化が速くなり、寒冷乾燥でも残量は有限に消える', () => {
  const cases = [];
  for (const moisture of [0, 1]) for (const temperature of [-30, 40]) {
    const world = clearing(), tree = oldTree();
    tileAt(world, tree.x, tree.y).moisture = moisture;
    leaveDeadwood(world, tree);
    const rng = world.rngState, stats = structuredClone(world.stats), diary = structuredClone(world.diary);
    for (let i = 0; i < 100; i++) updateDeadwood(world, { temperature });
    const remainingAfter100 = world.deadwood[0].remaining;
    assert.ok(remainingAfter100 > 0 && remainingAfter100 < 1);
    let updates = 100;
    while (world.deadwood.length && updates < 25000) { updateDeadwood(world, { temperature }); updates++; }
    assert.equal(world.deadwood.length, 0, '寒さでも微量が永久に残らない');
    close(tileAt(world, tree.x, tree.y).twigs, 0.45, '消えた元木の有限量だけを供給');
    const finished = structuredClone(world);
    updateDeadwood(world, { temperature });
    assert.deepEqual(world, finished, '消失後に再供給しない');
    assert.equal(world.rngState, rng);
    assert.deepEqual(world.stats, stats);
    assert.deepEqual(world.diary, diary);
    cases.push({ moisture, temperature, remainingAfter100, updates });
  }
  for (const temperature of [-30, 40]) {
    const dry = cases.find(c => c.moisture === 0 && c.temperature === temperature);
    const wet = cases.find(c => c.moisture === 1 && c.temperature === temperature);
    assert.ok(wet.remainingAfter100 < dry.remainingAfter100 && wet.updates < dry.updates);
  }
  for (const moisture of [0, 1]) {
    const cold = cases.find(c => c.moisture === moisture && c.temperature === -30);
    const warm = cases.find(c => c.moisture === moisture && c.temperature === 40);
    assert.ok(warm.remainingAfter100 < cold.remainingAfter100 && warm.updates < cold.updates);
  }
});

test('微量の残りも一度だけ還元し、地面上限の余剰を同じ土へ戻す', () => {
  for (const groundAmount of [0, 0.999999999, 1]) for (const fertility of [0.5, 1]) {
    const world = clearing(), tree = oldTree(100, 12, 10, 0.8);
    leaveDeadwood(world, tree);
    world.deadwood[0].remaining = 1e-8;
    const tile = tileAt(world, tree.x, tree.y);
    Object.assign(tile, { twigs: groundAmount, fertility });
    const before = structuredClone(world);
    updateDeadwood(world, { temperature: 17 });
    assert.equal(world.deadwood.length, 0);
    assert.ok(tile.twigs >= groundAmount && tile.twigs <= 1);
    assert.ok(tile.fertility >= fertility && tile.fertility <= 1);
    if (fertility < 1) close((tile.twigs - groundAmount) + (tile.fertility - fertility) / 0.06,
      0.45 * tree.growth * 1e-8, '小枝と土への換算量が残っていた木材に一致');
    const otherTiles = world.tiles.filter((_, i) => i !== tree.y * world.width + tree.x);
    assert.deepEqual(otherTiles, before.tiles.filter((_, i) => i !== tree.y * world.width + tree.x));
    const finished = structuredClone(world);
    updateDeadwood(world, { temperature: 17 });
    assert.deepEqual(world, finished);
  }
});

test('上限整理は死亡順の最古だけを元セルへ還元し、同じ座標の後代を許す', () => {
  const world = clearing();
  const deathOrder = [107, 103, 115, 100, 111, 106, 114, 102, 110, 105, 113, 101, 109, 104, 112, 108];
  assert.equal(deathOrder.length, MAX_DEADWOOD);
  for (const id of deathOrder) leaveDeadwood(world, oldTree(id, 12, 10, 0.6));
  world.deadwood[0].remaining = 0.25;
  const tile = tileAt(world, 12, 10);
  tile.twigs = 0.96;
  const beforeFertility = tile.fertility, rng = world.rngState;
  const replacement = oldTree(100 + MAX_DEADWOOD, 18, 12, 0.4);
  leaveDeadwood(world, replacement);
  assert.equal(world.deadwood.length, MAX_DEADWOOD);
  assert.deepEqual(world.deadwood.map(w => w.id), [...deathOrder.slice(1), replacement.id],
    '最小ID100ではなく最初に枯れたID107を除き、残る枯死順も保持する');
  close(tile.twigs, 1, '最古の木材を根元へ供給');
  close((tile.twigs - 0.96) + (tile.fertility - beforeFertility) / 0.06,
    0.45 * 0.6 * 0.25, '最古の未還元分だけを処理');
  assert.equal(tileAt(world, replacement.x, replacement.y).twigs, 0);
  assert.equal(world.rngState, rng);
  const once = structuredClone(world);
  leaveDeadwood(world, replacement);
  assert.deepEqual(world, once, '重複通知で別の最古を押し出さない');
  assert.deepEqual(validateWorld(world), { ok: true }, '同座標の異なる世代は保存可能');
});

test('実枯死は倒木を一度だけ残し、残果と乱数順を保って次の環境更新から風化する', () => {
  const world = clearing();
  const trees = [oldTree(100, 12, 10, 0.6), oldTree(101, 18, 10, 0.9)];
  trees[0].fruit = 2.5; trees[1].fruit = 3.5;
  world.trees = trees;
  world.nextTreeId = 102;
  for (const tree of trees) tileAt(world, tree.x, tree.y).twigs = 0.2;
  const legacy = structuredClone(world);
  delete legacy.deadwood;
  const witheredBefore = world.stats.withered;
  updateEnvironment(world);
  updateEnvironment(legacy);
  assert.equal(world.trees.length, 0);
  assert.equal(world.stats.withered - witheredBefore, 2);
  assert.deepEqual(world.deadwood.map(w => w.id), [100, 101]);
  assert.ok(world.deadwood.every(w => w.remaining === 1), '誕生と同じ更新では削れない');
  for (const tree of trees) assert.ok(tileAt(world, tree.x, tree.y).twigs < 0.2, '旧即時小枝は足さない');
  assert.deepEqual(world.seeds, legacy.seeds, '残果の落下地点・順序が同じ');
  assert.equal(world.rngState, legacy.rngState);
  const comparable = w => {
    const c = structuredClone(w); delete c.deadwood;
    for (const tile of c.tiles) delete tile.twigs;
    return c;
  };
  assert.deepEqual(comparable(world), comparable(legacy), '元の葉・土・種・履歴処理を維持');
  const twigs = world.deadwood.map(w => tileAt(world, w.x, w.y).twigs);
  updateEnvironment(world);
  assert.equal(world.stats.withered - witheredBefore, 2);
  assert.equal(world.deadwood.length, 2);
  assert.ok(world.deadwood.every(w => w.remaining < 1));
  assert.ok(world.deadwood.every((w, i) => tileAt(world, w.x, w.y).twigs > twigs[i]));
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('環境更新は古い水分ではなく、その更新で湿った根元を風化へ渡す', () => {
  const world = clearing(), tree = oldTree();
  leaveDeadwood(world, tree);
  tileAt(world, tree.x, tree.y).moisture = 0;
  world.weather = 'rain';
  const stale = structuredClone(world), refreshed = structuredClone(world);
  updateEnvironment(world);
  const moisture = tileAt(world, tree.x, tree.y).moisture;
  assert.ok(moisture > 0);
  tileAt(refreshed, tree.x, tree.y).moisture = moisture;
  updateDeadwood(refreshed);
  updateDeadwood(stale);
  assert.equal(world.deadwood[0].remaining, refreshed.deadwood[0].remaining);
  assert.ok(world.deadwood[0].remaining < stale.deadwood[0].remaining,
    '水分更新より前に風化させる順序とは区別できる');
});

test('倒木は同じ根元の発芽・経路・日陰に加わらず、乱数の消費も変えない', () => {
  const world = clearing(), tree = oldTree(100);
  leaveDeadwood(world, tree);
  world.nextTreeId = 101;
  world.seeds = [{ x: tree.x, y: tree.y, age: 240 }];
  // 成功する既存乱数を選ぶ制御条件。新旧で同じ一回の発芽抽選を使う。
  for (let state = 0; ; state++) if (nextRandom({ rngState: state }) < 0.01) { world.rngState = state; break; }
  const without = structuredClone(world); without.deadwood = [];
  assert.deepEqual(findPath(world, { x: 10, y: 10 }, { x: 14, y: 10 }),
    findPath(without, { x: 10, y: 10 }, { x: 14, y: 10 }));
  updateShade(world); updateShade(without);
  assert.deepEqual(world.tiles.map(t => t.shade), without.tiles.map(t => t.shade));
  updateEnvironment(world); updateEnvironment(without);
  assert.equal(world.trees.length, 1);
  assert.deepEqual(world.trees, without.trees);
  assert.equal(world.trees[0].x, tree.x);
  assert.equal(world.trees[0].y, tree.y);
  assert.equal(world.deadwood[0].id, 100);
  assert.equal(world.trees[0].id, 101);
  assert.equal(world.rngState, without.rngState);
  assert.deepEqual(world.seeds, without.seeds);
  assert.deepEqual(world.diary, without.diary);
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('空の倒木更新は不変で、legacySizeの旧保存は即時小枝の形状を保つ', () => {
  const world = clearing(), before = structuredClone(world);
  updateDeadwood(world);
  assert.deepEqual(world, before);
  const legacy = createWorld({ seed: '旧サイズの倒木なし' }, { legacySize: true });
  assert.ok(!('deadwood' in legacy));
  const tree = structuredClone(legacy.trees[0]);
  const tile = tileAt(legacy, tree.x, tree.y);
  tile.twigs = 0;
  const rng = legacy.rngState;
  leaveDeadwood(legacy, tree);
  close(tile.twigs, 0.45 * tree.growth, '旧内部生成は従来の即時量');
  assert.ok(!('deadwood' in legacy));
  const after = structuredClone(legacy);
  updateDeadwood(legacy);
  assert.deepEqual(legacy, after);
  assert.equal(legacy.rngState, rng);
});
