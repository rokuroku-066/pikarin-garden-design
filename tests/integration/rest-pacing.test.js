import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { loadWorld, saveWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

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

test('十分に眠ると夜でも活動を再開し、近くの蛍がいれば追いかける', () => {
  const w = resting();
  w.fireflies = [{ id: 1, phase: 'glow', x: 17, y: 14 }];
  advance(w);
  assert.equal(w.social.task.kind, 'firefly');
  assert.equal(w.character.action, 'walk');
  assert.equal(w.diary.filter(e => e.type === 'wake').length, 1);
  w.weather = 'rain';
  advance(w);
  assert.equal(w.social.task, null);
  assert.equal(w.character.intent, 'sleep');
  assert.ok(!w.diary.some(e => e.type === 'chase-firefly'));
});

test('短い眠りや体調不良、雨、明け方、旧版では新しい起床判定で目を覚まさない', () => {
  for (const change of [
    w => w.character.actionTicks = 259, w => w.character.energy = 96,
    w => w.characters[0].health = 75, w => w.characters[0].ageTicks = 100,
    w => w.character.light = 30, w => w.weather = 'rain', w => w.tick = 2100,
    w => w.simulationVersion = 59,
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

test('食料が減っていたら早めの採食と夜遊びを控え、強い空腹なら従来どおり目を覚ます', () => {
  for (const action of ['sleep', 'shelter']) {
    const w = resting(action, action === 'sleep' ? 279 : 79);
    w.population.samples = [{ tick: 0, stock: 12, dry: true }, { tick: 400, stock: 8, dry: true }];
    w.character.hunger = 42;
    const rng = w.rngState;
    advance(w);
    assert.equal(w.character.action, action);
    assert.equal(w.rngState, rng);
    if (action === 'sleep') {
      w.character.hunger = 20;
      w.character.actionTicks = 299;
      advance(w);
      assert.equal(w.character.action, 'sleep');
      w.character.hunger = 90;
      advance(w);
      assert.equal(w.character.intent, 'forage');
    }
  }
});

test('睡眠中と雨宿り中、近くの実を採って運び食べる。出発前と運搬中から再現する', () => {
  for (const action of ['sleep', 'shelter']) {
    const w = resting(action, action === 'sleep' ? 279 : 79);
    w.weather = 'rain';
    w.character.hunger = 42;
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
    assert.ok(w.character.hunger < 15);
    assert.equal(w.diary.filter(e => e.type === 'wake').length, Number(action === 'sleep'));
    for (const copy of [before, carrying]) assert.deepEqual(stepWorld(copy, w.tick - copy.tick), w);
  }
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
      v => v.simulationVersion = 59, v => v.character.light = 55, v => v.character.actionTicks = 98,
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
