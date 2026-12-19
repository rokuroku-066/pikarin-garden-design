import test from 'node:test';
import assert from 'node:assert/strict';
import { HABIT_KINDS, baseHabitStyle } from '../../src/character/family-habits.js';
import { learnedMoments, practicedDouble, validHabitMoment } from '../../src/character/habit-moments.js';
import { habitStyle, updatePersonality } from '../../src/character/personality.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { createWorld } from '../../src/simulation/world.js';

test('前回の光と逆に動いていても、これまでの平均でしぐさが決まる', () => {
  for (const [lights, expected] of [
    [[20, 80, 60], true], [[80, 20, 40], false], [[0, 100, 50], undefined],
    [[50, 50, 51, 50], false], [[10, 10, 9, 10], true],
  ]) assert.equal(practicedDouble({ learnedTick: 50, lights }), expected);
  assert.equal(practicedDouble({ lights: [20, 80] }), undefined);
});

function practice(world, kind, light) {
  world.tick += 10;
  const c = world.character;
  Object.assign(c, { light, actionTicks: 3 });
  if (kind === 'hop') {
    Object.assign(c, { action: 'walk', previousX: c.x - 1, previousY: c.y });
    tileAt(world, c.previousX, c.y).stone = true;
  } else if (kind === 'bow') {
    Object.assign(c, { action: 'inspect', inspectKind: 'flower', inspectFlowerId: world.flowers[0].id });
    world.flowers[0].phase = 'bloom';
  } else if (kind === 'pillow') {
    c.action = 'sleep';
    world.nest.furnishings.pillow = 0.1;
  } else Object.assign(c, { action: 'eat', carrying: 'fruit' });
  updatePersonality(world, kind === 'hop');
}

for (const kind of HABIT_KINDS) {
  test(kind + ' は本人の体内光から動きを覚え、その後の光や表示で覚えた調子を変えない', () => {
    for (const final of [49.49, 49.5, 50.5]) {
      const world = createWorld(), [actor] = world.characters;
      const { rngState } = world;
      const base = baseHabitStyle(world, actor, kind);
      for (let i = 1; i < base.threshold; i++) practice(world, kind, 50);
      assert.deepEqual(learnedMoments(actor), {});
      practice(world, kind, final);
      const moment = learnedMoments(actor)[kind];
      assert.equal(moment.lights.at(-1), Math.round(final));
      const expected = final === 49.5 ? base.double : final > 50;
      const style = habitStyle(world, kind);
      assert.equal(style.double, expected);
      assert.ok(world.diary.find(e => e.type === 'habit').text.includes(style.label));
      const record = structuredClone(moment);
      practice(world, kind, expected ? 0 : 100);
      assert.deepEqual(learnedMoments(actor)[kind], record);
      assert.equal(world.personality.gesture.double, expected);
      assert.equal(world.diary.filter(e => e.type === 'habit').length, 1);
      assert.equal(world.rngState, rngState);
    }
  });
}

test('おじぎを覚えた花の色を保つ。色の情報がない株では色を作らない', () => {
  for (const hasColor of [true, false]) {
    const world = createWorld(), [actor] = world.characters;
    const flower = world.flowers[0];
    if (hasColor) flower.heritage.color = '#ff9588';
    else delete flower.heritage;
    const { threshold } = habitStyle(world, 'bow');
    for (let i = 0; i < threshold; i++) practice(world, 'bow', 50);
    const moment = learnedMoments(actor).bow;
    world.flowers[0] = { ...flower, id: world.nextFlowerId++, heritage: { color: '#9ddfff' } };
    assert.equal(moment.color, hasColor ? '#ff9588' : undefined);
    assert.ok(validHabitMoment(world, actor, 'bow', moment, threshold));
    assert.equal(validHabitMoment(world, actor, 'bow', { ...moment, color: 'pink' }, threshold), false);
  }
});
