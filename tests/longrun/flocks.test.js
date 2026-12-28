import test from 'node:test';
import assert from 'node:assert/strict';
import { DAYS_PER_SEASON, SEASONS, TICKS_PER_DAY, INITIAL_WIDTH, INITIAL_HEIGHT } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { distance } from '../../src/simulation/spatial.js';
import { MAX_RESIDENTS } from '../../src/simulation/population.js';
import { validateWorld } from '../../src/persistence/storage.js';

// 序盤の二年と、その後の三年を分ける。旅の仲間が定住し直した庭でも次の家系の成長を追う。
const year = DAYS_PER_SEASON * SEASONS.length;
const outside = p => p.x >= INITIAL_WIDTH || p.y >= INITIAL_HEIGHT;
const scenarios = [
  ['mild', undefined], ['mild', 'mild-sun'],
  ['dry', 'dry-2'], ['dry', 'dry-stone'],
  ['wet', 'wet-rain'], ['wet', 'wet-2'],
];

function summary() {
  return { days: 0, inRange: 0, groups: 0, familyDays: 0, familiesInRange: 0,
    residents: 0, births: 0, arrivals: 0, highestGeneration: 0, meals: 0, fruit: 0, matureTrees: 0,
    outerTrees: 0, outerHomes: 0, outerSteps: 0, steps: 0, outerHarvests: new Set() };
}

for (const [climate, seed] of scenarios) {
  test(`世代を重ねる群れの構成 ${climate} / ${seed ?? '標準'}`, context => {
    const w = createWorld({ climate, seed });
    const early = summary(), late = summary();
    const grassland = w.tiles.filter((_, i) => outside({ x: i % w.width, y: Math.floor(i / w.width) }));
    const visits = () => grassland.reduce((sum, tile) => sum + tile.visits, 0);
    const picked = new Map();
    let peak = 0, firstSplit = null, firstGap = null;
    const lineages = new Map();
    for (let day = 1; day <= 5 * year; day++) {
      const { births, arrivals } = w.population;
      const meals = w.stats.meals;
      const steps = w.stats.steps, outerSteps = visits();
      stepWorld(w, TICKS_PER_DAY);
      const p = w.population, n = w.characters.length;
      assert.equal(n, 1 + p.births + p.arrivals - p.history.length);
      assert.ok(p.births + p.arrivals - births - arrivals <= 1);
      if (day === 1) assert.equal(p.births, 0);
      if (!(day % DAYS_PER_SEASON)) assert.deepEqual(validateWorld(w), { ok: true });
      peak = Math.max(peak, n);
      if (w.groups.length > 1 && firstSplit === null) {
        firstSplit = day;
        firstGap = distance(w.nests[0], w.nests[1]);
      }
      const counts = w.groups.map(g => w.characters.filter(a => a.groupId === g.id).length);
      const sizes = counts.filter(count => count >= 3 && count <= 4).length;
      const multiple = counts.length >= 2 && counts.length <= 3;
      const result = day <= 2 * year ? early : late;
      result.days++;
      result.groups += Number(multiple);
      result.familyDays += counts.length;
      result.familiesInRange += sizes;
      result.inRange += Number(multiple && sizes === counts.length);
      result.residents += n;
      result.births += p.births - births;
      result.arrivals += p.arrivals - arrivals;
      result.meals += w.stats.meals - meals;
      result.fruit += p.samples.at(-1).stock;
      const mature = w.trees.filter(t => t.growth >= 0.8);
      result.matureTrees += mature.length;
      result.outerTrees += mature.filter(outside).length;
      result.outerHomes += w.nests.filter(outside).length;
      result.steps += w.stats.steps - steps;
      result.outerSteps += visits() - outerSteps;
      for (const a of w.characters) {
        // 朝に残る採取成功の記録から、新たに採った木だけを数える。
        for (const choice of a.social.choices) {
          if (choice.kind !== 'tree' || !outside(choice)) continue;
          const key = a.id + '/' + choice.id;
          if (choice.count > (picked.get(key) ?? 0)) result.outerHarvests.add(choice.id);
          picked.set(key, choice.count);
        }
        result.highestGeneration = Math.max(result.highestGeneration, a.generation);
        if (result === late && a.bornTick > w.tick - TICKS_PER_DAY && a.origin === 'birth') {
          if (!lineages.has(a.groupId)) lineages.set(a.groupId, new Set());
          lineages.get(a.groupId).add(a.generation);
        }
      }
    }
    const generations = [...lineages.values()].map(s => s.size);
    const report = period => ({ ...period, outerHarvests: period.outerHarvests.size });
    context.diagnostic(JSON.stringify({ climate, seed: w.config.seed, early: report(early), late: report(late),
      firstSplit, firstGap, peak, generations }));
    for (const period of [early, late]) {
      assert.ok(period.outerTrees && period.outerSteps && period.outerHarvests.size,
        '初期領域の外でも果樹が育ち、歩いて実を採っている');
    }
    assert.ok(peak < MAX_RESIDENTS);
    assert.ok(late.meals && late.matureTrees && late.fruit);
    assert.ok(late.births > late.arrivals && late.highestGeneration > early.highestGeneration);
    assert.ok(generations.filter(n => n > 1).length >= 2, '複数の群れで世代の異なる子が生まれる');
    assert.ok(late.groups > late.days / 2, '定着後は複数の群れで過ごす朝の方が多い');
    assert.ok(late.familiesInRange > late.familyDays / 2, '各群れの匹数は3〜4匹が中心');
    assert.ok(late.inRange > late.days / 2, '後半の過半の朝に、2〜3群のすべてが3〜4匹で暮らす');
  });
}
