import test from 'node:test';
import assert from 'node:assert/strict';
import { DAYS_PER_SEASON, DEFAULT_CONFIG, SEASONS, TICKS_PER_DAY } from '../../src/core/config.js';
import { baseHabitStyle, familyHabitsOf, HABIT_KINDS, habitStyleFor } from '../../src/character/family-habits.js';
import { habitMomentsOf } from '../../src/character/habit-moments.js';
import { habitStyle } from '../../src/character/personality.js';
import { actorView, NEARBY_RADIUS } from '../../src/simulation/actors.js';
import { distance } from '../../src/simulation/spatial.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { restoreWorld } from '../../src/persistence/storage.js';

const totals = () => Object.fromEntries(HABIT_KINDS.map(kind => [kind, 0]));
const year = SEASONS.length * DAYS_PER_SEASON * TICKS_PER_DAY;

// 出産で親の光が変わる前に、癖の経験が増えた瞬間の値を控える。
function watchPractice(world, actor) {
  const moments = {};
  for (const kind of HABIT_KINDS) {
    const { threshold } = baseHabitStyle(world, actor, kind);
    let count = actor.personality.practice[kind];
    Object.defineProperty(actor.personality.practice, kind, {
      get() { return count; },
      set(value) {
        assert.equal(value, count + 1);
        count = value;
        const moment = moments[kind] ??= { lights: [] };
        const { x, y, light, inspectFlowerId } = actor.character;
        moment.lights.push(Math.round(light));
        if (count !== threshold) return;
        Object.assign(moment, { learnedTick: world.tick, x, y, weather: world.weather });
        if (kind === 'bow') moment.color = world.flowers.find(f => f.id === inspectFlowerId).heritage.color;
      },
    });
  }
  return { moments, family: {}, learned: new Set() };
}

function ownDouble(lights, fallback) {
  const earlier = lights.slice(0, -1);
  const mean = earlier.reduce((sum, light) => sum + light, 0) / earlier.length;
  return lights.at(-1) === mean ? fallback : lights.at(-1) > mean;
}

function retained(actor, entries) {
  return actor.cause ? Object.fromEntries(Object.entries(entries).filter(([, item]) => item.learnedTick)) : entries;
}

test('2つのたねと3気候で1年間、光から覚えた癖と親から伝わったしぐさを照合する', context => {
  const summary = { groups: 0, mixedBefore: 0, mixedNow: 0, self: 0, changedSelf: 0,
    witnessed: 0, inherited: 0, continued: 0, overrides: 0 };
  for (const seed of [DEFAULT_CONFIG.seed, 'ふと似てきたところ']) for (const climate of ['mild', 'dry', 'wet']) {
    const world = createWorld({ seed, climate });
    const seen = totals(), learned = totals();
    const self = totals(), before = totals(), now = totals();
    const records = new Map();
    let continued = 0, archived = 0;
    for (let tick = 1; tick <= year; tick++) {
      // 行動したあとに光に還る子もいる。誕生したばかりの子は次のtickから観測する。
      const actors = world.characters;
      for (const actor of actors) {
        if (!records.has(actor.id)) records.set(actor.id, watchPractice(world, actor));
      }
      stepWorld(world);
      for (const actor of actors) {
        if (actor.bornTick === tick) continue;
        const habits = familyHabitsOf(actor);
        const { family: past, moments, learned: started } = records.get(actor.id);
        for (const kind in habits) {
          const entry = habits[kind];
          if (entry.seenTick !== tick) continue;
          const parent = actors.find(a => a.id === entry.parentId);
          assert.ok(parent && actor.parents.includes(parent.id) && actor.character.action !== 'sleep');
          assert.ok(distance(parent.character, actor.character) <= NEARBY_RADIUS);
          const gesture = parent.personality.gesture;
          assert.equal(gesture?.kind, kind);
          assert.equal(gesture.tick, tick);
          assert.ok(actor.personality.practice[kind] < baseHabitStyle(world, actor, kind).threshold);
          assert.equal(past[kind], undefined, '初めて見た親を上書きしない');
          past[kind] = { parentId: parent.id, x: parent.character.x, y: parent.character.y,
            double: gesture.double, seenTick: tick };
          assert.deepEqual(entry, past[kind]);
          seen[kind]++;
          summary.witnessed++;
        }

        const gesture = actor.personality.gesture;
        if (gesture?.tick !== tick) continue;
        const { kind, double } = gesture, first = past[kind];
        const base = baseHabitStyle(world, actor, kind);
        const moment = moments[kind];
        assert.deepEqual(habitMomentsOf(actor)[kind], moment);
        assert.equal(moment.lights.length, base.threshold);
        assert.equal(actor.personality.practice[kind], base.threshold);
        const own = ownDouble(moment.lights, base.double);
        assert.equal(double, first?.double ?? own);
        assert.equal(habitStyle(actorView(world, actor), kind).double, double);
        for (const child of actors) {
          if (child.bornTick === tick || !child.parents.includes(actor.id) || child.character.action === 'sleep'
            || distance(child.character, actor.character) > NEARBY_RADIUS) continue;
          if (child.personality.practice[kind] < baseHabitStyle(world, child, kind).threshold) {
            assert.ok(familyHabitsOf(child)[kind], '近くで目撃した未習得のしぐさが残る');
          }
        }
        if (moment.learnedTick !== tick) continue;
        started.add(kind);
        if (!first) {
          self[kind]++;
          before[kind] += Number(base.double);
          now[kind] += Number(double);
          summary.self++;
          if (base.double !== double) summary.changedSelf++;
          continue;
        }
        first.learnedTick = tick;
        assert.deepEqual(habits[kind], first);
        learned[kind]++;
        summary.inherited++;
        if (own !== double) summary.overrides++;
        const fromGrandparent = records.get(first.parentId).family[kind];
        if (fromGrandparent?.learnedTick <= first.seenTick) {
          assert.equal(fromGrandparent.double, double);
          continued++;
        }
      }
    }
    // 日記が流れた後も、生存中の記憶と光に還った後に残す習得済みの癖を区別する。
    for (const actor of [...world.characters, ...world.population.history]) {
      const { family, moments, learned: started } = records.get(actor.id) ?? { family: {}, moments: {} };
      assert.deepEqual(familyHabitsOf(actor), retained(actor, family));
      assert.deepEqual(habitMomentsOf(actor), retained(actor, moments));
      for (const [kind, moment] of Object.entries(moments)) {
        if (!moment.learnedTick) continue;
        assert.ok(started.has(kind), '覚えた日にしぐさが始まる');
        const own = ownDouble(moment.lights, baseHabitStyle(world, actor, kind).double);
        assert.equal(habitStyleFor(world, actor, kind).double, family[kind]?.double ?? own);
      }
      if (actor.cause) archived += Object.keys(familyHabitsOf(actor)).length;
    }
    for (const kind of HABIT_KINDS) {
      if (self[kind] < 2) continue;
      summary.groups++;
      if (before[kind] && before[kind] < self[kind]) summary.mixedBefore++;
      if (now[kind] && now[kind] < self[kind]) summary.mixedNow++;
    }
    assert.equal(restoreWorld(world).error, null);
    context.diagnostic(JSON.stringify({ seed, climate, self, before, now, seen, learned, continued, archived }));
    assert.ok(Object.values(learned).some(Boolean) && archived > 0);
    summary.continued += continued;
  }
  context.diagnostic(JSON.stringify(summary));
  assert.ok(summary.continued > 0, '親子で同じしぐさが二世代以上続く');
  assert.ok(summary.overrides > 0, '親を見た時は本人の光と違う動き方も身につく');
  assert.ok(summary.mixedNow > summary.mixedBefore, '同じ庭で自力で覚えた癖の動き方が分かれる組が増える');
});
