import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FLOWERS, MAX_TREES, MAX_SEEDS, TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld, restoreWorld } from '../../src/persistence/storage.js';
import { GLOWING } from '../../src/simulation/living-light.js';
import { ripePlume } from '../../src/simulation/plumes.js';

// 雨の多い気候では、起きている仲間が全工程を見届けられない季節もある。
// 各庭で通年の伝達を確かめ、気候ごとに前半と後半の両方で伝達を観測する。
for (const [climate, seeds] of [['mild', [undefined]], ['dry', ['dry-stone']], ['wet', [undefined, 'wet-rain']]]) {
  test('暮らしの発明と生態の一年 ' + climate, t => {
    const learned = seeds.map(seed => observeYear(t, climate, seed));
    for (const half of [0, 1]) assert.ok(learned.some(counts => counts[half] > 0),
      '季節が進んでも手順の模倣が続く');
  });
}

function observeYear(t, climate, seed) {
  const learned = [];
  const w = createWorld({ climate, seed });
  const kinds = ['invention', 'investigate', 'learn-method', 'twig-mark', 'rendezvous', 'square', 'building-use',
    'creek', 'mushroom', 'squirrel-hide', 'squirrel-seed', 'heron', 'legacy-glow', 'light-grass',
    'campfire', 'campfire-join'];
  for (const half of [1, 2]) {
    const events = Object.fromEntries(kinds.map(name => [name, 0]));
    const meals = w.stats.meals, births = w.population.births, steps = w.stats.steps;
    let peak = 0, glowing = 0, trees = 0;
    let plumes = 0, newRipe = 0, gone = 0;
    const colors = new Set(), ripe = new Set();
    for (let day = 1; day <= 12; day++) {
      for (let interval = 0; interval < TICKS_PER_DAY; interval += 100) {
        const start = w.tick;
        stepWorld(w, 100);
        let stems = 0;
        for (const [i, { plume }] of w.tiles.entries()) {
          if (plume) stems++;
          if (plume && ripePlume(plume)) {
            colors.add(plume.kind);
            if (!ripe.has(i)) newRipe++;
            ripe.add(i);
          } else if (ripe.delete(i)) gone++;
        }
        plumes = Math.max(plumes, stems);
        for (const e of w.diary) if (e.tick > start && Object.hasOwn(events, e.type)) events[e.type]++;
      }
      assert.deepEqual(validateWorld(w), { ok: true });
      assert.ok(w.trees.length <= MAX_TREES && w.flowers.length <= MAX_FLOWERS && w.seeds.length <= MAX_SEEDS);
      assert.ok(w.invention.learners.length <= w.characters.length && w.squares.length <= 8);
      peak = Math.max(peak, w.characters.length);
      trees = Math.max(trees, w.trees.length);
      glowing = Math.max(glowing, w.tiles.filter(p => p.lightGrass?.strength >= GLOWING).length);
    }
    const resumed = restoreWorld(JSON.parse(JSON.stringify(w)));
    assert.equal(resumed.error, null);
    const copy = structuredClone(w);
    assert.deepEqual(stepWorld(resumed.world, 120), stepWorld(copy, 120));
    t.diagnostic(JSON.stringify({ seed: w.config.seed, half, events, peak, trees, glowing, plumes, newRipe, gone, births: w.population.births - births,
      meals: w.stats.meals - meals, residents: w.characters.length, groups: w.groups.length }));
    assert.ok(w.stats.meals > meals && w.stats.steps > steps);
    assert.ok(w.flowers.length && w.trees.length);
    assert.equal(colors.size, 2, '金と銀の穂がどちらも熟す');
    assert.ok(newRipe > 0 && gone > 0 && plumes < w.tiles.length / 2, '穂が交代し、草地に空きが残る');
    assert.ok(events.invention > 0, '季節が進んでも手順の試行が続く');
    learned.push(events['learn-method']);
  }
  assert.ok(w.population.births > 0, '一年のうちに次の世代が生まれる');
  assert.ok(learned.some(n => n > 0), '各庭で仲間から手順を覚える');
  return learned;
}
