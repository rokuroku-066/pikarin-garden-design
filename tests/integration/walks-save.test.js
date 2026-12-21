import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { scenery, strollPlan } from '../../src/character/walks.js';
import { loadWorld, saveWorld, validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function familiarPlaces() {
  const world = createWorld({ seed: 'みちくさ' });
  world.tick = 605;
  world.trees = [];
  world.bushes = [];
  world.flowers = [];
  world.seeds = [];
  for (const tile of world.tiles) {
    Object.assign(tile, { terrain: 'land', visits: 0, shore: false, shade: 0, puddle: 0,
      shallow: 0, moisture: 0.45, fertility: 0.7, grass: 0.55, wear: 0, twigs: 0 });
  }
  Object.assign(world.nest, { x: 22, y: 15 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10, energy: 85,
    hunger: 12, light: 80, lastBuildTick: world.tick, lastNestWorkTick: world.tick, memory: [] });
  tileAt(world, 10, 10).visits = 3;
  tileAt(world, 14, 10).visits = 6;
  tileAt(world, 12, 13).visits = 3;
  stepWorld(world);
  assert.equal(world.social.task?.kind, 'stroll');
  assert.deepEqual(world.social.task.stops, [{ x: 14, y: 10 }, { x: 12, y: 13 }]);
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  return loadWorld(storage).world;
}

test('散歩を完走した子は一か所目を保ち、次は前回の終点から離れた木陰へ。旧版と再開も比較する', () => {
  const original = stepWorld(familiarPlaces(), 60);
  const world = resume(original);
  assert.deepEqual(world, original);
  assert.equal(world.social.choices.find(c => c.kind === 'stroll')?.count, 1);
  world.tick += TICKS_PER_DAY;
  const c = world.character;
  Object.assign(c, { x: 10, y: 10, previousX: 10, previousY: 10, energy: 90, hunger: 10 });
  for (const tile of world.tiles) tile.visits = 0;
  const first = { x: 14, y: 10 }, previous = { x: 12, y: 13 }, shade = { x: 12, y: 9 };
  tileAt(world, 14, 10).visits = 10;
  tileAt(world, 12, 13).visits = 9;
  Object.assign(tileAt(world, 12, 9), { visits: 3, shade: .7 });
  assert.equal(scenery(world, shade), '木陰');
  const before = structuredClone(world);
  assert.deepEqual(strollPlan(world).stops, [first, shade]);
  assert.deepEqual(world, before);
  world.simulationVersion = 58;
  assert.deepEqual(strollPlan(world).stops, [first, previous]);
  world.simulationVersion = 59;
  tileAt(world, 12, 9).puddle = 1;
  assert.deepEqual(strollPlan(world).stops, [first, previous]);
});

test('散歩中の水たまりを迂回し、道中の開花を覚え、翌日のコースに加える。途中再開も一致する', () => {
  const world = familiarPlaces();
  assert.deepEqual(world.character.path[0], { x: 11, y: 10 });
  tileAt(world, 11, 10).puddle = 1;
  world.flowers.push({ x: 11, y: 8, id: world.nextFlowerId++, kind: 1, phase: 'bloom', progress: 0,
    vitality: 0.8, lightReserve: 0, reserve: 0.7, heritage: world.progress.seeds[0].heritage });
  stepWorld(world);
  assert.ok(world.social.task.detour);
  const detour = resume(world);
  stepWorld(world, 30);
  assert.equal(world.social.task.index, 1);
  assert.equal(tileAt(world, 11, 10).visits, 0);
  assert.deepEqual(world.social.walks.flower, { x: 11, y: 9, id: world.flowers[0].id });
  const second = resume(world);
  stepWorld(world, 24);
  assert.deepEqual(stepWorld(detour, 54), world);
  assert.deepEqual(stepWorld(second, 24), world);
  assert.equal(world.diary.filter(entry => entry.type === 'stroll-flower').length, 1);
  assert.equal(world.diary.filter(entry => entry.type === 'stroll').length, 1);
  assert.equal(world.social.choices.find(choice => choice.kind === 'stroll').count, 1);
  assert.equal(strollPlan(world), null);
  world.tick += TICKS_PER_DAY;
  assert.deepEqual(strollPlan(world).target, { x: 11, y: 9 });
  world.flowers[0].phase = 'seed';
  assert.deepEqual(strollPlan(world).target, { x: 14, y: 10 });
});

test('二つ目の寄り道で雨・空腹・疲労を優先すると散歩完了を記録しない', () => {
  const world = familiarPlaces();
  stepWorld(world, 24);
  assert.equal(world.social.task.index, 1);
  for (const change of [
    w => { w.weather = 'rain'; },
    w => { w.character.hunger = 60; },
    w => { w.character.energy = 20; },
  ]) {
    const interrupted = structuredClone(world);
    change(interrupted);
    stepWorld(interrupted);
    assert.equal(interrupted.social.task, null);
    assert.equal(interrupted.social.walks.lastDay, 0);
    assert(!interrupted.social.choices.some(choice => choice.kind === 'stroll'));
    assert(!interrupted.diary.some(event => event.type === 'stroll'));
    assert.deepEqual(validateWorld(interrupted), { ok: true });
  }
});

test('散歩中の飛び石の先で遠回りしたら近道の記録を取り消し、立ち寄り先の飾りは眺める', () => {
  const world = familiarPlaces();
  Object.assign(tileAt(world, 11, 10), { stone: true, puddle: 1 });
  world.ornaments.push({ kind: 'pinwheel', x: 12, y: 10, leafWidth: 0.6, branchSpread: 0.7,
    lastVisit: null, extraLeaf: null });
  stepWorld(world);
  assert.equal(world.character.shortcut.savedSteps, 2);
  tileAt(world, 12, 10).puddle = 1;
  stepWorld(world, 3);
  assert.equal(world.character.shortcut, undefined);
  stepWorld(world, 16);
  assert.equal(world.character.facing, 'left');
  stepWorld(world, 40);
  assert(!world.records.memories.some(event => event.type === 'stone-crossing'));
  assert.equal(world.diary.filter(event => event.type === 'ornament-visit').length, 1);
  assert.equal(world.diary.filter(event => event.type === 'stroll').length, 1);
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('散歩の経路・立ち寄る順・花の記憶に矛盾があれば保存を拒む', () => {
  const world = familiarPlaces();
  for (const change of [
    s => { s.task.index = 1; },
    s => { s.task.stops.reverse(); },
    s => { s.task.stops[1] = s.task.stops[0]; },
    s => { s.task.detour = { x: 18, y: 9 }; },
    s => { s.walks.flower = { x: 10, y: 10, id: world.nextFlowerId }; },
    s => { s.walks.lastDay = 2; },
  ]) {
    const broken = structuredClone(world);
    change(broken.social);
    assert.equal(validateWorld(broken).ok, false, String(change));
  }
});
