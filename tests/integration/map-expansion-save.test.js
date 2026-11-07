import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { WIDTH, HEIGHT, LEGACY_WIDTH, LEGACY_HEIGHT, SIMULATION_VERSION } from '../../src/core/config.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';
import { legacyArea } from './legacy-world.js';

function oldFields(world, version = 6) {
  const result = legacyArea(world);
  delete result.stats.leafHeaps;
  delete result.character.inspectFlowerId;
  delete result.character.gatherSource;
  delete result.character.cutTarget;
  delete result.stats.treesFelled;
  delete result.deadwood;
  delete result.nest.dampExposure;
  delete result.abandonedNests;
  delete result.stats.nestMoves;
  result.simulationVersion = version;
  if (version < 6) {
    delete result.bushes; delete result.nextBushId;
    for (const key of ['bushesBloomed', 'bushesSeeded', 'bushesWithered']) delete result.stats[key];
  }
  if (version < 5) {
    for (const flower of result.flowers) delete flower.reserve;
    delete result.stats.flowersWithered;
  }
  if (version < 4) {
    delete result.config.season; delete result.flowers; delete result.nextFlowerId;
    for (const tile of result.tiles) for (const key of ['puddle', 'footprints', 'litter', 'twigs']) delete tile[key];
    for (const key of ['leaves', 'twigs', 'comfort', 'repairs']) delete result.nest[key];
    for (const key of ['materialKind', 'inspectKind', 'lastLeisureTick', 'lastBuildTick', 'wetness']) delete result.character[key];
    for (const key of ['flowersBloomed', 'flowersSeeded', 'materialsGathered', 'nestBuilds', 'inspections', 'shakes']) delete result.stats[key];
  }
  if (version < 3) for (const key of ['experiences', 'sunbathGain', 'sunbathRecorded']) delete result.character[key];
  if (version < 2) {
    for (const tree of result.trees) { delete tree.vitality; delete tree.exhaustion; }
    delete result.stats.withered;
  }
  return result;
}

function legacy(config = {}) {
  const world = createWorld(config, { legacySize: true });
  assert.deepEqual([world.width, world.height, world.simulationVersion], [32, 24, 6]);
  return world;
}

function checkExpansion(world) {
  assert.deepEqual([world.width, world.height, world.simulationVersion], [40, 30, SIMULATION_VERSION]);
  assert.deepEqual(validateWorld(world), { ok: true });
  const added = world.tiles.filter((tile, index) => index % WIDTH >= LEGACY_WIDTH
    || Math.floor(index / WIDTH) >= LEGACY_HEIGHT);
  assert.equal(added.length, 432);
  for (const tile of added) {
    assert.equal(tile.terrain, 'land');
    for (const key of ['visits', 'wear', 'shade', 'puddle', 'footprints', 'litter', 'twigs']) assert.equal(tile[key], 0);
  }
  for (const group of ['trees', 'flowers', 'bushes', 'seeds']) {
    assert.ok(world[group].every(point => point.x < LEGACY_WIDTH && point.y < LEGACY_HEIGHT), `${group}を追加草地へ補充しない`);
  }
}

test('v6の主保存と予備を拡張し、旧全フィールド・原文・途中再開を保つ（CHECK-08/18）', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const current = legacy({ seed: `map-resume-${climate}`, climate });
    stepWorld(current, 3600);
    const before = oldFields(current);
    const raw = JSON.stringify(before, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source);
      assert.equal(loaded.migratedFrom, 6);
      checkExpansion(loaded.world);
      assertLegacyFieldsEqual(oldFields(loaded.world), before, '旧セルの全値と個体・経路・記憶・乱数・統計を保持する');
      assert.deepEqual(loadWorld(storage).world, loaded.world, '追加草地も再読込で再抽選しない');
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw, '初回新版保存でも空白を含む旧原文を残す');
      const resumed = loadWorld(storage);
      assert.equal(resumed.migratedFrom, undefined);
      assert.deepEqual(resumed.world, loaded.world, '版7を二重に拡張しない');
      const uninterrupted = structuredClone(loaded.world);
      stepWorld(uninterrupted, 2400);
      stepWorld(resumed.world, 1100);
      assert.deepEqual(saveWorld(resumed.world, storage), { ok: true });
      const continued = loadWorld(storage).world;
      stepWorld(continued, 1300);
      assert.deepEqual(continued, uninterrupted);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

test('旧1〜5の不足項目を旧範囲で補ってから拡張し、元の状態を保持する', () => {
  for (const version of [1, 2, 3, 4, 5]) {
    const before = oldFields(legacy({ seed: `map-legacy-${version}` }), version);
    const raw = JSON.stringify(before), storage = memoryStorage({ [SAVE_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.migratedFrom, version);
    checkExpansion(loaded.world);
    assertLegacyFieldsEqual(oldFields(loaded.world, version), before);
    assert.ok(loaded.world.flowers.length > 0 && loaded.world.bushes.length > 0);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.deepEqual(loadWorld(storage).world, loaded.world);
  }
});

test('旧版に40×30や範囲外の座標を混ぜても拡張で正常化せず原文を保護する', () => {
  for (const version of [1, 2, 3, 4, 5, 6]) {
    const wrongSize = createWorld(); wrongSize.simulationVersion = version;
    const raw = JSON.stringify(wrongSize), storage = memoryStorage({ [SAVE_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.world, null);
    assert.match(loaded.error, /地図サイズ/);
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
  for (const mutate of [
    world => { world.width += 1; },
    world => { world.height += 1; },
    world => { world.tiles.pop(); },
    world => { world.tiles.push({ ...world.tiles[0] }); },
    world => { world.character.x = LEGACY_WIDTH; },
    world => { world.character.previousY = LEGACY_HEIGHT; },
    world => { world.character.path = [{ x: LEGACY_WIDTH, y: 10 }]; },
    world => { world.trees[0].x = LEGACY_WIDTH; },
    world => { delete world.bushes[0].reserve; },
    world => { world.stats.bushesSeeded = -1; },
  ]) {
    const before = legacy(); mutate(before);
    const raw = JSON.stringify(before), storage = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(storage).world, null, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), null);
  }
});

test('版7は40×30の全セルを必要とし、壊れた拡張保存を正常な予備へ退避しない', () => {
  for (const mutate of [
    world => { Object.assign(world, legacyArea(world)); },
    world => { world.width -= 1; },
    world => { world.height -= 1; },
    world => { world.tiles.pop(); },
    world => { delete world.tiles[HEIGHT * WIDTH - 1].puddle; },
    world => { world.character.x = WIDTH; },
    world => { world.character.y = HEIGHT; },
  ]) {
    const world = createWorld(), storage = memoryStorage();
    assert.deepEqual(saveWorld(world, storage), { ok: true });
    const normal = storage.getItem(SAVE_KEY);
    mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), normal);
    assert.equal(storage.getItem(BACKUP_KEY), null);
    const raw = JSON.stringify(world), recovery = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: normal });
    assert.equal(loadWorld(recovery).source, 'backup');
    assert.equal(recovery.getItem(SAVE_KEY), raw);
    assert.equal(recovery.getItem(BACKUP_KEY), normal);
  }
});

test('追加領域の端にある植物・経路・記憶を欠損なく保存し再開できる', () => {
  const world = createWorld({ seed: 'map-border-resume' });
  world.trees.push({ ...structuredClone(world.trees[0]), id: world.nextTreeId++, x: WIDTH - 1, y: HEIGHT - 3 });
  world.flowers.push({ ...world.flowers[0], id: world.nextFlowerId++, x: WIDTH - 2, y: HEIGHT - 3 });
  world.bushes.push({ ...world.bushes[0], id: world.nextBushId++, x: WIDTH - 4, y: HEIGHT - 2 });
  world.seeds.push({ x: WIDTH - 2, y: HEIGHT - 2, age: 1 });
  Object.assign(world.character, { x: WIDTH - 2, y: HEIGHT - 1,
    previousX: WIDTH - 3, previousY: HEIGHT - 1, action: 'walk', intent: 'forage',
    target: { x: WIDTH - 1, y: HEIGHT - 3 },
    path: [1, 2, 3].map(step => ({ x: WIDTH - 1, y: HEIGHT - step })) });
  world.character.memory = [{ x: WIDTH - 1, y: HEIGHT - 3, fruit: 2, lastSeen: world.tick }];
  world.character.experiences = [{ kind: 'forage', x: WIDTH - 1, y: HEIGHT - 3,
    strength: 0.5, successes: 2, lastUsed: world.tick, announced: false }];
  const storage = memoryStorage();
  assert.deepEqual(validateWorld(world), { ok: true });
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const resumed = loadWorld(storage).world;
  assert.deepEqual(resumed, world);
  stepWorld(world, 240); stepWorld(resumed, 240);
  assert.deepEqual(resumed, world);
  assert.ok(world.stats.steps > 0);
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('未来版の主保存は旧v6予備を拡張して再開しても上書きしない', () => {
  const future = createWorld(); future.simulationVersion = SIMULATION_VERSION + 1;
  const raw = JSON.stringify(future), backup = JSON.stringify(legacy());
  const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
  const loaded = loadWorld(storage);
  assert.equal(loaded.source, 'backup');
  assert.equal(loaded.migratedFrom, 6);
  checkExpansion(loaded.world);
  assert.equal(saveWorld(loaded.world, storage).ok, false);
  assert.equal(storage.getItem(SAVE_KEY), raw);
  assert.equal(storage.getItem(BACKUP_KEY), backup);
});

test('追加草地へ接続できない旧世界は移行失敗の理由を示して原文を残す', () => {
  const before = legacy();
  before.trees = []; before.seeds = []; before.flowers = []; before.bushes = [];
  before.character.memory = []; before.character.experiences = [];
  for (const tile of before.tiles) tile.terrain = 'water';
  before.tiles[before.nest.y * before.width + before.nest.x].terrain = 'land';
  const raw = JSON.stringify(before), storage = memoryStorage({ [SAVE_KEY]: raw });
  const loaded = loadWorld(storage);
  assert.equal(loaded.world, null);
  assert.match(loaded.error, /追加の草地へつながる/);
  assert.doesNotMatch(loaded.error, /JSON/);
  assert.equal(storage.getItem(SAVE_KEY), raw);
  assert.equal(storage.getItem(BACKUP_KEY), null);
});
