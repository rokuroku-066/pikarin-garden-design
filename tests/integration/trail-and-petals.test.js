import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { chooseFlower, updatePollinators } from '../../src/simulation/pollinators.js';
import { petalOpening } from '../../src/simulation/petals.js';
import { updateFireflies, FIREFLY_RADIUS } from '../../src/simulation/fireflies.js';
import { reflectedPetals } from '../../src/rendering/fireflies.js';
import { saveWorld, loadWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const restored = loadWorld(storage).world;
  assert.deepEqual(restored, world);
  assert.deepEqual(stepWorld(restored, 140), stepWorld(structuredClone(world), 140));
}

test('昼咲きと夜咲きは木陰で開き方が逆転し、蝶は選んだ後に日が陰っても向かう', () => {
  const w = createWorld();
  w.tick = 600;
  w.flowers.length = 2;
  const [night, day] = w.flowers;
  for (const [plant, x, period] of [[night, 5, 'night'], [day, 12, 'day']]) {
    Object.assign(plant, { x, y: 8, phase: 'bloom', progress: .45 });
    plant.heritage.bloomTime = period;
    tileAt(w, x, 8).shade = 0;
  }
  const b = { id: 0, x: 8, y: 8, phase: 'wander', lastFlowerId: null, targetFlowerId: null,
    visitTicks: 0, remainingTicks: 480, roamTicks: 1, destination: { x: 8, y: 8 } };
  w.butterflies = [b];
  w.butterflyTraffic.nextId = 1;
  const choose = () => chooseFlower(w, b, w.flowers);
  assert.equal(chooseFlower({ ...w, simulationVersion: 54 }, b, w.flowers), night);
  assert.equal(choose(), day);
  assert.equal(petalOpening(w, day, 0), 0);
  assert.equal(petalOpening(w, night, 0), 1);
  for (const flower of w.flowers) tileAt(w, flower.x, flower.y).shade = .8;
  assert.equal(choose(), night);
  assert.equal(petalOpening(w, night, 1), .8);
  for (const flower of w.flowers) tileAt(w, flower.x, flower.y).shade = 0;
  const before = structuredClone(w);
  updatePollinators(w);
  assert.equal(b.targetFlowerId, day.id);
  assert.deepEqual(w.flowers, before.flowers);
  assert.equal(w.rngState, before.rngState);
  resume(w);
  for (const flower of w.flowers) tileAt(w, flower.x, flower.y).shade = 1;
  updatePollinators(w);
  assert.equal(b.targetFlowerId, day.id);
  w.weather = 'rain';
  updatePollinators(w);
  assert.equal(b.phase, 'leave');
  assert.equal(day.pollen, undefined);
});

test('足あとに近い蛍の羽にだけ色が混ざる。端を越えて反対側から色を拾わない', () => {
  const w = createWorld();
  const f = { x: 0, y: 0 };
  tileAt(w, w.width - 1, 0).flowerGlow = { color: '#ff0000', strength: 1 };
  tileAt(w, 1, 0).flowerGlow = { color: '#0000ff', strength: .5 };
  const one = reflectedPetals(w, f);
  assert.equal(one.color, '#0000ff');
  assert.ok(one.strength < .5);
  tileAt(w, 0, 1).flowerGlow = { color: '#ff0000', strength: .5 };
  assert.equal(reflectedPetals(w, f).color, '#800080');
  assert.equal(reflectedPetals(w, { x: FIREFLY_RADIUS + 1, y: 0 }), undefined);
});

test('光る足あとの草地へ寄り、先客がいれば分散する。以前の庭と消えたあとは同じ出現先', () => {
  const w = createWorld();
  w.tick = 1800;
  const rng = w.rngState;
  const spot = tileAt(w, 0, 0);
  Object.assign(spot, { grass: .5, moisture: .5 });
  const light = { color: '#ff9588', strength: 1 };
  function arrive(id, version, glow, other) {
    if (glow) spot.flowerGlow = light;
    else delete spot.flowerGlow;
    w.simulationVersion = version;
    w.fireflies = other ? [structuredClone(other)] : [];
    w.fireflyTraffic = { nextArrivalTick: w.tick, nextId: id };
    updateFireflies(w);
    return w.fireflies.at(-1);
  }
  let hit = 0, crowded = 0;
  for (let id = 0; id < 300; id++) {
    const previous = arrive(id, 54, true);
    assert.deepEqual(arrive(id, 55, false), previous);
    const current = arrive(id, 55, true);
    assert.equal(current.remainingTicks, previous.remainingTicks);
    assert.equal(w.rngState, rng);
    assert.deepEqual(spot.flowerGlow, light);
    if (current.x || current.y || !id) continue;
    if (!hit) resume(w);
    hit++;
    const next = arrive(id, 55, true, { ...current, id: id - 1 });
    if (!next.x && !next.y) crowded++;
    spot.grass = 0;
    assert.notDeepEqual(arrive(id, 55, true).anchor, { x: 0, y: 0 });
    spot.grass = .5;
  }
  assert.ok(crowded > 0 && crowded < hit && hit < 300);
});
