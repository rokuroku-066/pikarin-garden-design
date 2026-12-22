import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SEEDS, TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateEnvironment } from '../../src/simulation/environment.js';
import { CREEK_DEPTH, TREE_ROOTS, forestEdge, landscapeDetail, rootDeficit, updateLandscape } from '../../src/simulation/landscape.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { returnSite, squirrelStep, updateBuriedFruit } from '../../src/simulation/squirrels.js';
import { gardenWind } from '../../src/simulation/dispersal.js';
import { restoreWorld, validateWorld } from '../../src/persistence/storage.js';
import { drawLandscape } from '../../src/rendering/landscape.js';

function clearing() {
  const world = createWorld();
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', grass: 0, moisture: .5, fertility: .5,
    puddle: 0, wear: 0, shade: 0, twigs: 0, shallow: 0, shore: false });
  return world;
}

test('道へ移った雨水だけが土を削り、深い小川を迂回し、水が引くと道に戻る', () => {
  const world = clearing();
  const start = { x: 3, y: 6 }, end = { x: 10, y: 6 };
  const cells = world.tiles.slice(6 * world.width + 4, 6 * world.width + 10);
  for (const tile of cells) tile.wear = 1;
  const total = () => world.tiles.reduce((sum, tile) => sum + tile.puddle, 0);
  assert.equal(findPath(world, start, end).length, 7);
  for (let n = 0; n < 75; n++) {
    world.tick += 20;
    for (const tile of world.tiles) tile.puddle = .36;
    const before = total();
    updateLandscape(world);
    assert.ok(Math.abs(total() - before) < 1e-9);
  }
  assert.ok(cells.every(tile => tile.puddle > .36));
  assert.match(landscapeDetail(world, { x: 5, y: 6 }), /小川/);
  assert.ok(findPath(world, start, end).length > 7);
  for (const tile of world.tiles) tile.puddle = 0;
  assert.equal(findPath(world, start, end).length, 7);
  for (const tile of cells) Object.assign(tile, { wear: 0, grass: 1 });
  const depth = Math.max(...world.landscape.channels);
  updateLandscape(world);
  assert.ok(Math.max(...world.landscape.channels) < depth);
  assert.equal(total(), 0);
});

test('使用中の寝床は道からの流入を止め、移転後は同じ雨水が敷地にも流れる', () => {
  const w = clearing();
  const { x, y } = w.nest;
  const bed = tileAt(w, x, y);
  bed.wear = 1;
  tileAt(w, x + 1, y).puddle = 1;
  w.tick = 20;
  updateLandscape(w);
  assert.equal(bed.puddle, 0);
  w.nests = [];
  w.tick += 20;
  updateLandscape(w);
  assert.ok(bed.puddle > 0);
  assert.ok(Math.abs(w.tiles.reduce((sum, t) => sum + t.puddle, 0) - 1) < 1e-9);
});

test('同じ植物が集まった場所だけ養分が減り、林縁に種が届き、古木が去ると回復する', () => {
  const world = clearing();
  const tree = world.trees[0];
  world.trees = [[6, 6], [10, 6], [6, 10], [10, 10]].map(([x, y], id) =>
    ({ ...tree, id, x, y, vitality: 1, growth: 1, fruit: 0 }));
  world.flowers = [6, 7, 8, 9].map(x => ({ x, y: 8, kind: 1, vitality: 1 }));
  const center = world.trees[1], edge = { x: 14, y: 6 };
  for (let i = 0; i < 70; i++) { world.tick += 200; updateLandscape(world); }
  const before = rootDeficit(world, center, TREE_ROOTS);
  assert.ok(before > .5);
  assert.ok(rootDeficit(world, center, 1) > .5);
  assert.equal(rootDeficit(world, center, 2), 0);
  assert.equal(rootDeficit(world, edge, TREE_ROOTS), 0);
  assert.deepEqual(forestEdge(world, center, { x: 11, y: 6 }), edge);
  const current = structuredClone(world);
  current.flowers = [];
  const fresh = structuredClone(current);
  fresh.landscape.deficits.fill(0);
  updateEnvironment(current);
  updateEnvironment(fresh);
  assert.ok(current.trees[1].exhaustion > fresh.trees[1].exhaustion);
  world.trees = [];
  world.tick += 200;
  updateLandscape(world);
  assert.ok(rootDeficit(world, center, TREE_ROOTS) < before);
});

test('保水草は蓄えた水を近くへ返し、キノコは小枝を使って土を肥やし、茂みは風下を守る', () => {
  const world = clearing();
  world.tick = 200;
  for (const tile of world.tiles) Object.assign(tile, { grass: .75, puddle: .2 });
  const wood = tileAt(world, 4, 4), soil = tileAt(world, 5, 4);
  Object.assign(wood, { twigs: .2, shade: .5 });
  updateLandscape(world);
  assert.ok(wood.twigs < .2 && soil.fertility > .5);
  const patch = world.landscape.patches.find(p => p.kind === 'grass' && p.index % world.width > 0);
  const stored = patch.water;
  assert.ok(Math.abs(stored + world.tiles[patch.index].puddle - .2) < 1e-9);
  world.tiles[patch.index].puddle = 0;
  const next = world.tiles[patch.index - 1];
  next.moisture = .2;
  world.tick += 20;
  updateLandscape(world);
  assert.ok(patch.water < stored && next.moisture > .2);
  world.trees = [];
  world.bushes = [{ x: 5, y: 5, reserve: .8, vitality: .8, growth: .9 }];
  const wind = gardenWind(world);
  const spot = [5 + wind.dx, 5 + wind.dy];
  world.simulationVersion = 63;
  const old = gardenWind(world).at(...spot);
  world.simulationVersion = 64;
  assert.ok(gardenWind(world).at(...spot).strength < old.strength);
});

test('自然に来たリスの運搬中に再開しても同じ場所に一粒だけ隠し、次の訪問で回収する', () => {
  const world = createWorld();
  stepWorld(world, 67);
  const fruit = world.trees.reduce((sum, t) => sum + t.fruit, 0);
  stepWorld(world);
  const { treeId, heritage } = world.landscape.carry;
  assert.ok(Math.abs(fruit - world.trees.reduce((sum, t) => sum + t.fruit, 0) - 1) < 1e-9);
  const resumed = restoreWorld(JSON.parse(JSON.stringify(world))).world;
  assert.ok(resumed);
  for (const w of [world, resumed]) stepWorld(w, 180);
  assert.deepEqual(world, resumed);
  assert.equal(world.landscape.buried.length, 1);
  const cache = world.landscape.buried[0];
  assert.equal(cache.treeId, treeId);
  assert.deepEqual(cache.heritage, heritage);
  assert.equal(returnSite(world), null);
  world.tick += TICKS_PER_DAY;
  assert.equal(returnSite(world), cache);
  squirrelStep(world, { x: cache.x - 1, y: cache.y, moved: world.tick, since: world.tick });
  assert.equal(world.landscape.buried.length, 0);
  assert.equal(world.diary.at(-1).type, 'squirrel-find');
  assert.ok(!world.seeds.some(s => s.buriedAt !== undefined));
});

test('隠し実の壊れた形質や土・地区の欠けた配列を復元しない', () => {
  const world = createWorld();
  stepWorld(world, 248);
  for (const change of [
    w => { w.landscape.buried[0].heritage.color = 'bad'; },
    w => { w.landscape.buried[0].heritage.bloomTime = 'bad'; },
    w => { w.landscape.buried[0].heritage.retention = 2; },
    w => { delete w.landscape.deficits[0]; },
    w => { delete w.coevolution.patches[0]; },
  ]) {
    const broken = structuredClone(world);
    change(broken);
    assert.equal(validateWorld(broken).ok, false);
  }
});

test('往来で掘り返さなかった実は元の親木を保って発芽し、種の上限では土に戻る', () => {
  const world = createWorld();
  stepWorld(world, 248);
  const cache = world.landscape.buried[0];
  const cell = tileAt(world, cache.x, cache.y);
  cell.visits += 2;
  assert.equal(returnSite(world), null);
  const full = structuredClone(world);
  full.seeds = Array.from({ length: MAX_SEEDS }, () => ({ x: 1, y: 1, age: 0 }));
  updateBuriedFruit(full);
  assert.ok(tileAt(full, cache.x, cache.y).fertility > cell.fertility);
  assert.equal(full.seeds.length, MAX_SEEDS);
  updateBuriedFruit(world);
  const seed = world.seeds.find(s => s.buriedAt === cache.tick);
  assert.deepEqual(seed.parents, [cache.treeId]);
  assert.deepEqual(seed.heritage, cache.heritage);
  assert.equal(world.landscape.buried.length, 0);
  for (let i = 0; i < 200 && world.seeds.includes(seed); i++) {
    world.tick += 20;
    updateEnvironment(world);
  }
  const sprout = world.trees.find(t => t.x === cache.x && t.y === cache.y);
  assert.deepEqual(sprout?.parents, [cache.treeId]);
  assert.ok(world.diary.some(e => e.type === 'squirrel-sprout'));
});

test('隠し場所・運搬・地形の破損を拒否し、表示や旧版の更新では世界と乱数を変えない', () => {
  const world = createWorld();
  stepWorld(world, 68);
  function reject(change) {
    const broken = structuredClone(world);
    change(broken.landscape);
    assert.equal(validateWorld(broken).ok, false);
  }
  reject(s => s.carry.path[0].x = -1);
  reject(s => s.carry.treeId = world.nextTreeId);
  reject(s => s.carry.since++);
  stepWorld(world, 180);
  reject(s => s.buried[0].tick = world.tick + 1);
  reject(s => s.buried.push({ ...s.buried[0] }));
  reject(s => s.patches.push({ index: 0, kind: 'grass', water: 2 }));
  reject(s => s.channels[0] = -1);
  reject(s => s.deficits.pop());
  world.landscape.channels[0] = CREEK_DEPTH;
  world.tiles[0].puddle = .4;
  const before = structuredClone(world);
  for (const tile of [8, 12]) {
    let pixels = 0;
    drawLandscape({ fillRect(x, y, w, h) {
      assert.ok(x >= 0 && y >= 0 && x + w <= world.width * tile && y + h <= world.height * tile);
      pixels += w * h;
    } }, world, tile, 450);
    assert.ok(pixels > 0);
  }
  assert.deepEqual(world, before);
  world.simulationVersion = 63;
  delete world.landscape;
  const previous = structuredClone(world);
  updateLandscape(world);
  assert.deepEqual(world, previous);
});
