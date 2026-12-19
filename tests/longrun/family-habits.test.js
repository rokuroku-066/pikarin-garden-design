import test from 'node:test';
import assert from 'node:assert/strict';
import { DAYS_PER_SEASON, SEASONS, TICKS_PER_DAY } from '../../src/core/config.js';
import { baseHabitStyle, familyHabitsOf, HABIT_KINDS } from '../../src/character/family-habits.js';
import { habitStyle } from '../../src/character/personality.js';
import { actorView, NEARBY_RADIUS } from '../../src/simulation/actors.js';
import { distance } from '../../src/simulation/spatial.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld } from '../../src/persistence/storage.js';

const totals = () => Object.fromEntries(HABIT_KINDS.map(kind => [kind, 0]));
const year = SEASONS.length * DAYS_PER_SEASON * TICKS_PER_DAY;

// 日記の本文としぐさの調子、親を見た記録だけが違ってよい。食事や道、資源を含めて比較する。
function dailyState(world) {
  const copy = structuredClone(world);
  delete copy.simulationVersion;
  for (const actor of copy.characters) {
    delete actor.personality.familyHabits;
    if (actor.personality.gesture) delete actor.personality.gesture.double;
  }
  for (const actor of copy.population.history) delete actor.familyHabits;
  for (const entry of copy.diary) if (entry.type === 'habit') delete entry.text;
  return copy;
}

test('親を見て覚えたしぐさと家系の記録を3気候で1年間照合する', context => {
  let chains = 0, changes = 0;
  for (const climate of ['mild', 'dry', 'wet']) {
    const world = createWorld({ climate });
    const prior = structuredClone(world);
    prior.simulationVersion = 48;
    const seen = totals(), learned = totals();
    const records = new Map();
    let changed = 0, continued = 0, archived = 0;
    for (let tick = 1; tick <= year; tick++) {
      // 行動したあとに光に還る子もいる。誕生したばかりの子は次のtickから観測する。
      const actors = world.characters;
      stepWorld(world);
      stepWorld(prior);
      assert.equal(world.rngState, prior.rngState);
      assert.equal(world.population.rngState, prior.population.rngState);
      if (!(tick % TICKS_PER_DAY)) assert.deepEqual(dailyState(world), dailyState(prior), climate + ' ' + tick);
      for (const actor of actors) {
        if (actor.bornTick === tick) continue;
        const habits = familyHabitsOf(actor);
        if (!records.has(actor.id)) records.set(actor.id, {});
        const past = records.get(actor.id);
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
        }

        const gesture = actor.personality.gesture;
        if (gesture?.tick !== tick) continue;
        const { kind, double } = gesture, first = past[kind];
        const base = baseHabitStyle(world, actor, kind);
        assert.equal(actor.personality.practice[kind], base.threshold);
        assert.equal(double, first?.double ?? base.double);
        assert.equal(habitStyle(actorView(world, actor), kind).double, double);
        for (const child of actors) {
          if (child.bornTick === tick || !child.parents.includes(actor.id) || child.character.action === 'sleep'
            || distance(child.character, actor.character) > NEARBY_RADIUS) continue;
          if (child.personality.practice[kind] < baseHabitStyle(world, child, kind).threshold) {
            assert.ok(familyHabitsOf(child)[kind], '近くで目撃した未習得のしぐさが残る');
          }
        }
        if (!first || first.learnedTick !== undefined) continue;
        first.learnedTick = tick;
        assert.deepEqual(habits[kind], first);
        learned[kind]++;
        if (base.double !== double) changed++;
        const fromGrandparent = records.get(first.parentId)[kind];
        if (fromGrandparent?.learnedTick <= first.seenTick) {
          assert.equal(fromGrandparent.double, double);
          continued++;
        }
      }
    }
    // 日記が流れた後も、生存中の記憶と光に還った後に残す習得済みの癖を区別する。
    for (const actor of [...world.characters, ...world.population.history]) {
      const past = records.get(actor.id) ?? {};
      const expected = actor.cause ? Object.fromEntries(Object.entries(past)
        .filter(([, entry]) => entry.learnedTick !== undefined)) : past;
      assert.deepEqual(familyHabitsOf(actor), expected);
      if (actor.cause) archived += Object.keys(expected).length;
    }
    assert.deepEqual(validateWorld(world), { ok: true });
    context.diagnostic(JSON.stringify({ climate, seen, learned, changed, continued, archived }));
    assert.ok(Object.values(learned).some(Boolean) && archived > 0);
    chains += continued;
    changes += changed;
  }
  assert.ok(chains > 0, '親子で同じしぐさが二世代以上続く');
  assert.ok(changes > 0, '自分だけで覚えた場合とは違う動き方が身につく');
});
