import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { createGroup } from '../../src/simulation/groups.js';
import { inheritAppearance } from '../../src/simulation/appearance.js';
import { rememberFlower } from '../../src/character/flower-memory.js';
import { useBuilding, noteArrival, updateGatherings, rainRefuge } from '../../src/simulation/gatherings.js';
import { fadeLivingLight, growTrail, GLOWING } from '../../src/simulation/living-light.js';
import { flowerOffspring } from '../../src/progression/lineage.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { updateFoodCaches, storeCarriedFruit } from '../../src/character/food-cache.js';
import { restoreWorld, validateWorld } from '../../src/persistence/storage.js';
import { upgradeGarden } from '../../src/persistence/upgrade.js';

function resume(w) {
  const loaded = restoreWorld(JSON.parse(JSON.stringify(w)));
  assert.equal(loaded.error, null);
  return loaded.world;
}

function addActor(w, groupId, x, y) {
  const actor = structuredClone(w.characters[0]);
  actor.id = w.population.nextId++;
  actor.origin = 'visitor';
  actor.groupId = groupId;
  actor.traits.appearance = inheritAppearance(w.config.seed, actor.id);
  Object.assign(actor.character, { x, y, previousX: x, previousY: y });
  w.population.arrivals++;
  w.characters.push(actor);
  return actor;
}

test('別れた仲間の待ち合わせ、途中再開、空腹での中断、第三者の来訪と広場の風化', () => {
  const w = createWorld();
  w.tick = 499;
  w.groups.push(createGroup(2));
  w.nests.push({ ...structuredClone(w.nest), id: 2, x: 20, y: 17 });
  w.population.nextGroupId++;
  addActor(w, 2, 19, 16);
  w.friends.links.push({ a: 1, b: 2, seen: 60, times: 3, place: { x: 16, y: 16, tick: 60 } });
  stepWorld(w);
  assert.equal(w.friends.game?.kind, 'rendezvous');
  const lost = structuredClone(w);
  lost.friends.game.targets[0] = null;
  assert.equal(validateWorld(lost).ok, false);
  const restored = resume(w), hungry = resume(w);
  hungry.character.hunger = 70;
  stepWorld(hungry);
  assert.equal(hungry.friends.game, null);
  assert.equal(hungry.squares.length, 0);
  stepWorld(w, 18);
  stepWorld(restored, 18);
  assert.deepEqual(w, restored);
  assert.equal(w.squares[0].open, false);
  const visitor = addActor(w, 1, 16, 16);
  Object.assign(visitor.character, { intent: 'explore', path: [], target: { x: 16, y: 16 } });
  noteArrival(w, visitor);
  assert.equal(w.squares[0].open, true);
  assert.equal(w.squares[0].visitor, visitor.id);
  assert.equal(w.diary.at(-1).type, 'square');
  const invalid = structuredClone(w);
  invalid.squares[0].visitor = invalid.squares[0].founders[0];
  assert.equal(validateWorld(invalid).ok, false);
  w.tick = 13 * TICKS_PER_DAY;
  updateGatherings(w);
  assert.deepEqual(w.squares, []);
});

test('建物への雨宿りと実の持ち込みが用途を変え、在庫を増やさず鮮度を保つ', () => {
  const w = createWorld();
  const site = { x: 13, y: 16, kind: 'arch', home: { x: 15, y: 14 }, groupId: 1,
    parts: [0, 1, 2, 3].map(i => ({ tick: i * TICKS_PER_DAY })), renovations: [], builder: null,
    renovator: null, materialTraits: { branchSpread: .5, leafWidth: .5 } };
  w.settlements.push(site);
  w.tick = 4 * TICKS_PER_DAY;
  w.weather = 'rain';
  assert.equal(rainRefuge(w), site);
  Object.assign(w.character, { x: 13, y: 16, action: 'shelter', intent: 'shelter', target: { x: 13, y: 16 } });
  updateGatherings(w);
  assert.equal(site.usage.kind, null);
  w.tick += 400;
  updateGatherings(w);
  assert.equal(site.usage.kind, 'shelter');
  const restored = resume(w);
  for (const garden of [w, restored]) {
    for (let i = 0; i < 2; i++) {
      garden.tick += 400;
      Object.assign(garden.character, { x: 13, y: 17, carrying: 'fruit' });
      assert.ok(storeCarriedFruit(garden));
    }
    assert.equal(garden.settlements[0].usage.kind, 'store');
    assert.equal(garden.foodCaches[0].fruits.length, 2);
    const ordinary = structuredClone(garden);
    delete ordinary.settlements[0].usage;
    updateFoodCaches(garden);
    updateFoodCaches(ordinary);
    assert.ok(garden.foodCaches[0].fruits[0].freshness > ordinary.foodCaches[0].fruits[0].freshness);
    for (let i = 0; i < 2; i++) {
      garden.tick += 400;
      useBuilding(garden, garden.settlements[0], 'meeting');
    }
    assert.deepEqual(garden.settlements[0].usage.history.map(h => h.kind), ['shelter', 'store', 'meeting']);
  }
  assert.deepEqual(w, restored);
  assert.deepEqual(validateWorld(w), { ok: true });
  w.settlements[0].usage.history[1].kind = 'shelter';
  assert.equal(validateWorld(w).ok, false);
});

test('光に還った子の花色が次の種に混ざり、足あとが消えた夜にも草が光る', () => {
  const w = createWorld();
  const parent = w.flowers[0], favorite = w.flowers[1];
  w.tick = 1700;
  favorite.phase = 'bloom';
  favorite.heritage.color = '#ff9588';
  parent.heritage.color = '#9ddfff';
  rememberFlower(w, favorite);
  const { character: c } = w;
  Object.assign(c, { x: parent.x, y: parent.y, previousX: parent.x, previousY: parent.y });
  w.characters[0].ageTicks = w.characters[0].lifespan - 1;
  stepWorld(w);
  const ground = tileAt(w, parent.x, parent.y);
  assert.equal(ground.legacyGlow.color, favorite.heritage.color);
  const restored = resume(w);
  const plain = structuredClone(w);
  delete tileAt(plain, parent.x, parent.y).legacyGlow;
  const seed = flowerOffspring(w, parent);
  assert.notEqual(seed.heritage.color, flowerOffspring(plain, parent).heritage.color);
  assert.deepEqual(seed, flowerOffspring(restored, restored.flowers[0]));
  assert.equal(w.rngState, plain.rngState);
  const p = { x: 16, y: 16 }, tile = tileAt(w, p.x, p.y);
  tile.flowerGlow = { color: '#9ddfff', strength: 1 };
  growTrail(w, p);
  assert.ok(tile.lightGrass.strength < GLOWING);
  delete tile.flowerGlow;
  growTrail(w, p);
  assert.ok(tile.lightGrass.strength >= GLOWING);
  growTrail(w, { x: 17, y: 16 });
  assert.equal(tileAt(w, 17, 16).lightGrass.color, tile.lightGrass.color);
  w.tick = 2400;
  const before = structuredClone(tile);
  growTrail(w, p);
  assert.deepEqual(tile, before);
  for (let i = 0; i < 600; i++) { w.tick += 200; fadeLivingLight(w); }
  assert.equal(tile.lightGrass, undefined);
  assert.equal(ground.legacyGlow, undefined);
});

test('計算版60〜63の任意更新は作業・乱数を保つ。破損した庭は移行せず、新規項目の欠損も拒む', () => {
  for (const version of [60, 61, 62, 63]) {
    const w = createWorld();
    w.simulationVersion = version;
    const keys = ['landscape', 'invention', 'squares', 'coevolution'];
    for (const key of keys) delete w[key];
    stepWorld(w, 100);
    const old = resume(w);
    assert.equal(old.simulationVersion, version);
    assert.ok(upgradeGarden(w));
    assert.equal(w.simulationVersion, 64);
    assert.equal(w.rngState, old.rngState);
    assert.deepEqual(w.characters, old.characters);
    assert.deepEqual(w.diary, old.diary);
    assert.equal(upgradeGarden(w), false);
    const restored = resume(w);
    assert.deepEqual(stepWorld(w, 180), stepWorld(restored, 180));
    for (const key of keys) {
      const broken = structuredClone(w);
      delete broken[key];
      assert.equal(validateWorld(broken).ok, false);
    }
    old.rngState = -1;
    assert.equal(upgradeGarden(old), false);
    assert.equal(old.simulationVersion, version);
  }
});
