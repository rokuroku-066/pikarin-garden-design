import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, summarizeWorld } from '../../src/simulation/world.js';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';

// 10年の目標確認とは区別し、初回は20シード×3気候を各30日観察する。
const DAYS = 30;
const SEEDS = 20;

for (const climate of ['mild', 'dry', 'wet']) {
  test(`30日×20シードの範囲・上限・生活継続: ${climate}（CHECK-09の初期確認）`, context => {
    const summary = { worlds: 0, meals: 0, sprouts: 0, minVisited: Infinity, maxTrees: 0, maxSeeds: 0,
      blooms: 0, flowerSeeds: 0, builds: 0, inspections: 0, shakes: 0, leafHeaps: 0, maxFlowers: 0,
      nestMoves: 0, maxAbandonedNests: 0 };
    for (let seed = 0; seed < SEEDS; seed++) {
      const world = createWorld({
        seed: `長期確認-${seed}`, climate,
        terrain: ['meadow', 'grove', 'waterside'][seed % 3],
        richness: ['sparse', 'balanced', 'lush'][Math.floor(seed / 3) % 3],
        personality: ['curious', 'balanced', 'cautious'][Math.floor(seed / 9) % 3],
        season: ['spring', 'summer', 'autumn', 'winter'][seed % 4],
      });
      let previousSteps = 0;
      let previousMeals = 0;
      for (let day = 1; day <= DAYS; day++) {
        stepWorld(world, TICKS_PER_DAY);
        const validation = validateWorld(world);
        assert.equal(validation.ok, true, `${climate} / seed ${seed} / day ${day}: ${validation.error}`);
        summary.maxTrees = Math.max(summary.maxTrees, world.trees.length);
        summary.maxSeeds = Math.max(summary.maxSeeds, world.seeds.length);
        summary.maxFlowers = Math.max(summary.maxFlowers, world.flowers.length);
        summary.maxAbandonedNests = Math.max(summary.maxAbandonedNests, world.abandonedNests.length);
        if (day % 5 === 0) {
          assert.ok(world.stats.steps > previousSteps, `${climate} / seed ${seed}: 5日間移動がない`);
          assert.ok(world.stats.meals > previousMeals, `${climate} / seed ${seed}: 5日間食事がない`);
          previousSteps = world.stats.steps;
          previousMeals = world.stats.meals;
        }
      }
      summary.worlds++;
      summary.meals += world.stats.meals;
      summary.sprouts += world.stats.germinations;
      summary.blooms += world.stats.flowersBloomed;
      summary.flowerSeeds += world.stats.flowersSeeded;
      summary.builds += world.stats.nestBuilds;
      summary.nestMoves += world.stats.nestMoves;
      summary.inspections += world.stats.inspections;
      summary.shakes += world.stats.shakes;
      summary.leafHeaps += world.stats.leafHeaps;
      summary.minVisited = Math.min(summary.minVisited, summarizeWorld(world).visitedTiles);
    }
    assert.ok(summary.blooms > 0 && summary.flowerSeeds > 0, '花の開花と種の循環がある');
    assert.ok(summary.builds > 0 && summary.inspections > 0 && summary.shakes > 0, '材料作業と寄り道、雨後の仕草が起きる');
    context.diagnostic(JSON.stringify({ climate, daysPerWorld: DAYS, ...summary }));
  });
}
