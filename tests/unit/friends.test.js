import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { inheritAppearance } from '../../src/simulation/appearance.js';
import { bestFriend, friendScene, rememberLeisure, repetitionCost, updateFriends, validateFriends } from '../../src/simulation/friends.js';
import { restoreWorld, validateWorld } from '../../src/persistence/storage.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { drawFriends } from '../../src/rendering/friends.js';

function together(n = 2) {
  const world = createWorld();
  for (let id = 2; id <= n; id++) {
    const actor = structuredClone(world.characters[0]);
    actor.id = id;
    actor.origin = 'visitor';
    actor.traits.appearance = inheritAppearance(world.config.seed, id);
    actor.character.x += id - 1;
    actor.character.previousX = actor.character.x;
    world.characters.push(actor);
    world.population.nextId++;
    world.population.arrivals++;
  }
  world.tick = 9;
  return world;
}

function resume(world) {
  const restored = restoreWorld(JSON.parse(JSON.stringify(world)));
  assert.equal(restored.error, null);
  return restored.world;
}

function checkDrawing(world) {
  const saved = structuredClone(world);
  for (const compact of [false, true]) {
    const { figures } = gardenSceneLayout(world, { compact });
    const draw = () => {
      const pixels = [];
      const ctx = { save() {}, restore() {}, fillRect(...args) { pixels.push([this.fillStyle, ...args]); } };
      drawFriends(ctx, world, figures, 1234);
      return pixels;
    };
    const first = draw();
    assert.ok(first.length);
    assert.deepEqual(draw(), first);
  }
  assert.deepEqual(world, saved);
}

test('追いついたときだけ鬼を交代して二人で休む。途中再開と中断、参加者の重複', () => {
  const w = together();
  stepWorld(w);
  assert.equal(friendScene(w, 1).chaser, true);
  checkDrawing(w);
  const restored = resume(w);
  const broken = structuredClone(w);
  broken.friends.game.ids[1] = 1;
  assert.equal(validateWorld(broken).ok, false);
  const hungry = structuredClone(w);
  hungry.character.hunger = 65;
  stepWorld(hungry);
  assert.equal(hungry.friends.game, null);
  assert.ok(!hungry.diary.some(e => e.type === 'tag'));
  let switched = false, rested = false;
  for (let i = 0; i < 85; i++) {
    stepWorld(w);
    switched ||= !!friendScene(w, 2)?.chaser;
    rested ||= !!friendScene(w, 1)?.rest && !!friendScene(w, 2)?.rest;
  }
  assert.ok(switched && rested);
  assert.equal(w.diary.filter(e => e.type === 'tag').length, 1);
  assert.equal(w.friends.game, null);
  stepWorld(restored, 85);
  assert.deepEqual(restored, w);
});

test('いっしょに過ごした仲間を覚え、離れた相手を訪ねて再会したときだけ記録する', () => {
  const w = together();
  for (const tick of [20, 40, 60]) {
    w.tick = tick;
    updateFriends(w);
  }
  assert.equal(bestFriend(w, 1), 2);
  const b = w.characters[1].character;
  b.x = b.previousX = w.character.x + 6;
  w.tick = 229;
  stepWorld(w);
  assert.equal(friendScene(w, 1).kind, 'seek');
  assert.ok(!w.diary.some(e => e.type === 'reunion'));
  const restored = resume(w);
  for (let i = 0; i < 28; i++) {
    stepWorld(w);
    if (friendScene(w, 1)?.kind === 'reunion') break;
  }
  assert.equal(friendScene(w, 2).kind, 'reunion');
  assert.ok(w.diary.some(e => e.type === 'reunion'));
  checkDrawing(w);
  stepWorld(restored, w.tick - restored.tick);
  assert.deepEqual(restored, w);
});

test('余暇の重みは本人の最近の繰り返しで低下し、時間がたつと元に戻る', () => {
  const w = together();
  const first = actorView(w, w.characters[0]), second = actorView(w, w.characters[1]);
  rememberLeisure(first, 'flower');
  const initial = repetitionCost(first, 'flower');
  w.tick++;
  rememberLeisure(first, 'flower');
  assert.ok(repetitionCost(first, 'flower') > initial && initial > 0);
  assert.equal(repetitionCost(first, 'nest'), 0);
  assert.equal(repetitionCost(second, 'flower'), 0);
  w.tick += 1200;
  assert.equal(repetitionCost(first, 'flower'), 0);
  w.simulationVersion = 56;
  const before = structuredClone(w.friends);
  rememberLeisure(first, 'flower');
  assert.deepEqual(w.friends, before);
});

test('光は近くの子からその隣へ伝わる。眠った子には伝わらず、資源を消費しない', () => {
  const w = together(4);
  for (const actor of w.characters) actor.character.x = actor.id * 4;
  w.characters[3].character.action = 'sleep';
  const stock = w.characters.map(a => a.character.light);
  for (const tick of [180, 186, 192, 198]) {
    w.tick = tick;
    updateFriends(w);
  }
  assert.deepEqual(w.friends.wave, [{id: 1, tick: 180}, {id: 2, tick: 186}, {id: 3, tick: 192}]);
  assert.deepEqual(w.characters.map(a => a.character.light), stock);
  assert.ok(validateFriends(w));
  checkDrawing(w);
});

test('日暮れに集まって夜に一度だけ打ち上げる。雨や花の不足で中止する', () => {
  const w = together();
  w.tick = 1369;
  stepWorld(w);
  assert.equal(friendScene(w, 1).kind, 'festival');
  const restored = resume(w);
  const rain = structuredClone(w);
  rain.weather = 'rain';
  stepWorld(rain);
  assert.equal(rain.friends.game, null);
  const sparse = structuredClone(w);
  sparse.flowers.length = 0;
  stepWorld(sparse, 30);
  assert.equal(sparse.friends.game, null);
  assert.ok(!sparse.diary.some(e => e.type === 'light-festival'));
  stepWorld(w, 29);
  const scarce = structuredClone(w);
  scarce.population.foodPerHead = 0;
  stepWorld(scarce);
  stepWorld(w);
  assert.equal(w.friends.game.phase, 'launch');
  assert.equal(w.friends.lastFestival, 1);
  assert.ok(w.characters.every((a, i) => scarce.characters[i].character.light - a.character.light === 1));
  checkDrawing(w);
  const launched = resume(w);
  stepWorld(w, 48);
  stepWorld(launched, 48);
  stepWorld(restored, w.tick - restored.tick);
  assert.equal(w.diary.filter(e => e.type === 'light-festival').length, 1);
  assert.deepEqual(launched, w);
  assert.deepEqual(restored, w);
});
