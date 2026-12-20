import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateGarden } from '../../src/simulation/ecology.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { initializeTreeStructure, treeLitterCoefficients } from '../../src/simulation/tree-structure.js';

const baseline = .6;
function garden(direction = null, length = 1) {
  const world = createWorld({ seed: '枝の下へ落ちる葉' });
  world.tick = 612; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .65, fertility: baseline, grass: .5, shade: 0, wear: 0,
    litter: 0, twigs: .2, puddle: 0, footprints: 0 });
  world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
  const tree = { id: 0, x: 10, y: 10, growth: 1, vitality: 1, exhaustion: .2, fruit: 2, shape: 1234 };
  initializeTreeStructure(tree);
  if (direction !== null) tree.branches.push({ parent: 0, direction, length }, { parent: 1, direction, length });
  world.trees = [tree];
  return world;
}
// 寝床の風化による還元を含めず、木のまわりだけで肥沃度の増分を比較する。
function total(world) {
  const tree = world.trees[0];
  let sum = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
    const tile = tileAt(world, tree.x + dx, tree.y + dy);
    if (tile?.terrain === 'land') sum += tile.fertility - baseline;
  }
  return sum;
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value); Object.values(value).forEach(freeze);
  }
  return value;
}

test('主枝だけの木と長さ0の子枝では、根元と上下左右に同じ量を還元する（CHECK-63）', () => {
  for (const weather of ['sunny', 'rain']) {
    const main = garden(), zero = garden(6, 0);
    for (const world of [main, zero]) {
      world.weather = weather;
      updateGarden(world);
      const center = tileAt(world, 10, 10).fertility - baseline;
      assert.ok(center > 0);
      for (const [x, y] of [[9, 10], [11, 10], [10, 9], [10, 11]]) {
        close(tileAt(world, x, y).fertility - baseline, center * .6);
      }
      close(total(world), center * 3.4);
      assert.ok(world.tiles.every(tile => tile.litter === 0));
    }
    assert.deepEqual(zero.tiles, main.tiles);
    assert.equal(zero.rngState, main.rngState);
  }
});

test('枝の方向で土が肥える位置だけが変わり、総量と小枝を増やさない', () => {
  const north = garden(6), south = garden(2), neutral = garden();
  const northTree = structuredClone(north.trees[0]), southTree = structuredClone(south.trees[0]);
  updateGarden(neutral); updateGarden(north); updateGarden(south);
  close(total(north), total(neutral)); close(total(south), total(neutral));
  assert.ok(tileAt(north, 9, 9).fertility > tileAt(south, 9, 9).fertility);
  assert.ok(tileAt(south, 9, 11).fertility > tileAt(north, 9, 11).fertility);
  assert.deepEqual(north.trees[0], northTree); assert.deepEqual(south.trees[0], southTree);
  for (const world of [north, south]) {
    for (const tile of world.tiles) delete tile.fertility;
    delete world.trees[0].branches;
  }
  assert.deepEqual(north, south, '小枝供給・水・身体・乱数を含むほかの状態は同じ');
});

test('微小な実伸長の分配は連続的で、純粋係数は有限近傍から外れない', () => {
  const tiny = garden(6, 1e-6), neutral = garden(), before = structuredClone(tiny);
  const points = treeLitterCoefficients(freeze(tiny).trees[0]);
  assert.deepEqual(tiny, before, '係数参照は世界・枝・RNGを変更しない');
  assert.deepEqual(treeLitterCoefficients(tiny.trees[0]), points);
  const updated = structuredClone(tiny); updateGarden(updated); updateGarden(neutral);
  assert.ok(Math.max(...updated.tiles.map((tile, i) => Math.abs(tile.fertility - neutral.tiles[i].fertility))) < 1e-8);
  const full = garden(6).trees[0];
  full.branches.push({ parent: 0, direction: 4, length: 1 }, { parent: 1, direction: 0, length: 1 });
  for (const tree of [tiny.trees[0], full]) {
    const distribution = treeLitterCoefficients(tree);
    close(distribution.reduce((sum, point) => sum + point.coefficient, 0), 3.4);
    assert.ok(distribution.length <= 15);
    assert.equal(new Set(distribution.map(point => `${point.dx},${point.dy}`)).size, distribution.length);
    for (const point of distribution) assert.ok(Number.isInteger(point.dx) && Number.isInteger(point.dy)
      && Math.abs(point.dx) <= 2 && Math.abs(point.dy) <= 1
      && Number.isFinite(point.coefficient) && point.coefficient > 0);
  }
});

test('端と水面へ落ちる分をほかの陸地へ再配分しない', () => {
  const interior = garden(6);
  interior.trees[0].branches.push({ parent: 0, direction: 4, length: 1 }, { parent: 1, direction: 0, length: 1 });
  for (const [x, y] of [[0, 0], [interior.width - 1, interior.height - 1]]) {
    const edge = structuredClone(interior), reference = structuredClone(interior);
    Object.assign(edge.trees[0], { x, y });
    const water = tileAt(edge, x === 0 ? 1 : x - 1, y);
    water.terrain = 'water';
    updateGarden(reference); updateGarden(edge);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
      const target = tileAt(edge, x + dx, y + dy);
      if (!target || target.terrain !== 'land') continue;
      assert.equal(target.fertility, tileAt(reference, 10 + dx, 10 + dy).fertility,
        '残るセルの量は地図内の対照と同じで、境界の分を上乗せしない');
    }
    assert.ok(total(edge) < total(reference));
    assert.equal(water.fertility, baseline);
    assert.equal(tileAt(edge, 25, 20).fertility, baseline);
  }
});

test('枝の下の土が飽和しても、ほかの場所には余りを補わない', () => {
  const saturated = garden(6), reference = garden(6);
  const full = tileAt(saturated, 9, 9);
  full.fertility = 1;
  updateGarden(saturated); updateGarden(reference);
  assert.equal(full.fertility, 1);
  assert.ok(tileAt(reference, 9, 9).fertility > baseline);
  assert.deepEqual(saturated.tiles.filter(t => t !== full),
    reference.tiles.filter(t => t !== tileAt(reference, 9, 9)));
});
