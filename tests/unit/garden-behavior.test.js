import test from 'node:test';
import assert from 'node:assert/strict';
import { NEST_MATERIAL_CAPACITY } from '../../src/core/config.js';
import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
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
  world.flowers = [{ lightReserve: 0, id: 0, x: 11, y: 10, kind: 0, phase: 'bloom', progress: 0.4, vitality: 1, reserve: 0.65 }];
  world.nextFlowerId = Math.max(1, world.nextFlowerId);
  Object.assign(world.character, { action: 'inspect', intent: 'inspect', inspectKind: kind, inspectFlowerId: kind === 'flower' ? 0 : null,
    target: { x: 10, y: 10 }, path: [], actionTicks: 0, lastLeisureTick: world.tick });
}

// 実採取から寝床への途中まで運んだ状態。採取元に一束分の空きがあり、実際の足元は満杯に近い。
function carryingMaterial(kind, footAmount = 1, island = false) {
  const world = garden(), field = kind === 'leaf' ? 'litter' : 'twigs';
  world.bushes = []; world.seeds = [];
  for (const tile of world.tiles) Object.assign(tile, { litter: 0, twigs: 0, fertility: 0.3, [field]: 1 });
  Object.assign(world.nest, { leaves: kind === 'leaf' ? 0 : 1, twigs: kind === 'twig' ? 0 : 1 });
  updateNestComfort(world);
  Object.assign(world.character, { x: 20, y: 10, previousX: 20, previousY: 10 });
  if (island) {
    for (const [x, y] of [[11, 12], [13, 12], [12, 11], [12, 13]]) tileAt(world, x, y).terrain = 'water';
    tileAt(world, 12, 12)[field] = 0;
  }
  until(world, () => world.character.carrying === kind);
  assert.equal(world.stats.materialsGathered, 1);
  assert.deepEqual(world.character.carryingFrom, { x: 20, y: 10 });
  until(world, () => world.character.x === 12);
  tileAt(world, world.character.x, world.character.y)[field] = footAmount;
  assert.equal(world.character.intent, 'build');
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

test('実在する材料だけを一束採り、運搬途中の保存からも一度だけ寝床へ組み込む', () => {
  const world = garden();
  const source = tileAt(world, 11, 10);
  source.litter = 0.48;
  until(world, () => world.character.carrying === 'leaf');
  assert.equal(world.character.intent, 'build');
  assert.ok(Math.abs(source.litter - 0.30) < 1e-10, '採取元への一歩で.02減り、一束を取り出す');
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
  assert.ok(Math.abs(source.litter + world.nest.leaves + source.visits * .02 - 0.48) < 1e-10,
    '制御した供給なしの地面で、実通行の減少と一束の移送を区別する');
});

test('満床では材料を減らさず、採集先の材料がなくなったら終了する', () => {
  const full = garden();
  full.nest.leaves = NEST_MATERIAL_CAPACITY; full.nest.twigs = NEST_MATERIAL_CAPACITY;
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
  const foot = tileAt(world, world.character.x, world.character.y), before = structuredClone(world.tiles);
  world.character.hunger = 60;
  advance(world);
  assert.equal(world.character.carrying, null);
  assert.equal(world.character.carryingFrom, null);
  assert.equal(world.character.materialKind, null);
  assert.notEqual(world.character.intent, 'build');
  assert.equal(world.stats.nestBuilds, 0);
  assert.equal(world.stats.materialsGathered, 1);
  assert.ok(Math.abs(foot.litter - (before[world.character.y * world.width + world.character.x].litter + .16)) < 1e-10,
    '踏砕き後の足元へ一束だけ戻す');
  for (const [index, tile] of world.tiles.entries()) if (tile !== foot) assert.deepEqual(tile, before[index]);
  const material = world.tiles.reduce((sum, tile) => sum + tile.litter, 0) + world.nest.leaves;
  assert.ok(Math.abs(material + foot.visits * .02 - 0.48) < 1e-10);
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
  assert.equal(world.character.carryingFrom, null);
  assert.equal(world.character.materialKind, null);
  const returnedFertility = ground.fertility;
  advance(world);
  assert.equal(ground.fertility, returnedFertility, '持ち物を空にした後は二重還元しない');
});

test('足元が一部満杯/満杯なら遠方の空きへ飛ばさず、葉と枝の余剰をその場の土へ戻す', () => {
  for (const kind of ['leaf', 'twig']) for (const amount of [0.9, 1]) {
    const world = carryingMaterial(kind, amount), field = kind === 'leaf' ? 'litter' : 'twigs';
    const foot = tileAt(world, world.character.x, world.character.y), before = structuredClone(world.tiles);
    // 生活優先後は寝床へ向かう。返却そのものが乱数・作業回数・日記を増やさないことも分離できる。
    world.character.energy = 10;
    const rng = world.rngState, stats = structuredClone(world.stats), diary = structuredClone(world.diary);
    advance(world);
    assert.equal(world.character.intent, 'sleep');
    assert.equal(world.character.carrying, null);
    assert.equal(world.character.carryingFrom, null);
    assert.equal(world.character.materialKind, null);
    assert.equal(foot[field], 1);
    const beforeFoot = before[world.character.y * world.width + world.character.x];
    assert.ok(Math.abs(foot.fertility - (beforeFoot.fertility + (amount + 0.16 - 1) * 0.06)) < 1e-12);
    for (const [index, tile] of world.tiles.entries()) if (tile !== foot) assert.deepEqual(tile, before[index]);
    assert.equal(world.rngState, rng); assert.deepEqual(world.stats, stats); assert.deepEqual(world.diary, diary);
    assert.deepEqual(validateWorld(world), { ok: true });
  }
});

test('水に囲まれた空きにも材料を転送せず、足元の肥沃度上限を保つ', () => {
  const world = carryingMaterial('twig', 1, true), foot = tileAt(world, world.character.x, world.character.y);
  assert.equal(findPath(world, world.character, { x: 12, y: 12 }), null);
  foot.fertility = 0.999;
  world.character.hunger = 60;
  advance(world);
  assert.equal(foot.twigs, 1); assert.equal(foot.fertility, 1);
  assert.equal(tileAt(world, 12, 12).twigs, 0);
  assert.equal(tileAt(world, 20, 10).twigs, 0.84);
  assert.equal(world.character.carrying, null);
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('採取前の中断では材料を作らず、到達不能や満床の返却も現在地だけで終える', () => {
  const ungathered = garden(); tileAt(ungathered, 11, 10).litter = 0.48;
  advance(ungathered); assert.equal(ungathered.character.intent, 'gather');
  const before = structuredClone(ungathered.tiles);
  ungathered.character.energy = 10; advance(ungathered);
  assert.deepEqual(ungathered.tiles, before);
  assert.equal(ungathered.stats.materialsGathered, 0);
  assert.equal(ungathered.character.carrying, null);

  for (const situation of ['unreachable', 'full']) {
    const world = garden(); world.bushes = [];
    const c = world.character;
    Object.assign(c, { carrying: 'leaf', carryingFrom: { x: 2, y: 2 }, materialKind: 'leaf',
      action: 'explore', intent: 'explore', target: null, path: [], lastBuildTick: world.tick });
    if (situation === 'unreachable') {
      Object.assign(c, { x: 2, y: 2, previousX: 2, previousY: 2 });
      for (const [x, y] of [[9, 10], [11, 10], [10, 9], [10, 11]]) tileAt(world, x, y).terrain = 'water';
    } else {
      world.nest.leaves = NEST_MATERIAL_CAPACITY;
      Object.assign(c, { action: 'build', intent: 'build', target: { x: 10, y: 10 }, actionTicks: 23 });
    }
    const foot = tileAt(world, c.x, c.y); foot.litter = 0.9; foot.fertility = 0.3;
    const beforeTiles = structuredClone(world.tiles);
    assert.deepEqual(validateWorld(world), { ok: true });
    advance(world);
    assert.equal(foot.litter, 1); assert.ok(Math.abs(foot.fertility - 0.3036) < 1e-12);
    assert.equal(c.carrying, null); assert.equal(c.carryingFrom, null); assert.equal(c.materialKind, null);
    assert.equal(world.stats.nestBuilds, 0);
    for (const [index, tile] of world.tiles.entries()) if (tile !== foot) assert.deepEqual(tile, beforeTiles[index]);
    assert.deepEqual(validateWorld(world), { ok: true });
  }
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
