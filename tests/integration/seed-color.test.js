import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOWER_COLORS, flowerColorName, seedColor } from '../../src/core/color.js';
import { flowerOffspring } from '../../src/progression/lineage.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { neighbors, tileAt } from '../../src/simulation/spatial.js';
import { releaseFlowerSeeds } from '../../src/simulation/dispersal.js';
import { loadWorld, saveWorld, validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  return loadWorld(storage).world;
}

function garden() {
  const world = createWorld();
  const [plant, other] = world.flowers;
  plant.phase = 'seed';
  plant.pollen = { id: other.id, heritage: { ...other.heritage, color: '#ff8080' } };
  plant.heritage.color = '#ff80ff';
  return world;
}

test('色相環は赤をまたいで短い側で混ざり、適湿からのずれと足あとの強さを反映する', () => {
  for (const [color, name] of Object.entries(FLOWER_COLORS)) {
    assert.equal(flowerColorName(color.toUpperCase()), name);
    assert.equal(seedColor(color, color, 0.6, 0, []), color);
  }
  assert.equal(seedColor('#ff00ff', '#ffff00', 0.5, 0, []), '#ff0000');
  const red = gap => seedColor('#ff0000', null, 0, gap, []);
  assert.equal(red(0.5), '#ff8000');
  assert.equal(red(-0.5), '#ff0080');
  const glow = { color: '#ff0000', strength: 1 };
  const yellow = (...lights) => seedColor('#ffff00', null, 0, 0, lights);
  assert.equal(yellow(glow), '#ff8000');
  assert.equal(yellow({ ...glow, strength: 0.5 }), '#ffaa00');
  assert.equal(yellow({ color: '#aaaaaa', strength: 1 }), '#ffff00');
  assert.equal(yellow({ ...glow, strength: 0.5 }, { ...glow, strength: 0.5 }), yellow(glow));
});

test('計算版51・52は元の親色を選び、53では種ごとに混ぜる。形質・資源・乱数は同じ', () => {
  const world = garden();
  const old = [51, 52].map(simulationVersion => resume({ ...world, simulationVersion }));
  const current = resume(world);
  for (const w of [world, ...old, current]) {
    assert.equal(releaseFlowerSeeds(w, w.flowers[0]), 2);
    assert.equal(w.flowers[0].pollen, undefined);
    assert.deepEqual(resume(w), w);
  }
  assert.deepEqual(world, current);
  const exceptColor = ({ heritage: { color, ...traits }, ...seed }) => ({ ...seed, ...traits });
  for (const w of old) {
    assert.ok(w.flowerSeeds.every(seed => ['#ff8080', '#ff80ff'].includes(seed.heritage.color)));
    assert.deepEqual(w.flowerSeeds.map(exceptColor), current.flowerSeeds.map(exceptColor));
    assert.equal(w.rngState, current.rngState);
    assert.equal(w.flowers[0].reserve, current.flowers[0].reserve);
  }
  assert.deepEqual(old[0].flowerSeeds, old[1].flowerSeeds);
  assert.equal(new Set(current.flowerSeeds.map(seed => seed.heritage.color)).size, 2);
  assert.deepEqual(stepWorld(resume(current), 480), stepWorld(current, 480));
});

test('花粉がなくても根元の水分・隣の花あかりが伝わる。色固定と種房の残量が優先', () => {
  const w = garden(), plant = w.flowers[0];
  delete plant.pollen;
  const spot = tileAt(w, plant.x, plant.y);
  const near = neighbors(w, plant.x, plant.y)[0];
  const foot = tileAt(w, near.x, near.y);
  const child = () => {
    const copy = structuredClone(w);
    return flowerOffspring(copy, copy.flowers[0]);
  };
  spot.moisture = 0.2;
  const dry = child();
  spot.moisture = 0.8;
  const wet = child();
  assert.notEqual(dry.heritage.color, wet.heritage.color);
  foot.flowerGlow = { color: '#80ff80', strength: 1 };
  const lit = child();
  assert.notEqual(lit.heritage.color, wet.heritage.color);
  assert.deepEqual(lit.parents, [plant.id]);
  Object.assign(w.progress.families[plant.heritage.family], { trait: 'color', fixed: '#abcdef' });
  assert.equal(child().heritage.color, '#abcdef');
  const before = w.rngState;
  plant.reserve = 0;
  assert.equal(releaseFlowerSeeds(w, plant), 0);
  assert.equal(w.rngState, before);
  assert.equal(foot.flowerGlow.strength, 1);
});

test('花粉親に色がない保存は再開でき、壊れた花色や開花時間を使って種を作らない', () => {
  const w = garden(), pollen = w.flowers[0].pollen.heritage;
  delete pollen.color;
  const copy = resume(w);
  releaseFlowerSeeds(copy, copy.flowers[0]);
  assert.deepEqual(validateWorld(copy), { ok: true });
  for (const invalid of [{ color: 1 }, { color: '#03f' }, { bloomTime: 'evening' }, { retention: -0.5 }]) {
    const bad = structuredClone(w);
    Object.assign(bad.flowers[0].pollen.heritage, invalid);
    assert.equal(validateWorld(bad).ok, false);
  }
});
