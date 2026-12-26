import { neutralHeritage } from '../../src/simulation/heritage.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateEnvironment, updateShade } from '../../src/simulation/environment.js';
import { observe } from '../../src/character/behavior.js';
import { ENVIRONMENT_INTERVAL, MAX_SEEDS } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';

function isolatedTree({ climate = 'mild', fertility = 0.8, vitality = 1, exhaustion = 0.1 } = {}) {
  const world = createWorld({ seed: '植物の循環', climate });
  world.trees = [{ heritage: neutralHeritage(), id: 0, x: 5, y: 5, growth: 0.9, fruit: 2.9, shape: 54321, vitality, exhaustion }];
  world.nextTreeId = 1;
  world.seeds = [];
  for (const tile of world.tiles) Object.assign(tile, { fertility, shade: 0 });
  Object.assign(world.tiles[5 * world.width + 5], { terrain: 'land', moisture: 0.6, wear: 0, shore: false });
  updateShade(world);
  return world;
}

function grow(world, intervals, weather = 'sunny') {
  for (let i = 0; i < intervals; i += 1) {
    world.tick += ENVIRONMENT_INTERVAL;
    world.weather = weather;
    updateEnvironment(world);
  }
}

test('同じ経過時間でも水・土・光が健全さと累積消耗に差を作る', () => {
  const thriving = isolatedTree();
  const dry = isolatedTree({ climate: 'dry', fertility: 0.05 });
  const cloudy = isolatedTree();
  grow(thriving, 600);
  grow(dry, 600);
  grow(cloudy, 600, 'cloudy');

  assert.equal(thriving.tick, dry.tick);
  assert.ok(thriving.trees[0].vitality > dry.trees[0].vitality + 0.15);
  assert.ok(thriving.trees[0].exhaustion > cloudy.trees[0].exhaustion,
    '光を使う代謝を積算し、同じ日数だけでは同じ消耗にならない');
  assert.equal(thriving.trees[0].shape, 54321);
});

test('条件が改善すると衰えた木が同じIDと形のまま回復し、枝の成長を巻き戻さない', () => {
  const world = isolatedTree({ vitality: 0.2 });
  const tree = world.trees[0];
  const beforeGrowth = tree.growth;
  const beforeShade = world.tiles[5 * world.width + 5].shade;
  grow(world, 600);

  assert.equal(world.trees[0], tree);
  assert.equal(tree.id, 0);
  assert.equal(tree.shape, 54321);
  assert.ok(tree.vitality > 0.65);
  assert.ok(tree.growth >= beforeGrowth);
  assert.ok(world.tiles[5 * world.width + 5].shade > beforeShade);
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('代謝を使い切った木は好条件でも更新され、消耗の小さい木は回復できる', () => {
  const exhausted = isolatedTree({ fertility: 1, vitality: 0.2, exhaustion: 1 });
  const recovering = isolatedTree({ fertility: 1, vitality: 0.2, exhaustion: 0.1 });
  const exhaustedTree = exhausted.trees[0], recoveringTree = recovering.trees[0];
  for (const world of [exhausted, recovering]) {
    // 時刻・水・土を毎回好条件に保ち、暦や悪天候による枯死から切り分ける。
    world.tick = 600;
    world.weather = 'sunny';
    for (let i = 0; i < 700 && world.trees.length; i += 1) {
      Object.assign(world.tiles[5 * world.width + 5], { moisture: 0.58, fertility: 1 });
      updateEnvironment(world);
    }
  }
  assert.equal(exhausted.trees.some(tree => tree.id === exhaustedTree.id), false);
  assert.equal(exhausted.stats.withered, 1);
  // 回復中の親から別の種も生まれるため、木の総数ではなく元の個体を追う。
  const recovered = recovering.trees.find(tree => tree.id === recoveringTree.id);
  assert.equal(recovered, recoveringTree);
  assert.ok(recovered.vitality > 0.8);
  assert.equal(recovered.id, 0);
  assert.equal(recovered.shape, 54321);
});

test('枯れた木の日陰が減り、残っていた実の範囲で落ちた種から新しい木が育つ', () => {
  const world = isolatedTree({ vitality: 0.001, exhaustion: 1 });
  const root = world.tiles[5 * world.width + 5];
  const originalShade = root.shade;
  grow(world, 1);

  assert.equal(world.stats.withered, 1);
  assert.equal(world.trees.length, 0);
  assert.ok(root.shade < originalShade);
  assert.ok(world.seeds.length >= 1 && world.seeds.length <= 2, '実2.9個から最大2粒');
  assert.ok(world.diary.some(entry => entry.type === 'wither'));
  grow(world, 600);
  assert.ok(world.stats.germinations > 0);
  assert.ok(world.trees.every(tree => tree.id !== 0 && tree.exhaustion < 1));
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('実がない木から種を作らず、自然落下でも種の上限を越えない', () => {
  const empty = isolatedTree({ vitality: 0.001, exhaustion: 1 });
  empty.trees[0].fruit = 0;
  grow(empty, 1, 'rain');
  assert.equal(empty.seeds.length, 0);
  assert.equal(empty.stats.withered, 1);

  const full = isolatedTree({ vitality: 0.001, exhaustion: 1 });
  full.seeds = Array.from({ length: MAX_SEEDS }, () => ({ ...full.nest, age: 0 }));
  grow(full, 1, 'rain');
  assert.equal(full.seeds.length, MAX_SEEDS);
});

test('新芽は既存木から4セルの空間を必要とし、保存済みの木は動かさない', () => {
  for (const gap of [3, 4]) {
    const world = isolatedTree();
    world.seeds = [{ x: 5 + gap, y: 5, age: 240 }];
    const seed = world.seeds[0], existingTree = world.trees[0];
    Object.assign(world.tiles[5 * world.width + 5 + gap],
      { terrain: 'land', moisture: 0.6, wear: 0, shore: false });
    grow(world, 600);
    // 別の自然落果も発芽できる。明示した種の場所と参照を直接検査する。
    assert.equal(world.trees.filter(tree => tree.x === seed.x && tree.y === seed.y).length,
      gap === 4 ? 1 : 0);
    assert.equal(world.seeds.includes(seed), gap !== 4);
    assert.equal(world.trees.find(tree => tree.id === existingTree.id), existingTree);
    assert.deepEqual({ x: existingTree.x, y: existingTree.y }, { x: 5, y: 5 });
  }
});

test('遠くで採った実は昼に現地でも食べ、雨の夜は巣寄りの場所を選ぶ', () => {
  const choices = { day: 0, rainyNight: 0 };
  for (let sample = 0; sample < 20; sample += 1) {
    for (const mode of ['day', 'rainyNight']) {
      const world = createWorld({ seed: `採食場所-${sample}`, personality: 'cautious' });
      world.tick = mode === 'day' ? 600 : 1700;
      world.weather = mode === 'day' ? 'sunny' : 'rain';
      Object.assign(world.character, { x: 3, y: 20, previousX: 3, previousY: 20,
        carrying: 'fruit', carryingFrom: { x: 3, y: 20 } });
      stepWorld(world);
      const destination = world.character.target;
      assert.equal(world.character.intent, 'carry');
      if (Math.abs(destination.x - world.nest.x) + Math.abs(destination.y - world.nest.y) > 6) choices[mode]++;
    }
  }
  assert.ok(choices.day >= 15, JSON.stringify(choices));
  assert.ok(choices.rainyNight < choices.day / 2, JSON.stringify(choices));
});

test('消えた木の記憶は近くで確認したときだけ更新し、存在しない実へ繰り返し向かわない', () => {
  const world = createWorld();
  const missing = world.character.memory.find(item => item.x === 11 && item.y === 13);
  assert.ok(missing.fruit >= 1);
  world.trees = world.trees.filter(tree => tree.x !== 11 || tree.y !== 13);
  world.character.memory.push({ x: 0, y: 0, fruit: 2, lastSeen: 0 });
  world.tick = 100;
  observe(world);
  assert.equal(missing.fruit, 0);
  assert.equal(missing.lastSeen, 100);
  assert.equal(world.character.memory.at(-1).fruit, 2, '遠方はまだ確認していない');
});
