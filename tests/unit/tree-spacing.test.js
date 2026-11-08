import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateEnvironment, updateShade } from '../../src/simulation/environment.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { neutralHeritage } from '../../src/simulation/heritage.js';
import { prepareTreeSpace, treeGrowthSpace, seedHasTreeSpace } from '../../src/simulation/tree-spacing.js';

function tree(id, x, growth = 1) {
  const value = { id, x, y: 15, growth, vitality: 1, shape: id, exhaustion: 0.05, fruit: 0,
    heritage: neutralHeritage() };
  initializeTreeStructure(value);
  return value;
}

// 成長・空間の局所比較。昼の条件を保つため自然経過の日数には数えない。
function clearing({ growth = 0.6, crowded = false, version = 39 } = {}) {
  const world = createWorld({ seed: 'tree-space-control' });
  world.simulationVersion = version; world.tick = 600; world.weather = 'sunny';
  world.seeds = []; world.deadwood = []; world.bushes = []; world.flowers = []; world.abandonedNests = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, moisture: .58,
    fertility: .8, grass: .2, wear: 0, footprints: 0, litter: 0, twigs: 0, puddle: 0 });
  world.trees = [tree(100, 20, growth)];
  if (crowded) world.trees.push(tree(101, 16), tree(102, 24));
  world.nextTreeId = 103;
  updateShade(world);
  return world;
}

function grow(world, count) {
  for (let i = 0; i < count; i++) {
    world.seeds = [];
    updateEnvironment(world);
  }
}

test('密集地の若木は小さいまま待ち、隣木がなくなると実環境更新で再成長する（CHECK-92）', () => {
  const crowded = clearing({ crowded: true }), alone = clearing();
  const id = crowded.trees[0].id, initial = crowded.trees[0].growth;
  grow(crowded, 700); grow(alone, 700);
  const waiting = crowded.trees.find(value => value.id === id);
  assert.ok(waiting.growth > initial && waiting.growth < .8, '密集した若木は育っても成木の塊へ一斉に到達しない');
  assert.ok(alone.trees[0].growth >= .8 && alone.trees[0].growth > waiting.growth + .15);
  const before = waiting.growth, original = { x: waiting.x, y: waiting.y, shape: waiting.shape };
  crowded.trees = [waiting]; updateShade(crowded); grow(crowded, 400);
  assert.ok(waiting.growth > before + .1 && waiting.growth >= .8);
  assert.deepEqual({ x: waiting.x, y: waiting.y, shape: waiting.shape }, original);
});

test('既存成木は競合で縮まず、保存された枝の方向と長さを保つ（CHECK-92）', () => {
  const world = clearing({ crowded: true, growth: 1 }), subject = world.trees[0];
  subject.branches.push({ parent: 0, direction: 4, length: .8 }, { parent: 1, direction: 0, length: .7 });
  const before = structuredClone(subject);
  grow(world, 120);
  assert.equal(subject.growth, before.growth);
  assert.equal(subject.x, before.x); assert.equal(subject.y, before.y); assert.equal(subject.shape, before.shape);
  for (const [index, branch] of before.branches.entries()) {
    assert.equal(subject.branches[index].parent, branch.parent);
    assert.equal(subject.branches[index].direction, branch.direction);
    assert.ok(subject.branches[index].length >= branch.length);
  }
  assert.ok(subject.fruit > 0, '既存成木の食料供給は空間制限で即座に止めない');
});

test('枝張りが増えるほど近隣の空間が減り、衰弱と伐採で戻る。参照は世界を変えない（CHECK-92）', () => {
  const world = clearing({ crowded: true }), subject = world.trees[0], original = structuredClone(world);
  const base = treeGrowthSpace(subject, prepareTreeSpace(world.trees));
  assert.deepEqual(world, original);
  assert.deepEqual(treeGrowthSpace(subject, prepareTreeSpace([...world.trees].reverse())), base);
  for (const neighbor of world.trees.slice(1)) neighbor.branches.push(
    { parent: 0, direction: 4, length: 1 }, { parent: 1, direction: 0, length: 1 });
  const wide = treeGrowthSpace(subject, prepareTreeSpace(world.trees));
  assert.ok(wide.pressure > base.pressure && wide.limit < base.limit);
  for (const neighbor of world.trees.slice(1)) neighbor.vitality = .1;
  const weak = treeGrowthSpace(subject, prepareTreeSpace(world.trees));
  assert.ok(weak.pressure < wide.pressure && weak.limit > wide.limit);
  const opened = treeGrowthSpace(subject, prepareTreeSpace([subject]));
  assert.equal(opened.pressure, 0); assert.equal(opened.limit, 1); assert.equal(opened.rate, 1);
  assert.equal(world.rngState, original.rngState);
});

test('4セル間隔だけでは許していた密集の隙間と通い道で発芽を抑え、回復後に発芽できる（CHECK-92）', () => {
  const world = clearing({ crowded: true });
  world.trees = world.trees.slice(1);
  const seed = { x: 20, y: 15, age: 240, heritage: neutralHeritage() };
  const tile = world.tiles[seed.y * world.width + seed.x];
  assert.equal(seedHasTreeSpace(seed, tile, prepareTreeSpace(world.trees)), false);
  world.seeds = [structuredClone(seed)];
  for (let i = 0; i < 100; i++) updateEnvironment(world);
  assert.equal(world.trees.length, 2); assert.equal(world.stats.germinations, 0);

  world.trees = []; updateShade(world); tile.wear = .4;
  world.seeds = [structuredClone(seed)];
  for (let i = 0; i < 60; i++) updateEnvironment(world);
  assert.equal(world.trees.length, 0, '通行が続いた足元は空いていても発芽しない');
  tile.wear = 0; world.seeds = [structuredClone(seed)];
  for (let i = 0; i < 100 && !world.trees.length; i++) updateEnvironment(world);
  assert.equal(world.trees.length, 1); assert.equal(world.stats.germinations, 1);
});

test('計算38では既存の成長規則を保ち、39の地面に落葉被覆の草抑制を持ち込まない（CHECK-92/93）', () => {
  const old = clearing({ crowded: true, version: 38 }), current = structuredClone(old);
  current.simulationVersion = 39;
  grow(old, 700); grow(current, 700);
  assert.ok(old.trees[0].growth > current.trees[0].growth + .1);
  const dry = clearing(), thick = structuredClone(dry);
  dry.trees = []; thick.trees = []; updateShade(dry); updateShade(thick);
  for (const tile of thick.tiles) tile.litter = 1;
  updateEnvironment(dry); updateEnvironment(thick);
  assert.deepEqual(dry.tiles.map(tile => tile.grass), thick.tiles.map(tile => tile.grass));
});
