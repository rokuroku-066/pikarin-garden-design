import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateEnvironment } from '../../src/simulation/environment.js';
import { ENVIRONMENT_INTERVAL, TICKS_PER_DAY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';

const indexOf = (world, point) => point.y * world.width + point.x;

test('同じ場所への通行が道を残し、周囲の未通行の草は踏み減らさない', () => {
  const world = createWorld({ seed: '道の形成' });
  const first = { ...world.nest };
  const second = { x: first.x + 1, y: first.y };
  const control = { x: first.x - 1, y: first.y };
  const walked = world.tiles[indexOf(world, second)];
  const untouched = world.tiles[indexOf(world, control)];
  const initialGrass = walked.grass;

  // 一定の往復経路を与え、意思決定の揺らぎと地面への影響を切り分ける。
  for (let crossing = 0; crossing < 16; crossing += 1) {
    const target = crossing % 2 === 0 ? second : first;
    Object.assign(world.character, {
      action: 'walk', intent: 'explore', target: { ...target },
      path: [{ ...target }], moveCooldown: 0,
    });
    stepWorld(world);
  }

  assert.equal(world.stats.steps, 16);
  assert.equal(walked.visits, 8);
  assert.ok(walked.wear >= 0.25, '繰り返し踏んだ場所が道として読める');
  assert.ok(walked.grass < initialGrass, '通行で草が減る');
  assert.equal(untouched.visits, 0);
  assert.equal(untouched.wear, 0);
});

test('眠っている間に未使用の道が薄れ、草が戻る', () => {
  const world = createWorld({ seed: '道の回復' });
  const abandoned = world.tiles[indexOf(world, { x: 1, y: 22 })];
  Object.assign(abandoned, { wear: 0.8, grass: 0.01, moisture: 0.6, fertility: 0.8 });
  Object.assign(world.character, {
    energy: 0, hunger: 0, action: 'sleep', intent: 'sleep',
    target: { ...world.nest }, path: [], actionTicks: 0,
  });
  const initialVisits = abandoned.visits;

  stepWorld(world, 360);

  assert.equal(world.stats.steps, 0, '対象期間中の通行を除外する');
  assert.equal(abandoned.visits, initialVisits);
  assert.ok(abandoned.wear < 0.8, '使わない道が薄れる');
  assert.ok(abandoned.grass > 0.01, '草が戻る');
});

function seedWorld({ dry = false, competing = false } = {}) {
  const world = createWorld({ seed: '発芽の条件比較', climate: dry ? 'dry' : 'mild' });
  world.trees = competing ? [{ id: 0, x: 6, y: 5, growth: 1, fruit: 1, shape: 10,
    vitality: 1, exhaustion: 0 }] : [];
  world.seeds = [{ x: 5, y: 5, age: 240 }];
  for (const tile of world.tiles) tile.shade = 0;
  Object.assign(world.tiles[indexOf(world, world.seeds[0])], {
    moisture: dry ? 0 : 0.6, fertility: 0.8, wear: 0, shade: 0, shore: false,
  });
  return world;
}

function growWithoutTraffic(world) {
  // 通行・運搬・天候抽選を停止した比較で、水分と競合だけを変える。
  for (let interval = 0; interval < 300; interval += 1) {
    world.tick += ENVIRONMENT_INTERVAL;
    updateEnvironment(world);
  }
}

test('水分・土・空間がそろうと種が芽になり、元の種は重複して残らない', () => {
  const world = seedWorld();
  growWithoutTraffic(world);

  assert.equal(world.stats.germinations, 1);
  assert.equal(world.seeds.length, 0);
  assert.equal(world.trees.length, 1);
  assert.deepEqual({ x: world.trees[0].x, y: world.trees[0].y }, { x: 5, y: 5 });
  assert.ok(world.trees[0].growth > 0.06, '発芽後も同じ木が育つ');
  assert.equal(world.diary.filter(entry => entry.type === 'sprout').length, 1);
});

test('乾いた土では、時間が経つだけで発芽しない', () => {
  const world = seedWorld({ dry: true });
  growWithoutTraffic(world);

  assert.equal(world.stats.germinations, 0);
  assert.equal(world.trees.length, 0);
  assert.equal(world.seeds.length, 1, '種は休眠したまま残る');
  assert.ok(world.seeds[0].age > TICKS_PER_DAY);
});

test('既存の木と場所が競合する種は、湿った土でも発芽しない', () => {
  const world = seedWorld({ competing: true });
  const existingTree = world.trees[0];
  const originalTreePoint = { x: existingTree.x, y: existingTree.y }, competingSeed = world.seeds[0];
  growWithoutTraffic(world);

  // 別の自然落果からの発芽は許し、競合している元の種だけが残ることを確かめる。
  assert.equal(world.trees.some(tree => tree.x === competingSeed.x && tree.y === competingSeed.y), false);
  assert.equal(world.seeds.includes(competingSeed), true, '元の競合種は未発芽で残る');
  assert.equal(world.trees.find(tree => tree.id === existingTree.id), existingTree, '既存の個体を置き換えない');
  assert.deepEqual({ x: existingTree.x, y: existingTree.y }, originalTreePoint);
});

function walkableArea(world) {
  const found = new Set([indexOf(world, world.nest)]);
  const pending = [world.nest];
  for (let cursor = 0; cursor < pending.length; cursor += 1) {
    const point = pending[cursor];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = { x: point.x + dx, y: point.y + dy };
      if (next.x < 0 || next.y < 0 || next.x >= world.width || next.y >= world.height) continue;
      const index = indexOf(world, next);
      if (found.has(index) || world.tiles[index].terrain !== 'land') continue;
      found.add(index);
      pending.push(next);
    }
  }
  return found;
}

for (const terrain of ['meadow', 'grove', 'waterside']) {
  for (const climate of ['mild', 'dry', 'wet']) {
    test(`${terrain} / ${climate}: 寝床から全陸地・初期資源・日当たりへ到達できる`, () => {
      const world = createWorld({ seed: `到達可能性-${terrain}-${climate}`, terrain, climate, richness: 'sparse' });
      const area = walkableArea(world);
      assert.equal(world.tiles[indexOf(world, world.nest)].terrain, 'land');
      assert.equal(area.size, world.tiles.filter(tile => tile.terrain === 'land').length);
      assert.ok(world.trees.length > 0);
      assert.ok(world.trees.some(tree => tree.fruit >= 1));
      for (const tree of world.trees) assert.ok(area.has(indexOf(world, tree)), '採集対象へ歩ける');
      assert.ok([...area].some(index => world.tiles[index].shade < 0.2), '日中の回復場所がある');
      assert.ok(world.character.memory.some(item => item.fruit >= 1), '開始位置で近くの食料を観測できる');
      assert.deepEqual(validateWorld(world), { ok: true });
    });
  }
}

for (const climate of ['dry', 'wet']) {
  test(`${climate}: 空腹・光切れ・疲労・実ゼロから生活が回復する`, () => {
    const world = createWorld({ seed: 'recovery', climate, richness: 'sparse' });
    Object.assign(world.character, { energy: 0, light: 0, hunger: 100 });
    for (const tree of world.trees) tree.fruit = 0;

    stepWorld(world, TICKS_PER_DAY * 5);

    assert.ok(world.stats.meals > 0, '回復した実を採って食べる');
    assert.ok(world.stats.steps > 0, '生活の移動を再開する');
    assert.ok(world.character.energy > 25, '睡眠から活動力が戻る');
    assert.ok(world.character.light > 25, '光が補充される');
    assert.ok(world.character.hunger < 90, '最大の空腹に張り付かない');
    assert.deepEqual(validateWorld(world), { ok: true });
  });
}
