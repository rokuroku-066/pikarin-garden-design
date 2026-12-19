import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, summarizeWorld } from '../../src/simulation/world.js';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { MAX_RESIDENTS } from '../../src/simulation/population.js';

// 10年の目標確認とは区別し、初回は20シード×3気候を各30日観察する。
const DAYS = 30;
const SEEDS = 20;

for (const climate of ['mild', 'dry', 'wet']) {
  test(`30日×20シードの範囲・上限・生活継続: ${climate}（CHECK-09の初期確認）`, context => {
    const summary = { worlds: 0, meals: 0, sprouts: 0, minVisited: Infinity, maxTrees: 0, maxSeeds: 0,
      blooms: 0, flowerSeeds: 0, builds: 0, inspections: 0, shakes: 0, leafHeaps: 0, maxFlowers: 0,
      nestMoves: 0, maxAbandonedNests: 0, births: 0, arrivals: 0, extinctDays: 0,
      deaths: { age: 0, hunger: 0, crowding: 0 }, peak: 0, groups: 0, generation: 0,
      residentDays: 0, stress: 0, food: 0, daysWithNewcomers: 0 };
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
      let previousId = world.population.nextId;
      let occupied = true;
      for (let day = 1; day <= DAYS; day++) {
        stepWorld(world, TICKS_PER_DAY);
        const validation = validateWorld(world);
        assert.equal(validation.ok, true, `${climate} / seed ${seed} / day ${day}: ${validation.error}`);
        const population = world.characters.length;
        const p = world.population;
        assert.ok(p.nextId - previousId <= 1, '出生と定住は合わせて1日1匹まで');
        assert.ok(population <= MAX_RESIDENTS);
        if (p.nextId !== previousId) summary.daysWithNewcomers++;
        previousId = p.nextId;
        if (!population) {
          summary.extinctDays++;
          occupied = false;
        }
        summary.peak = Math.max(summary.peak, population);
        summary.groups = Math.max(summary.groups, world.groups.length);
        summary.residentDays += population;
        summary.food += p.foodPerHead;
        for (const actor of world.characters) {
          summary.stress += actor.stress;
          summary.generation = Math.max(summary.generation, actor.generation);
        }
        summary.maxTrees = Math.max(summary.maxTrees, world.trees.length);
        summary.maxSeeds = Math.max(summary.maxSeeds, world.seeds.length);
        summary.maxFlowers = Math.max(summary.maxFlowers, world.flowers.length);
        summary.maxAbandonedNests = Math.max(summary.maxAbandonedNests, world.abandonedNests.length);
        if (day % 5 === 0) {
          if (occupied) {
            assert.ok(world.stats.steps > previousSteps, `${climate} / seed ${seed}: 5日間移動がない`);
            assert.ok(world.stats.meals > previousMeals, `${climate} / seed ${seed}: 5日間食事がない`);
          }
          occupied = true;
          previousSteps = world.stats.steps;
          previousMeals = world.stats.meals;
        }
      }
      summary.worlds++;
      summary.births += world.population.births;
      summary.arrivals += world.population.arrivals;
      for (const actor of world.population.history) summary.deaths[actor.cause]++;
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
    assert.ok(summary.peak < MAX_RESIDENTS && summary.births > 0 && summary.deaths.age > 0);
    assert.ok(summary.generation >= 2 && summary.groups > 1);
    context.diagnostic(JSON.stringify({ climate, daysPerWorld: DAYS, ...summary,
      meanPopulation: summary.residentDays / (DAYS * SEEDS),
      meanFood: summary.food / (DAYS * SEEDS), meanStress: summary.stress / summary.residentDays }));
    assert.ok(summary.extinctDays < DAYS * SEEDS * 0.1, '無人期間が長すぎる ' + summary.extinctDays + '日');
  });
}
