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

// 癖の日記本文としぐさの調子、親と本人の記憶だけが違ってよい。食事や道、資源を含めて比較する。
function dailyState(world) {
  const copy = structuredClone(world);
  delete copy.simulationVersion;
  for (const actor of copy.characters) {
    delete actor.personality.familyHabits;
    delete actor.personality.habitMoments;
    if (actor.personality.gesture) delete actor.personality.gesture.double;
  }
  for (const actor of copy.population.history) {
    delete actor.familyHabits;
    delete actor.habitMoments;
  }
  for (const entry of copy.diary) if (entry.type === 'habit') delete entry.text;
  return copy;
}

// 比較用の版48で回数が増えた瞬間を控える。tick末には出産で親の光が変わることがある。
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
  return { moments, family: {}, previous: {} };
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
    changedAll: 0, witnessed: 0, inherited: 0, continued: 0, overrides: 0 };
  for (const seed of [DEFAULT_CONFIG.seed, 'ふと似てきたところ']) for (const climate of ['mild', 'dry', 'wet']) {
    const world = createWorld({ seed, climate });
    // 癖だけの差を調べる。種の移送と根の競合が入る前の生態に両方をそろえる。
    world.simulationVersion = 50;
    const prior = structuredClone(world);
    prior.simulationVersion = 48;
    const seen = totals(), learned = totals();
    const self = totals(), before = totals(), now = totals();
    const records = new Map();
    let continued = 0, archived = 0;
    for (let tick = 1; tick <= year; tick++) {
      // 行動したあとに光に還る子もいる。誕生したばかりの子は次のtickから観測する。
      const actors = world.characters;
      const previousActors = prior.characters;
      for (const actor of previousActors) {
        if (!records.has(actor.id)) records.set(actor.id, watchPractice(prior, actor));
      }
      stepWorld(world);
      stepWorld(prior);
      assert.equal(world.rngState, prior.rngState);
      assert.equal(world.population.rngState, prior.population.rngState);
      if (!(tick % TICKS_PER_DAY)) assert.deepEqual(dailyState(world), dailyState(prior), [seed, climate, tick].join(' '));
      for (let i = 0; i < actors.length; i++) {
        const actor = actors[i];
        if (actor.bornTick === tick) continue;
        const habits = familyHabitsOf(actor);
        const { family: past, moments, previous } = records.get(actor.id);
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
        const oldGesture = previousActors[i].personality.gesture;
        assert.equal(gesture?.tick === tick, oldGesture?.tick === tick);
        if (gesture?.tick !== tick) continue;
        const { kind, double } = gesture, first = past[kind];
        const base = baseHabitStyle(world, actor, kind);
        const moment = moments[kind];
        assert.deepEqual(oldGesture, { kind, tick, double: base.double });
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
        // 計算版49では自力の調子だけが従来のまま。その親を見た子にも以前の調子を伝える。
        previous[kind] = first ? records.get(first.parentId).previous[kind] : base.double;
        assert.equal(typeof previous[kind], 'boolean');
        if (previous[kind] !== double) summary.changedAll++;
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
      const { family, moments, previous } = records.get(actor.id) ?? { family: {}, moments: {}, previous: {} };
      assert.deepEqual(familyHabitsOf(actor), retained(actor, family));
      assert.deepEqual(habitMomentsOf(actor), retained(actor, moments));
      for (const [kind, moment] of Object.entries(moments)) {
        if (!moment.learnedTick) continue;
        assert.ok(Object.hasOwn(previous, kind), '覚えた日にしぐさが始まる');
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
