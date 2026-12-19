import test from 'node:test';
import { bindPrimary } from '../../src/simulation/actors.js';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { updateAbandonedNests } from '../../src/simulation/homes.js';
import { updateFlowers } from '../../src/simulation/ecology.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { socialAction, socialSummary, witnessBloom, witnessSowing, tickSocial } from '../../src/character/social.js';
import { describeAction } from '../../src/ui/narrative.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { settleEvents } from '../../src/records/journal.js';
import { enqueueOperation, previewOperation } from '../../src/progression/garden.js';
import { applyOperations } from '../../src/progression/operations.js';

function garden() {
  const w = createWorld({ seed: 'ふたりの小道' });
  w.tick = 600;
  w.trees = []; w.bushes = []; w.seeds = []; w.flowers = [];
  for (const tile of w.tiles) Object.assign(tile, { terrain: 'land', shade: 0, moisture: 0.5,
    fertility: 0.7, grass: 0.7, wear: 0, shore: false, shallow: 0, puddle: 0, twigs: 0 });
  Object.assign(w.nest, { x: 18, y: 10 });
  Object.assign(w.character, { x: 10, y: 10, previousX: 10, previousY: 10, energy: 85,
    hunger: 12, light: 80, lastBuildTick: 600, lastNestWorkTick: 600, memory: [] });
  return w;
}

function until(w, predicate, ticks = 140) {
  for (let i = 0; i < ticks && !predicate(); i++) {
    w.tick++;
    stepCharacter(w);
  }
  assert.ok(predicate(), describeAction(w));
}

function learnedGarden() {
  const w = garden();
  const heritage = w.progress.seeds[0].heritage;
  for (let x = 8; x < 15; x++) tileAt(w, x, 11).wear = 0.5;
  for (let x = 10; x <= 12; x++) {
    const seed = { x, y: 10, id: w.nextFlowerSeedId++, kind: 1, plantedBy: 'player' };
    witnessSowing(w, seed);
    const flower = { ...seed, originSeedId: seed.id, id: w.nextFlowerId++, phase: 'bloom',
      progress: 0.1, vitality: 0.8, lightReserve: 0, reserve: 1, heritage: { ...heritage } };
    w.flowers.push(flower);
    witnessBloom(w, flower);
    witnessBloom(w, flower);
    assert.equal(w.social.learned.path.length, x - 9);
  }
  w.flowerSeeds.push({ x: 10, y: 9, age: 0, flight: 0, kind: 1, id: w.nextFlowerSeedId++,
    heritage: { ...heritage }, parents: [w.flowers[0].id] });
  return w;
}

test('見た種の開花を重複なく覚え、再開後も落ちた種だけで列を延ばし、発芽した場所と親を残す', () => {
  const w = learnedGarden(), stock = structuredClone(w.progress.seeds);
  assert.deepEqual(validateWorld(w), { ok: true });
  const resumed = bindPrimary(JSON.parse(JSON.stringify(w)));
  for (const world of [w, resumed]) {
    until(world, () => Boolean(world.social.seed));
    assert.equal(world.flowerSeeds.length, 0);
    assert.deepEqual(validateWorld(world), { ok: true });
    until(world, () => world.social.planted.length === 1);
    const seed = world.flowerSeeds[0];
    assert.equal(seed.plantedBy, 'pikarin');
    assert.equal(seed.y, 10);
    assert.ok(seed.x === 9 || seed.x === 13);
    assert.deepEqual(world.progress.seeds, stock);
    seed.age = 220;
    updateFlowers(world);
    world.tick += 20 - world.tick % 20;
    tickSocial(world);
    assert.equal(world.social.report.x, seed.x);
    assert.deepEqual(world.diary.at(-1).parents, [world.flowers[0].id]);
    assert.equal(world.diary.at(-1).type, 'own-sprout');
  }
  assert.deepEqual(w, resumed);
});

test('種の運搬中の空腹で足元に戻し、塞がれた目的地には植えない', () => {
  const w = learnedGarden();
  until(w, () => Boolean(w.social.seed));
  const seed = w.social.seed, site = w.social.task.site;
  const changed = bindPrimary(JSON.parse(JSON.stringify(w)));
  changed.flowers.push({ ...changed.flowers[0], ...site, id: changed.nextFlowerId++ });
  until(changed, () => changed.social.planted.length === 1);
  assert.notDeepEqual({ x: changed.flowerSeeds[0].x, y: changed.flowerSeeds[0].y }, site);
  w.character.hunger = 60;
  until(w, () => !w.social.seed, 1);
  assert.equal(w.flowerSeeds.length, 1);
  assert.equal(w.flowerSeeds[0].id, seed.id);
  assert.equal(w.flowerSeeds[0].x, w.character.x);
  assert.equal(w.flowerSeeds[0].y, w.character.y);
  assert.equal(w.social.planted.length, 0);
});

test('一度の誘いで複数の場所へ光を追い、途中の再開で完了は一度、空腹中断なら未完了', () => {
  const w = garden();
  socialAction(w, { type: 'play' }, true);
  until(w, () => w.social.task?.kind === 'play');
  const initial = w.social.task.target;
  until(w, () => w.social.task?.remaining === 2);
  assert.notDeepEqual(w.social.task.target, initial);
  assert.deepEqual(validateWorld(w), { ok: true });
  const resumed = bindPrimary(JSON.parse(JSON.stringify(w)));
  const hungry = structuredClone(w);
  hungry.character.hunger = 80;
  until(hungry, () => hungry.social.task === null, 1);
  assert.equal(hungry.social.history.play.total, '0');
  for (const world of [w, resumed]) {
    until(world, () => world.social.history.play.total === '1');
    assert.equal(world.diary.filter(entry => entry.type === 'play').length, 1);
  }
  assert.deepEqual(resumed, w);
});

test('蛍を追っても光は増えず、光跡は同じ晩に5匹まで、日付をまたいでも重複しない', () => {
  const w = garden(), c = w.character;
  w.tick = 1796;
  const target = { x: c.x, y: c.y };
  Object.assign(c, { energy: 100, action: 'social', intent: 'social', target, path: [], actionTicks: 11 });
  w.social.task = { kind: 'firefly', id: 0, target };
  w.fireflies = [{ ...target, id: 0, phase: 'glow' }];
  until(w, () => w.diary.some(e => e.type === 'chase-firefly'), 1);
  settleEvents(w);
  assert.equal(w.progress.today['蛍'], undefined);
  for (let id = 0; id < 5; id++) {
    w.fireflies = [{ ...target, id, phase: 'glow' }];
    const op = { type: 'firefly', id };
    assert(enqueueOperation(w, op).ok);
    w.tick++;
    applyOperations(w);
    settleEvents(w);
    assert(!previewOperation(w, op).ok);
  }
  w.fireflies = [{ ...target, id: 5, phase: 'glow' }];
  assert(!previewOperation(w, { type: 'firefly', id: 5 }).ok);
  assert.equal(w.progress.balance, '25000000');
  w.tick += TICKS_PER_DAY;
  assert(previewOperation(w, { type: 'firefly', id: 5 }).ok);
});

test('なでても作業を失わず、遊びを3日経験すると自分から光を転がす', () => {
  const w = garden();
  const c = w.character, before = structuredClone(w);
  assert.equal(socialAction(w, { type: 'pet' }, false).ok, true);
  assert.deepEqual(w, before);
  socialAction(w, { type: 'pet' }, true);
  assert.deepEqual(c, before.character);
  assert.match(describeAction(w), /目を細め/);
  for (const [i, day] of [0, 0, 1, 2].entries()) {
    w.tick = 600 + day * TICKS_PER_DAY + i * 80;
    Object.assign(c, { action: 'explore', intent: 'explore', target: null, path: [], lastBuildTick: w.tick });
    socialAction(w, { type: 'play' }, true);
    until(w, () => w.social.history.play.total === String(i + 1));
    assert.equal(w.social.history.play.days, day + 1);
  }
  until(w, () => w.diary.some(event => event.type === 'invite'), 260);
  const { recent, favorites } = socialSummary(w);
  assert.ok(recent.leisure > 0 && recent.leisure <= recent.awake);
  assert.equal(favorites.find(item => item.label === '光遊び').count, 4);
  assert.equal(w.progress.balance, before.progress.balance);
});

test('贈った花を一度だけ飾り、濡れた寝床から持ち出し、休憩所を風化から守る', () => {
  const w = learnedGarden();
  const flower = w.flowers[0], gift = { type: 'gift', id: flower.id };
  assert.equal(socialAction(w, gift, true).ok, true);
  assert.equal(socialAction(w, gift, true).ok, false);
  assert.equal(w.social.decoration.id, flower.id);
  assert.equal(w.social.history.gift.days, 1);
  w.nest.dampExposure = 0.9;
  const old = { x: w.nest.x, y: w.nest.y };
  until(w, () => w.social.packed);
  assert.match(describeAction(w), /お気に入り/);
  assert.deepEqual(validateWorld(w), { ok: true });
  until(w, () => w.stats.nestMoves > 0);
  assert.equal(w.social.packed, false);
  assert.ok(w.records.memories.some(entry => entry.type === 'nest-move' && entry.flowerId === flower.id));
  assert.equal(socialAction(w, { type: 'rest', ...old }, true).ok, true);
  const prior = structuredClone(w.abandonedNests);
  updateAbandonedNests(w);
  assert.deepEqual(w.abandonedNests, prior);
});

test('旧居での再会は贈った母株・系統・位置・本人の目撃がそろった一度だけ残す', () => {
  const w = learnedGarden();
  const mother = w.flowers[0];
  assert(socialAction(w, { type: 'gift', id: mother.id }, true).ok);
  w.nest.dampExposure = 0.9;
  until(w, () => w.stats.nestMoves > 0);
  const old = w.records.memories.find(entry => entry.type === 'nest-move').previousNest;
  const child = { ...w.flowers[1], id: w.nextFlowerId++, x: old.x + 1, y: old.y,
    parents: [mother.id], heritage: { ...mother.heritage, generation: 1 } };
  w.flowers.push(child);
  Object.assign(w.character, { x: old.x, y: old.y, action: 'explore' });
  w.tick += 20 - w.tick % 20;
  const count = garden => garden.records.memories.filter(entry => entry.type === 'home-flower').length;
  for (const change of [
    garden => { garden.flowers.at(-1).parents = []; },
    garden => { garden.flowers.at(-1).heritage.family++; },
    garden => { garden.flowers.at(-1).phase = 'bud'; },
    garden => { garden.character.action = 'sleep'; },
    garden => { garden.character.x = garden.flowers.at(-1).x = old.x + 5; },
    garden => { garden.records.memories = garden.records.memories.filter(entry => entry.type !== 'gift'); },
    garden => { garden.records.memories.find(entry => entry.type === 'nest-move').actorId = 2; },
    garden => { garden.records.memories.find(entry => entry.type === 'gift').actorId = 2; },
  ]) {
    const copy = structuredClone(w);
    change(copy);
    settleEvents(copy);
    assert.equal(count(copy), 0);
  }
  settleEvents(w);
  w.tick += 20;
  settleEvents(w);
  assert.equal(count(w), 1);
  assert.equal(w.records.photos.at(-1).flowerId, child.id);
});

test('共同の手入れは実際に開花または補修してから記録し、同じ日の解放判定を重ねない', () => {
  const w = learnedGarden();
  const flower = w.flowers[0];
  flower.playerCare = true;
  witnessBloom(w, flower);
  assert.equal(w.social.history.care.days, 0);
  flower.lightGifts = 1;
  witnessBloom(w, flower);
  witnessBloom(w, flower);
  assert.equal(w.social.history.care.total, '1');
  const tile = tileAt(w, 12, 9);
  tile.twigs = 0.16;
  assert.equal(socialAction(w, { type: 'supply', x: 12, y: 9 }, true).ok, true);
  assert.equal(tile.twigs, 0);
  assert.equal(w.social.history.care.total, '1');
  Object.assign(w.character, { x: 18, y: 9, target: { x: 18, y: 9 }, action: 'build',
    intent: 'build', actionTicks: 23, carrying: 'leaf', materialKind: 'leaf', carryingFrom: { x: 16, y: 9 } });
  until(w, () => w.social.history.care.total === '2', 1);
  assert.equal(w.social.history.care.days, 1);
});

test('3日贈られた後で木の実を届け、運ぶ途中の再開でも元の実から種箱へ一粒だけ返す', () => {
  const w = learnedGarden();
  const tree = createWorld().trees[0];
  Object.assign(tree, { x: 11, y: 9, fruit: 3 });
  w.trees = [tree];
  for (const [day, flower] of w.flowers.entries()) {
    w.tick = 600 + day * TICKS_PER_DAY;
    assert.equal(socialAction(w, { type: 'gift', id: flower.id }, true).ok, true);
  }
  Object.assign(w.character, { lastBuildTick: w.tick, lastNestWorkTick: w.tick, lastCacheTick: w.tick });
  until(w, () => w.social.task?.kind === 'deliver');
  assert.equal(tree.fruit, 2);
  assert.deepEqual(validateWorld(w), { ok: true });
  const resumed = bindPrimary(JSON.parse(JSON.stringify(w)));
  for (const world of [w, resumed]) {
    until(world, () => world.diary.some(entry => entry.type === 'return-gift'));
    assert.equal(world.progress.seeds.filter(seed => seed.kind === 'tree').length, 1);
    assert.deepEqual(world.progress.seeds.at(-1).parents, [tree.id]);
    assert.equal(world.social.fruit, null);
    assert.match(describeAction(world), /木の実をどうぞ/);
  }
  assert.deepEqual(w, resumed);
});

test('共同作業3日後の開花報告には本人が植えたという由来を作らない', () => {
  const w = garden();
  const flower = { id: w.nextFlowerId++, x: 11, y: 10, playerCare: true, phase: 'bloom',
    kind: 1, progress: 0.5, vitality: 0.6, reserve: 0.8, lightReserve: 0, heritage: w.progress.seeds[0].heritage };
  w.flowers = [flower];
  for (let day = 0; day < 3; day++) {
    w.tick = 600 + day * TICKS_PER_DAY;
    flower.lightGifts = day + 1;
    witnessBloom(w, flower);
  }
  until(w, () => Boolean(w.social.report), 450);
  assert.equal(w.social.report.type, 'bloom');
  assert.ok(w.diary.some(entry => entry.type === 'report' && entry.flowerId === flower.id));
  assert.deepEqual(validateWorld(w), { ok: true });
});
