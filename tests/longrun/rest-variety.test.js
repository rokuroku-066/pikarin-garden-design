import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, TICK_MS, TICKS_PER_DAY } from '../../src/core/config.js';
import { dayInfo } from '../../src/simulation/time.js';
import { birthAction } from '../../src/character/birth.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld } from '../../src/persistence/storage.js';

const DURATION = 6 * TICKS_PER_DAY;
const RESTS = ['sleep', 'shelter', 'sunbathe'];
const seconds = ticks => ticks * TICK_MS / 1000;

// 寝床へ向かう時間を除き、実際に眠った時刻と起きた時刻を全員分追う。
function observeSleep(world, sleeping, nights) {
  const now = dayInfo(world);
  for (const { id, character } of world.characters) {
    const start = sleeping.get(id);
    // 夜明けの出産と見守りでは、起床時刻までの休息が続く。
    if (start && birthAction(character.action)) {
      assert.ok(world.population.birth.parents.includes(id));
      continue;
    }
    if (!start && character.intent === 'sleep') {
      assert.ok(character.hunger < 88,
        `${world.config.climate}・${world.config.seed}の${id}号が${world.tick} tickに強い空腹のまま就寝を優先`);
    }
    if (character.action === 'sleep') {
      if (!start) sleeping.set(id, now);
      else assert.ok(character.actionTicks > 0, '眠ったまま入眠をやり直した');
      continue;
    }
    if (!start) continue;
    sleeping.delete(id);
    assert.notEqual(now.phase, '夜',
      `${world.config.climate}・${world.config.seed}の${id}号が夜中に起床（${world.tick} tick、空腹度${character.hunger}）`);
    // 日付をまたぐので、朝まで眠った子を起きた日ごとにまとめて時計の分単位で比べる。
    if (start.phase !== '夜' || now.phase !== '朝') continue;
    const night = nights.get(now.day) ?? { bed: new Set(), wake: new Set() };
    night.bed.add(start.hour * 60 + start.minute);
    night.wake.add(now.hour * 60 + now.minute);
    nights.set(now.day, night);
  }
}

function observe(world) {
  const founder = world.characters[0], c = founder.character;
  const sleeping = new Map(), nights = new Map();
  const runs = [];
  let rest = null, stay = 0, longestStay = 0, longStay = 0, steps = 0, meals = 0;
  let minHealth = founder.health, maxHunger = c.hunger;
  for (let i = 0; i < DURATION; i++) {
    const { x, y, hunger } = c;
    stepWorld(world);
    observeSleep(world, sleeping, nights);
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
  const staggeredNights = [...nights.values()].filter(n => n.bed.size > 1 && n.wake.size > 1).length;
  return { runs, steps, meals, longestStay, longStay, minHealth, maxHunger, staggeredNights };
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
    staggeredNights: sum('staggeredNights'),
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

test('3気候・2たねで6日間の全員の眠りと初代の休息後の行き先を調べる', context => {
  const samples = [];
  for (const climate of ['mild', 'dry', 'wet']) {
    for (const seed of [DEFAULT_CONFIG.seed, 'wet-rain']) {
      const sample = observe(createWorld({ climate, seed }));
      context.diagnostic(JSON.stringify({ climate, seed, ...summarize([sample]) }));
      assert.ok(sample.meals && sample.steps && sample.runs.some(run => run.action === 'sleep'));
      assert.ok(sample.staggeredNights > 0, '同じ庭で就寝と起床の両方に個体差が出る晩がある');
      assert.ok(sample.longestStay < TICKS_PER_DAY, '丸一日同じ場所に留まった');
      samples.push(sample);
    }
  }
  const summary = summarize(samples);
  context.diagnostic(JSON.stringify({ gardens: samples.length, ...summary }));
  for (const action of RESTS) {
    assert.ok(Object.keys(summary[action].next).length > 1, action + 'を終えて複数の行動に移る');
  }
});
