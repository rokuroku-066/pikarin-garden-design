import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';

const DAYS = Number(process.env.PIKARIN_LONG_DAYS ?? 240);
assert.ok(Number.isSafeInteger(DAYS) && DAYS >= 120,
  'PIKARIN_LONG_DAYSは120以上の整数を指定してください。');

const scenarios = [
  { seed: 'ぴかりんの庭', climate: 'mild' },
  { seed: '観察評価-0', climate: 'dry', terrain: 'meadow', richness: 'sparse', personality: 'balanced' },
  { seed: '観察評価-0', climate: 'wet', terrain: 'meadow', richness: 'sparse', personality: 'cautious' },
];

for (const config of scenarios) {
  test(`${DAYS}日の代表条件で植物更新と食事継続: ${config.climate}`, context => {
    const world = createWorld(config);
    const initialBushIds = new Set(world.bushes.map(bush => bush.id));
    let minBushes = world.bushes.length, maxBushes = world.bushes.length;
    let previousMeals = 0;
    let previousSteps = 0;
    let germinationsAtDaysMinus60 = 0;
    let witheredAtDaysMinus60 = 0;
    let minTrees = world.trees.length;
    let maxTrees = world.trees.length;
    let bloomsBeforeLastYear = 0, buildsBeforeLastYear = 0;
    let flowerSeedsAtHalf = 0, flowerDeathsAtHalf = 0;
    let flowersAtHalf = new Set();
    for (let day = 1; day <= DAYS; day += 1) {
      stepWorld(world, TICKS_PER_DAY);
      const validation = validateWorld(world);
      assert.equal(validation.ok, true, `day ${day}: ${validation.error}`);
      minTrees = Math.min(minTrees, world.trees.length);
      maxTrees = Math.max(maxTrees, world.trees.length);
      assert.ok(world.trees.length > 0, `day ${day}: 全木の消失`);
      assert.ok(world.flowers.length > 0, `day ${day}: 全花の消失`);
      assert.ok(world.bushes.length > 0, `day ${day}: 代表条件で全茂みの消失`);
      minBushes = Math.min(minBushes, world.bushes.length);
      maxBushes = Math.max(maxBushes, world.bushes.length);
      if (day === Math.floor(DAYS / 2)) {
        flowerSeedsAtHalf = world.stats.flowersSeeded;
        flowerDeathsAtHalf = world.stats.flowersWithered;
        flowersAtHalf = new Set(world.flowers.map(flower => flower.id));
      }
      if (day === DAYS - 60) {
        germinationsAtDaysMinus60 = world.stats.germinations;
        witheredAtDaysMinus60 = world.stats.withered;
      }
      if (day === DAYS - 24) {
        bloomsBeforeLastYear = world.stats.flowersBloomed;
        buildsBeforeLastYear = world.stats.nestBuilds;
      }
      if (day % 5 === 0) {
        assert.ok(world.stats.meals > previousMeals, `day ${day}: 5日間食事がない`);
        assert.ok(world.stats.steps > previousSteps, `day ${day}: 5日間移動がない`);
        previousMeals = world.stats.meals;
        previousSteps = world.stats.steps;
      }
    }
    assert.ok(world.stats.withered > 0, '環境と代謝の蓄積による木の更新がある');
    assert.ok(world.stats.germinations > germinationsAtDaysMinus60, '最後の60日も発芽が続く');
    assert.ok(world.stats.withered > witheredAtDaysMinus60, '最後の60日も古木の更新が続く');
    assert.ok(world.flowers.length > 0 && world.stats.flowersBloomed > bloomsBeforeLastYear,
      '最後の24日にも花の開花が続く');
    assert.ok(world.stats.nestBuilds > buildsBeforeLastYear, '最後の24日にも寝床の補修が続く');
    assert.ok(world.stats.flowersSeeded > flowerSeedsAtHalf, '後半にも実在株から新しい花が定着する');
    assert.ok(world.stats.flowersWithered > 0, '不適地の株が場所を空ける');
    assert.ok(world.flowers.some(flower => !flowersAtHalf.has(flower.id)), '後半に生まれた株が残る');
    assert.ok(world.stats.bushesBloomed > 0 && world.stats.bushesSeeded > 0,
      '大きな茂みも実在株から開花・散種する');
    assert.ok(world.bushes.some(bush => !initialBushIds.has(bush.id)), '新しい小株が長期の庭にも残る');
    context.diagnostic(JSON.stringify({ climate: config.climate, days: DAYS, minTrees, maxTrees,
      meals: world.stats.meals, withered: world.stats.withered,
      germinations: world.stats.germinations,
      recentGerminations: world.stats.germinations - germinationsAtDaysMinus60,
      flowers: world.flowers.length, blooms: world.stats.flowersBloomed,
      builds: world.stats.nestBuilds, inspections: world.stats.inspections,
      nestMoves: world.stats.nestMoves, abandonedNests: world.abandonedNests.length,
      recentBlooms: world.stats.flowersBloomed - bloomsBeforeLastYear,
      recentBuilds: world.stats.nestBuilds - buildsBeforeLastYear }));
    context.diagnostic(JSON.stringify({ climate: config.climate,
      recentFlowerSeeds: world.stats.flowersSeeded - flowerSeedsAtHalf,
      recentFlowerDeaths: world.stats.flowersWithered - flowerDeathsAtHalf,
      survivingNewFlowers: world.flowers.filter(flower => !flowersAtHalf.has(flower.id)).length }));
    context.diagnostic(JSON.stringify({ climate: config.climate, minBushes, maxBushes,
      bushes: world.bushes.length, bushBlooms: world.stats.bushesBloomed,
      bushSeeds: world.stats.bushesSeeded, bushDeaths: world.stats.bushesWithered }));
  });
}
