import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import { initializeFixtureBranches, withoutTreeBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { MAX_DEADWOOD, SIMULATION_VERSION } from '../../src/core/config.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

function version13(world) {
  const previous = withoutTreeBranches(world);
  delete previous.deadwood;
  previous.simulationVersion = 13;
  return previous;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

function withDeadwood() {
  const world = createWorld({ seed: '倒木の保存境界' }), tree = world.trees[0];
  const id = world.nextTreeId++;
  world.deadwood.push({ id, x: tree.x, y: tree.y, shape: 0xffffffff, growth: 1, remaining: 0.4 });
  initializeFixtureBranches(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function dyingWorld() {
  const world = createWorld({ seed: '倒木の途中再開', season: 'spring' });
  world.tick = 619; world.weather = 'sunny';
  world.trees = [{ id: 0, x: 5, y: 5, shape: 54321, growth: 0.9,
    fruit: 0, vitality: 0.001, exhaustion: 1 }];
  world.nextTreeId = 1; world.seeds = []; world.flowers = []; world.bushes = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: 0.58, fertility: 0.6, grass: 0.5, shade: 0, wear: 0, puddle: 0, litter: 0, twigs: 0 });
  Object.assign(world.character, { action: 'sleep', intent: 'sleep',
    target: { x: world.nest.x, y: world.nest.y }, path: [], actionTicks: 0,
    hunger: 0, energy: 0, light: 90, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, memory: [], experiences: [] });
  initializeFixtureBranches(world);
  updateShade(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

test('版13の主/予備は過去の枯木を推定せず空の倒木だけを補い、旧全状態と原文を保持する（CHECK-08/29）', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const world = createWorld({ seed: `倒木移行-${climate}`, climate });
    stepWorld(world, 123);
    // 死亡統計から位置や形を再構築しないことを分離する制御条件。
    world.stats.withered = 37;
    const previous = version13(world), raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 13);
      assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
      assert.deepEqual(loaded.world.deadwood, []);
      assertLegacyFieldsEqual(version13(loaded.world), previous, 'tick・経路・植物・地面・履歴・乱数を保持');
      assert.deepEqual(validateWorld(loaded.world), { ok: true });
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(loadWorld(storage).world, loaded.world);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw);
      assert.equal(loadWorld(storage).migratedFrom, undefined);
    }
  }
});

test('版1〜13に未知の同名フィールドがあっても、実在した倒木として持ち込まない', () => {
  for (let version = 1; version <= 13; version++) {
    const previous = createWorld({ seed: '未知の倒木' }, { legacySize: version <= 6 });
    previous.simulationVersion = version;
    // 新項目を知らない旧形式に、JSONとしては正常な拡張フィールドがある場合。
    previous.deadwood = version % 2 ? [{ id: -1, remaining: 100 }] : 'unrecognized';
    const raw = JSON.stringify(previous), storage = memoryStorage({ [SAVE_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.migratedFrom, version, loaded.error);
    assert.deepEqual(loaded.world.deadwood, []);
    assert.equal(loaded.world.rngState, previous.rngState);
    assert.equal(loaded.world.tick, previous.tick);
    assert.deepEqual(validateWorld(loaded.world), { ok: true });
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
});

test('同じ根元の生木と複数世代の倒木を保存でき、枯死順・正の微量・16件上限を保持する', () => {
  const world = withDeadwood(), first = world.deadwood[0];
  for (let index = 1; index < MAX_DEADWOOD; index++) {
    world.deadwood.push({ ...first, id: world.nextTreeId++, shape: index,
      growth: index === 1 ? Number.MIN_VALUE : 0.6, remaining: index === 1 ? Number.MIN_VALUE : 1 });
  }
  initializeFixtureBranches(world);
  // ID順を保存順に勝手に並べ替えない。配列順が枯死順を表す。
  world.deadwood.reverse();
  const original = structuredClone(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  assert.deepEqual(world, original, '検証が世界や乱数を変更しない');
  assert.deepEqual(resume(world), original);
  world.deadwood.push({ ...first, id: world.nextTreeId++ });
  assert.equal(validateWorld(world).ok, false);
});

test('欠落・不正量・ID重複・水上等の倒木を保存せず、正常予備と破損原文を守る', () => {
  const valid = withDeadwood(), backup = JSON.stringify(valid);
  const mutations = [
    world => { delete world.deadwood; },
    world => { world.deadwood = {}; },
    world => { world.deadwood.push({ ...world.deadwood[0] }); },
    world => { world.deadwood[0].id = world.trees[0].id; },
    world => { world.deadwood[0].id = world.nextTreeId; },
    world => { world.deadwood[0].id = 0.5; },
    world => { world.deadwood[0].shape = 0x100000000; },
    world => { world.deadwood[0].shape = -1; },
    world => { world.deadwood[0].growth = 0; },
    world => { world.deadwood[0].growth = 1.01; },
    world => { world.deadwood[0].remaining = 0; },
    world => { world.deadwood[0].remaining = 1.01; },
    world => { world.deadwood[0].remaining = '0.4'; },
    world => { world.deadwood[0].remaining = NaN; },
    world => { world.deadwood[0].x = world.width; },
    world => { world.deadwood[0].y = 0.5; },
    world => {
      const index = world.tiles.findIndex(tile => tile.terrain === 'water');
      assert.ok(index >= 0);
      Object.assign(world.deadwood[0], { x: index % world.width, y: Math.floor(index / world.width) });
    },
  ];
  for (const mutate of mutations) {
    const broken = structuredClone(valid); mutate(broken);
    const raw = JSON.stringify(broken), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    assert.equal(validateWorld(broken).ok, false, String(mutate));
    assert.equal(saveWorld(broken, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.deepEqual(loaded.world, valid);
  }
});

test('実枯死の前後・風化途中・消失直前の保存再開で、残量と小枝の還元が連続実行に一致する', () => {
  const dying = dyingWorld(), fallen = structuredClone(dying);
  stepWorld(fallen);
  assert.equal(fallen.trees.length, 0); assert.equal(fallen.deadwood.length, 1);
  assert.equal(fallen.deadwood[0].id, 0); assert.equal(fallen.deadwood[0].shape, 54321);
  assert.equal(fallen.deadwood[0].remaining, 1, '生成した更新には風化しない');
  assert.equal(tileAt(fallen, 5, 5).twigs, 0, '即時に同じ小枝を二重払いしない');
  const weathering = structuredClone(fallen); stepWorld(weathering, 200);
  assert.ok(weathering.deadwood[0].remaining < 1);
  assert.ok(tileAt(weathering, 5, 5).twigs > 0);
  const disappearing = structuredClone(weathering);
  disappearing.deadwood[0].remaining = 1e-7; // 消滅境界だけを直接設定した制御条件。
  for (const [stage, initial] of Object.entries({ dying, fallen, weathering, disappearing })) {
    const continuous = structuredClone(initial); stepWorld(continuous, 120);
    if (stage === 'disappearing') assert.deepEqual(continuous.deadwood, []);
    else assert.equal(continuous.deadwood.length, 1);
    assert.equal(continuous.stats.withered, 1, '再開や風化で枯死を重複集計しない');
    for (const checkpoint of [0, 1, 19, 47]) {
      const interrupted = structuredClone(initial); stepWorld(interrupted, checkpoint);
      const continued = resume(interrupted); stepWorld(continued, 120 - checkpoint);
      assert.deepEqual(continued, continuous, `${stage}/${checkpoint}`);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

test('破損した旧13を移行で直さず、未来版の主保存も旧13の予備から上書きしない', () => {
  const previous = version13(createWorld({ seed: '倒木保存の保護' })), backup = JSON.stringify(previous);
  const broken = structuredClone(previous); broken.trees[0].growth = -0.01;
  const brokenRaw = JSON.stringify(broken), alone = memoryStorage({ [SAVE_KEY]: brokenRaw });
  assert.equal(loadWorld(alone).world, null); assert.equal(alone.getItem(SAVE_KEY), brokenRaw);
  const recovered = memoryStorage({ [SAVE_KEY]: brokenRaw, [BACKUP_KEY]: backup });
  const loaded = loadWorld(recovered);
  assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 13);
  assertLegacyFieldsEqual(version13(loaded.world), previous);
  assert.deepEqual(saveWorld(loaded.world, recovered), { ok: true });
  assert.equal(recovered.getItem(BACKUP_KEY), backup);
  for (const field of ['version', 'simulationVersion']) {
    const future = withDeadwood(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const restored = loadWorld(storage);
    assert.equal(restored.source, 'backup'); assert.equal(restored.migratedFrom, 13);
    assert.deepEqual(restored.world.deadwood, []);
    assertLegacyFieldsEqual(version13(restored.world), previous);
    assert.equal(saveWorld(restored.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
