import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { initializeFireflies, updateFireflies, MAX_FIREFLIES, FIREFLY_MAX_GAP,
  FIREFLY_MIN_GAP, FIREFLY_MAX_LIFETIME, FIREFLY_FADE_TICKS, FIREFLY_MAX_ROAM,
  FIREFLY_RADIUS } from '../../src/simulation/fireflies.js';
import { SIMULATION_VERSION, TICKS_PER_DAY } from '../../src/core/config.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';
import { withLegacySnow } from '../support/snow-fixtures.js';

function withoutFireflies(world) {
  const result = structuredClone(world);
  delete result.fireflies;
  delete result.fireflyTraffic;
  result.simulationVersion = 41;
  return withLegacySnow(result);
}

// 出現・飛行・消灯は実更新から採取する。保存後の未来は環境/暮らしを含めて通常更新する。
function lifecycleSnapshots() {
  const world = createWorld({ seed: '夜の蛍の保存', season: 'summer', terrain: 'waterside' });
  world.tick = 1500; world.weather = 'cloudy';
  initializeFireflies(world, { overwrite: true });
  const states = new Map([['waiting', structuredClone(world)]]);
  const advance = () => { world.tick++; updateFireflies(world); };
  for (let count = 0; count <= FIREFLY_MAX_GAP && !world.fireflies.length; count++) advance();
  assert.equal(world.fireflies.length, 1, '暖かな曇りの夜に出現する');
  const firstId = world.fireflies[0].id;
  states.set('appearing', structuredClone(world));
  for (let count = 0; count < 17; count++) advance();
  states.set('brightening', structuredClone(world));
  for (let count = 0; count < 80; count++) advance();
  assert(world.fireflies.some(firefly => firefly.id === firstId && firefly.age >= 80));
  states.set('flying', structuredClone(world));
  world.weather = 'rain';
  advance();
  assert(world.fireflies.every(firefly => firefly.phase === 'fade'));
  states.set('fadeStart', structuredClone(world));
  for (let count = 0; count < 17; count++) advance();
  states.set('fading', structuredClone(world));
  for (let count = 0; count < FIREFLY_FADE_TICKS; count++) advance();
  assert.equal(world.fireflies.length, 0);
  states.set('gone', structuredClone(world));
  return states;
}

test('CHECK-102: 出現待ち・点灯・飛行・消灯の実保存から固定tickの未来が一致する', () => {
  for (const [label, world] of lifecycleSnapshots()) {
    assert.deepEqual(validateWorld(world), { ok: true }, label);
    const storage = memoryStorage();
    assert.deepEqual(saveWorld(world, storage), { ok: true }, label);
    const loaded = loadWorld(storage);
    assert.deepEqual(loaded.world, world, label);
    const expected = structuredClone(world);
    stepWorld(expected, 1200);
    stepWorld(loaded.world, 1200);
    assert.deepEqual(loaded.world, expected, label);
    assert.deepEqual(validateWorld(expected), { ok: true }, label);
  }
});

test('CHECK-102: 旧41の全既存状態・共用乱数・主保存/予備原文を保ち、未知の蛍項目だけ補う', () => {
  const source = createWorld({ seed: '旧41の夜を保つ', terrain: 'waterside', season: 'summer' });
  stepWorld(source, 1700);
  const old = withoutFireflies(source);
  const poisoned = structuredClone(old);
  poisoned.fireflies = [{ id: -9, x: 'unknown', phase: 'unknown' }];
  poisoned.fireflyTraffic = { nextId: -1, nextArrivalTick: 'unknown' };
  for (const key of [SAVE_KEY, BACKUP_KEY]) {
    const raw = JSON.stringify(poisoned);
    const storage = memoryStorage({ [key]: raw });
    const loaded = loadWorld(storage);
    assert(loaded.world, loaded.error);
    assert.equal(loaded.migratedFrom, 41);
    assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
    assert.deepEqual(withoutFireflies(loaded.world), old, '計算41の全フィールドを保持する');
    assert.deepEqual(loaded.world.fireflies, []);
    assert.equal(loaded.world.fireflyTraffic.nextId, 0);
    assert(loaded.world.fireflyTraffic.nextArrivalTick >= old.tick + FIREFLY_MIN_GAP);
    assert(loaded.world.fireflyTraffic.nextArrivalTick <= old.tick + FIREFLY_MAX_GAP);
    assert.deepEqual(validateWorld(loaded.world), { ok: true });
    assert.equal(storage.getItem(key), raw, '読込は原文を書き換えない');
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), raw, '初回保存後にも旧原文を残す');
    const restored = loadWorld(storage);
    assert.deepEqual(restored.world, loaded.world);
    stepWorld(restored.world, 1200); stepWorld(loaded.world, 1200);
    assert.deepEqual(restored.world, loaded.world);
  }
});

test('CHECK-102: 旧1〜40の各版で中立な蛍と待ち時間を補い、移行前の乱数を進めない', () => {
  for (let version = 1; version <= 40; version++) {
    const old = createWorld({ seed: `旧${version}の蛍移行` }, { legacySize: version <= 6 });
    old.simulationVersion = version;
    if (version >= 40) withLegacySnow(old);
    old.tick = 123;
    delete old.fireflies; delete old.fireflyTraffic;
    const raw = JSON.stringify(old);
    const storage = memoryStorage({ [SAVE_KEY]: raw });
    const loaded = loadWorld(storage);
    assert(loaded.world, `旧${version}: ${loaded.error}`);
    assert.equal(loaded.migratedFrom, version);
    assert.equal(loaded.world.rngState, old.rngState, `旧${version}: RNG`);
    assert.equal(loaded.world.tick, old.tick, `旧${version}: tick`);
    assert.deepEqual(loaded.world.fireflies, [], `旧${version}: 蛍の過去を作らない`);
    assert.equal(loaded.world.fireflyTraffic.nextId, 0);
    assert(loaded.world.fireflyTraffic.nextArrivalTick >= old.tick + FIREFLY_MIN_GAP);
    assert(loaded.world.fireflyTraffic.nextArrivalTick <= old.tick + FIREFLY_MAX_GAP);
    assert.deepEqual(validateWorld(loaded.world), { ok: true });
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
});

test('CHECK-102: 蛍の欠損・範囲・重複・工程矛盾を拒否し、破損原文と正常な予備を守る', () => {
  const states = lifecycleSnapshots();
  const cases = [
    ['waiting', w => { delete w.fireflies; }],
    ['waiting', w => { w.fireflies = {}; }],
    ['waiting', w => { delete w.fireflyTraffic; }],
    ['waiting', w => { delete w.fireflyTraffic.nextId; }],
    ['waiting', w => { w.fireflyTraffic.nextId = -1; }],
    ['waiting', w => { w.fireflyTraffic.nextArrivalTick = -1; }],
    ['waiting', w => { w.fireflyTraffic.nextArrivalTick = w.tick + FIREFLY_MAX_GAP + 1; }],
    ['flying', w => { w.fireflies.push(structuredClone(w.fireflies[0])); }],
    ['flying', w => {
      w.fireflies = Array.from({ length: MAX_FIREFLIES + 1 }, (_, id) => ({ ...structuredClone(w.fireflies[0]), id }));
      w.fireflyTraffic.nextId = MAX_FIREFLIES + 1;
    }],
    ['flying', w => { w.fireflies[0].id = w.fireflyTraffic.nextId; }],
    ['flying', w => { w.fireflies[0].id = .5; }],
    ['flying', w => { w.fireflies[0].x = -0.01; }],
    ['flying', w => { w.fireflies[0].y = w.height; }],
    ['flying', w => { delete w.fireflies[0].anchor; }],
    ['flying', w => { w.fireflies[0].anchor.x += .5; }],
    ['flying', w => { w.fireflies[0].destination = null; }],
    ['flying', w => { w.fireflies[0].destination.x = w.width; }],
    ['flying', w => {
      const f = w.fireflies[0];
      f.anchor = { x: 10, y: 10 }; f.x = 10; f.y = 10;
      f.destination = { x: 10 + FIREFLY_RADIUS + .1, y: 10 };
    }],
    ['flying', w => {
      const f = w.fireflies[0];
      f.anchor = { x: 10, y: 10 }; f.destination = { x: 10, y: 10 };
      f.x = 10 + FIREFLY_RADIUS + .1; f.y = 10;
    }],
    ['flying', w => { w.fireflies[0].phase = 'sleep'; }],
    ['flying', w => { w.fireflies[0].age = -1; }],
    ['flying', w => { w.fireflies[0].age = FIREFLY_MAX_LIFETIME + FIREFLY_FADE_TICKS + 1; }],
    ['flying', w => { w.fireflies[0].remainingTicks = 0; }],
    ['flying', w => { w.fireflies[0].remainingTicks = FIREFLY_MAX_LIFETIME + 1; }],
    ['flying', w => { w.fireflies[0].age = 0; w.fireflies[0].remainingTicks = 399; }],
    ['flying', w => { w.fireflies[0].age = 1; w.fireflies[0].remainingTicks = FIREFLY_MAX_LIFETIME; }],
    ['flying', w => { w.fireflies[0].roamTicks = 0; }],
    ['flying', w => { w.fireflies[0].roamTicks = FIREFLY_MAX_ROAM + 1; }],
    ['flying', w => { w.fireflies[0].fadeTicks = 1; }],
    ['fading', w => { w.fireflies[0].remainingTicks = 1; }],
    ['fading', w => { w.fireflies[0].roamTicks = 1; }],
    ['fading', w => { w.fireflies[0].fadeTicks = 0; }],
    ['fading', w => { w.fireflies[0].fadeTicks = FIREFLY_FADE_TICKS + 1; }],
    ['fading', w => {
      w.fireflies[0].age = FIREFLY_MAX_LIFETIME + FIREFLY_FADE_TICKS;
      w.fireflies[0].fadeTicks = FIREFLY_FADE_TICKS;
    }],
    ['fading', w => { w.fireflies[0].age = 1; w.fireflies[0].fadeTicks = 1; }],
  ];
  const good = states.get('waiting'); const goodRaw = JSON.stringify(good);
  for (const [label, mutate] of cases) {
    const world = structuredClone(states.get(label)); mutate(world);
    const detail = `${label}: ${String(mutate)}`;
    assert.equal(validateWorld(world).ok, false, detail);
    const badRaw = JSON.stringify(world);
    const storage = memoryStorage({ [SAVE_KEY]: badRaw, [BACKUP_KEY]: goodRaw });
    assert.equal(saveWorld(world, storage).ok, false, detail);
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup', detail);
    assert.deepEqual(loaded.world, good, detail);
    assert.equal(storage.getItem(SAVE_KEY), badRaw, detail);
    assert.equal(storage.getItem(BACKUP_KEY), goodRaw, detail);
    const noBackup = memoryStorage({ [SAVE_KEY]: badRaw });
    assert.equal(loadWorld(noBackup).world, null, detail);
    assert.equal(noBackup.getItem(SAVE_KEY), badRaw, detail);
  }
});

test('CHECK-102: 蛍のいる未来版を読込・上書きせず、正常な予備だけを復元する', () => {
  const good = lifecycleSnapshots().get('flying');
  const future = structuredClone(good); future.simulationVersion = SIMULATION_VERSION + 1;
  const raw = JSON.stringify(future), backup = JSON.stringify(good);
  const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
  const loaded = loadWorld(storage);
  assert.equal(loaded.source, 'backup');
  assert.deepEqual(loaded.world, good);
  assert.equal(saveWorld(loaded.world, storage).ok, false);
  assert.equal(storage.getItem(SAVE_KEY), raw);
  assert.equal(storage.getItem(BACKUP_KEY), backup);
});

test('CHECK-102: 蛍を加えても旧41の生態・生活・乱数の未来を変えない', () => {
  const current = createWorld({ seed: '蛍がいても暮らしは同じ', season: 'summer', terrain: 'waterside' });
  const old = withoutFireflies(current);
  let observed = false;
  for (let tick = 0; tick < 2 * TICKS_PER_DAY; tick++) {
    stepWorld(current); stepWorld(old);
    if (current.fireflies.length) observed = true;
  }
  assert(observed, '通常の世界更新で蛍が出現した');
  assert.deepEqual(withoutFireflies(current), old, '共用RNG・植物・ぴかりん・記録が一致する');
});

test('CHECK-102: 複数気候の自然な夜に出現と消灯が続き、保存と個体数の上限を保つ', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const world = createWorld({ seed: '夜の蛍を観察する', season: 'summer', terrain: 'waterside', climate });
    let observed = false, faded = false, maximum = 0;
    for (let tick = 0; tick < 4 * TICKS_PER_DAY; tick++) {
      stepWorld(world);
      maximum = Math.max(maximum, world.fireflies.length);
      observed ||= world.fireflies.length > 0;
      faded ||= world.fireflies.some(firefly => firefly.phase === 'fade');
      assert(world.fireflies.length <= MAX_FIREFLIES, `${climate}: 有限な個体数`);
      if (world.tick % 400 === 0) assert.deepEqual(validateWorld(world), { ok: true }, `${climate}/${world.tick}`);
    }
    assert(observed && faded, `${climate}: 実際の夜と天候で出現/消灯`);
    assert(maximum > 0 && maximum <= MAX_FIREFLIES);
    assert(world.stats.meals > 0, `${climate}: 通常の食事が続く`);
    const storage = memoryStorage();
    assert.deepEqual(saveWorld(world, storage), { ok: true });
    const resumed = loadWorld(storage).world;
    stepWorld(world, 500); stepWorld(resumed, 500);
    assert.deepEqual(resumed, world, `${climate}: 自然状態から再開`);
  }
});
