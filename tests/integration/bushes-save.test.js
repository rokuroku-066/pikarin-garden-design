import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateBushes } from '../../src/simulation/bushes.js';
import { MAX_BUSHES, SIMULATION_VERSION } from '../../src/core/config.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';
import { legacyArea } from './legacy-world.js';

const BUSH_STATS = ['bushesBloomed', 'bushesSeeded', 'bushesWithered'];
const spring = { temperature: 19, growthFactor: 1, leafFall: 0.2 };

function version5(world) {
  const legacy = legacyArea(world);
  delete legacy.stats.leafHeaps;
  delete legacy.character.inspectFlowerId;
  delete legacy.character.gatherSource;
  delete legacy.character.cutTarget;
  delete legacy.stats.treesFelled;
  delete legacy.deadwood;
  delete legacy.nest.dampExposure;
  delete legacy.abandonedNests;
  delete legacy.stats.nestMoves;
  legacy.simulationVersion = 5;
  delete legacy.bushes;
  delete legacy.nextBushId;
  for (const key of BUSH_STATS) delete legacy.stats[key];
  return legacy;
}

function nursery() {
  const world = createWorld({ seed: '茂みの保存と再開' });
  world.trees = []; world.flowers = []; world.seeds = [];
  for (const tile of world.tiles) if (tile.terrain === 'land') Object.assign(tile,
    { moisture: 0.5, fertility: 0.9, shade: 0, wear: 0, puddle: 0, litter: 0 });
  world.bushes = [{ id: 0, x: 10, y: 10, shape: 0xf1234567, kind: 1,
    growth: 0.7, vitality: 0.85, reserve: 0.7, progress: 0.45, phase: 'bud' }];
  world.nextBushId = 1;
  return world;
}

function advanceBushes(world, count) {
  for (let step = 0; step < count; step++) {
    world.tick += 20;
    updateBushes(world, 1, spring);
  }
}

test('v5の主保存と予備を既存状態・乱数・原文を保って決定的に移行する（CHECK-08/16）', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const current = createWorld({ seed: `茂み移行-${climate}`, climate, season: 'autumn' }, { legacySize: true });
    stepWorld(current, 3600);
    current.diary = current.diary.filter(entry => !entry.type.startsWith('bush'));
    const legacy = version5(current), raw = JSON.stringify(legacy);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source);
      assert.equal(loaded.migratedFrom, 5);
      assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
      assertLegacyFieldsEqual(version5(loaded.world), legacy, '茂み以外の全フィールドを保持する');
      assert.deepEqual(validateWorld(loaded.world), { ok: true });
      assert.ok(loaded.world.bushes.length > 0 && loaded.world.bushes.length <= MAX_BUSHES);
      for (const key of BUSH_STATS) assert.equal(loaded.world.stats[key], 0, '過去の茂みの活動を推測しない');
      assert.deepEqual(loadWorld(storage).world, loaded.world, '読込時に配置や形を再抽選しない');
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.equal(saveWorld(loaded.world, storage).ok, true);
      assert.equal(storage.getItem(BACKUP_KEY), raw, '最初の新版保存でも旧原文を予備に残す');
      assert.equal(loadWorld(storage).migratedFrom, undefined);
      const uninterrupted = structuredClone(loaded.world);
      stepWorld(uninterrupted, 2400);
      stepWorld(loaded.world, 900);
      assert.equal(saveWorld(loaded.world, storage).ok, true);
      const resumed = loadWorld(storage).world;
      stepWorld(resumed, 1500);
      assert.deepEqual(resumed, uninterrupted);
      assert.deepEqual(validateWorld(resumed), { ok: true });
    }
  }
});

test('壊れたv5の既存フィールドは茂みの初期化で修復せず原文を保持する', () => {
  for (const mutate of [
    world => { delete world.flowers[0].reserve; },
    world => { world.flowers[0].reserve = -0.01; },
    world => { world.stats.flowersWithered = 0.5; },
    world => { world.character.path = [{ x: -1, y: 0 }]; },
  ]) {
    const legacy = version5(createWorld({}, { legacySize: true })); mutate(legacy);
    const raw = JSON.stringify(legacy), storage = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(storage).world, null, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), null);
  }
});

test('茂みの全段階・0/1境界・uint32形・全消失を欠損なく保存再開する', () => {
  const world = nursery();
  for (const phase of ['sprout', 'bud', 'bloom', 'seed', 'dormant']) {
    for (const edge of [0, 1]) {
      Object.assign(world.bushes[0], { phase, growth: edge, vitality: edge, reserve: edge,
        progress: edge, shape: edge ? 0xffffffff : 0 });
      const storage = memoryStorage();
      assert.deepEqual(saveWorld(world, storage), { ok: true });
      assert.deepEqual(loadWorld(storage).world, world);
    }
  }
  world.bushes = [];
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  assert.deepEqual(loadWorld(storage).world, world, '新版の空配列へ新株を補充しない');
});

test('破損した茂み・上限・ID・座標・統計を拒否し正常保存と予備を保護する', () => {
  const mutations = [
    world => { delete world.bushes; },
    world => { world.bushes = null; },
    world => { world.bushes[0] = null; },
    world => { delete world.nextBushId; },
    world => { world.nextBushId = 0; },
    world => { world.nextBushId = 0.5; },
    world => { world.bushes[0].id = -1; },
    world => { world.bushes[0].id = world.nextBushId; },
    world => { world.bushes.push({ ...world.bushes[0], x: 11 }); },
    world => { world.bushes.push({ ...world.bushes[0], id: world.nextBushId++ }); },
    world => { world.bushes[0].x = world.width; },
    world => { world.bushes[0].y = 0.5; },
    world => {
      const water = world.tiles.findIndex(tile => tile.terrain === 'water');
      assert.ok(water >= 0);
      Object.assign(world.bushes[0], { x: water % world.width, y: Math.floor(water / world.width) });
    },
    world => { world.bushes[0].shape = -1; },
    world => { world.bushes[0].shape = 0x100000000; },
    world => { world.bushes[0].shape = 0.5; },
    world => { world.bushes[0].kind = 3; },
    world => { world.bushes[0].phase = 'missing'; },
    world => {
      const points = world.tiles.flatMap((tile, index) => tile.terrain === 'land'
        ? [{ x: index % world.width, y: Math.floor(index / world.width) }] : []);
      world.bushes = points.slice(0, MAX_BUSHES + 1).map((point, id) => ({ ...world.bushes[0], ...point, id }));
      world.nextBushId = world.bushes.length;
    },
  ];
  for (const key of ['growth', 'vitality', 'reserve', 'progress']) for (const value of [undefined, -0.01, 1.01, NaN]) {
    mutations.push(world => { if (value === undefined) delete world.bushes[0][key]; else world.bushes[0][key] = value; });
  }
  for (const key of BUSH_STATS) for (const value of [undefined, -1, 0.5]) {
    mutations.push(world => { if (value === undefined) delete world.stats[key]; else world.stats[key] = value; });
  }
  for (const mutate of mutations) {
    const world = nursery(), storage = memoryStorage();
    assert.equal(saveWorld(world, storage).ok, true);
    const raw = storage.getItem(SAVE_KEY);
    mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), null);
    const damaged = JSON.stringify(world);
    const recovery = memoryStorage({ [SAVE_KEY]: damaged, [BACKUP_KEY]: raw });
    assert.equal(loadWorld(recovery).source, 'backup', String(mutate));
    assert.equal(recovery.getItem(SAVE_KEY), damaged);
    assert.equal(recovery.getItem(BACKUP_KEY), raw);
  }
});

test('成長・開花・散種・衰弱の途中保存が株・地面・乱数・日記を一致させる', () => {
  for (const scenario of ['growth', 'bloom', 'seed', 'wither']) {
    const world = nursery(), bush = world.bushes[0];
    if (scenario === 'growth') Object.assign(bush, { phase: 'sprout', growth: 0.25, progress: 0.4 });
    if (scenario === 'bloom') Object.assign(bush, { phase: 'bud', progress: 0.99999 });
    if (scenario === 'seed') Object.assign(bush, { phase: 'seed', progress: 0.99999 });
    if (scenario === 'wither') {
      Object.assign(bush, { phase: 'dormant', progress: 0, reserve: 0.000001 });
      Object.assign(world.tiles[bush.y * world.width + bush.x], { moisture: 0, wear: 1 });
    }
    const storage = memoryStorage();
    assert.equal(saveWorld(world, storage).ok, true);
    const resumed = loadWorld(storage).world;
    advanceBushes(world, 40); advanceBushes(resumed, 17);
    assert.equal(saveWorld(resumed, storage).ok, true);
    const resumedAgain = loadWorld(storage).world;
    advanceBushes(resumedAgain, 23);
    assert.deepEqual(resumedAgain, world, scenario);
    assert.deepEqual(validateWorld(world), { ok: true });
    if (scenario === 'growth') assert.ok(world.bushes[0].growth > 0.25, '保存後に成長が実際に進む');
    if (scenario === 'bloom') assert.equal(world.stats.bushesBloomed, 1, '開花を二重計上しない');
    if (scenario === 'seed') assert.ok(world.stats.bushesSeeded > 0 && world.bushes.length > 1, '保存後に散種が実際に起こる');
    if (scenario === 'wither') {
      assert.equal(world.bushes.length, 0);
      assert.equal(world.stats.bushesWithered, 1, '枯死を二重計上しない');
      assert.ok(world.tiles[11 * world.width + 10].litter > 0, '固定shapeで選ぶ南縁へ枯死した株を落葉に戻す');
    }
  }
});

test('茂みを含む未来版を読める旧版と誤認せず上書きから保護する', () => {
  const future = nursery(); future.simulationVersion = SIMULATION_VERSION + 1;
  const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw });
  assert.equal(loadWorld(storage).world, null);
  assert.equal(saveWorld(nursery(), storage).ok, false);
  assert.equal(storage.getItem(SAVE_KEY), raw);
});
