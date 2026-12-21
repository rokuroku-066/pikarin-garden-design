import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SEEDS } from '../../src/core/config.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateBird } from '../../src/simulation/birds.js';
import { distance, tileAt } from '../../src/simulation/spatial.js';
import { drawBird } from '../../src/rendering/birds.js';
import { describeAction } from '../../src/ui/narrative.js';
import { saveWorld, loadWorld, validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function garden() {
  const world = createWorld({ seed: '木の実をくわえた小鳥' });
  world.tick = 199;
  for (const tree of world.trees) tree.fruit = 0;
  const tree = world.trees[0];
  tree.fruit = 3;
  Object.assign(world.character, { x: tree.x + 1, y: tree.y });
  return world;
}

// 鳥以外の採食や実りを止め、飛行の一工程ずつで収支を比較する。
function until(world, phase) {
  for (let tick = 0; tick < 400; tick++) {
    world.tick++;
    updateBird(world);
    if ((world.bird?.phase ?? null) === phase) return;
  }
  assert.fail('小鳥の工程が進まない ' + phase);
}

test('小鳥は枝にとまり、実を一つだけ運んで親を引き継ぐ種を落とす', () => {
  const w = garden(), tree = w.trees[0];
  until(w, 'arrive');
  assert.ok(w.bird.x < 0 || w.bird.x >= w.width);
  until(w, 'perch');
  assert.equal(w.bird.x, tree.x);
  assert.equal(tree.fruit, 3);
  until(w, 'carry');
  assert.equal(tree.fruit, 2);
  assert.equal(w.seeds.length, 0);
  const target = w.bird.target;
  const heritage = structuredClone(w.bird.heritage);
  assert.equal(heritage.family, tree.heritage.family);
  assert.equal(heritage.generation, tree.heritage.generation + 1);
  until(w, null);
  assert.deepEqual(w.seeds, [{ ...target, age: 0, parents: [tree.id], heritage }]);
  assert.equal(tree.fruit, 2);
  assert.deepEqual(w.diary.slice(-2).map(item => item.type), ['bird-perch', 'bird-seed']);
});

test('小鳥は遠い空き地を選び、そこが埋まっていれば近くの適地も使う（REQ-132）', () => {
  const w = garden();
  until(w, 'perch');
  const near = { x: 11, y: 21 }, far = { x: w.width - 1, y: w.height - 1 };
  const neighbor = { ...w.trees[1], x: far.x - 6, y: far.y, fruit: 0 };
  w.trees = [w.trees[0]];
  w.bushes = [];
  w.flowers = [];
  for (const tile of w.tiles) tile.fertility = 0;
  for (const p of [near, far]) {
    Object.assign(tileAt(w, p.x, p.y), { fertility: 0.7, moisture: 0.5, shade: 0 });
  }
  const crowded = structuredClone(w), occupied = structuredClone(w), old = structuredClone(w);
  crowded.trees.push(neighbor);
  occupied.seeds.push({ ...far, age: 0 });
  old.simulationVersion = 61;
  for (const world of [w, crowded, occupied, old]) until(world, 'carry');
  assert.deepEqual(old.bird.target, near);
  assert.deepEqual(occupied.bird.target, near);
  assert.deepEqual(crowded.bird.target, near, '親木以外の木との間隔も比べる');
  assert.deepEqual(w.bird.target, far);
  assert.equal(w.rngState, old.rngState, '候補地の比較で形質以外の抽選を足さない');
  assert.deepEqual(w.bird.heritage, old.bird.heritage);
  until(w, 'leave');
  assert.equal(w.trees[0].fruit, 2);
  assert.equal(w.seeds.length, 1);
  assert.equal(distance(w.seeds[0], far), 0);
  assert.deepEqual(w.seeds[0].parents, [w.trees[0].id]);
});

test('小鳥は雨や枝の不足で訪れず、着地前に木や実、種の空きがなくなれば採らずに帰る', () => {
  for (const change of [w => { w.weather = 'rain'; }, w => { w.trees[0].branches = []; }]) {
    const w = garden();
    change(w);
    w.tick++;
    updateBird(w);
    assert.equal(w.bird, null);
  }
  for (const change of [
    w => { w.trees.shift(); }, w => { w.trees[0].fruit = 1; },
    w => { w.seeds = Array.from({ length: MAX_SEEDS }, () => ({ x: 0, y: 0, age: 0 })); },
    w => { for (const tile of w.tiles) tile.fertility = 0; },
  ]) {
    const w = garden(), tree = w.trees[0];
    until(w, 'perch');
    change(w);
    const before = [tree.fruit, w.seeds.length, w.rngState];
    until(w, 'leave');
    assert.equal(w.bird.heritage, null);
    assert.deepEqual([tree.fruit, w.seeds.length, w.rngState], before);
  }
  const w = garden();
  until(w, 'carry');
  w.seeds.push({ ...w.bird.target, age: 0 });
  until(w, 'leave');
  assert.ok(w.bird.heritage);
  assert.equal(w.seeds.length, 1);
  assert.ok(!w.diary.some(entry => entry.type === 'bird-seed'));
});

test('探索中の見送りは一度だけ記録し、空腹や睡眠を優先する', () => {
  const w = garden();
  until(w, 'carry');
  const sleeping = structuredClone(w);
  Object.assign(sleeping.character, { intent: 'sleep', action: 'sleep', target: { x: w.character.x, y: w.character.y }, energy: 10 });
  stepCharacter(sleeping);
  assert.equal(sleeping.bird.watchUntil, 0);
  stepCharacter(w);
  assert.match(describeAction(w), /小鳥/);
  stepWorld(w, 2);
  assert.equal(w.diary.filter(item => item.type === 'bird-watch').length, 1);
  w.character.hunger = 80;
  stepWorld(w);
  assert.doesNotMatch(describeAction(w), /小鳥/);
  assert.ok(w.bird.watchUntil <= w.tick);
});

test('飛来・休憩・運搬・退出を途中保存しても世界が一致し、不正な飛行や荷物を拒否する', () => {
  const w = garden();
  for (const phase of ['arrive', 'perch', 'carry', 'leave']) {
    until(w, phase);
    if (phase === 'carry') stepCharacter(w);
    const before = structuredClone(w);
    const ctx = { save() {}, translate() {}, scale() {}, fillRect() {}, restore() {} };
    drawBird(ctx, w, 12, 0);
    drawBird(ctx, w, 8, 549);
    assert.deepEqual(w, before);
    const storage = memoryStorage();
    assert.deepEqual(saveWorld(w, storage), { ok: true });
    const resumed = loadWorld(storage).world;
    assert.deepEqual(resumed, w);
    stepWorld(before, 350);
    stepWorld(resumed, 350);
    assert.deepEqual(resumed, before);
    assert.deepEqual(validateWorld(resumed), { ok: true });
    if (phase === 'carry') {
      for (const invalid of [{ x: -4 }, { target: { x: 0, y: -1 } }, { rest: 3 }, { heritage: null },
        { heritage: {} }, { treeId: w.nextTreeId }, { watchUntil: w.tick + 100 }]) {
        assert.equal(validateWorld({ ...w, bird: { ...w.bird, ...invalid } }).ok, false);
      }
    }
  }
});
