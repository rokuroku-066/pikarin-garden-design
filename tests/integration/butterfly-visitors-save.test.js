import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { releaseFlowerSeeds } from '../../src/simulation/dispersal.js';
import { updatePollinators } from '../../src/simulation/pollinators.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';
import { withoutSnow, withLegacySnow } from '../support/snow-fixtures.js';

function visitorGarden() {
  const world = createWorld({ seed: '蝶の訪問保存', season: 'summer', terrain: 'waterside' });
  world.tick = 300; world.weather = 'sunny';
  const site = world.tiles.findIndex((tile, index) => tile.terrain === 'land'
    && index % world.width === 4 && Math.floor(index / world.width) >= 5);
  assert(site >= 0);
  const flower = world.flowers[0];
  Object.assign(flower, { x: site % world.width, y: Math.floor(site / world.width),
    phase: 'bloom', progress: .1, vitality: 1,
    reserve: .8, pollination: 0 });
  world.flowers = [flower];
  world.butterflies = [];
  world.butterflyTraffic = { nextArrivalTick: world.tick + 30, nextId: 0 };
  return world;
}

// 天候と開花を固定して実更新から工程を採取する。再開後の比較は世界全体を通常更新する。
function lifecycleSnapshots() {
  const world = visitorGarden();
  const states = new Map([['waiting', structuredClone(world)]]);
  const rngBefore = world.rngState;
  for (let elapsed = 0; elapsed < 1500; elapsed++) {
    world.tick += 1; updatePollinators(world);
    const butterfly = world.butterflies[0];
    let label;
    if (!butterfly && states.has('leaving')) label = 'afterExit';
    else if (butterfly) {
      if (!states.has('entry')) label = 'entry';
      else if (butterfly.phase === 'wander' && butterfly.lastFlowerId === null) label = 'wandering';
      else if (butterfly.phase === 'flower' && butterfly.visitTicks === 0) label = 'approaching';
      else if (butterfly.visitTicks === 17) label = 'visiting';
      else if (butterfly.phase === 'wander' && butterfly.lastFlowerId !== null) label = 'afterVisit';
      else if (butterfly.phase === 'leave') label = 'leaving';
    }
    if (label && !states.has(label)) states.set(label, structuredClone(world));
    if (states.has('afterExit')) break;
  }
  assert.deepEqual([...states.keys()], ['waiting', 'entry', 'wandering', 'approaching', 'visiting',
    'afterVisit', 'leaving', 'afterExit']);
  assert.equal(world.rngState, rngBefore);
  return states;
}

test('CHECK-98/100: 登場待ち・外縁・徘徊・訪花・退出と無人期間を実保存し、再開後の未来が一致する', () => {
  const states = lifecycleSnapshots();
  const entry = states.get('entry'); const butterfly = entry.butterflies[0];
  assert(butterfly.x === -2 || butterfly.x === entry.width + 1
    || butterfly.y === -2 || butterfly.y === entry.height + 1);
  assert(states.get('afterVisit').stats.butterflyVisits > 0);
  for (const [label, world] of states) {
    assert.deepEqual(validateWorld(world), { ok: true }, label);
    const storage = memoryStorage();
    assert.deepEqual(saveWorld(world, storage), { ok: true }, label);
    const loaded = loadWorld(storage);
    assert.deepEqual(loaded.world, world, label);
    const expected = structuredClone(world);
    stepWorld(expected, 1200); stepWorld(loaded.world, 1200);
    assert.deepEqual(loaded.world, expected, label);
    assert.deepEqual(validateWorld(expected), { ok: true }, label);
  }
});

/** 訪問状態の追加前へ投影する。雪の廃止だけは別途除いて比較する。 */
function withoutVisitorState(world) {
  const result = structuredClone(world);
  delete result.butterflyTraffic;
  delete result.fireflies;
  delete result.fireflyTraffic;
  for (const butterfly of result.butterflies) {
    for (const key of ['phase', 'remainingTicks', 'roamTicks', 'destination']) delete butterfly[key];
  }
  result.simulationVersion = 40;
  return result;
}

function oldFortyWorld() {
  const world = createWorld({ seed: '旧40の全状態保持', season: 'summer', terrain: 'waterside' });
  world.tick = 601; world.weather = 'sunny';
  const flower = world.flowers[0]; flower.phase = 'bloom'; flower.pollination = .62;
  const seedParent = world.flowers[1]; seedParent.phase = 'seed';
  releaseFlowerSeeds(world, seedParent);
  assert(world.flowerSeeds.length >= 2);
  world.flowerSeeds[1].flight = 0; world.flowerSeeds[1].age = 120;
  world.hydrology.level = .67;
  for (const tile of world.tiles) if (tile.terrain === 'land') {
    tile.snow = tile.shade > .2 ? .35 : .12;
    if (tile.shore) tile.shallow = .4;
  }
  world.butterflies = [
    { id: 0, x: flower.x, y: flower.y, targetFlowerId: flower.id, lastFlowerId: null, visitTicks: 17 },
    { id: 1, x: flower.x - .5, y: flower.y, targetFlowerId: flower.id,
      lastFlowerId: seedParent.id, visitTicks: 0 },
    { id: 2, x: world.nest.x, y: world.nest.y, targetFlowerId: null,
      lastFlowerId: flower.id, visitTicks: 0 },
  ];
  const tree = world.trees[0];
  const c = world.character;
  world.foodCaches = [{ x: c.x, y: c.y,
    fruits: [{ freshness: .61, heritage: structuredClone(tree.heritage) },
      { freshness: .34, heritage: structuredClone(world.trees[1].heritage) }] }];
  tree.fruit -= 1;
  Object.assign(c, { action: 'storeFruit', intent: 'storeFruit', target: { x: c.x, y: c.y },
    actionTicks: 7, carrying: 'fruit', carryingFrom: { x: tree.x, y: tree.y },
    fruitHeritage: structuredClone(tree.heritage), lastCacheTick: 200 });
  Object.assign(world.stats, { butterflyVisits: 7, fruitStored: 3, fruitRecovered: 1,
    fruitSpoiled: 1, fruitHarvested: 4 });
  world.nest.furnishings.roof = .08;
  return withoutVisitorState(withLegacySnow(world));
}

test('CHECK-100/105: 旧40の雪を除き、訪花/収納途中・風種・浅瀬・在庫・乱数を保持する', () => {
  const old = oldFortyWorld();
  const poisoned = structuredClone(old);
  poisoned.butterflyTraffic = { nextArrivalTick: 'unknown', nextId: -9 };
  for (const butterfly of poisoned.butterflies) Object.assign(butterfly,
    { phase: 'unknown', remainingTicks: -9, roamTicks: 999, destination: 'unknown' });
  for (const key of [SAVE_KEY, BACKUP_KEY]) {
    const raw = JSON.stringify(poisoned); const storage = memoryStorage({ [key]: raw });
    const loaded = loadWorld(storage);
    assert(loaded.world, loaded.error); assert.equal(loaded.migratedFrom, 40);
    assert.deepEqual(withoutVisitorState(loaded.world), withoutSnow(old));
    assert.deepEqual(validateWorld(loaded.world), { ok: true });
    assert.equal(loaded.world.butterflyTraffic.nextId, 3);
    assert(loaded.world.butterflyTraffic.nextArrivalTick >= old.tick + 480);
    assert(loaded.world.butterflyTraffic.nextArrivalTick <= old.tick + 960);
    assert.deepEqual(loaded.world.butterflies.map(butterfly => butterfly.phase), ['flower', 'flower', 'wander']);
    assert.equal(loaded.world.butterflies[0].visitTicks, 17);
    assert.equal(storage.getItem(key), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), raw);
    const resumed = loadWorld(storage); assert.deepEqual(resumed.world, loaded.world);
    stepWorld(resumed.world, 1200); stepWorld(loaded.world, 1200);
    assert.deepEqual(resumed.world, loaded.world);
    assert.deepEqual(validateWorld(resumed.world), { ok: true });
  }
});

test('CHECK-100: 訪問の欠損・位置/期限/ID・工程の矛盾を拒否し、破損原文と予備を保護する', () => {
  const states = lifecycleSnapshots();
  const cases = [
    ['waiting', w => { delete w.butterflyTraffic; }],
    ['waiting', w => { delete w.butterflyTraffic.nextId; }],
    ['waiting', w => { w.butterflyTraffic.nextId = -1; }],
    ['waiting', w => { w.butterflyTraffic.nextId = Number.MAX_SAFE_INTEGER + 1; }],
    ['waiting', w => { w.butterflyTraffic.nextArrivalTick = w.tick + 961; }],
    ['waiting', w => { w.butterflyTraffic.nextArrivalTick = -1; }],
    ['wandering', w => { w.butterflies.push(structuredClone(w.butterflies[0])); }],
    ['wandering', w => { w.butterflies[0].id = w.butterflyTraffic.nextId; }],
    ['wandering', w => { w.butterflies[0].id = .5; }],
    ['wandering', w => { w.butterflies[0].x = -2.01; }],
    ['wandering', w => { w.butterflies[0].y = w.height + 1.01; }],
    ['wandering', w => { delete w.butterflies[0].phase; }],
    ['wandering', w => { w.butterflies[0].phase = 'resident'; }],
    ['wandering', w => { w.butterflies[0].remainingTicks = 0; }],
    ['wandering', w => { w.butterflies[0].remainingTicks = 841; }],
    ['wandering', w => { w.butterflies[0].roamTicks = 0; }],
    ['wandering', w => { w.butterflies[0].roamTicks = 141; }],
    ['wandering', w => { w.butterflies[0].destination = null; }],
    ['wandering', w => { w.butterflies[0].destination.x = -1; }],
    ['wandering', w => { w.butterflies[0].targetFlowerId = w.flowers[0].id; }],
    ['wandering', w => { w.butterflies[0].visitTicks = 1; }],
    ['visiting', w => { w.butterflies[0].targetFlowerId = null; }],
    ['visiting', w => { w.butterflies[0].remainingTicks = 0; }],
    ['visiting', w => { w.butterflies[0].roamTicks = 1; }],
    ['visiting', w => { w.butterflies[0].destination = { x: 1, y: 1 }; }],
    ['visiting', w => { w.butterflies[0].x += .1; }],
    ['visiting', w => { w.butterflies[0].visitTicks = 40; }],
    ['leaving', w => { w.butterflies[0].destination = { x: 1, y: 1 }; }],
    ['leaving', w => { w.butterflies[0].remainingTicks = 1; }],
    ['leaving', w => { w.butterflies[0].roamTicks = 1; }],
    ['leaving', w => { w.butterflies[0].targetFlowerId = w.flowers[0].id; }],
    ['leaving', w => { w.butterflies[0].visitTicks = 1; }],
  ];
  const goodRaw = JSON.stringify(states.get('waiting'));
  for (const [phase, mutate] of cases) {
    const world = structuredClone(states.get(phase)); mutate(world);
    const label = `${phase}: ${String(mutate)}`;
    assert.equal(validateWorld(world).ok, false, label);
    const badRaw = JSON.stringify(world);
    const storage = memoryStorage({ [SAVE_KEY]: badRaw, [BACKUP_KEY]: goodRaw });
    assert.equal(saveWorld(world, storage).ok, false, label);
    assert.equal(storage.getItem(SAVE_KEY), badRaw, label);
    assert.equal(storage.getItem(BACKUP_KEY), goodRaw, label);
    const recovered = loadWorld(storage);
    assert.equal(recovered.source, 'backup', label);
    assert.deepEqual(recovered.world, states.get('waiting'), label);
    assert.equal(storage.getItem(SAVE_KEY), badRaw, label);
    assert.equal(storage.getItem(BACKUP_KEY), goodRaw, label);
    const bothBad = memoryStorage({ [SAVE_KEY]: badRaw, [BACKUP_KEY]: badRaw });
    assert.equal(loadWorld(bothBad).world, null, label);
    assert.equal(bothBad.getItem(SAVE_KEY), badRaw, label);
    assert.equal(bothBad.getItem(BACKUP_KEY), badRaw, label);
  }
});

test('CHECK-100: 旧40の破損ID/訪花を新しい自由なID範囲で受け入れない', () => {
  for (const mutate of [
    w => { w.butterflies[0].id = 3; },
    w => { w.butterflies[0].x = -1; },
    w => { w.butterflies[0].visitTicks = 40; },
    w => { w.butterflies[0].targetFlowerId = null; },
  ]) {
    const old = oldFortyWorld(); mutate(old);
    const raw = JSON.stringify(old);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: raw });
    assert.equal(loadWorld(storage).world, null, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), raw);
  }
});
