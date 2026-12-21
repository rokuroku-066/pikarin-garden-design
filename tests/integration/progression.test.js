import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { enqueueOperation, previewOperation } from '../../src/progression/garden.js';
import { DAYS_PER_SEASON, TICKS_PER_DAY } from '../../src/core/config.js';
import { recordFact } from '../../src/simulation/events.js';
import { settleEvents } from '../../src/records/journal.js';
import { saveWorld, loadWorld, validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function resume(world) {
  const storage = memoryStorage();
  const save = saveWorld(world, storage);
  assert(save.ok, save.error);
  return loadWorld(storage).world;
}

test('廃止した操作は受け付けず、保存された予約に含まれていても再開しない', () => {
  const world = createWorld();
  const before = structuredClone(world);
  const { x, y, id } = world.flowers[0];
  for (const type of [
    'water', 'dry', 'soil', 'path', 'stone', 'light', 'sow', 'wind', 'move', 'pollinate', 'pinwheel', 'mobile',
    'supply', 'suggest', 'rest', 'inspect', 'buy', 'collect', 'rule', 'protect', 'inherit', 'wish', 'firefly', 'season', 'skip',
  ]) {
    const op = { type, x, y, id, actorId: world.characters[0].id };
    assert.equal(previewOperation(world, op).ok, false, type);
    assert.equal(enqueueOperation(world, op).ok, false, type);
    const saved = structuredClone(world);
    saved.progress.queue.push({ seq: saved.progress.nextSeq++, tick: saved.tick + 1, op });
    assert.equal(validateWorld(saved).ok, false, type);
  }
  assert.deepEqual(world, before);
  assert.deepEqual(Object.keys(world.progress).sort(), ['families', 'lastResult', 'nextSeq', 'queue', 'saveTick']);
  assert.deepEqual(stepWorld(world, TICKS_PER_DAY), stepWorld(before, TICKS_PER_DAY));
});

test('交流、系統の名付け、思い出の固定は受付順に実行し、予約中の再開でも結果が一致する', () => {
  const world = createWorld();
  const { family } = world.flowers[0].heritage;
  const { id } = world.diary[0];
  const operations = [
    { type: 'call' }, { type: 'pet' }, { type: 'name', family, name: '  朝の花  ' }, { type: 'pin', id },
  ];
  for (const op of operations) assert.equal(enqueueOperation(world, op).ok, true);
  assert.equal(world.social.response, null);
  assert.notEqual(world.progress.families[family].name, '朝の花');
  assert.equal(world.records.memories.length, 0);
  const restored = resume(world);
  assert.deepEqual(stepWorld(restored), stepWorld(world));
  assert.equal(world.social.response.kind, 'pet');
  assert.equal(world.progress.families[family].name, '朝の花');
  assert.deepEqual(world.records.memories, [world.diary[0]]);
  assert.equal(world.progress.queue.length, 0);
  assert.equal(enqueueOperation(world, { type: 'pin', id }).ok, true);
  stepWorld(world);
  assert.equal(world.records.memories.length, 0);
});

test('自然な開花と蝶の受粉を系統に一度だけ数え、季節の写真を保存する', () => {
  const w = createWorld();
  w.tick = DAYS_PER_SEASON * TICKS_PER_DAY;
  const flower = w.flowers.find(f => !f.bloomed);
  const family = w.progress.families[flower.heritage.family];
  const original = family.blooms;
  flower.phase = 'bloom';
  for (const type of ['bloom', 'pollination', 'bloom', 'pollination']) recordFact(w, type, { flowerId: flower.id });
  const restored = resume(w);
  for (const world of [w, restored]) settleEvents(world);
  assert.deepEqual(restored, w);
  assert.equal(family.blooms, original + 1);
  assert.equal(family.achievements.filter(text => text === '蝶の受粉').length, 1);
  const photo = resume(w).records.photos.at(-1);
  assert.equal(photo.type, 'season');
  assert.equal(photo.color, flower.heritage.color);
});

test('食料源が完全に途絶えた庭では野生の種が届き、再び食事をする', () => {
  const w = createWorld({ seed: '野生の種' });
  w.trees = [];
  w.character.memory = [];
  w.character.hunger = 90;
  stepWorld(w, 400);
  assert(w.seeds.some(seed => seed.wild));
  for (let day = 0; day < 30 && !w.stats.meals; day++) stepWorld(w, TICKS_PER_DAY);
  assert(w.stats.meals > 0);
  assert(validateWorld(w).ok);
});

test('交流の予約・系譜・形質・写真の破損を検出する', () => {
  const w = createWorld();
  assert.ok(enqueueOperation(w, { type: 'play' }).ok);
  for (const change of [
    world => { world.progress.queue[0].op.actorId = world.population.nextId; },
    world => { world.progress.queue[0].seq++; },
    world => { world.progress.queue[0].tick++; },
    world => { Object.values(world.progress.families)[0].blooms = -1; },
    world => { world.flowers[0].heritage.retention = 1.5; },
    world => { world.records.photos.push({ id: -1 }); },
  ]) {
    const broken = structuredClone(w);
    change(broken);
    assert.equal(validateWorld(broken).ok, false, String(change));
  }
});
