import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { recordEvent } from '../../src/simulation/events.js';
import { currentDream, emotion, habitStyle, learnedHabits, updatePersonality } from '../../src/character/personality.js';
import { describeAction } from '../../src/ui/narrative.js';
import { enqueueOperation } from '../../src/progression/garden.js';
import { decodeBackup } from '../../src/persistence/backup.js';
import { BACKUP_KEY, SAVE_KEY, loadWorld, saveWorld, validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function resume(world, ticks) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.source, 'primary');
  assert.deepEqual(loaded.world, world);
  stepWorld(world, ticks);
  stepWorld(loaded.world, ticks);
  assert.deepEqual(loaded.world, world);
}

function meal(world, elapsed) {
  const tree = world.trees[0];
  Object.assign(world.character, {
    intent: 'carry', action: 'eat', actionTicks: elapsed, carrying: 'fruit',
    target: { x: world.nest.x, y: world.nest.y }, path: [],
    carryingFrom: { x: tree.x, y: tree.y }, fruitHeritage: { ...tree.heritage },
  });
}

test('食事ごとに一度だけ練習し、覚えた癖と食事の残り時間を引き継ぐ', () => {
  const w = createWorld(), style = habitStyle(w, 'fruit');
  const initial = structuredClone(w.character);
  w.tick = 600;
  assert.deepEqual(habitStyle(createWorld(), 'fruit'), style);
  assert.deepEqual(learnedHabits(w), []);
  for (let n = 1; n <= style.threshold + 1; n++) {
    w.character = structuredClone(initial);
    meal(w, 0);
    stepWorld(w, 3);
    assert.equal(w.personality.practice.fruit, Math.min(n, style.threshold));
    if (n < style.threshold) assert.equal(w.personality.gesture, null);
    else {
      assert.equal(describeAction(w), style.label);
      assert.deepEqual(learnedHabits(w), ['fruit']);
      assert.equal(w.personality.gesture.double, style.double);
    }
    resume(w, 8);
    assert.equal(w.personality.gesture, null);
    stepWorld(w, 12);
    assert.equal(w.stats.meals, n - 1);
    stepWorld(w);
    assert.equal(w.stats.meals, n);
    assert.equal(w.character.carrying, null);
  }
  assert.equal(w.diary.filter(e => e.type === 'habit').length, 1);
});

test('飛び石の列を出る一歩で跳ねる。歩数、経路、消費、世界の乱数は変えない', () => {
  const w = createWorld();
  const path = [16, 17, 18, 19].map(x => ({ x, y: 14 }));
  Object.assign(w.character, { action: 'walk', intent: 'explore', path, target: { ...path.at(-1) } });
  for (const x of [16, 17]) tileAt(w, x, 14).stone = true;
  const before = structuredClone(w);
  w.personality.practice.hop = habitStyle(w, 'hop').threshold - 1;
  stepWorld(w, 6);
  assert.equal(w.personality.gesture, null);
  stepWorld(w);
  assert.equal(w.personality.gesture.kind, 'hop');
  assert.equal(w.character.x, 18);
  resume(w, 5);
  stepWorld(before, 12);
  for (const field of ['character', 'stats', 'tiles', 'progress', 'rngState']) assert.deepEqual(w[field], before[field]);
  assert.equal(w.personality.gesture, null);
});

test('開いた花にだけおじぎをして、途中で対象がなくなればしぐさも終わる', () => {
  for (const phase of ['bud', 'bloom']) {
    const w = createWorld(), c = w.character, flower = w.flowers[0];
    Object.assign(flower, { x: c.x, y: c.y + 1, phase });
    Object.assign(c, { action: 'inspect', intent: 'inspect', inspectKind: 'flower',
      inspectFlowerId: flower.id, target: { x: c.x, y: c.y } });
    w.personality.practice.bow = habitStyle(w, 'bow').threshold - 1;
    stepWorld(w, 3);
    assert.equal(w.personality.gesture?.kind === 'bow', phase === 'bloom');
    assert.equal(w.personality.impression, phase === 'bloom' ? 'flower' : null);
    w.flowers.shift();
    stepWorld(w);
    assert.equal(w.personality.gesture, null);
  }
});

test('寝床で食べ終えた直後の睡眠でも、枕をたたいてから木の実の夢を一度だけ見る', () => {
  const w = createWorld();
  w.tick = 1500;
  meal(w, 23);
  w.character.energy = 50;
  w.character.hunger = 55;
  w.nest.furnishings.pillow = 0.1;
  w.personality.practice.pillow = habitStyle(w, 'pillow').threshold - 1;
  stepWorld(w);
  assert.equal(w.character.action, 'sleep');
  assert.equal(w.personality.impression, 'fruit');
  resume(w, 3);
  assert.equal(w.personality.gesture.kind, 'pillow');
  assert.equal(currentDream(w), null);
  resume(w, 9);
  assert.equal(currentDream(w), 'fruit');
  assert.match(describeAction(w), /木の実.*夢/);
  resume(w, 900);
  assert.notEqual(w.character.action, 'sleep');
  assert.equal(currentDream(w), null);
  assert.equal(w.diary.filter(entry => entry.type === 'dream').length, 1);
});

test('中断した光遊びは夢にならず、完走した遊びは次の睡眠で夢になる', () => {
  const w = createWorld();
  w.tick = 600;
  assert.ok(enqueueOperation(w, { type: 'play' }).ok);
  stepWorld(w, 10);
  assert.equal(w.social.task.kind, 'play');
  assert.equal(emotion(w), 'joy');
  const interrupted = structuredClone(w);
  interrupted.character.hunger = 80;
  stepWorld(interrupted);
  assert.equal(interrupted.personality.impression, null);
  stepWorld(w, 45);
  assert.equal(w.personality.impression, 'play');
  for (const copy of [w, interrupted]) {
    Object.assign(copy.character, { action: 'sleep', intent: 'sleep', actionTicks: 0, energy: 50,
      path: [], target: { x: copy.character.x, y: copy.character.y } });
    stepWorld(copy, 12);
    assert.equal(currentDream(copy), copy === w ? 'play' : null);
    assert.equal(copy.personality.practice.pillow, 0);
  }
});

test('蝶を追った記憶は日記が流れても残り、夢を見たことは次の夢の候補にならない', () => {
  const w = createWorld();
  w.tick = 600;
  recordEvent(w, 'butterfly', '蝶を追いかけた。');
  updatePersonality(w, false);
  w.tick++;
  for (let i = 0; i < 80; i++) recordEvent(w, 'meal', '実を食べた。');
  updatePersonality(w, false);
  assert.equal(w.personality.impression, 'butterfly');
  Object.assign(w.character, { action: 'sleep', intent: 'sleep', energy: 50, target: { x: 15, y: 14 } });
  resume(w, 12);
  assert.equal(currentDream(w), 'butterfly');
  assert.equal(w.personality.impression, null);
  w.character.energy = 100;
  stepWorld(w);
  assert.equal(currentDream(w), null);
  assert.equal(w.personality.impression, null);
});

test('ふれあい、達成、空腹や疲れを表情に反映し、睡眠と作業を優先する', () => {
  const w = createWorld();
  const c = w.character;
  for (const [type, expected] of [['pet', 'shy'], ['call', 'surprise'], ['play', 'joy']]) {
    assert.ok(enqueueOperation(w, { type }).ok);
    stepWorld(w);
    assert.equal(emotion(w), expected);
  }
  w.social.response = null;
  recordEvent(w, 'nest-build', '寝床を整えた。');
  updatePersonality(w, false);
  assert.equal(emotion(w), 'proud');
  c.action = 'chop';
  assert.equal(emotion(w), null);
  c.action = 'sleep';
  assert.equal(emotion(w), null);
  c.action = 'walk';
  w.tick += 12;
  updatePersonality(w, false);
  c.hunger = 80;
  assert.equal(emotion(w), 'sad');
  c.hunger = 10;
  c.energy = 20;
  assert.equal(emotion(w), 'sleepy');
});

test('計算45の庭と予約を保ち、旧版の任意項目は癖・夢・宝物として引き継がない', async () => {
  const w = createWorld();
  tileAt(w, 16, 14).stone = true;
  assert.ok(enqueueOperation(w, { type: 'pet' }).ok);
  const old = { ...w, simulationVersion: 45, personality: { impression: 'play' }, treasures: { items: [1] } };
  const raw = JSON.stringify(old);
  for (const key of [SAVE_KEY, BACKUP_KEY]) {
    const storage = memoryStorage({ [key]: raw });
    const loaded = loadWorld(storage);
    assert.deepEqual(loaded.world, w);
    assert.equal(storage.getItem(key), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
  }
  assert.deepEqual((await decodeBackup(new Blob([raw]))).world, w);
});

test('不正な癖・表情・夢は保存せず、主保存が壊れたら正常な予備に戻る', () => {
  const w = createWorld();
  stepWorld(w, 20);
  const raw = JSON.stringify(w);
  for (const change of [
    { gesture: { kind: 'fruit', tick: 20, double: false } }, { feeling: { kind: 'joy', until: 99 } },
    { impression: ['fruit'] }, { dream: 'fruit' }, { practice: { ...w.personality.practice, hop: -1 } },
  ]) {
    const bad = { ...w, personality: { ...w.personality, ...change } };
    const storage = memoryStorage({ [SAVE_KEY]: JSON.stringify(bad), [BACKUP_KEY]: raw });
    assert.equal(validateWorld(bad).ok, false);
    assert.equal(saveWorld(bad, storage).ok, false);
    assert.equal(storage.getItem(BACKUP_KEY), raw);
    assert.deepEqual(loadWorld(storage).world, w);
  }
});
