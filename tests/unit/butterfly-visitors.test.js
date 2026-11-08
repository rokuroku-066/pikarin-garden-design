import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { initializePollinators, initializeButterflyTraffic, updatePollinators,
  BUTTERFLY_VISITOR_SPEED, BUTTERFLY_MAX_STAY, BUTTERFLY_MAX_ROAM,
  BUTTERFLY_MAX_GAP, BUTTERFLY_MARGIN, POLLINATION_TICKS } from '../../src/simulation/pollinators.js';

function garden() {
  const world = createWorld({ seed: 'たまに訪れる蝶', season: 'spring' });
  world.simulationVersion = 41; world.weather = 'sunny'; world.tick = 600;
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', snow: 0 });
  world.flowers = [{ id: 0, x: 10, y: 10, kind: 1, phase: 'bloom', progress: .1,
    vitality: .8, reserve: .7, pollination: 0, lightReserve: 0 }];
  world.nextFlowerId = 1;
  initializeButterflyTraffic(world);
  return world;
}

function visitor(world, changes = {}) {
  const flower = world.flowers[0];
  world.butterflies = [{ id: 0, x: flower.x, y: flower.y, targetFlowerId: flower.id,
    lastFlowerId: null, visitTicks: 0, phase: 'flower', remainingTicks: BUTTERFLY_MAX_STAY,
    roamTicks: 0, destination: null, ...changes }];
  world.butterflyTraffic.nextId = 1;
  return world.butterflies[0];
}

function tick(world, count = 1) {
  for (let step = 0; step < count; step++) { world.tick++; updatePollinators(world); }
}

const exterior = (world, point) => point.x === -BUTTERFLY_MARGIN || point.x === world.width - 1 + BUTTERFLY_MARGIN
  || point.y === -BUTTERFLY_MARGIN || point.y === world.height - 1 + BUTTERFLY_MARGIN;

function checkState(world) {
  const traffic = world.butterflyTraffic;
  assert.ok(Number.isSafeInteger(traffic.nextArrivalTick) && traffic.nextArrivalTick >= 0
    && traffic.nextArrivalTick <= world.tick + BUTTERFLY_MAX_GAP);
  assert.ok(new Set(world.butterflies.map(b => b.id)).size === world.butterflies.length);
  for (const b of world.butterflies) {
    assert.ok(b.id >= 0 && b.id < traffic.nextId);
    assert.ok(b.x >= -BUTTERFLY_MARGIN && b.x <= world.width - 1 + BUTTERFLY_MARGIN);
    assert.ok(b.y >= -BUTTERFLY_MARGIN && b.y <= world.height - 1 + BUTTERFLY_MARGIN);
    assert.ok(b.remainingTicks >= 0 && b.remainingTicks <= BUTTERFLY_MAX_STAY);
    assert.ok(b.visitTicks >= 0 && b.visitTicks < POLLINATION_TICKS);
    if (b.phase === 'flower') {
      assert.ok(b.remainingTicks > 0); assert.equal(b.roamTicks, 0); assert.equal(b.destination, null);
      assert.notEqual(b.targetFlowerId, null);
      if (b.visitTicks > 0) {
        const target = world.flowers.find(f => f.id === b.targetFlowerId);
        if (target) { assert.equal(b.x, target.x); assert.equal(b.y, target.y); }
      }
    } else {
      assert.equal(b.targetFlowerId, null); assert.equal(b.visitTicks, 0);
      if (b.phase === 'wander') {
        assert.ok(b.remainingTicks > 0 && b.roamTicks >= 1 && b.roamTicks <= BUTTERFLY_MAX_ROAM);
        assert.ok(Number.isInteger(b.destination.x) && b.destination.x >= 0 && b.destination.x < world.width);
        assert.ok(Number.isInteger(b.destination.y) && b.destination.y >= 0 && b.destination.y < world.height);
      } else {
        assert.equal(b.phase, 'leave'); assert.equal(b.remainingTicks, 0); assert.equal(b.roamTicks, 0);
        assert.ok(exterior(world, b.destination));
      }
    }
  }
}

test('41の初期状態は無人で、待ち時間だけを補い共用乱数・既存訪花統計を変えない', () => {
  const world = garden();
  assert.deepEqual(world.butterflies, []);
  const gap = world.butterflyTraffic.nextArrivalTick - world.tick;
  assert.ok(gap >= 480 && gap <= BUTTERFLY_MAX_GAP);
  world.stats.butterflyVisits = 13;
  const before = structuredClone(world);
  initializePollinators(world);
  assert.deepEqual(world, before, '初期化の再実行で待ち時間を引き直さない');
  world.butterflyTraffic = { nextArrivalTick: -999, nextId: 999 };
  world.butterflies = [{ bogus: true }];
  initializeButterflyTraffic(world);
  assert.deepEqual(world, before, '旧版の未知の同名項目を採用しない');
});

test('出現は待ち時間・天候・気温・開花を満たした時だけで、縁に一匹ずつ現れる', () => {
  const world = garden();
  world.butterflyTraffic.nextArrivalTick = world.tick + 1;
  updatePollinators(world);
  assert.equal(world.butterflies.length, 0);
  world.tick++;
  for (const change of [w => { w.weather = 'rain'; }, w => { w.weather = 'cloudy'; },
    w => { w.config.season = 'winter'; }, w => { w.flowers[0].phase = 'dormant'; },
    w => { w.flowers = []; }, w => { w.tick = 1800; }]) {
    const blocked = structuredClone(world); change(blocked);
    updatePollinators(blocked);
    assert.equal(blocked.butterflies.length, 0);
  }
  const rng = world.rngState;
  updatePollinators(world);
  assert.equal(world.butterflies.length, 1);
  assert.ok(exterior(world, world.butterflies[0]));
  assert.equal(world.butterflies[0].phase, 'wander');
  assert.equal(world.butterflies[0].id, 0);
  assert.equal(world.butterflyTraffic.nextId, 1);
  assert.equal(world.rngState, rng);
  tick(world, 10);
  assert.equal(world.butterflies.length, 1, '滞在中に追加の蝶を補充しない');
  checkState(world);
});

test('単一の花でも実到着40tickだけ受粉し、毎回60tick以上の実徘徊を挟む', () => {
  const world = garden(), b = visitor(world);
  tick(world, POLLINATION_TICKS - 1);
  assert.equal(world.flowers[0].pollination, 0);
  tick(world);
  assert.equal(world.flowers[0].pollination, .34);
  assert.equal(world.stats.butterflyVisits, 1);
  assert.equal(b.phase, 'wander');
  assert.equal(b.targetFlowerId, null);
  assert.equal(b.lastFlowerId, 0);
  assert.ok(b.roamTicks >= 60);
  assert.notDeepEqual(b.destination, { x: b.x, y: b.y });
  for (let step = 0; step < 59; step++) {
    const previous = { x: b.x, y: b.y };
    tick(world);
    assert.ok(Math.hypot(b.x - previous.x, b.y - previous.y) <= BUTTERFLY_VISITOR_SPEED + 1e-12);
    assert.equal(world.stats.butterflyVisits, 1);
    checkState(world);
  }
  assert.ok(Math.hypot(b.x - 10, b.y - 10) > 1, '同じ花の上に立ち止まらず離れる');
});

test('飛来から有限の滞在と退出を実移動し、最後の退出後にも無人期間を設ける', () => {
  const world = garden(); world.butterflyTraffic.nextArrivalTick = world.tick;
  const rng = world.rngState;
  updatePollinators(world);
  const born = structuredClone(world.butterflies[0]);
  let previous = born, leaving = false, departedAt = null;
  for (let step = 0; step < 1600; step++) {
    const ref = world.butterflies[0];
    tick(world); checkState(world);
    assert.ok(Math.hypot(ref.x - previous.x, ref.y - previous.y) <= BUTTERFLY_VISITOR_SPEED + 1e-12);
    if (ref.phase === 'leave') leaving = true;
    if (!world.butterflies.length) {
      assert.ok(exterior(world, ref), '庭の中央で消さず外縁へ到着する');
      departedAt = world.tick; break;
    }
    previous = { ...ref };
  }
  assert.ok(leaving && departedAt !== null);
  assert.equal(world.butterflyTraffic.nextId, 1);
  assert.equal(world.rngState, rng);
  assert.ok(world.butterflyTraffic.nextArrivalTick - departedAt >= 480);
  for (let step = 0; step < 479; step++) { tick(world); assert.equal(world.butterflies.length, 0); }
});

test('雨・曇り・夜・低温・花なしで退出し、退出中に晴れても滞在へ戻らない', () => {
  for (const change of [w => { w.weather = 'rain'; }, w => { w.weather = 'cloudy'; },
    w => { w.tick = 1800; }, w => { w.config.season = 'winter'; }, w => { w.flowers = []; }]) {
    const world = garden(), b = visitor(world, { visitTicks: 39 }); change(world);
    const previous = { x: b.x, y: b.y };
    tick(world);
    assert.equal(world.stats.butterflyVisits, 0, '悪条件の切替時に未完の受粉を行わない');
    assert.equal(b.phase, 'leave'); assert.equal(b.remainingTicks, 0);
    assert.ok(Math.hypot(b.x - previous.x, b.y - previous.y) > 0);
    world.weather = 'sunny'; world.config.season = 'spring';
    if (!world.flowers.length) world.flowers = garden().flowers;
    const exit = { ...b.destination };
    for (let step = 0; step < 400 && world.butterflies.length; step++) {
      tick(world);
      assert.equal(b.phase, 'leave'); assert.deepEqual(b.destination, exit);
    }
    assert.equal(world.butterflies.length, 0);
    assert.deepEqual({ x: b.x, y: b.y }, exit);
  }
});

test('期限切れを訪花の完了より先に扱い、他の花がある対象消失では徘徊へ戻る', () => {
  const expired = garden(), exhausted = visitor(expired, { remainingTicks: 1, visitTicks: 39 });
  tick(expired);
  assert.equal(exhausted.phase, 'leave'); assert.equal(expired.stats.butterflyVisits, 0);
  const changed = garden(), b = visitor(changed, { visitTicks: 39 });
  changed.flowers.push({ ...changed.flowers[0], id: 1, x: 15 }); changed.nextFlowerId = 2;
  changed.flowers[0].phase = 'seed';
  const previous = { x: b.x, y: b.y };
  tick(changed);
  assert.equal(b.phase, 'wander'); assert.equal(b.targetFlowerId, null);
  assert.deepEqual({ x: b.x, y: b.y }, previous, '対象消失で別の花へ瞬間移動しない');
  assert.equal(changed.stats.butterflyVisits, 0);
  checkState(changed);
});

test('旧40の三匹は位置・対象・途中滞在・統計を保持し、新しい期限だけを補う', () => {
  const world = garden();
  world.simulationVersion = 40;
  initializePollinators(world, { overwrite: true });
  world.butterflies[0].targetFlowerId = 0; world.butterflies[0].visitTicks = 39;
  world.butterflies[1].lastFlowerId = 0;
  const old = structuredClone(world.butterflies), rng = world.rngState;
  world.stats.butterflyVisits = 12;
  // 旧版の同名未知フィールドは新しい規則へ持ち込まない。
  world.butterflies[1].phase = 'bogus'; world.butterflies[1].remainingTicks = -1;
  world.butterflies[1].destination = { x: -99, y: -99 };
  initializeButterflyTraffic(world, { preserveExisting: true }); world.simulationVersion = 41;
  assert.equal(world.butterflyTraffic.nextId, 3);
  for (const [index, b] of world.butterflies.entries()) {
    for (const [key, value] of Object.entries(old[index])) assert.deepEqual(b[key], value);
    assert.equal(b.phase, index === 0 ? 'flower' : 'wander');
  }
  assert.equal(world.stats.butterflyVisits, 12);
  assert.equal(world.rngState, rng);
  checkState(world);
  tick(world);
  assert.equal(world.stats.butterflyVisits, 13, '移行時に失わなかった39tickの訪花が次tickで完了する');
  assert.equal(world.butterflies[0].phase, 'wander');
  checkState(world);
});

test('無人・飛来・徘徊・滞在・退出からのJSON再開は同じ未来になり、再抽選しない', () => {
  const empty = garden();
  const arrived = garden(); arrived.butterflyTraffic.nextArrivalTick = arrived.tick; updatePollinators(arrived);
  const roaming = structuredClone(arrived); tick(roaming, 30);
  const visiting = garden(); visitor(visiting, { visitTicks: 21 });
  const leaving = garden(); visitor(leaving); leaving.weather = 'rain'; tick(leaving);
  for (const original of [empty, arrived, roaming, visiting, leaving]) {
    const rng = original.rngState, restored = JSON.parse(JSON.stringify(original));
    for (let step = 0; step < 1000; step++) {
      tick(original); tick(restored); checkState(original);
    }
    assert.deepEqual(restored, original);
    assert.equal(original.rngState, rng);
  }
});
