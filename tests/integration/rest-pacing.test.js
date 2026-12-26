import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { isBedtime, readyToWake } from '../../src/character/sleep.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function resting(action = 'sleep', elapsed = 279) {
  const w = createWorld(), c = w.character;
  w.tick = action === 'sleep' ? 1801 : 601;
  w.weather = action === 'shelter' ? 'rain' : 'sunny';
  Object.assign(c, { action, intent: action, target: { x: c.x, y: c.y }, actionTicks: elapsed,
    lastDecisionTick: w.tick - elapsed, energy: 100, light: 65, hunger: 20 });
  return w;
}

function resume(w) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(w, storage), { ok: true });
  const { world } = loadWorld(storage);
  assert.deepEqual(world, w);
  return world;
}

function advance(w) {
  w.tick++;
  stepCharacter(actorView(w, w.characters[0]));
}

test('寝る前なら近くの蛍を追い、雨が降ったら追うのをやめる', () => {
  const w = createWorld();
  w.tick = 1400;
  w.weather = 'sunny';
  w.character.energy = 100;
  w.fireflies = [{ id: 1, phase: 'glow', x: 17, y: 14 }];
  advance(w);
  assert.equal(w.social.task.kind, 'firefly');
  assert.equal(w.character.action, 'walk');
  w.weather = 'rain';
  advance(w);
  assert.equal(w.social.task, null);
  assert.equal(w.character.intent, 'shelter');
  assert.ok(!w.diary.some(e => e.type === 'chase-firefly'));
});

test('眠った後は、体力が戻っても近くの蛍や実を目当てに起きない', () => {
  for (const change of [
    w => w.fireflies = [{ id: 1, phase: 'glow', x: 17, y: 14 }],
    w => w.character.hunger = 42, w => w.character.hunger = 89,
    w => w.character.actionTicks = 259, w => w.character.energy = 96,
    w => w.characters[0].health = 75, w => w.characters[0].ageTicks = 100,
    w => w.character.light = 30, w => w.weather = 'rain', w => w.tick = 2100,
    w => { w.character.hunger = 50; w.trees = []; },
  ]) {
    const w = resting();
    change(w);
    const rng = w.rngState;
    advance(w);
    assert.equal(w.character.action, 'sleep');
    assert.equal(w.rngState, rng);
    assert.ok(!w.diary.some(e => e.type === 'wake'));
  }
});

test('活動性・年齢・疲労・天気と寝ついた時刻で、その子の就寝と起床が変わる', () => {
  function times({ id = 1, activity = .5, age = 3, energy = 80, health = 100, rain = false, asleep = 1550 } = {}) {
    const w = createWorld(), actor = w.characters[0];
    actor.id = id;
    actor.health = health;
    actor.traits.activity = activity;
    actor.ageTicks = age * TICKS_PER_DAY;
    const view = actorView(w, actor);
    const rng = [w.rngState, w.population.rngState];
    w.weather = rain ? 'rain' : 'sunny';
    w.character.energy = energy;
    w.tick = 1400;
    while (w.tick < 1700 && !isBedtime(view)) w.tick++;
    const bed = w.tick;
    assert.ok(isBedtime(view));
    w.character.energy = 100;
    w.tick = TICKS_PER_DAY;
    w.character.actionTicks = w.tick - asleep;
    actor.ageTicks += w.character.actionTicks;
    while (w.tick < TICKS_PER_DAY + 200 && !readyToWake(view)) {
      w.tick++;
      w.character.actionTicks++;
      actor.ageTicks++;
    }
    assert.ok(readyToWake(view));
    assert.deepEqual([w.rngState, w.population.rngState], rng);
    return { bed, wake: w.tick };
  }
  const adult = times();
  assert.deepEqual(times(), adult);
  const other = times({ id: 2 });
  assert.notEqual(other.bed, adult.bed);
  assert.notEqual(other.wake, adult.wake);
  const active = times({ activity: 1 }), baby = times({ age: 0 }), elder = times({ age: 10 });
  assert.ok(active.bed > adult.bed && active.wake < adult.wake);
  assert.ok(baby.bed < adult.bed && baby.wake > adult.wake);
  assert.ok(elder.bed < adult.bed && elder.wake < adult.wake);
  assert.ok(times({ energy: 50 }).bed < adult.bed);
  assert.ok(times({ health: 70 }).bed < adult.bed);
  assert.ok(times({ rain: true }).bed < adult.bed);
  assert.ok(times({ asleep: 1750 }).wake > adult.wake);
});

test('夜の雨宿りは、体力が満タンでも自分の就寝時刻に切り上げる', () => {
  const w = resting('shelter', 20);
  w.tick = 1699;
  advance(w);
  assert.equal(w.character.intent, 'sleep');
});

test('朝に始めた昼寝は回復したらすぐ終え、夕方から夜にかかった眠りは続ける', () => {
  const nap = resting('sleep', 20);
  nap.tick = TICKS_PER_DAY + 25;
  nap.character.energy = 95;
  advance(nap);
  assert.equal(nap.character.action, 'sleep');
  nap.character.energy = 96;
  advance(nap);
  assert.notEqual(nap.character.action, 'sleep');
  const evening = resting('sleep', 100);
  evening.tick = 1399;
  advance(evening);
  assert.equal(evening.character.action, 'sleep');
});

test('食料が減っていたら雨宿りを切り上げて早めに採食しない', () => {
  const w = resting('shelter', 79);
  w.population.samples = [{ tick: 0, stock: 12, dry: true }, { tick: 400, stock: 8, dry: true }];
  w.character.hunger = 42;
  const rng = w.rngState;
  advance(w);
  assert.equal(w.character.action, 'shelter');
  assert.equal(w.rngState, rng);
});

test('夜は強い空腹を満たしてから眠り、雨宿り中は早めに採食する。出発前と運搬中から再現する', () => {
  for (const night of [true, false]) {
    const w = night ? createWorld() : resting('shelter', 79);
    w.weather = 'rain';
    if (night) {
      w.tick = 1801;
      Object.assign(w.character, { hunger: 88, energy: 0 });
    } else w.character.hunger = 42;
    const before = resume(w);
    stepWorld(w);
    assert.equal(w.character.intent, 'forage');
    assert.equal(w.character.action, 'walk');
    assert.equal(w.stats.fruitHarvested, 0);
    for (let i = 0; i < 60 && !w.character.carrying; i++) stepWorld(w);
    assert.equal(w.character.carrying, 'fruit');
    const carrying = resume(w);
    for (let i = 0; i < 100 && !w.stats.meals; i++) stepWorld(w);
    assert.equal(w.stats.meals, 1);
    assert.equal(w.stats.fruitHarvested, 1);
    assert.equal(w.character.carrying, null);
    assert.ok(w.character.hunger < (night ? 63 : 15));
    assert.equal(w.stats.sleptTicks, 0);
    assert.ok(!w.diary.some(e => e.type === 'wake'));
    if (night) {
      assert.equal(w.character.intent, 'sleep');
      stepWorld(w, 60);
      assert.equal(w.character.action, 'sleep');
      assert.deepEqual(w.diary.filter(e => ['meal', 'sleep', 'wake'].includes(e.type)).map(e => e.type),
        ['meal', 'sleep']);
    }
    for (const copy of [before, carrying]) assert.deepEqual(stepWorld(copy, w.tick - copy.tick), w);
  }
});

test('寝床まであと一歩で空腹度が88に達したら、眠らず採食へ向かう', () => {
  const w = createWorld(), c = w.character;
  w.tick = 1801;
  Object.assign(c, { x: w.nest.x + 1, previousX: w.nest.x + 1, hunger: 87.95, energy: 0 });
  stepWorld(w);
  assert.equal(c.intent, 'sleep');
  assert.equal(c.path.length, 1);
  const before = resume(w);
  stepWorld(w);
  assert.ok(c.hunger >= 88);
  assert.equal(c.intent, 'forage');
  assert.equal(c.action, 'walk');
  assert.equal(w.stats.sleptTicks, 0);
  assert.deepEqual(stepWorld(before), w);
});

test('実がないときは体力が尽きても昼寝や夜の就寝を見送り、食べ物を探す', () => {
  for (const tick of [600, 1800]) {
    const w = createWorld();
    w.tick = tick;
    w.trees = [];
    Object.assign(w.character, { hunger: 100, energy: 0, memory: [] });
    stepWorld(w, 80);
    assert.equal(w.character.intent, 'explore');
    assert.ok(w.stats.steps > 0);
    assert.equal(w.stats.sleptTicks, 0);
    assert.equal(w.stats.meals, 0);
  }
});

test('入眠後に空腹が強まっても朝まで眠り、再開後も同じ時刻に起きて採食する', () => {
  const w = createWorld(), c = w.character;
  w.tick = 1801;
  Object.assign(c, { hunger: 87.95, energy: 100 });
  stepWorld(w);
  assert.equal(c.action, 'sleep');
  stepWorld(w, 300);
  assert.ok(c.hunger >= 90);
  assert.equal(c.action, 'sleep');
  const copy = resume(w);
  stepWorld(w, TICKS_PER_DAY - w.tick);
  assert.equal(c.action, 'sleep');
  assert.ok(!w.diary.some(e => e.type === 'wake'));
  for (let i = 0; i < 200 && c.action === 'sleep'; i++) stepWorld(w);
  assert.equal(c.intent, 'forage');
  assert.equal(w.diary.filter(e => e.type === 'wake').length, 1);
  assert.deepEqual(stepWorld(copy, w.tick - copy.tick), w);
});

test('日光浴は実際に光を蓄えてから切り上げ、雨の下でも次の行動へ移る', () => {
  for (const weather of ['sunny', 'cloudy', 'rain']) {
    const w = resting('sunbathe', 99), c = w.character;
    w.weather = weather;
    tileAt(w, c.x, c.y).shade = 0;
    c.light = weather === 'rain' ? 60 : 74;
    c.sunbathRecorded = true;
    c.sunbathGain = 9;
    for (const change of [
      v => v.character.light = 55, v => v.character.actionTicks = 98,
      v => Object.assign(v.character, { sunbathGain: 0, sunbathRecorded: false }),
    ]) {
      const copy = structuredClone(w);
      change(copy);
      advance(copy);
      assert.equal(copy.character.action, 'sunbathe');
    }
    const initial = c.light;
    advance(w);
    assert.notEqual(c.intent, 'sunbathe');
    assert.ok(c.light > initial && c.light < initial + .32);
    assert.equal(w.stats.sunbathedTicks, 1);
  }
});
