import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { updateNestComfort } from '../../src/simulation/ecology.js';
import { saveWorld, loadWorld, validateWorld } from '../../src/persistence/storage.js';
import { describeAction } from '../../src/ui/narrative.js';

function garden() {
  const world = createWorld({ seed: '寝床と寄り道', season: 'spring' });
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: 0.5, shade: 0, grass: 0.5, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  world.trees = [];
  world.flowers = [];
  world.tick = 600;
  Object.assign(world.nest, { x: 10, y: 10, leaves: 0, twigs: 0, repairs: 0 });
  updateNestComfort(world);
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    energy: 90, hunger: 15, light: 90, action: 'explore', intent: 'explore',
    target: null, path: [], memory: [], carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, lastLeisureTick: 600, lastBuildTick: 0,
    wetness: 0, moveCooldown: 0 });
  return world;
}

function advance(world, count = 1) {
  for (let index = 0; index < count; index++) {
    world.tick += 1;
    stepCharacter(world);
  }
}

function until(world, condition, maximum = 200) {
  for (let index = 0; index < maximum && !condition(); index++) advance(world);
  assert.ok(condition(), `${maximum}tick以内に行動が完了する`);
}

function resume(world) {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const saved = saveWorld(world, storage);
  assert.equal(saved.ok, true, saved.error);
  const loaded = loadWorld(storage);
  assert.ok(loaded.world, loaded.error);
  return loaded.world;
}

function inspecting(world, kind = 'flower') {
  world.flowers = [{ id: 0, x: 11, y: 10, kind: 0, phase: 'bloom', progress: 0.4, vitality: 1, reserve: 0.65 }];
  world.nextFlowerId = Math.max(1, world.nextFlowerId);
  Object.assign(world.character, { action: 'inspect', intent: 'inspect', inspectKind: kind,
    target: { x: 10, y: 10 }, path: [], actionTicks: 0, lastLeisureTick: world.tick });
}

test('実在する材料だけを一束採り、運搬途中の保存からも一度だけ寝床へ組み込む', () => {
  const world = garden();
  const source = tileAt(world, 11, 10);
  source.litter = 0.48;
  until(world, () => world.character.carrying === 'leaf');
  assert.equal(world.character.intent, 'build');
  assert.ok(Math.abs(source.litter - 0.32) < 1e-10);
  assert.equal(world.nest.leaves, 0);
  assert.equal(world.stats.materialsGathered, 1);
  const restored = resume(world);
  const remaining = 65;
  advance(world, remaining);
  advance(restored, remaining);
  assert.deepEqual(restored, world);
  assert.equal(world.stats.nestBuilds, 1);
  assert.equal(world.nest.repairs, 1);
  assert.ok(Math.abs(world.nest.leaves - 0.16) < 1e-10);
  assert.ok(world.nest.comfort > 0);
  assert.equal(world.character.carrying, null);
  assert.ok(Math.abs(source.litter + world.nest.leaves - 0.48) < 1e-10);
});

test('満床では材料を減らさず、採集先の材料がなくなったら終了する', () => {
  const full = garden();
  full.nest.leaves = 1; full.nest.twigs = 1;
  tileAt(full, 11, 10).litter = 0.48;
  advance(full);
  assert.notEqual(full.character.intent, 'gather');
  assert.equal(tileAt(full, 11, 10).litter, 0.48);

  const gone = garden();
  tileAt(gone, 12, 10).twigs = 0.48;
  advance(gone);
  assert.equal(gone.character.intent, 'gather');
  tileAt(gone, 12, 10).twigs = 0;
  advance(gone);
  assert.notEqual(gone.character.intent, 'gather');
  assert.equal(gone.stats.materialsGathered, 0);
  assert.equal(gone.character.carrying, null);
});

test('材料運搬中に空腹になると材料を地面へ戻し、食事探しを優先する', () => {
  const world = garden();
  tileAt(world, 11, 10).litter = 0.48;
  until(world, () => world.character.carrying === 'leaf');
  world.character.hunger = 60;
  advance(world);
  assert.equal(world.character.carrying, null);
  assert.notEqual(world.character.intent, 'build');
  assert.equal(world.stats.nestBuilds, 0);
  const material = world.tiles.reduce((sum, tile) => sum + tile.litter, 0) + world.nest.leaves;
  assert.ok(Math.abs(material - 0.48) < 1e-10);
});

test('材料返却先が満杯でも生活を優先し、余剰を土へ還元する', () => {
  const world = garden();
  for (const tile of world.tiles) tile.litter = 1;
  const ground = tileAt(world, world.nest.x, world.nest.y);
  ground.fertility = 0.3;
  Object.assign(world.character, { action: 'build', intent: 'build', target: { x: 10, y: 10 },
    carrying: 'leaf', materialKind: 'leaf', hunger: 60, path: [] });
  advance(world);
  assert.equal(world.character.carrying, null);
  assert.notEqual(world.character.intent, 'build');
  assert.equal(ground.litter, 1);
  assert.ok(Math.abs(ground.fertility - (0.3 + 0.16 * 0.06)) < 1e-10);
  assert.equal(world.stats.nestBuilds, 0);
});

test('観察の目標と経路が食い違う保存を拒否し、対象なしでも行動処理は停止しない', () => {
  const world = garden();
  inspecting(world, 'nest');
  Object.assign(world.character, { x: 0, y: 0, previousX: 0, previousY: 0 });
  assert.equal(validateWorld(world).ok, false, '経路なしで目標だけが遠い状態を拒否');
  assert.doesNotThrow(() => advance(world));
  assert.equal(world.stats.inspections, 0);
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('寄り道は保存途中から同じ向き・終了時刻で再開し、すぐ繰り返さない', () => {
  const world = garden();
  inspecting(world);
  advance(world, 7);
  assert.equal(world.character.facing, 'right');
  assert.equal(describeAction(world), '花を眺めています');
  const restored = resume(world);
  advance(world, 14); advance(restored, 14);
  assert.deepEqual(restored, world);
  assert.equal(world.stats.inspections, 1);
  assert.notEqual(world.character.intent, 'inspect');
});

test('花が消えた寄り道と、空腹・眠気・光不足・雨で必要性が高まった寄り道は終了する', () => {
  const gone = garden(); inspecting(gone); gone.flowers = [];
  advance(gone);
  assert.notEqual(gone.character.intent, 'inspect');
  assert.equal(gone.stats.inspections, 0);
  for (const state of [{ hunger: 60 }, { energy: 10 }, { light: 10 }, { rain: true }]) {
    const world = garden(); inspecting(world);
    if (state.rain) world.weather = 'rain';
    else Object.assign(world.character, state);
    advance(world);
    assert.notEqual(world.character.intent, 'inspect');
    assert.equal(world.stats.inspections, 0);
  }
});

test('雨後の水滴払いは有限時間で濡れを減らし、途中保存からも一回で終了する', () => {
  const world = garden();
  Object.assign(world.character, { wetness: 0.9, lastLeisureTick: 0 });
  advance(world);
  assert.equal(world.character.action, 'shake');
  advance(world, 3);
  const restored = resume(world);
  advance(world, 6); advance(restored, 6);
  assert.deepEqual(restored, world);
  assert.equal(world.stats.shakes, 1);
  assert.ok(world.character.wetness < 0.3);
  assert.notEqual(world.character.intent, 'shake');
});

test('足跡は濡れた地面への実際の一歩だけに残り、停止中や乾いた地面には残らない', () => {
  const wet = garden();
  Object.assign(wet.character, { action: 'walk', intent: 'explore',
    target: { x: 11, y: 10 }, path: [{ x: 11, y: 10 }] });
  tileAt(wet, 11, 10).puddle = 0.2;
  advance(wet);
  assert.equal(tileAt(wet, 11, 10).footprints, 0.3);
  advance(wet);
  assert.equal(tileAt(wet, 11, 10).footprints, 0.3);
  assert.equal(tileAt(wet, 10, 10).footprints, 0);
  const dry = garden();
  Object.assign(dry.character, { action: 'walk', intent: 'explore',
    target: { x: 11, y: 10 }, path: [{ x: 11, y: 10 }] });
  advance(dry);
  assert.equal(tileAt(dry, 11, 10).footprints, 0);
});

test('寝床に材料がなくても睡眠で回復し、整った寝床は回復を少し増やす', () => {
  const empty = garden(), built = garden();
  built.nest.leaves = 1; built.nest.twigs = 1;
  updateNestComfort(built);
  for (const world of [empty, built]) {
    Object.assign(world.character, { action: 'sleep', intent: 'sleep', energy: 20,
      target: { x: 10, y: 10 }, actionTicks: 0 });
    advance(world, 20);
  }
  assert.ok(empty.character.energy > 20);
  assert.ok(built.character.energy > empty.character.energy);
});
