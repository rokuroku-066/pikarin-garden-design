import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, TICK_MS, TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld } from '../../src/persistence/storage.js';

const DURATION = 6 * TICKS_PER_DAY;
const RESTS = ['sleep', 'shelter', 'sunbathe'];
const seconds = ticks => ticks * TICK_MS / 1000;

function observe(world) {
  const founder = world.characters[0], c = founder.character;
  const runs = [];
  let rest = null, stay = 0, longestStay = 0, longStay = 0, steps = 0, meals = 0;
  let minHealth = founder.health, maxHunger = c.hunger;
  for (let i = 0; i < DURATION; i++) {
    const { x, y, hunger } = c;
    stepWorld(world);
    const moved = x !== c.x || y !== c.y;
    if (moved) steps++;
    if (c.hunger < hunger) meals++;
    minHealth = Math.min(minHealth, founder.health);
    maxHunger = Math.max(maxHunger, c.hunger);
    // 同じ場所で行動だけが切り替わっていないかも測る。
    stay = moved ? 1 : stay + 1;
    if (seconds(stay) > 30) longStay++;
    longestStay = Math.max(longestStay, stay);
    // 同じ木で雨宿りを選び直しても1回。歩き始めた場合は行き先の目的を記録する。
    if (rest && (moved || rest.action !== c.action)) {
      rest.next = c.intent === 'inspect' ? c.inspectKind
        : c.intent === 'social' ? founder.social.task?.kind : c.intent;
      rest = null;
    }
    if (RESTS.includes(c.action)) {
      if (!rest) {
        rest = { action: c.action, ticks: 0 };
        runs.push(rest);
      }
      rest.ticks++;
    }
    if (world.tick % TICKS_PER_DAY === 0) {
      assert.ok(world.characters.includes(founder), '観測中に初代がいなくなった');
      assert.deepEqual(validateWorld(world), { ok: true });
    }
  }
  return { runs, steps, meals, longestStay, longStay, minHealth, maxHunger };
}

// 1倍速の秒数で比較。観測終了時に続く休息は見届けた分だけ数え、次の行動は補わない。
function durations(runs) {
  let total = 0, max = 0, over30 = 0;
  for (const { ticks } of runs) {
    const time = seconds(ticks);
    total += time;
    max = Math.max(max, time);
    over30 += Math.max(0, time - 30);
  }
  return { count: runs.length, total, mean: runs.length ? Number((total / runs.length).toFixed(2)) : 0, max, over30 };
}

function summarize(samples) {
  const runs = samples.flatMap(sample => sample.runs);
  const sum = key => samples.reduce((total, sample) => total + sample[key], 0);
  const result = {
    restSeconds: durations(runs), steps: sum('steps'), meals: sum('meals'),
    stayOver30Seconds: seconds(sum('longStay')), maxStaySeconds: seconds(Math.max(...samples.map(s => s.longestStay))),
    minHealth: Math.floor(Math.min(...samples.map(s => s.minHealth))),
    maxHunger: Math.ceil(Math.max(...samples.map(s => s.maxHunger))),
  };
  for (const action of RESTS) {
    const group = runs.filter(run => run.action === action), next = {};
    for (const run of group) if (run.next) next[run.next] = (next[run.next] ?? 0) + 1;
    result[action] = { ...durations(group), next };
  }
  return result;
}

test('3気候・2たねで初代の6日間の休息と次の行き先を計算版59・60で比べる', context => {
  const before = [], after = [];
  for (const climate of ['mild', 'dry', 'wet']) {
    for (const seed of [DEFAULT_CONFIG.seed, 'wet-rain']) {
      const world = createWorld({ climate, seed });
      const previous = structuredClone(world);
      previous.simulationVersion = 59;
      world.simulationVersion = 60;
      const old = observe(previous), current = observe(world);
      context.diagnostic(JSON.stringify({ climate, seed, v59: summarize([old]), v60: summarize([current]) }));
      for (const sample of [old, current]) {
        assert.ok(sample.meals && sample.steps && sample.runs.some(run => run.action === 'sleep'));
        assert.ok(sample.longestStay < TICKS_PER_DAY, '丸一日同じ場所に留まった');
      }
      before.push(old);
      after.push(current);
    }
  }
  // 天候や仲間の増え方が途中から異なるので、庭ごとの短縮は求めない。
  const v59 = summarize(before), v60 = summarize(after);
  context.diagnostic(JSON.stringify({ gardens: before.length, v59, v60 }));
  assert.ok(v60.restSeconds.over30 < v59.restSeconds.over30, '6庭で同じ休息が30秒を超えて続く時間が減る');
  assert.ok(v60.restSeconds.total < v59.restSeconds.total, '6庭の休息総時間が減る');
});
