import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FLOWERS, MAX_TREES, MAX_SEEDS, TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld, restoreWorld } from '../../src/persistence/storage.js';
import { GLOWING } from '../../src/simulation/living-light.js';

// 具体的な出会いの有無はたねに任せ、前半と後半で起きたことを分けて報告する。
for (const [climate, seed] of [['mild', undefined], ['dry', 'dry-stone'], ['wet', 'wet-rain']]) {
  test('暮らしの発明と生態の一年 ' + climate, t => {
    const w = createWorld({ climate, seed });
    const kinds = ['invention', 'investigate', 'learn-method', 'twig-mark', 'rendezvous', 'square', 'building-use',
      'creek', 'mushroom', 'squirrel-hide', 'squirrel-seed', 'heron', 'legacy-glow', 'light-grass'];
    for (const half of [1, 2]) {
      const events = Object.fromEntries(kinds.map(name => [name, 0]));
      const meals = w.stats.meals, births = w.population.births, steps = w.stats.steps;
      let peak = 0, glowing = 0, trees = 0;
      for (let day = 1; day <= 12; day++) {
        for (let interval = 0; interval < TICKS_PER_DAY; interval += 100) {
          const start = w.tick;
          stepWorld(w, 100);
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
      t.diagnostic(JSON.stringify({ half, events, peak, trees, glowing, births: w.population.births - births,
        meals: w.stats.meals - meals, residents: w.characters.length, groups: w.groups.length }));
      assert.ok(w.stats.meals > meals && w.stats.steps > steps);
      assert.ok(w.flowers.length && w.trees.length);
      assert.ok(events.invention > 0 && events['learn-method'] > 0, '季節が進んでも手順の試行と模倣が続く');
    }
    assert.ok(w.population.births > 0, '一年のうちに次の世代が生まれる');
  });
}
