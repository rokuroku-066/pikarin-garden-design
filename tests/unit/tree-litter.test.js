import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateGarden } from '../../src/simulation/ecology.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { initializeTreeStructure, treeLitterCoefficients } from '../../src/simulation/tree-structure.js';

function garden(direction = null, length = 1) {
  // 枝の供給配分を隔離するunit。34の別規則である既存葉の輸送は湿潤条件で止める。
  const world = createWorld({ seed: '枝の下へ落ちる葉' });
  // 旧28との差は枝の落葉だけ。37の寝床分解による土の還元を混ぜない。
  world.simulationVersion = 36;
  world.tick = 612; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .65, fertility: .6, grass: .5, shade: 0, wear: 0,
    litter: 0, twigs: .2, puddle: 1, footprints: 0 });
  world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
  const tree = { id: 0, x: 10, y: 10, growth: 1, vitality: 1, exhaustion: .2, fruit: 2, shape: 1234 };
  initializeTreeStructure(tree);
  if (direction !== null) tree.branches.push({ parent: 0, direction, length }, { parent: 1, direction, length });
  world.trees = [tree];
  return world;
}
function oldVersion(world) { const old = structuredClone(world); old.simulationVersion = 28; return old; }
function sameVersion(world) { return { ...structuredClone(world), simulationVersion: 28 }; }
const total = world => world.tiles.reduce((sum, tile) => sum + tile.litter, 0);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value); Object.values(value).forEach(freeze);
  }
  return value;
}

test('中立と実長0の子枝では、庭更新後も旧28の全状態を保つ（CHECK-63）', () => {
  for (const zeroChild of [false, true]) for (const rain of [false, true]) {
    const world = garden(zeroChild ? 6 : null, 0);
    world.weather = rain ? 'rain' : 'sunny';
    for (const tile of world.tiles) tile.litter = .37;
    const old = oldVersion(world);
    updateGarden(old); updateGarden(world);
    assert.deepEqual(sameVersion(world), old, '落葉の演算順・小枝・水・材料・RNGまで旧経路と一致');
  }
});

test('同じ生育量でも枝の方向が変わると落葉位置だけが変わり、総量と小枝を増やさない', () => {
  const north = garden(6), south = garden(2), old = oldVersion(north);
  const northTree = structuredClone(north.trees[0]), southTree = structuredClone(south.trees[0]);
  updateGarden(old); updateGarden(north); updateGarden(south);
  close(total(north), total(old)); close(total(south), total(old));
  assert.ok(tileAt(north, 9, 9).litter > tileAt(south, 9, 9).litter);
  assert.ok(tileAt(south, 9, 11).litter > tileAt(north, 9, 11).litter);
  for (const world of [north, south]) {
    const copy = sameVersion(world), expected = structuredClone(old);
    for (const state of [copy, expected]) {
      for (const tile of state.tiles) delete tile.litter;
      // 方位は入力として違わせたもの。更新による書換えがないことは別に全枝比較する。
      for (const tree of state.trees) delete tree.branches;
    }
    assert.deepEqual(copy, expected, '小枝供給・水・身体・RNGを含む他状態は同じ');
  }
  assert.deepEqual(north.trees[0], northTree); assert.deepEqual(south.trees[0], southTree);
});

test('微小な実伸長の分配は連続的で、純粋係数は有限近傍から外れない', () => {
  const tiny = garden(6, 1e-6), neutral = garden(), before = structuredClone(tiny);
  const points = treeLitterCoefficients(freeze(tiny).trees[0]);
  assert.deepEqual(tiny, before, '係数参照は世界・枝・RNGを変更しない');
  assert.deepEqual(treeLitterCoefficients(tiny.trees[0]), points);
  const updated = structuredClone(tiny); updateGarden(updated); updateGarden(neutral);
  assert.ok(Math.max(...updated.tiles.map((tile, i) => Math.abs(tile.litter - neutral.tiles[i].litter))) < 1e-8);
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

test('端と水面へ落ちる分を他の陸地へ再配分せず、既存の葉を移動させない', () => {
  const interior = garden(6);
  interior.trees[0].branches.push({ parent: 0, direction: 4, length: 1 }, { parent: 1, direction: 0, length: 1 });
  for (const [x, y] of [[0, 0], [39, 29]]) {
    const edge = structuredClone(interior), reference = structuredClone(interior);
    Object.assign(edge.trees[0], { x, y });
    const water = { x: x === 0 ? 1 : 38, y };
    Object.assign(tileAt(edge, water.x, water.y), { terrain: 'water', litter: .42 });
    tileAt(edge, 25, 20).litter = .73;
    const noTree = structuredClone(edge); noTree.trees = [];
    updateGarden(reference); updateGarden(edge); updateGarden(noTree);
    let received = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
      const target = tileAt(edge, x + dx, y + dy);
      if (!target || target.terrain !== 'land') continue;
      assert.equal(target.litter, tileAt(reference, 10 + dx, 10 + dy).litter,
        '残るセルの量は地図内の対照と同じで、境界の分を上乗せしない');
      received += target.litter;
    }
    assert.ok(received < total(reference));
    assert.equal(tileAt(edge, water.x, water.y).litter, .42);
    assert.equal(tileAt(edge, 25, 20).litter, tileAt(noTree, 25, 20).litter,
      '既存の遠い葉は分解だけで、枝先へ移し替えない');
  }
});

test('名目供給が同じでも旧根元が飽和していれば実保持量は増え得る', () => {
  const world = garden(6), empty = garden(6);
  for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) tileAt(world, 10 + dx, 10 + dy).litter = 1;
  const old = oldVersion(world), decomposed = structuredClone(world); decomposed.trees = [];
  updateGarden(decomposed); updateGarden(old); updateGarden(world); updateGarden(empty);
  const keptOld = total(old) - total(decomposed), keptNew = total(world) - total(decomposed);
  assert.ok(keptNew > keptOld, '飽和による消失の減少を、名目量の一致と混同しない');
  assert.ok(keptNew < total(empty));
  assert.ok(world.tiles.every(tile => Number.isFinite(tile.litter) && tile.litter >= 0 && tile.litter <= 1));
});
