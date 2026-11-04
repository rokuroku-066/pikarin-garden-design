import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from '../integration/memory-storage.js';

const worldForTest = () => createWorld({ seed: '保存の検証' });

test('初回の空の保存先はエラーなく判別する', () => {
  assert.deepEqual(loadWorld(memoryStorage()), { world: null, source: null, error: null });
});

test('初期状態を損失なく保存し、別オブジェクトとして読む', () => {
  const world = worldForTest();
  const storage = memoryStorage();
  assert.deepEqual(validateWorld(world), { ok: true });
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.error, null);
  assert.equal(loaded.source, 'primary');
  assert.deepEqual(loaded.world, world);
  assert.notEqual(loaded.world, world);
  assert.equal(storage.getItem(BACKUP_KEY), null);
});

test('二度目の保存前に一つ前の正常データを予備へ残す', () => {
  const world = worldForTest();
  const storage = memoryStorage();
  assert.equal(saveWorld(world, storage).ok, true);
  const first = storage.getItem(SAVE_KEY);
  stepWorld(world, 100);
  assert.equal(saveWorld(world, storage).ok, true);
  assert.equal(storage.getItem(BACKUP_KEY), first);
  assert.equal(loadWorld(storage).world.tick, 100);
});

test('壊れた主保存から予備を復元し、読み込みは保存先を書き換えない', () => {
  const world = worldForTest();
  const backup = JSON.stringify(world);
  const storage = memoryStorage({ [SAVE_KEY]: '{broken', [BACKUP_KEY]: backup });
  const loaded = loadWorld(storage);
  assert.equal(loaded.source, 'backup');
  assert.match(loaded.error, /破損/);
  assert.deepEqual(loaded.world, world);
  assert.equal(storage.getItem(SAVE_KEY), '{broken');
  assert.equal(storage.getItem(BACKUP_KEY), backup);
  stepWorld(loaded.world, 20);
  assert.equal(saveWorld(loaded.world, storage).ok, true);
  assert.equal(storage.getItem(BACKUP_KEY), backup, '破損データで正常な予備を上書きしない');
});

test('主保存が消えた場合にも正常な予備を復元する', () => {
  const world = worldForTest();
  const loaded = loadWorld(memoryStorage({ [BACKUP_KEY]: JSON.stringify(world) }));
  assert.equal(loaded.source, 'backup');
  assert.deepEqual(loaded.world, world);
  assert.match(loaded.error, /主保存/);
});

test('未来の形式やシミュレーション版は拒否して上書きから保護する', () => {
  for (const field of ['version', 'simulationVersion']) {
    const world = worldForTest();
    world[field] += 1;
    const future = JSON.stringify(world);
    const backup = JSON.stringify(worldForTest());
    const storage = memoryStorage({ [SAVE_KEY]: future, [BACKUP_KEY]: backup });
    assert.equal(validateWorld(world).ok, false);
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup');
    assert.match(loaded.error, /対応外/);
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), future);
    assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});

test('予備のない破損や非互換データは新しい世界として扱わない', () => {
  for (const raw of ['{', 'null', '[]', '{}', '{"version":999}']) {
    const loaded = loadWorld(memoryStorage({ [SAVE_KEY]: raw }));
    assert.equal(loaded.world, null);
    assert.equal(loaded.source, null);
    assert.equal(typeof loaded.error, 'string');
    assert.ok(loaded.error.length > 0);
  }
});

test('主保存と予備の両方が破損していれば理由を返す', () => {
  const loaded = loadWorld(memoryStorage({ [SAVE_KEY]: '{', [BACKUP_KEY]: '{}' }));
  assert.equal(loaded.world, null);
  assert.match(loaded.error, /予備データも/);
});

test('保存容量超過と予備の書き込み失敗を成功扱いせず主保存を維持する', () => {
  for (const key of [SAVE_KEY, BACKUP_KEY]) {
    const world = worldForTest();
    const storage = memoryStorage();
    assert.equal(saveWorld(world, storage).ok, true);
    const before = storage.getItem(SAVE_KEY);
    storage.failWriteKey = key;
    stepWorld(world, 20);
    const result = saveWorld(world, storage);
    assert.equal(result.ok, false);
    assert.match(result.error, /保存できません/);
    assert.equal(storage.getItem(SAVE_KEY), before);
  }
});

test('保存権限のない環境では読み込み・書き込みエラーを返す', () => {
  const storage = memoryStorage();
  storage.failRead = true;
  const loaded = loadWorld(storage);
  assert.equal(loaded.world, null);
  assert.match(loaded.error, /読み込めません/);
  assert.equal(saveWorld(worldForTest(), storage).ok, false);
});

test('壊れた内部状態を受け入れず既存の正常保存を守る', () => {
  const mutations = [
    world => { world.character = null; },
    world => { world.character.energy = -1; },
    world => { world.character.x = world.width; },
    world => { world.character.action = 'unknown'; },
    world => { world.character.path = [{ x: -1, y: 0 }]; },
    world => { world.character.memory = [{ x: 0, y: 0, fruit: 0, lastSeen: 10 }]; },
    world => { delete world.character.moveCooldown; },
    world => { world.tiles.pop(); },
    world => { world.tiles[0].grass = 1.1; },
    world => { world.rngState = 0x100000000; },
    world => { world.tick = 1.5; },
    world => { world.trees[0].id = world.nextTreeId; },
    world => { world.trees[0].fruit = -1; },
    world => { world.trees[0].vitality = NaN; },
    world => { delete world.trees[0].exhaustion; },
    world => { world.trees[0].exhaustion = 1.1; },
    world => { world.stats.withered = -1; },
    world => { world.diary.push({ tick: 1, type: 'future', text: '未来の記録' }); },
    world => { world.stats.meals = -1; },
    world => { world.config.speed = 10; },
    world => { world.character.hunger = NaN; },
    world => { world.extra = undefined; },
    world => { world.extra = world; },
  ];
  for (const mutate of mutations) {
    const world = worldForTest();
    const storage = memoryStorage();
    saveWorld(world, storage);
    const before = storage.getItem(SAVE_KEY);
    mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), before);
    assert.equal(storage.getItem(BACKUP_KEY), null);
  }
});

function legacyWorld() {
  const world = worldForTest();
  stepWorld(world, 340);
  world.simulationVersion = 1;
  for (const tree of world.trees) {
    delete tree.vitality;
    delete tree.exhaustion;
  }
  delete world.stats.withered;
  return world;
}

test('検証済みv1保存は履歴を推測せず移行し、初回保存まで原文を保持する', () => {
  const legacy = legacyWorld();
  const raw = JSON.stringify(legacy);
  const storage = memoryStorage({ [SAVE_KEY]: raw });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, 1);
  assert.equal(loaded.error, null);
  assert.equal(loaded.world.simulationVersion, 2);
  assert.ok(loaded.world.trees.every(tree => tree.vitality === 1 && tree.exhaustion === 0));
  assert.equal(loaded.world.stats.withered, 0);
  const originalFields = structuredClone(loaded.world);
  originalFields.simulationVersion = 1;
  for (const tree of originalFields.trees) { delete tree.vitality; delete tree.exhaustion; }
  delete originalFields.stats.withered;
  assert.deepEqual(originalFields, legacy, 'tick・乱数・道・ID・経路・記憶・日記を保持');
  assert.equal(storage.getItem(SAVE_KEY), raw);
  assert.equal(storage.getItem(BACKUP_KEY), null);
  assert.equal(saveWorld(loaded.world, storage).ok, true);
  assert.equal(storage.getItem(BACKUP_KEY), raw);
  assert.equal(loadWorld(storage).migratedFrom, undefined, '二度目は移行しない');
});

test('v1予備の移行と移行後の保存再開が決定的に一致する', () => {
  const raw = JSON.stringify(legacyWorld());
  const storage = memoryStorage({ [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, 1);
  assert.equal(loaded.source, 'backup');
  const uninterrupted = structuredClone(loaded.world);
  stepWorld(uninterrupted, 4000);
  stepWorld(loaded.world, 1700);
  assert.equal(saveWorld(loaded.world, storage).ok, true);
  const resumed = loadWorld(storage).world;
  stepWorld(resumed, 2300);
  assert.deepEqual(resumed, uninterrupted);
});

test('壊れたv1は移行によって正常扱いせず、保存先も変更しない', () => {
  const legacy = legacyWorld();
  legacy.character.path = [{ x: -1, y: 0 }];
  const raw = JSON.stringify(legacy);
  const storage = memoryStorage({ [SAVE_KEY]: raw });
  const loaded = loadWorld(storage);
  assert.equal(loaded.world, null);
  assert.equal(loaded.migratedFrom, undefined);
  assert.equal(storage.getItem(SAVE_KEY), raw);
});
