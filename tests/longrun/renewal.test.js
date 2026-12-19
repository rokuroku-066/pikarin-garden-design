import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { ENVIRONMENT_INTERVAL, MAX_FLOWERS, TICKS_PER_DAY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { MAX_RESIDENTS } from '../../src/simulation/population.js';

const DAYS = Number(process.env.PIKARIN_LONG_DAYS ?? 240);
assert.ok(Number.isSafeInteger(DAYS) && DAYS >= 120,
  'PIKARIN_LONG_DAYSは120以上の整数を指定してください。');
assert.equal(TICKS_PER_DAY % ENVIRONMENT_INTERVAL, 0, '日境界を環境更新の境界に合わせる');

function beginFlowerObservation(world) {
  return {
    ids: new Set(world.flowers.map(flower => flower.id)), updates: 0,
    allAtCapacity: world.flowers.length === MAX_FLOWERS, sameIds: true,
    minReserve: Math.min(...world.flowers.map(flower => flower.reserve)),
    seedCompletions: 0, cappedSeedCompletions: 0,
  };
}

function beforeFlowerUpdate(world) {
  // 更新で個体自体が変わるため、参照ではなく更新前の値を残す。
  return { count: world.flowers.length, deaths: world.stats.flowersWithered,
    seedIds: new Set(world.flowers.filter(flower => flower.phase === 'seed').map(flower => flower.id)) };
}

function observeFlowerUpdate(observation, before, world) {
  observation.updates += 1;
  observation.allAtCapacity &&= world.flowers.length === MAX_FLOWERS;
  observation.sameIds &&= world.flowers.length === observation.ids.size
    && world.flowers.every(flower => observation.ids.has(flower.id));
  // 花は全枯死を除去してから播種し、最後に新株を追加する。
  const countAfterDeaths = before.count - (world.stats.flowersWithered - before.deaths);
  for (const flower of world.flowers) {
    observation.minReserve = Math.min(observation.minReserve, flower.reserve);
    // 衰弱での休眠は更新後のvitalityが.13未満。成熟した種の完了だけを数える。
    if (!before.seedIds.has(flower.id) || flower.phase !== 'dormant'
      || !(flower.vitality >= 0.13) || flower.progress !== 0) continue;
    observation.seedCompletions += 1;
    if (countAfterDeaths === MAX_FLOWERS) observation.cappedSeedCompletions += 1;
  }
}

function flowerRenewalMode({ births, deaths, survivingNewFlowers, recentBlooms, expectedUpdates }, observation) {
  if (recentBlooms <= 0) return null;
  if (births > 0 && survivingNewFlowers > 0) return 'renewal';
  if (births === 0 && deaths === 0 && expectedUpdates > 0 && observation.updates === expectedUpdates
    && observation.allAtCapacity && observation.sameIds
    && Number.isFinite(observation.minReserve) && observation.minReserve > 0
    && observation.seedCompletions > 0
    && observation.cappedSeedCompletions === observation.seedCompletions) return 'stable-capacity';
  return null;
}

// 判定器だけの人工的な観測。自然試走や実際の種の生成を検証した件数には含めない。
function fullFlowerSample() {
  return { flowers: Array.from({ length: MAX_FLOWERS }, (_, id) => ({
    id, phase: 'dormant', progress: 0, vitality: 0.5, reserve: 0.5,
  })), stats: { flowersWithered: 0 } };
}

test('長期花判定: 種の成熟を未完了・衰弱休眠・既存休眠から区別する', () => {
  for (const [beforePhase, afterPhase, vitality, progress, completed] of [
    ['seed', 'seed', 0.5, 0.99, 0],
    ['seed', 'dormant', 0.129, 0, 0],
    ['dormant', 'dormant', 0.5, 0, 0],
    ['seed', 'dormant', 0.13, 0, 1],
  ]) {
    const world = fullFlowerSample();
    Object.assign(world.flowers[0], { phase: beforePhase, progress: 0.99 });
    const observation = beginFlowerObservation(world);
    const before = beforeFlowerUpdate(world);
    Object.assign(world.flowers[0], { phase: afterPhase, vitality, progress });
    observeFlowerUpdate(observation, before, world);
    assert.equal(observation.seedCompletions, completed);
    assert.equal(observation.cappedSeedCompletions, completed);
  }
});

test('長期花判定: 同更新の枯死と新株で埋まる上限を播種前の満席と誤認しない', () => {
  const world = fullFlowerSample();
  world.flowers[0].phase = 'seed';
  const observation = beginFlowerObservation(world);
  const before = beforeFlowerUpdate(world);
  world.flowers[0].phase = 'dormant';
  world.flowers.pop();
  world.stats.flowersWithered += 1;
  world.flowers.push({ id: MAX_FLOWERS, phase: 'sprout', progress: 0, vitality: 0.5, reserve: 0.4 });
  observeFlowerUpdate(observation, before, world);
  assert.equal(world.flowers.length, MAX_FLOWERS);
  assert.equal(observation.seedCompletions, 1);
  assert.equal(observation.cappedSeedCompletions, 0);
  assert.equal(observation.sameIds, false);
  const totals = { births: 1, deaths: 1, survivingNewFlowers: 1, recentBlooms: 1, expectedUpdates: 1 };
  assert.equal(flowerRenewalMode(totals, observation), 'renewal');
  assert.equal(flowerRenewalMode({ ...totals, survivingNewFlowers: 0 }, observation), null);
});

test('長期花判定: 終端だけの満席や未観測・蓄え切れを安定として受け入れない', () => {
  const world = fullFlowerSample();
  world.flowers[0].phase = 'seed';
  const observation = beginFlowerObservation(world);
  const before = beforeFlowerUpdate(world);
  world.flowers[0].phase = 'dormant';
  observeFlowerUpdate(observation, before, world);
  const totals = { births: 0, deaths: 0, survivingNewFlowers: 0, recentBlooms: 1, expectedUpdates: 1 };
  assert.equal(flowerRenewalMode(totals, observation), 'stable-capacity');
  for (const missingEvidence of [
    { allAtCapacity: false }, { sameIds: false }, { minReserve: 0 },
    { updates: 0 }, { seedCompletions: 0, cappedSeedCompletions: 0 }, { cappedSeedCompletions: 0 },
  ]) assert.equal(flowerRenewalMode(totals, { ...observation, ...missingEvidence }), null);
  for (const changedTotals of [{ births: 1 }, { deaths: 1 }, { recentBlooms: 0 }, { expectedUpdates: 0 }]) {
    assert.equal(flowerRenewalMode({ ...totals, ...changedTotals }, observation), null);
  }
  const beforeDeath = beforeFlowerUpdate(world);
  world.flowers.pop();
  world.stats.flowersWithered += 1;
  observeFlowerUpdate(observation, beforeDeath, world);
  const beforeRefill = beforeFlowerUpdate(world);
  world.flowers.push({ id: MAX_FLOWERS, phase: 'sprout', progress: 0, vitality: 0.5, reserve: 0.4 });
  observeFlowerUpdate(observation, beforeRefill, world);
  assert.equal(world.flowers.length, MAX_FLOWERS);
  assert.equal(observation.allAtCapacity, false, '後から上限へ戻っても途中の空きを忘れない');
  assert.equal(observation.sameIds, false);
});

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
    let flowerObservation;
    let occupied = true, peak = 0, highestGeneration = 0, maxGroups = 0, emptyDays = 0;
    let previousId = world.population.nextId, residents = 0, stress = 0, food = 0;
    const halfDay = Math.floor(DAYS / 2);
    for (let day = 1; day <= DAYS; day += 1) {
      if (day <= halfDay) stepWorld(world, TICKS_PER_DAY);
      else for (let tick = 0; tick < TICKS_PER_DAY; tick += ENVIRONMENT_INTERVAL) {
        const before = beforeFlowerUpdate(world);
        stepWorld(world, ENVIRONMENT_INTERVAL);
        observeFlowerUpdate(flowerObservation, before, world);
      }
      const validation = validateWorld(world);
      assert.equal(validation.ok, true, `day ${day}: ${validation.error}`);
      const current = world.characters.length;
      assert.ok(world.population.nextId - previousId <= 1);
      previousId = world.population.nextId;
      peak = Math.max(peak, current);
      maxGroups = Math.max(maxGroups, world.groups.length);
      highestGeneration = Math.max(highestGeneration, ...world.characters.map(a => a.generation));
      residents += current;
      stress += world.characters.reduce((total, a) => total + a.stress, 0);
      food += world.population.foodPerHead;
      if (!current) {
        emptyDays++;
        occupied = false;
      }
      minTrees = Math.min(minTrees, world.trees.length);
      maxTrees = Math.max(maxTrees, world.trees.length);
      assert.ok(world.trees.length > 0, `day ${day}: 全木の消失`);
      assert.ok(world.flowers.length > 0, `day ${day}: 全花の消失`);
      assert.ok(world.bushes.length > 0, `day ${day}: 代表条件で全茂みの消失`);
      minBushes = Math.min(minBushes, world.bushes.length);
      maxBushes = Math.max(maxBushes, world.bushes.length);
      if (day === halfDay) {
        flowerSeedsAtHalf = world.stats.flowersSeeded;
        flowerDeathsAtHalf = world.stats.flowersWithered;
        flowersAtHalf = new Set(world.flowers.map(flower => flower.id));
        flowerObservation = beginFlowerObservation(world);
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
        if (occupied) {
          assert.ok(world.stats.meals > previousMeals, `day ${day}: 5日間食事がない`);
          assert.ok(world.stats.steps > previousSteps, `day ${day}: 5日間移動がない`);
        }
        occupied = true;
        previousMeals = world.stats.meals;
        previousSteps = world.stats.steps;
      }
    }
    const { births: offspring, arrivals, history } = world.population;
    const deaths = { age: 0, hunger: 0, crowding: 0 };
    for (const a of history) deaths[a.cause]++;
    context.diagnostic(JSON.stringify({ climate: config.climate, peak, maxGroups, highestGeneration,
      offspring, arrivals, deaths, emptyDays, meanPopulation: residents / DAYS,
      meanStress: stress / residents, meanFood: food / DAYS }));
    assert.ok(peak < MAX_RESIDENTS && emptyDays < DAYS / 5);
    assert.equal(1 + arrivals + offspring - history.length, world.characters.length);
    const flowerTotals = {
      births: world.stats.flowersSeeded - flowerSeedsAtHalf,
      deaths: world.stats.flowersWithered - flowerDeathsAtHalf,
      survivingNewFlowers: world.flowers.filter(flower => !flowersAtHalf.has(flower.id)).length,
      recentBlooms: world.stats.flowersBloomed - bloomsBeforeLastYear,
      expectedUpdates: (DAYS - halfDay) * TICKS_PER_DAY / ENVIRONMENT_INTERVAL,
    };
    const flowerMode = flowerRenewalMode(flowerTotals, flowerObservation);
    const { ids, ...flowerEvidence } = flowerObservation;
    context.diagnostic(JSON.stringify({ climate: config.climate, flowerMode, ...flowerTotals, ...flowerEvidence }));
    assert.ok(world.stats.withered > 0, '環境と代謝の蓄積による木の更新がある');
    assert.ok(world.stats.germinations > germinationsAtDaysMinus60, '最後の60日も発芽が続く');
    assert.ok(world.stats.withered > witheredAtDaysMinus60, '最後の60日も古木の更新が続く');
    assert.ok(world.flowers.length > 0 && world.stats.flowersBloomed > bloomsBeforeLastYear,
      '最後の24日にも花の開花が続く');
    assert.ok(world.stats.nestBuilds > buildsBeforeLastYear, '最後の24日にも寝床の補修が続く');
    assert.notEqual(flowerMode, null,
      '後半の新株が残るか、開花と種の成熟が続き全更新で同じ上限株と正の蓄えを維持する');
    assert.ok(world.stats.flowersWithered > 0, '不適地の株が場所を空ける');
    assert.ok(world.stats.bushesBloomed > 0 && world.stats.bushesSeeded > 0,
      '大きな茂みも実在株から開花・散種する');
    assert.ok(world.bushes.some(bush => !initialBushIds.has(bush.id)), '新しい小株が長期の庭にも残る');
    context.diagnostic(JSON.stringify({ climate: config.climate, days: DAYS, minTrees, maxTrees,
      meals: world.stats.meals, withered: world.stats.withered,
      germinations: world.stats.germinations,
      recentGerminations: world.stats.germinations - germinationsAtDaysMinus60,
      flowers: world.flowers.length, blooms: world.stats.flowersBloomed,
      builds: world.stats.nestBuilds, inspections: world.stats.inspections, leafHeaps: world.stats.leafHeaps,
      nestMoves: world.stats.nestMoves, abandonedNests: world.abandonedNests.length,
      recentBlooms: world.stats.flowersBloomed - bloomsBeforeLastYear,
      recentBuilds: world.stats.nestBuilds - buildsBeforeLastYear }));
    context.diagnostic(JSON.stringify({ climate: config.climate, minBushes, maxBushes,
      bushes: world.bushes.length, bushBlooms: world.stats.bushesBloomed,
      bushSeeds: world.stats.bushesSeeded, bushDeaths: world.stats.bushesWithered }));
  });
}
