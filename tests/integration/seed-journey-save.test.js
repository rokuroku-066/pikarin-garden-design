import test from 'node:test';
import assert from 'node:assert/strict';
import { ENVIRONMENT_INTERVAL } from '../../src/core/config.js';
import { BACKUP_KEY, SAVE_KEY, loadWorld, saveWorld } from '../../src/persistence/storage.js';
import { FLOWER_SEED_LIFETIME, MAX_FLOWER_SEEDS } from '../../src/simulation/dispersal.js';
import { changeHome } from '../../src/simulation/homes.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { memoryStorage } from '../support/memory-storage.js';

function onPath() {
  const world = stepWorld(createWorld());
  const parent = world.flowers[0];
  world.flowerSeeds.push({ id: world.nextFlowerSeedId++, ...world.character.path[0], age: 240, kind: 0,
    flight: 0, parents: [parent.id], heritage: { ...parent.heritage, bloomTime: 'any' } });
  return world;
}

function carrying() {
  const world = stepWorld(onPath(), 4);
  const seed = world.characters[0].travellingSeed;
  assert.equal(seed.id, 0);
  assert.notDeepEqual(seed.journey.from, { x: world.character.x, y: world.character.y });
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const restored = loadWorld(storage);
  assert.equal(restored.source, 'primary', restored.error);
  assert.deepEqual(restored.world, world);
  return restored.world;
}

function checkRecovery(world, changes) {
  const backup = JSON.stringify(world);
  for (const change of changes) {
    const damaged = structuredClone(world);
    change(damaged);
    const loaded = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(damaged), [BACKUP_KEY]: backup }));
    assert.equal(loaded.source, 'backup', String(change));
    assert.deepEqual(loaded.world, world);
  }
}

test('計算版50で通り過ぎた種に旅の記録を補わない', () => {
  const old = onPath();
  old.simulationVersion = 50;
  stepWorld(old, 4);
  assert.equal(old.flowerSeeds.length, 1);
  const loaded = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(old) }));
  assert.deepEqual(loaded.world, { ...old, simulationVersion: 51 });
});

test('毛についたままの種を含めて再開し、経過時間が寿命に達した更新で消える', () => {
  const world = carrying();
  world.tick = ENVIRONMENT_INTERVAL - 1;
  world.characters[0].travellingSeed.age = FLOWER_SEED_LIFETIME - ENVIRONMENT_INTERVAL;
  const restored = resume(world);
  assert.deepEqual(stepWorld(restored), stepWorld(world));
  assert.equal(restored.characters[0].travellingSeed, undefined);
  assert.equal(restored.flowerSeeds.length, 0);
});

test('引っ越しで経路が消えた直後でも再開でき、同じ場所にいる別の子との取り違えを拒否する', () => {
  const world = carrying();
  const [actor] = world.characters;
  const other = { ...structuredClone(actor), id: 2, origin: 'visitor' };
  delete other.travellingSeed;
  world.characters.push(other);
  Object.assign(world.population, { nextId: 3, arrivals: 1 });
  actor.character.intent = 'sleep';
  changeHome(actor);
  assert.equal(actor.character.path.length, 0);
  checkRecovery(world, [
    w => { w.characters[0].travellingSeed.journey.actorId = other.id; },
    w => { w.characters[1].travellingSeed = { ...w.characters[0].travellingSeed,
      journey: { ...actor.travellingSeed.journey, actorId: other.id } }; },
  ]);
  const restored = resume(world);
  assert.deepEqual(stepWorld(restored), stepWorld(world));
  assert.equal(restored.characters[0].travellingSeed, undefined);
  assert.equal(restored.flowerSeeds[0].journey.actorId, actor.id);
});

test('毛についた種と手に持つ種の両方を数え、上限超過、重複、予約との競合を予備から戻す', () => {
  const world = carrying();
  const { character: c, social } = world;
  const target = c.path.at(-1), site = c.path.at(-2);
  Object.assign(c, { action: 'walk', intent: 'social', target });
  social.task = { kind: 'plant', target, site };
  const seed = () => ({ id: world.nextFlowerSeedId++, ...target, age: 80, flight: 0, kind: 1 });
  social.seed = seed();
  while (world.flowerSeeds.length < MAX_FLOWER_SEEDS - 2) world.flowerSeeds.push(seed());
  resume(world);
  checkRecovery(world, [
    w => { w.flowerSeeds.push({ ...w.flowerSeeds[0], id: w.nextFlowerSeedId++ }); },
    w => { w.social.seed.id = 0; },
    w => { w.flowerSeeds[0].id = 0; },
    w => { w.social.seed.journey = w.characters[0].travellingSeed.journey; },
    w => { w.social.task = { kind: 'pick', target, site, seedId: 0 }; w.social.seed = null; },
    w => {
      const op = { type: 'collect', kind: 'flower', id: 0 };
      w.progress.queue.push({ seq: w.progress.nextSeq++, tick: w.tick + 1, op });
    },
  ]);
});

test('運搬中と落下後の種の由来、座標、時刻、年齢の破損から復旧する', () => {
  const world = carrying();
  const held = w => w.characters[0].travellingSeed;
  checkRecovery(world, [
    w => { delete held(w).journey; },
    w => { held(w).journey.actorId = w.population.nextId; },
    w => { held(w).journey.tick = 0; },
    w => { held(w).journey.tick = w.tick + 1; },
    w => { held(w).journey.landedTick = w.tick; },
    w => { held(w).journey.from.x = w.character.x; held(w).journey.from.y = w.character.y; },
    w => { held(w).age = FLOWER_SEED_LIFETIME; },
    w => { held(w).flight = 1; },
    w => { held(w).plantedBy = 'player'; },
    w => { held(w).firstGift = true; },
  ]);
  const restored = resume(world);
  while (held(world) && world.tick < ENVIRONMENT_INTERVAL) stepWorld(world);
  stepWorld(restored, world.tick - restored.tick);
  assert.deepEqual(restored, world);
  assert.equal(world.flowerSeeds[0].journey.landedTick, world.tick);
  checkRecovery(world, [
    w => { delete w.flowerSeeds[0].journey.landedTick; },
    w => { w.flowerSeeds[0].journey.landedTick = w.tick + 1; },
    w => { w.flowerSeeds[0].journey.landedTick = w.flowerSeeds[0].journey.tick - 1; },
    w => { Object.assign(w.flowerSeeds[0], w.flowerSeeds[0].journey.from); },
    w => { w.flowerSeeds[0].plantedBy = 'pikarin'; },
  ]);
});

test('落下後、発芽後、本人が光に還った後に再開しても同じ一輪が残り、株が消えても読み返せる', () => {
  const world = carrying();
  while (world.characters[0].travellingSeed && world.tick < ENVIRONMENT_INTERVAL) stepWorld(world);
  const [seed] = world.flowerSeeds;
  Object.assign(tileAt(world, seed.x, seed.y), { wear: 0, moisture: 0.6, shade: 0, fertility: 1 });
  const advance = ticks => assert.deepEqual(stepWorld(resume(world), ticks), stepWorld(world, ticks));
  advance(ENVIRONMENT_INTERVAL - world.tick);
  const flower = world.flowers.find(f => f.originSeedId === seed.id);
  assert.deepEqual(flower.journey, seed.journey);
  Object.assign(flower, { phase: 'bud', progress: 1 });
  const [actor] = world.characters;
  actor.ageTicks = actor.lifespan - 1;
  advance(1);
  const [past] = world.population.history;
  assert.equal(past.seedBloom, undefined);
  const restored = resume(world);
  for (let i = 0; i < 3 * ENVIRONMENT_INTERVAL && !past.seedBloom; i++) stepWorld(world);
  assert.deepEqual(stepWorld(restored, world.tick - restored.tick), world);
  assert.deepEqual(past.seedBloom, { ...seed.journey, x: flower.x, y: flower.y, flowerId: flower.id,
    color: seed.heritage.color, bloomTick: world.tick });
  const plant = w => w.flowers.find(f => f.id === flower.id);
  const memory = w => w.population.history[0].seedBloom;
  checkRecovery(world, [
    w => { plant(w).originSeedId = w.nextFlowerSeedId; },
    w => { plant(w).plantedBy = 'player'; },
    w => { plant(w).journey.actorId = w.population.nextId; },
    w => { plant(w).journey.tick++; },
    w => { memory(w).x++; },
    w => { memory(w).color = '#abcdef'; },
    w => { memory(w).landedTick = past.deathTick + 1; },
    w => { memory(w).bloomTick = memory(w).landedTick; },
    w => { memory(w).bloomTick = w.tick + 1; },
    w => { memory(w).flowerId = w.nextFlowerId; },
    w => { w.population.history[0].travellingSeed = seed; },
  ]);
  world.flowers.splice(world.flowers.indexOf(flower), 1);
  resume(world);
  checkRecovery(world, [
    w => { memory(w).from.x = -1; },
    w => { memory(w).actorId = w.population.nextId; },
    w => { memory(w).color = 'pink'; },
    w => { memory(w).landedTick = past.deathTick + 1; },
  ]);
});
