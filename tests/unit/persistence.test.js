import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { saveWorld, loadWorld, resetWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from '../integration/memory-storage.js';
import { legacyArea } from '../integration/legacy-world.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';

const worldForTest = () => createWorld({ seed: '保存の検証' });

test('初回の空の保存先はエラーなく判別する', () => {
  assert.deepEqual(loadWorld(memoryStorage()), { world: null, source: null, error: null });
});

test('明示リセットは主保存と予備だけを削除し、空・破損・未来版にも使える', () => {
  const raw = JSON.stringify(worldForTest());
  for (const initial of [
    {}, { [SAVE_KEY]: raw, [BACKUP_KEY]: raw }, { [BACKUP_KEY]: raw },
    { [SAVE_KEY]: '{broken', [BACKUP_KEY]: '{broken' },
    { [SAVE_KEY]: JSON.stringify({ version: 999 }), [BACKUP_KEY]: raw },
  ]) {
    const storage = memoryStorage({ ...initial, unrelated: 'keep' });
    assert.deepEqual(resetWorld(storage), { ok: true });
    assert.equal(storage.getItem(SAVE_KEY), null);
    assert.equal(storage.getItem(BACKUP_KEY), null);
    assert.equal(storage.getItem('unrelated'), 'keep');
    assert.deepEqual(loadWorld(storage), { world: null, source: null, error: null });
    assert.deepEqual(resetWorld(storage), { ok: true }, '繰り返しても空のまま');
    const fresh = createWorld({ seed: 'リセット後' });
    assert.equal(saveWorld(fresh, storage).ok, true);
    assert.deepEqual(loadWorld(storage).world, fresh);
    assert.equal(storage.getItem(BACKUP_KEY), null, '古い予備を引き継がない');
  }
});

test('リセットの途中で削除に失敗したら成功扱いせず再試行できる', () => {
  for (const failureKey of [SAVE_KEY, BACKUP_KEY]) {
    const storage = memoryStorage({ [SAVE_KEY]: 'primary', [BACKUP_KEY]: 'backup', unrelated: 'keep' });
    const remove = storage.removeItem;
    storage.removeItem = key => {
      if (key === failureKey) throw new Error('SecurityError');
      remove(key);
    };
    const result = resetWorld(storage);
    assert.equal(result.ok, false);
    assert.match(result.error, /リセットできませんでした/);
    assert.equal(storage.getItem(SAVE_KEY), 'primary');
    assert.equal(storage.getItem('unrelated'), 'keep');
    storage.removeItem = remove;
    assert.deepEqual(resetWorld(storage), { ok: true });
    assert.equal(loadWorld(storage).world, null);
  }
});

test('リセットは保存先が使えない・削除されない・結果を読めない場合も失敗を返す', () => {
  const remaining = memoryStorage({ [SAVE_KEY]: 'primary', [BACKUP_KEY]: 'backup' });
  remaining.removeItem = () => {};
  const unreadable = memoryStorage();
  unreadable.failRead = true;
  for (const storage of [undefined, remaining, unreadable]) {
    assert.equal(resetWorld(storage).ok, false);
  }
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

function removeExperienceFields(world) {
  delete world.character.experiences;
  delete world.character.sunbathGain;
  delete world.character.sunbathRecorded;
}

function removeGardenFields(world) {
  delete world.stats.leafHeaps;
  delete world.character.inspectFlowerId;
  delete world.character.gatherSource;
  delete world.character.cutTarget;
  delete world.stats.treesFelled;
  delete world.deadwood;
  delete world.nest.dampExposure;
  delete world.abandonedNests;
  delete world.stats.nestMoves;
  delete world.bushes;
  delete world.nextBushId;
  for (const key of ['bushesBloomed', 'bushesSeeded', 'bushesWithered']) delete world.stats[key];
  delete world.stats.flowersWithered;
  delete world.config.season;
  delete world.flowers;
  delete world.nextFlowerId;
  for (const tile of world.tiles) for (const key of ['puddle', 'footprints', 'litter', 'twigs']) delete tile[key];
  for (const key of ['leaves', 'twigs', 'comfort', 'repairs']) delete world.nest[key];
  for (const key of ['materialKind', 'inspectKind', 'lastLeisureTick', 'lastBuildTick', 'wetness']) delete world.character[key];
  for (const key of ['flowersBloomed', 'flowersSeeded', 'materialsGathered', 'nestBuilds', 'inspections', 'shakes']) delete world.stats[key];
}

function legacyWorld(version = 1) {
  const world = createWorld({ seed: '保存の検証' }, { legacySize: true });
  stepWorld(world, 340);
  world.simulationVersion = version;
  // 旧版で存在した行動を持つfixture。新機能の活動履歴を旧保存へ混ぜない。
  Object.assign(world.character, { action: 'explore', intent: 'explore', target: null,
    path: [], carrying: null, carryingFrom: null });
  world.diary = world.diary.filter(entry => !entry.type.startsWith('bush')
    && !['flower', 'bloom', 'inspect', 'shake', 'build', 'gather'].includes(entry.type));
  removeGardenFields(world);
  if (version < 3) removeExperienceFields(world);
  if (version === 1) {
    for (const tree of world.trees) {
      delete tree.vitality;
      delete tree.exhaustion;
    }
    delete world.stats.withered;
  }
  return world;
}

test('検証済みv1保存は履歴を推測せず移行し、初回保存まで原文を保持する', () => {
  const legacy = legacyWorld();
  const raw = JSON.stringify(legacy);
  const storage = memoryStorage({ [SAVE_KEY]: raw });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, 1);
  assert.equal(loaded.error, null);
  assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
  assert.ok(loaded.world.trees.every(tree => tree.vitality === 1 && tree.exhaustion === 0));
  assert.equal(loaded.world.stats.withered, 0);
  assert.deepEqual(loaded.world.character.experiences, []);
  assert.equal(loaded.world.character.sunbathGain, 0);
  assert.equal(loaded.world.character.sunbathRecorded, false);
  const originalFields = legacyArea(loaded.world);
  originalFields.simulationVersion = 1;
  for (const tree of originalFields.trees) { delete tree.vitality; delete tree.exhaustion; }
  delete originalFields.stats.withered;
  removeExperienceFields(originalFields);
  removeGardenFields(originalFields);
  assertLegacyFieldsEqual(originalFields, legacy, 'tick・乱数・道・ID・経路・記憶・日記を保持');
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

test('v2保存は植物の履歴を保持し、経験を推測せず現行版へ移行する', () => {
  const legacy = legacyWorld(2);
  legacy.trees[0].vitality = 0.41;
  legacy.trees[0].exhaustion = 0.83;
  legacy.stats.withered = 7;
  const raw = JSON.stringify(legacy);
  for (const source of ['primary', 'backup']) {
    const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
      : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, source);
    assert.equal(loaded.migratedFrom, 2);
    assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
    assert.deepEqual(loaded.world.character.experiences, []);
    assert.equal(loaded.world.character.sunbathGain, 0);
    assert.equal(loaded.world.character.sunbathRecorded, false);
    const originalFields = legacyArea(loaded.world);
    originalFields.simulationVersion = 2;
    removeExperienceFields(originalFields);
    removeGardenFields(originalFields);
    assertLegacyFieldsEqual(originalFields, legacy, '植物・tick・乱数・経路・記憶・日記は維持');
    assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw, '読込で原文を書き換えない');
    assert.equal(saveWorld(loaded.world, storage).ok, true);
    assert.equal(storage.getItem(BACKUP_KEY), raw, '初回の新規則保存でも旧原文を予備へ保持');
    assert.equal(loadWorld(storage).migratedFrom, undefined);
  }
});

test('壊れたv2の植物や経路を移行で補修せず、元の保存を保護する', () => {
  for (const mutate of [
    world => { delete world.trees[0].vitality; },
    world => { world.trees[0].exhaustion = 2; },
    world => { delete world.stats.withered; },
    world => { world.character.path = [{ x: -1, y: 0 }]; },
  ]) {
    const legacy = legacyWorld(2);
    mutate(legacy);
    const raw = JSON.stringify(legacy);
    const storage = memoryStorage({ [SAVE_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.world, null, String(mutate));
    assert.equal(loaded.migratedFrom, undefined);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), null);
  }
});

function experienceFor(world, point = world.nest, kind = 'forage') {
  return { kind, x: point.x, y: point.y, strength: 0.5, successes: 3, lastUsed: world.tick, announced: false };
}

function landPoints(world) {
  return world.tiles.flatMap((tile, index) => tile.terrain === 'land'
    ? [{ x: index % world.width, y: Math.floor(index / world.width) }] : []);
}

test('経験は同じ座標の別用途を区別し、各6地点・計12地点を保存できる', () => {
  const world = worldForTest();
  const points = landPoints(world).slice(0, 6);
  world.character.experiences = ['forage', 'sunbathe'].flatMap(kind => points.map(point => experienceFor(world, point, kind)));
  const storage = memoryStorage();
  assert.deepEqual(validateWorld(world), { ok: true });
  assert.equal(saveWorld(world, storage).ok, true);
  assert.deepEqual(loadWorld(storage).world, world);
});

test('経験と進行中の日光浴の破損を拒否し、正常保存を書き換えない', () => {
  const mutations = [
    world => { delete world.character.experiences; },
    world => { world.character.experiences = null; },
    world => { world.character.experiences[0] = null; },
    world => { world.character.experiences[0].kind = 'sleep'; },
    world => { world.character.experiences[0].x = -1; },
    world => { world.character.experiences[0].y = world.height; },
    world => {
      const water = world.tiles.findIndex(tile => tile.terrain === 'water');
      assert(water >= 0);
      Object.assign(world.character.experiences[0], { x: water % world.width, y: Math.floor(water / world.width) });
    },
    world => { world.character.experiences[0].strength = -0.1; },
    world => { world.character.experiences[0].strength = 1.1; },
    world => { world.character.experiences[0].strength = NaN; },
    world => { world.character.experiences[0].successes = 0; },
    world => { world.character.experiences[0].successes = 1.5; },
    world => { world.character.experiences[0].successes = Number.MAX_SAFE_INTEGER + 1; },
    world => { world.character.experiences[0].lastUsed = world.tick + 1; },
    world => { world.character.experiences[0].lastUsed = -1; },
    world => { delete world.character.experiences[0].announced; },
    world => { world.character.experiences[0].announced = 1; },
    world => { world.character.experiences.push({ ...world.character.experiences[0] }); },
    world => { world.character.experiences = landPoints(world).slice(0, 7).map(point => experienceFor(world, point)); },
    world => { world.character.experiences = landPoints(world).slice(0, 13).map((point, index) => experienceFor(world, point, index % 2 ? 'forage' : 'sunbathe')); },
    world => { delete world.character.sunbathGain; },
    world => { world.character.sunbathGain = -1; },
    world => { world.character.sunbathGain = 100.1; },
    world => { world.character.sunbathGain = Infinity; },
    world => { delete world.character.sunbathRecorded; },
    world => { world.character.sunbathRecorded = 'false'; },
  ];
  for (const mutate of mutations) {
    const world = worldForTest();
    world.character.experiences = [experienceFor(world)];
    const storage = memoryStorage();
    assert.equal(saveWorld(world, storage).ok, true);
    const before = storage.getItem(SAVE_KEY);
    mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), before);
    assert.equal(storage.getItem(BACKUP_KEY), null);
    assert.equal(loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(world) })).world, null, String(mutate));
  }
});

test('経験と日光浴の途中経過を保存再開しても、成功を二重記録せず通し実行と一致する', () => {
  const world = worldForTest();
  world.tick = 600;
  world.weather = 'sunny';
  world.tiles[world.nest.y * world.width + world.nest.x].shade = 0;
  Object.assign(world.character, { action: 'sunbathe', intent: 'sunbathe', target: { ...world.nest }, path: [],
    light: 20, hunger: 25, sunbathGain: 7.9, sunbathRecorded: false });
  world.character.experiences = [experienceFor(world, world.nest, 'sunbathe')];
  const uninterrupted = structuredClone(world);
  const storage = memoryStorage();
  assert.equal(saveWorld(world, storage).ok, true);
  let resumed = loadWorld(storage).world;
  assert.deepEqual(resumed, world, '8未満の回復量を含めて保存');
  stepWorld(uninterrupted, 40);
  stepWorld(resumed, 1);
  assert.equal(resumed.character.sunbathRecorded, true);
  assert.equal(resumed.character.experiences[0].successes, 4);
  assert.equal(saveWorld(resumed, storage).ok, true);
  resumed = loadWorld(storage).world;
  stepWorld(resumed, 39);
  assert.equal(resumed.character.experiences[0].successes, 4, '同じ日光浴の成功を再開後に加算しない');
  assert.deepEqual(resumed, uninterrupted);
});
