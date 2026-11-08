import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { daylight } from '../../src/simulation/time.js';
import { initializeFireflies, updateFireflies, firefliesActive, MAX_FIREFLIES,
  FIREFLY_SPEED, FIREFLY_RADIUS, FIREFLY_MIN_LIFETIME, FIREFLY_MAX_LIFETIME,
  FIREFLY_MIN_GAP, FIREFLY_MAX_GAP, FIREFLY_MIN_ROAM, FIREFLY_MAX_ROAM,
  FIREFLY_FADE_TICKS } from '../../src/simulation/fireflies.js';

function garden() {
  const world = createWorld({ seed: '夜に光る小さな蛍', season: 'spring' });
  world.simulationVersion = 42; world.tick = 1700; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile,
    { terrain: 'land', shore: false, grass: 0.4, moisture: 0.5 });
  initializeFireflies(world, { overwrite: true });
  return world;
}

function tick(world, count = 1) {
  for (let step = 0; step < count; step++) { world.tick++; updateFireflies(world); }
}

function appear(world) {
  world.fireflyTraffic.nextArrivalTick = world.tick;
  updateFireflies(world);
  assert.equal(world.fireflies.length, 1);
  return world.fireflies[0];
}

function checkState(world) {
  assert.ok(world.fireflies.length <= MAX_FIREFLIES);
  assert.equal(new Set(world.fireflies.map(f => f.id)).size, world.fireflies.length);
  assert.ok(world.fireflyTraffic.nextArrivalTick <= world.tick + FIREFLY_MAX_GAP);
  for (const f of world.fireflies) {
    assert.ok(Number.isSafeInteger(f.id) && f.id >= 0 && f.id < world.fireflyTraffic.nextId);
    assert.ok(Number.isInteger(f.age) && f.age >= 0 && f.age <= FIREFLY_MAX_LIFETIME + FIREFLY_FADE_TICKS);
    for (const point of [f, f.anchor, f.destination]) {
      assert.ok(Number.isFinite(point.x) && point.x >= 0 && point.x <= world.width - 1);
      assert.ok(Number.isFinite(point.y) && point.y >= 0 && point.y <= world.height - 1);
      assert.ok(Math.hypot(point.x - f.anchor.x, point.y - f.anchor.y) <= FIREFLY_RADIUS + 1e-12);
    }
    assert.ok(Number.isInteger(f.anchor.x) && Number.isInteger(f.anchor.y));
    if (f.phase === 'glow') {
      assert.equal(f.fadeTicks, 0);
      assert.ok(f.remainingTicks > 0 && f.age + f.remainingTicks <= FIREFLY_MAX_LIFETIME);
      assert.ok(f.roamTicks > 0 && f.roamTicks <= FIREFLY_MAX_ROAM);
    } else {
      assert.equal(f.phase, 'fade'); assert.equal(f.remainingTicks, 0); assert.equal(f.roamTicks, 0);
      assert.ok(f.fadeTicks > 0 && f.fadeTicks <= FIREFLY_FADE_TICKS);
    }
  }
}

test('蛍は空の状態と待ち時間から始まり、再初期化や旧版移行で共用乱数を変えない', () => {
  const world = garden();
  assert.deepEqual(world.fireflies, []);
  assert.ok(world.fireflyTraffic.nextArrivalTick - world.tick >= FIREFLY_MIN_GAP);
  assert.ok(world.fireflyTraffic.nextArrivalTick - world.tick <= FIREFLY_MAX_GAP);
  const before = structuredClone(world);
  initializeFireflies(world);
  assert.deepEqual(world, before);
  world.fireflies = [{ invalid: true }]; world.fireflyTraffic = { nextId: -4 };
  initializeFireflies(world, { overwrite: true });
  assert.deepEqual(world, before);
  const old = structuredClone(world); old.simulationVersion = 41;
  delete old.fireflies; delete old.fireflyTraffic;
  const oldBefore = structuredClone(old);
  updateFireflies(old);
  assert.deepEqual(old, oldBefore, '旧計算に状態や振る舞いを後付けしない');
});

test('夜は覚醒中でも出現し、昼の睡眠・雨・低温では発生しない', () => {
  const world = garden();
  world.fireflyTraffic.nextArrivalTick = world.tick;
  for (const action of ['explore', 'walk', 'eat', 'sleep']) {
    const night = structuredClone(world); night.character.action = action;
    assert.equal(daylight(night), 0); assert.equal(firefliesActive(night), true);
    updateFireflies(night);
    assert.equal(night.fireflies.length, 1, `夜の${action}`);
  }
  for (const change of [w => { w.tick = 600; w.character.action = 'sleep'; },
    w => { w.weather = 'rain'; }, w => { w.config.season = 'winter'; }]) {
    const blocked = structuredClone(world); change(blocked);
    blocked.fireflyTraffic.nextArrivalTick = blocked.tick;
    assert.equal(firefliesActive(blocked), false);
    updateFireflies(blocked);
    assert.deepEqual(blocked.fireflies, []);
  }
  const cloudy = structuredClone(world); cloudy.weather = 'cloudy';
  updateFireflies(cloudy);
  assert.equal(cloudy.fireflies.length, 1, '曇っていても暖かい夜には出る');
});

test('出現待ち・陸地・草量/湿りの境界と岸の代替を守る', () => {
  const world = garden();
  world.fireflyTraffic.nextArrivalTick = world.tick + 1;
  updateFireflies(world);
  assert.equal(world.fireflies.length, 0);
  tick(world);
  assert.equal(world.fireflies.length, 1);
  const first = world.fireflies[0];
  assert.equal(first.age, 0);
  assert.ok(first.remainingTicks >= FIREFLY_MIN_LIFETIME && first.remainingTicks <= FIREFLY_MAX_LIFETIME);
  assert.ok(first.roamTicks >= FIREFLY_MIN_ROAM && first.roamTicks <= FIREFLY_MAX_ROAM);
  const delay = world.fireflyTraffic.nextArrivalTick - world.tick;
  assert.ok(delay >= FIREFLY_MIN_GAP && delay <= FIREFLY_MAX_GAP);
  tick(world, delay - 1);
  assert.equal(world.fireflies.length, 1, '次の待ち時間まで増えない');
  tick(world); assert.equal(world.fireflies.length, 2);

  for (const tileChange of [t => { t.terrain = 'water'; t.shore = true; },
    t => { t.grass = 0.18; }, t => { t.moisture = 0.25; }]) {
    const blocked = garden(); blocked.fireflyTraffic.nextArrivalTick = blocked.tick;
    blocked.tiles.forEach(tileChange);
    updateFireflies(blocked);
    assert.equal(blocked.fireflies.length, 0);
  }
  for (const index of [0, world.width - 1, world.tiles.length - world.width, world.tiles.length - 1]) {
    const shore = garden();
    for (const tile of shore.tiles) Object.assign(tile, { grass: 0, moisture: 0 });
    shore.tiles[index].shore = true;
    const f = appear(shore);
    assert.deepEqual(f.anchor, { x: index % shore.width, y: Math.floor(index / shore.width) });
    for (let count = 0; count < 160; count++) { tick(shore); checkState(shore); }
  }
});

test('保存した生息地点の周囲を速度上限内で動き、個体数と寿命を有限に保つ', () => {
  const world = garden(); const first = appear(world);
  const origin = structuredClone(first.anchor), firstId = first.id, lifetime = first.remainingTicks;
  const rng = world.rngState;
  let peak = 1, sawFade = false;
  for (let count = 1; count <= FIREFLY_MAX_LIFETIME + FIREFLY_FADE_TICKS + 2; count++) {
    const previous = new Map(world.fireflies.map(f => [f.id, { x: f.x, y: f.y }]));
    tick(world); checkState(world);
    peak = Math.max(peak, world.fireflies.length);
    for (const f of world.fireflies) if (previous.has(f.id)) {
      const p = previous.get(f.id);
      assert.ok(Math.hypot(f.x - p.x, f.y - p.y) <= FIREFLY_SPEED + 1e-12);
    }
    const observed = world.fireflies.find(f => f.id === firstId);
    if (count < lifetime) assert.equal(observed.phase, 'glow');
    if (count === lifetime) { assert.equal(observed.phase, 'fade'); assert.equal(observed.fadeTicks, FIREFLY_FADE_TICKS); sawFade = true; }
    if (count === lifetime + FIREFLY_FADE_TICKS) assert.equal(observed, undefined);
    if (observed) assert.deepEqual(observed.anchor, origin);
  }
  assert.ok(peak > 1 && peak <= MAX_FIREFLIES);
  assert.ok(sawFade);
  assert.equal(world.rngState, rng);
});

test('夜明け・雨・低温で40tickの消灯を始め、条件が戻っても復帰しない', () => {
  for (const change of [w => { w.tick = 600; }, w => { w.weather = 'rain'; },
    w => { w.config.season = 'winter'; }]) {
    const world = garden(); const f = appear(world); const id = f.id;
    tick(world, 20); change(world); tick(world);
    assert.equal(f.phase, 'fade'); assert.equal(f.fadeTicks, FIREFLY_FADE_TICKS);
    assert.equal(f.remainingTicks, 0); assert.equal(f.roamTicks, 0);
    world.tick = 1750; world.weather = 'sunny'; world.config.season = 'spring';
    tick(world, FIREFLY_FADE_TICKS - 1);
    assert.equal(f.phase, 'fade'); assert.equal(f.fadeTicks, 1);
    tick(world);
    assert.ok(!world.fireflies.some(item => item.id === id));
  }
});

test('蛍だけの更新は他の状態を変えず、世界tickの分割と旧41の生活計算が一致する', () => {
  const world = garden();
  const before = structuredClone(world);
  for (let count = 0; count < 500; count++) { world.tick++; updateFireflies(world); }
  const withoutFireflies = value => {
    const copy = structuredClone(value);
    delete copy.fireflies; delete copy.fireflyTraffic;
    return copy;
  };
  before.tick = world.tick;
  assert.deepEqual(withoutFireflies(world), withoutFireflies(before));
  const current = createWorld({ seed: '蛍の夜の固定更新', season: 'summer' });
  current.simulationVersion = 42; initializeFireflies(current);
  const partitioned = structuredClone(current), old = structuredClone(current);
  old.simulationVersion = 41; delete old.fireflies; delete old.fireflyTraffic;
  stepWorld(current, 2600);
  for (const count of [1, 79, 720, 1600, 200]) stepWorld(partitioned, count);
  assert.deepEqual(partitioned, current);
  stepWorld(old, 2600); old.simulationVersion = 42;
  assert.deepEqual(withoutFireflies(current), old, '蛍が食事・受粉・資源・共用乱数へ影響しない');
  assert.ok(current.fireflyTraffic.nextId > 0, '公開stepWorldから夜の出現を更新する');
});
