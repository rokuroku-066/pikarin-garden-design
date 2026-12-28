import test from 'node:test';
import assert from 'node:assert/strict';
import { ENVIRONMENT_INTERVAL, MAX_EXPERIENCES, TICKS_PER_DAY } from '../../src/core/config.js';
import { currentVisit, favoriteFlower, rememberFlower } from '../../src/character/flower-memory.js';
import { currentDream, emotion, updatePersonality } from '../../src/character/personality.js';
import { flowerAtStop, strollPlan } from '../../src/character/walks.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { actorView } from '../../src/simulation/actors.js';
import { fadeFlowerGlow, leaveFlowerGlow } from '../../src/simulation/flower-glow.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { describeAction } from '../../src/ui/narrative.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function looking() {
  const world = createWorld();
  world.tick = 601;
  const flower = world.flowers[0];
  Object.assign(flower, { x: 10, y: 11, phase: 'bloom', progress: 0 });
  world.flowers = [flower];
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10, target: { x: 10, y: 10 },
    intent: 'inspect', action: 'inspect', actionTicks: 0, inspectKind: 'flower', inspectFlowerId: flower.id });
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const copy = loadWorld(storage).world;
  assert.deepEqual(copy, world);
  return copy;
}

test('つぼみ・到着前・途中で消えた株を数えず、3 tick眺めた株だけを一度覚える', () => {
  for (const change of [
    w => { w.flowers[0].phase = 'bud'; },
    w => { w.flowers.length = 0; },
    w => { w.character.hunger = 99; },
  ]) {
    const world = stepWorld(looking(), 2);
    assert.equal(world.personality.flowerVisits, undefined);
    change(world);
    stepWorld(world);
    assert.equal(world.personality.flowerVisits, undefined);
  }
  const w = looking();
  const { id, x, y, heritage } = w.flowers[0];
  stepWorld(w, 9);
  assert.deepEqual(w.personality.flowerVisits, [
    { id, x, y, color: heritage.color, firstTick: 604, lastTick: 604, visits: 1 },
  ]);
  assert.equal(currentVisit(w).id, id);
  assert.equal(describeAction(w), '花を眺めています');
  assert.equal(w.tiles.some(t => t.flowerGlow), false);
  assert.equal(w.diary.some(e => e.type === 'flower-reunion'), false);
});

test('散歩では通い慣れた花の前に寄り、再会してから次の一歩へ。途中再開も一致する', () => {
  const w = stepWorld(looking(), 3);
  const [flower] = w.flowers;
  const firstStrength = w.personality.flowerGlow;
  const target = { x: 10, y: 10 }, other = { x: 12, y: 11 };
  const c = w.character;
  w.tick += TICKS_PER_DAY;
  Object.assign(c, { x: 11, previousX: 11, inspectKind: null, inspectFlowerId: null,
    intent: 'explore', action: 'explore', target: null, actionTicks: 0 });
  for (const tile of w.tiles) tile.visits = 0;
  tileAt(w, 10, 10).visits = 4;
  tileAt(w, 12, 11).visits = 5;
  assert.deepEqual(strollPlan(w).target, target);
  flower.phase = 'seed';
  assert.deepEqual(strollPlan(w).target, other);
  flower.phase = 'bloom';
  const task = strollPlan(w);
  Object.assign(c, { action: 'walk', intent: 'social', path: [target], target });
  w.social.task = task;
  stepWorld(w, 3);
  assert.equal(currentVisit(w), null);
  const before = resume(w);
  const distracted = structuredClone(w);
  distracted.bird = { phase: 'carry', watcherId: 1, watchUntil: w.tick + 8 };
  distracted.tick++;
  distracted.character.actionTicks++;
  updatePersonality(distracted, false);
  assert.equal(distracted.personality.flowerVisits[0].visits, 1);
  assert.match(describeAction(distracted), /小鳥/);
  stepWorld(w);
  assert.equal(flowerAtStop(w), flower);
  assert.equal(currentVisit(w).visits, 2);
  assert(w.personality.flowerGlow > firstStrength);
  assert.match(describeAction(w), /また会えた/);
  assert.equal(emotion(w), 'joy');
  assert.equal(w.diary.at(-1).type, 'flower-reunion');
  assert.equal(w.diary.at(-1).actorId, 1);
  assert.equal(w.diary.at(-1).color, flower.heritage.color);
  stepWorld(w, 13);
  assert(w.tiles.some(t => t.flowerGlow?.color === flower.heritage.color));
  assert.equal(w.diary.some(e => e.type === 'stroll-return'), false, '迂回発見とは区別する');
  const walking = resume(w);
  stepWorld(w, 50);
  assert.deepEqual(stepWorld(walking, 50), w);
  assert.deepEqual(stepWorld(before, 64), w);
  assert.equal(w.diary.filter(e => e.type === 'flower-reunion').length, 1);
});

test('実際に見た色を夢と家系図へ残し、入れ替わった株と子どもの記憶を混同しない', () => {
  const w = stepWorld(looking(), 3);
  const actor = w.characters[0], p = w.personality;
  const original = structuredClone(favoriteFlower(actor));
  const [flower] = w.flowers;
  flower.id = w.nextFlowerId++;
  flower.heritage.color = '#843292';
  assert.equal(flowerAtStop(w), undefined);
  assert.equal(currentVisit(w), null);
  Object.assign(w.character, { action: 'sleep', intent: 'sleep', actionTicks: 1,
    inspectFlowerId: null, inspectKind: null });
  updatePersonality(w, false);
  assert.equal(p.flowerGlow, undefined);
  w.character.actionTicks = 12;
  assert.equal(currentDream(w), 'flower');
  assert.equal(resume(w).personality.flowerDreamColor, original.color);
  w.character.action = 'explore';
  updatePersonality(w, false);
  assert.equal(p.flowerDreamColor, undefined);
  assert.deepEqual(favoriteFlower(actor), original);
  actor.ageTicks = actor.lifespan - 1;
  w.character.intent = 'explore';
  stepWorld(w);
  assert.deepEqual(favoriteFlower(resume(w).population.history[0]), original);

  const garden = stepWorld(createWorld(), TICKS_PER_DAY);
  assert.equal(garden.characters.length, 2);
  const [a, b] = garden.characters;
  const remembered = structuredClone(a.personality.flowerVisits);
  const bloom = garden.flowers.find(f => f.phase === 'bloom');
  rememberFlower(actorView(garden, b), bloom);
  assert.equal(favoriteFlower(b).id, bloom.id);
  assert.deepEqual(a.personality.flowerVisits, remembered);
});

test('花あかりは最初の数歩を明るく照らし、以前の足あとも再開後に薄れて消える', () => {
  const w = stepWorld(looking(), 3);
  w.personality.flowerGlow = 1;
  const lights = [];
  for (let x = 10; x < 19; x++) {
    const tile = tileAt(w, x, 10);
    Object.assign(tile, { grass: 0, wear: 0, puddle: 0, shallow: 0 });
    leaveFlowerGlow({ ...w, character: { x, y: 10 } });
    lights.push(tile.flowerGlow?.strength ?? 0);
  }
  assert.deepEqual(lights, [1, .875, .75, .625, .5, .375, .25, .125, 0]);
  assert.equal(w.personality.flowerGlow, undefined);
  const tile = tileAt(w, 10, 10);
  for (let i = 0; i < 200; i += ENVIRONMENT_INTERVAL) fadeFlowerGlow(tile, false);
  assert.ok(Math.abs(tile.flowerGlow.strength - .5) < 1e-8);
  const restored = tileAt(resume(w), 10, 10);
  for (let i = 200; i < 400; i += ENVIRONMENT_INTERVAL) {
    fadeFlowerGlow(tile, false);
    fadeFlowerGlow(restored, false);
  }
  assert.equal(tile.flowerGlow, undefined);
  assert.deepEqual(restored, tile);
});

test('交差した足あとの残量に応じて花色が混ざり、雨と踏み固めで薄れる', () => {
  const w = stepWorld(looking(), 3);
  const tile = tileAt(w, 10, 10), p = w.personality, rng = w.rngState;
  const resources = structuredClone([w.character.light, w.progress, w.flowers]);
  const color = p.flowerVisits[0].color;
  tile.flowerGlow = { color: '#000000', strength: 0.5 };
  p.flowerGlow = 0.5;
  leaveFlowerGlow(w);
  const half = color.slice(1).match(/../g).map(c => Math.round(parseInt(c, 16) / 2).toString(16).padStart(2, '0'));
  assert.deepEqual(tile.flowerGlow, { strength: 1, color: '#' + half.join('') });
  assert.equal(w.rngState, rng);
  assert.deepEqual([w.character.light, w.progress, w.flowers], resources);
  const grass = structuredClone(tile), worn = structuredClone(tile);
  Object.assign(grass, { grass: 1, wear: 0 });
  Object.assign(worn, { grass: 0, wear: 1 });
  fadeFlowerGlow(worn, true);
  fadeFlowerGlow(grass, false);
  assert(worn.flowerGlow.strength < grass.flowerGlow.strength);
  for (let i = 0; i < 40; i++) if (grass.flowerGlow) fadeFlowerGlow(grass, false);
  assert.equal(grass.flowerGlow, undefined);
});

test('記憶には件数の上限があり、同じ株は新しい順へ移る。壊れた色・時刻・強さを拒否する', () => {
  const w = createWorld();
  const actor = w.characters[0];
  for (const flower of w.flowers.slice(0, MAX_EXPERIENCES + 1)) {
    flower.phase = 'bloom';
    w.tick++;
    rememberFlower(w, flower);
  }
  const list = w.personality.flowerVisits;
  assert.equal(list.length, MAX_EXPERIENCES);
  assert.equal(list[0].id, w.flowers[1].id);
  assert.equal(favoriteFlower(actor), list.at(-1));
  w.tick++;
  rememberFlower(w, w.flowers[1]);
  assert.equal(list.at(-1).visits, 2);
  assert.equal(list.length, MAX_EXPERIENCES);
  assert.equal(w.diary.some(e => e.type === 'flower-reunion'), false);
  assert.deepEqual(validateWorld(w), { ok: true });
  for (const change of [
    p => { p.flowerVisits[0].color = '#no'; }, p => { p.flowerVisits[0].id = w.nextFlowerId; },
    p => { p.flowerVisits[0].color = '#abcdef'; }, p => { p.flowerVisits[0].x++; },
    p => { p.flowerVisits[0].lastTick = w.tick + 1; }, p => { p.flowerVisits[1].id = p.flowerVisits[0].id; },
    p => { p.flowerVisits[0].visits = 0; }, p => { p.flowerGlow = -1; },
    p => { p.flowerDreamColor = '#000000'; },
    (p, bad) => { bad.tiles[0].flowerGlow = { color: '#ffffff', strength: 2 }; },
  ]) {
    const copy = structuredClone(w);
    change(copy.personality, copy);
    assert.equal(validateWorld(copy).ok, false, String(change));
  }
});
