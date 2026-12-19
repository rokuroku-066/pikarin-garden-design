import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { updateGarden } from '../../src/simulation/ecology.js';
import { completeRelocation, neutralArchitecture, updateNestComfort, updateAbandonedNests } from '../../src/simulation/homes.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { MAX_ABANDONED_NESTS, NEST_MATERIAL_CAPACITY } from '../../src/core/config.js';

const HOME = { x: 10, y: 10 }, SOURCE = { x: 11, y: 10 }, DESTINATION = { x: 14, y: 10 };
const close = (actual, expected, label = '') => assert.ok(Math.abs(actual - expected) < 1e-10, `${label}: ${actual} / ${expected}`);
const materialFields = kind => kind === 'leaf' ? ['leaves', 'litter'] : ['twigs', 'twigs'];

function clearing() {
  const world = createWorld({ seed: '寝床を積み重ねる', climate: 'dry', season: 'spring' });
  world.tick = 120; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: 0.5,
    fertility: 0.4, moisture: 0.5, shade: 0, wear: 0, visits: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  Object.assign(world.nest, HOME, { leaves: 0.16, twigs: 0.12, comfort: 0, repairs: 0, dampExposure: 0 });
  Object.assign(world.character, HOME, { previousX: HOME.x, previousY: HOME.y,
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0, moveCooldown: 0,
    hunger: 10, energy: 95, light: 95, wetness: 0, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, inspectFlowerId: null, memory: [], experiences: [],
    lastBuildTick: 0, lastLeisureTick: world.tick, lastDecisionTick: 0 });
  updateNestComfort(world);
  return world;
}

// 収支境界は環境供給/分解と分けて実行し、別の試験で実stepWorldの複数往復も確認する。
function advance(world, count = 1) {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
}
function until(world, condition, limit = 100) {
  for (let i = 0; i < limit && !condition(); i++) advance(world);
  assert.ok(condition(), `${limit}tick以内に実行段階へ到達する`);
}
function amount(world, kind) {
  const [nestField, groundField] = materialFields(kind);
  return world.nest[nestField] + world.abandonedNests.reduce((sum, item) => sum + item[nestField], 0)
    + world.tiles.reduce((sum, tile) => sum + tile[groundField], 0) + (world.character.carrying === kind ? 0.16 : 0);
}
function building(world, kind) {
  Object.assign(world.character, HOME, { previousX: HOME.x, previousY: HOME.y,
    action: 'build', intent: 'build', target: { ...HOME }, path: [], actionTicks: 23,
    carrying: kind, carryingFrom: { ...SOURCE }, materialKind: kind });
}
function relocating(world) {
  world.nest.dampExposure = 0.8;
  Object.assign(world.character, DESTINATION, { previousX: DESTINATION.x, previousY: DESTINATION.y,
    action: 'relocate', intent: 'relocate', target: { ...DESTINATION }, path: [], actionTicks: 32 });
}

test('初期の敷物と葉・小枝の収納容量を確かめる', () => {
  const world = createWorld();
  assert.equal(NEST_MATERIAL_CAPACITY, 2.4);
  assert.equal(world.nest.leaves, 0.16); assert.equal(world.nest.twigs, 0.12);
});

test('種類の不足率と移動距離を比較し、満杯の材料は採らない', () => {
  const world = clearing();
  Object.assign(world.nest, { leaves: 1.2, twigs: 0.4 });
  world.abandonedNests.push({ ...SOURCE, leaves: .32, twigs: 0 });
  tileAt(world, DESTINATION.x, DESTINATION.y).twigs = 0.32;
  advance(world);
  assert.equal(world.character.intent, 'gather');
  assert.equal(world.character.materialKind, 'leaf', '不足量が大きい遠方の枝より、近い旧居の葉が選ばれる');
  assert.deepEqual(world.character.target, SOURCE);
  const fullLeaves = clearing();
  Object.assign(fullLeaves.nest, { leaves: 2.4, twigs: 0.4 });
  fullLeaves.abandonedNests.push({ ...SOURCE, leaves: .32, twigs: 0 });
  tileAt(fullLeaves, DESTINATION.x, DESTINATION.y).twigs = 0.32;
  advance(fullLeaves);
  assert.equal(fullLeaves.character.materialKind, 'twig');
  assert.deepEqual(fullLeaves.character.target, DESTINATION);
});

test('一束分ちょうどの空きは使え、容量を超えるときは採取しない', () => {
  for (const kind of ['leaf', 'twig']) for (const [value, accepted] of [
    [2.24, true], [2.24 + 1e-10, false], [2.4, false],
  ]) {
    const world = clearing(), nestField = kind === 'leaf' ? 'leaves' : 'twigs';
    world.nest.leaves = world.nest.twigs = NEST_MATERIAL_CAPACITY;
    world.nest[nestField] = value;
    if (kind === 'leaf') world.abandonedNests.push({ ...SOURCE, leaves: .32, twigs: 0 });
    else tileAt(world, SOURCE.x, SOURCE.y).twigs = .32;
    advance(world);
    assert.equal(world.character.intent === 'gather', accepted, `${kind}/${value}`);
    assert.equal(world.character.carrying, null, '決定だけでは材料を取らない');
  }
});

test('実採取・一束の歩行・24tickの組み込みで1を超え、材料を二重化しない', () => {
  for (const kind of ['leaf', 'twig']) {
    const world = clearing(), nestField = kind === 'leaf' ? 'leaves' : 'twigs';
    world.nest.leaves = world.nest.twigs = 2.4; world.nest[nestField] = 1.3;
    if (kind === 'leaf') world.abandonedNests.push({ ...SOURCE, leaves: .32, twigs: 0 });
    else tileAt(world, SOURCE.x, SOURCE.y).twigs = .32;
    const total = amount(world, kind);
    advance(world); until(world, () => world.character.action === 'gather');
    advance(world, 11); assert.equal(world.character.carrying, null);
    advance(world); assert.equal(world.character.carrying, kind);
    assert.deepEqual(world.character.carryingFrom, SOURCE);
    close(world.nest[nestField], 1.3, '採取では寝床へ転送しない');
    close(amount(world, kind), total, '採取で材料の総量は変わらない');
    until(world, () => world.character.action === 'build' && world.character.path.length === 0);
    assert.equal(world.stats.steps, 3, '採取元への一歩と寝床の北の縁への二歩');
    assert.deepEqual({ x: world.character.x, y: world.character.y }, { x: HOME.x, y: HOME.y - 1 });
    advance(world, 23); close(world.nest[nestField], 1.3);
    advance(world); close(world.nest[nestField], 1.46);
    assert.equal(world.character.carrying, null); assert.equal(world.character.carryingFrom, null);
    assert.equal(world.stats.materialsGathered, 1); assert.equal(world.stats.nestBuilds, 1);
    assert.equal(world.nest.repairs, 1); close(amount(world, kind), total, '組み込み後も有限量');
    advance(world); assert.equal(world.stats.nestBuilds, 1, '同じ束を再び組み込まない');
  }
});

test('制御した在庫から、実stepWorldの自律選択で複数の束を組み込む', () => {
  const world = clearing();
  world.nest.leaves = 1.12; world.nest.twigs = 2.4;
  world.abandonedNests.push({ ...SOURCE, leaves: 1, twigs: 0 });
  const initial = world.nest.leaves, started = world.tick;
  for (let ticks = 0; ticks < 1000 && world.stats.nestBuilds < 2; ticks++) stepWorld(world);
  assert.equal(world.stats.nestBuilds, 2, '身体・天候・環境も更新しながら2回実組み込み');
  assert.ok(world.stats.materialsGathered >= 2 && world.stats.steps >= 4);
  assert.ok(world.nest.leaves > initial + 0.30 && world.nest.leaves <= 2.4);
  assert.ok(world.tick - started >= 120, '既存の作業間隔を飛ばさない');
});

test('2.24へ一束を足す丸め境界と、満杯運搬の足元返却を区別する', () => {
  for (const kind of ['leaf', 'twig']) {
    const [nestField, groundField] = materialFields(kind);
    const exact = clearing(); exact.nest[nestField] = 2.24; building(exact, kind);
    advance(exact); assert.equal(exact.nest[nestField], 2.4); assert.equal(exact.stats.nestBuilds, 1);
    const full = clearing(); full.nest[nestField] = 2.32; building(full, kind);
    const tile = tileAt(full, HOME.x, HOME.y);
    if (kind === 'twig') tile.twigs = 0.95;
    tile.fertility = 0.2;
    advance(full);
    close(full.nest[nestField], 2.32); assert.equal(full.stats.nestBuilds, 0);
    assert.equal(tile[groundField], kind === 'twig' ? 1 : 0);
    close(tile.fertility, 0.2 + (kind === 'leaf' ? 0.16 : 0.11) * 0.06, '葉と置ききれない小枝が土へ戻る');
    assert.equal(full.character.carrying, null); assert.equal(full.character.materialKind, null);
    assert.equal(full.stats.materialsGathered, 0);
  }
});

test('大きな寝床への運搬中も空腹を優先し、その場へ材料を返す', () => {
  const world = clearing();
  Object.assign(world.nest, { leaves: 1.6, twigs: 1.8 });
  Object.assign(world.character, SOURCE, { previousX: SOURCE.x, previousY: SOURCE.y, hunger: 60,
    action: 'walk', intent: 'build', target: { ...HOME }, path: [{ ...HOME }],
    carrying: 'leaf', carryingFrom: { x: 12, y: 10 }, materialKind: 'leaf' });
  const total = amount(world, 'leaf'); advance(world);
  assert.equal(world.character.carrying, null); assert.equal(world.stats.nestBuilds, 0);
  close(world.nest.leaves, 1.6); close(tileAt(world, SOURCE.x, SOURCE.y).fertility, 0.4 + 0.16 * 0.06);
  close(amount(world, 'leaf'), total - 0.16, '中断で土へ戻した分だけ葉が減る');
  assert.notEqual(world.character.intent, 'build');
});

test('現役と旧居の1を超える材料は既存の雨/晴れの量だけ風化する', () => {
  for (const weather of ['sunny', 'rain']) {
    const world = clearing(); world.weather = weather;
    Object.assign(world.nest, { leaves: 2.4, twigs: 2.3 });
    world.abandonedNests = [{ x: 3, y: 3, leaves: 2.1, twigs: 2.2 }];
    const tile = tileAt(world, 3, 3), fertility = tile.fertility, rng = world.rngState;
    for (let i = 0; i < 50; i++) updateGarden(world);
    const leafLoss = weather === 'rain' ? 0.0275 : 0.008;
    const twigLoss = weather === 'rain' ? 0.0075 : 0.0025;
    close(world.nest.leaves, 2.4 - leafLoss); close(world.nest.twigs, 2.3 - twigLoss);
    close(world.abandonedNests[0].leaves, 2.1 - leafLoss); close(world.abandonedNests[0].twigs, 2.2 - twigLoss);
    close(tile.fertility, fertility + (leafLoss + twigLoss) * 0.06, '旧居の実損失だけを土へ戻す');
    assert.equal(world.rngState, rng);
  }
  const tiny = clearing(); tiny.abandonedNests = [{ x: 3, y: 3, leaves: 0.00001, twigs: 0.00002 }];
  const fertility = tileAt(tiny, 3, 3).fertility;
  updateAbandonedNests(tiny); assert.deepEqual(tiny.abandonedNests, []);
  close(tileAt(tiny, 3, 3).fertility, fertility + 0.00003 * 0.06);
});

test('増えた実材料を旧居へ残し、再訪先の材料だけを再利用する', () => {
  const world = clearing(); Object.assign(world.nest, { leaves: 2.4, twigs: 2.2 });
  world.abandonedNests = [{ ...DESTINATION, leaves: 1.9, twigs: 1.8 }];
  relocating(world); const before = [amount(world, 'leaf'), amount(world, 'twig')], rng = world.rngState;
  assert.equal(completeRelocation(world), true);
  assert.deepEqual(world.abandonedNests, [{ ...HOME, leaves: 2.4, twigs: 2.2,
    architecture: neutralArchitecture(), materialTraits: { leafWidth: .5, branchSpread: .5 } }]);
  close(world.nest.leaves, 1.9); close(world.nest.twigs, 1.8);
  close(amount(world, 'leaf'), before[0]); close(amount(world, 'twig'), before[1]);
  assert.equal(world.rngState, rng);
  const after = structuredClone(world); assert.equal(completeRelocation(world), false);
  assert.deepEqual(world, after, '同じ跡を二重に再利用しない');
});

test('旧居上限の整理は増えた残材も最古の場所へ戻し、余剰を土へ還元する', () => {
  const world = clearing(); Object.assign(world.nest, { leaves: 2.4, twigs: 2.2 });
  world.abandonedNests = Array.from({ length: MAX_ABANDONED_NESTS }, (_, i) => ({ x: 2 + i, y: 2, leaves: i ? 0.1 : 2.3, twigs: i ? 0.2 : 2.4 }));
  const tile = tileAt(world, 2, 2); Object.assign(tile, { twigs: 0.9, fertility: 0.2 });
  relocating(world); assert.equal(completeRelocation(world), true);
  assert.equal(world.abandonedNests.length, MAX_ABANDONED_NESTS);
  assert.ok(!world.abandonedNests.some(nest => nest.x === 2 && nest.y === 2));
  assert.deepEqual(world.abandonedNests.at(-1), { ...HOME, leaves: 2.4, twigs: 2.2,
    architecture: neutralArchitecture(), materialTraits: { leafWidth: .5, branchSpread: .5 } });
  assert.equal(tile.litter, 0); assert.equal(tile.twigs, 1);
  close(tile.fertility, 0.2 + (2.3 + 2.3) * 0.06);
  assert.equal(world.nest.leaves, 0); assert.equal(world.nest.twigs, 0);
});

test('材料が増えても居心地と睡眠回復の上限を引き上げない', () => {
  for (const wet of [0, 1]) {
    const normal = clearing(), enriched = clearing();
    for (const [world, quantity] of [[normal, 1], [enriched, 2.4]]) {
      Object.assign(world.nest, { leaves: quantity, twigs: quantity });
      tileAt(world, HOME.x, HOME.y).puddle = wet; updateNestComfort(world);
      assert.ok(world.nest.comfort >= 0 && world.nest.comfort <= 1);
      Object.assign(world.character, { action: 'sleep', intent: 'sleep', target: { ...HOME }, energy: 60 });
      advance(world);
    }
    assert.equal(enriched.nest.comfort, normal.nest.comfort);
    assert.equal(enriched.character.energy, normal.character.energy);
  }
});
