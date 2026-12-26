import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOWER_COLORS, flowerColorName, seedColor } from '../../src/core/color.js';
import { flowerOffspring } from '../../src/progression/lineage.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { neighbors, tileAt } from '../../src/simulation/spatial.js';
import { releaseFlowerSeeds } from '../../src/simulation/dispersal.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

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

test('親の花色を種ごとに混ぜ、再開後も形質・資源・乱数が一致する', () => {
  const world = garden();
  const current = resume(world);
  for (const w of [world, current]) {
    assert.equal(releaseFlowerSeeds(w, w.flowers[0]), 2);
    assert.equal(w.flowers[0].pollen, undefined);
    assert.deepEqual(resume(w), w);
  }
  assert.deepEqual(world, current);
  assert.ok(current.flowerSeeds.every(seed => !['#ff8080', '#ff80ff'].includes(seed.heritage.color)));
  assert.equal(new Set(current.flowerSeeds.map(seed => seed.heritage.color)).size, 2);
  assert.deepEqual(stepWorld(resume(current), 480), stepWorld(current, 480));
});

test('花粉がなくても根元の水分・隣の花あかりが伝わる。種房が空なら放たない', () => {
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
  const before = w.rngState;
  plant.reserve = 0;
  assert.equal(releaseFlowerSeeds(w, plant), 0);
  assert.equal(w.rngState, before);
  assert.equal(foot.flowerGlow.strength, 1);
});

test('受粉した花の形質を保って再開し、花粉の色・開花時間帯・光の保持力が欠けた保存を拒む', () => {
  const w = garden();
  const copy = resume(w);
  releaseFlowerSeeds(copy, copy.flowers[0]);
  assert.deepEqual(validateWorld(copy), { ok: true });
  for (const key of ['color', 'bloomTime', 'retention']) {
    const bad = structuredClone(w);
    delete bad.flowers[0].pollen.heritage[key];
    const store = memoryStorage({ primary: JSON.stringify(bad), backup: JSON.stringify(w) });
    assert.equal(saveWorld(bad, store).ok, false);
    const restored = loadWorld(store);
    assert.equal(restored.source, 'backup');
    assert.deepEqual(restored.world, w);
  }
  for (const invalid of [{ color: 1 }, { color: '#03f' }, { bloomTime: 'evening' }, { retention: -0.5 }]) {
    const bad = structuredClone(w);
    Object.assign(bad.flowers[0].pollen.heritage, invalid);
    assert.equal(validateWorld(bad).ok, false);
  }
});
