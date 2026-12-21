import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { actorView, bindPrimary } from '../../src/simulation/actors.js';
import { createGroup, sharedFood, updateGroups } from '../../src/simulation/groups.js';
import { completeRelocation, updateHomeExperience } from '../../src/simulation/homes.js';
import { distance, findPath, tileAt } from '../../src/simulation/spatial.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { updatePersonality } from '../../src/character/personality.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { LEAF_BUNDLE } from '../../src/character/plant-leaves.js';

// 既に成体がそろい、材料を集めた寝床からの分家を観測する。
function family(count = 5) {
  const world = createWorld();
  world.tick = 400;
  world.nest.leaves = world.nest.twigs = 1.2;
  for (let i = 1; i < count; i++) {
    const actor = structuredClone(world.characters[0]);
    actor.id = world.population.nextId++;
    actor.origin = 'visitor';
    actor.traits.independence = i / count;
    world.population.arrivals++;
    world.characters.push(actor);
  }
  return world;
}

function readyToSplit(count = 5) {
  const w = family(count);
  for (const tree of w.trees) tree.fruit = 4;
  w.character.memory = w.trees.map(({ x, y, fruit }) => ({ x, y, fruit, lastSeen: w.tick }));
  w.groups[0].crowdedTicks = 280;
  return w;
}

function crowded() {
  const w = readyToSplit();
  updateGroups(w);
  assert.deepEqual(w.groups[0].split.builders, [5, 4]);
  return w;
}

test('一つの群れで縁が埋まり続けると、次の出生を待たずに二人が独立を計画する', () => {
  const w = readyToSplit(4);
  const previous = structuredClone(w);
  previous.simulationVersion = 60;
  updateGroups(previous);
  assert.equal(previous.groups[0].split, null);
  const before = structuredClone({ nests: w.nests, population: w.population, rng: w.rngState });
  w.groups[0].crowdedTicks = 0;
  for (w.tick = 420; w.tick < 700; w.tick += 20) updateGroups(w);
  assert.equal(w.groups[0].split, null);
  updateGroups(w);
  assert.equal(w.groups[0].split.builders.length, 2);
  assert.deepEqual({ nests: w.nests, population: w.population, rng: w.rngState }, before);
  assert.deepEqual(w.characters.map(a => a.groupId), [1, 1, 1, 1]);
});

test('幼い子だけが残るとき、食料の減少中、実の記憶が古いときは独立を見送る', () => {
  for (const change of [
    w => { for (const a of w.characters.slice(2)) a.ageTicks = 0; },
    w => { w.population.samples = [{ stock: 40 }, { stock: 12 }]; },
    w => { w.tick += TICKS_PER_DAY * 2; },
    w => { for (const tree of w.trees) tree.fruit = 0; },
  ]) {
    const w = readyToSplit(4);
    change(w);
    updateGroups(w);
    assert.equal(w.groups[0].split, null, String(change));
  }
});

// 同じ草地と同じ量の実を二組用意し、採りやすさや足場だけを変える。
function orchards() {
  const w = readyToSplit(4);
  w.flowers = []; w.bushes = [];
  for (const tile of w.tiles) Object.assign(tile, { terrain: 'land', grass: 0, wear: 0, puddle: 0, shallow: 0 });
  const west = { x: 11, y: 14 }, east = { x: 35, y: 14 };
  const fruit = [];
  for (const site of [west, east]) {
    tileAt(w, site.x, site.y).grass = 0.8;
    for (const dy of [-1, 1]) fruit.push({ x: site.x, y: site.y + dy, fruit: 4, lastSeen: w.tick });
  }
  w.trees = fruit.map((p, id) => ({ ...p, id, growth: 1 }));
  for (const a of w.characters) a.character.memory = [];
  w.character.memory = fruit;
  return { w, west, east };
}

function plannedSite(world) {
  updateGroups(world);
  const site = world.groups[0].split;
  return site && { x: site.x, y: site.y };
}

test('競合しない実りに近い草地を選び、実や足場が変われば元の家の近くにも建てられる', () => {
  const { w, west, east } = orchards();
  assert.deepEqual(plannedSite(structuredClone(w)), east);
  for (const change of [
    garden => { tileAt(garden, east.x, east.y).puddle = 1; },
    garden => { tileAt(garden, east.x, east.y).wear = 1; },
    garden => { for (const tree of garden.trees.slice(2)) tree.fruit = 0; },
    garden => { garden.character.memory.length = 2; },
    garden => { for (let y = 0; y < garden.height; y++) tileAt(garden, 30, y).terrain = 'water'; },
  ]) {
    const garden = structuredClone(w);
    change(garden);
    assert.deepEqual(plannedSite(garden), west, String(change));
  }
});

test('採取の先約で独立先の食事が足りなくなるときは計画しない', () => {
  const { w, west } = orchards();
  for (const tree of w.trees.slice(2)) tree.fruit = 0;
  w.foodCaches = [{ x: 15, y: 15, fruits: [{}, {}] }];
  assert.deepEqual(plannedSite(structuredClone(w)), west);
  Object.assign(w.character, { intent: 'forage', target: w.trees[0] });
  assert.equal(plannedSite(w), null);
});

test('実が新居側に偏り、分けた後に元の家で食べていけなければ待つ', () => {
  const { w, east } = orchards();
  for (const tree of w.trees.slice(0, 2)) tree.fruit = 0;
  assert.equal(plannedSite(w), null);
  w.foodCaches = [{ x: 15, y: 15, fruits: [{}, {}, {}] }];
  assert.deepEqual(plannedSite(w), east);
});

test('独立心の高い二人を一緒に送り出すと親が足りないときは、若い成体を両家に残す', () => {
  const w = readyToSplit();
  const ages = [10, 8, 0, 3, 3];
  w.characters.forEach((actor, i) => { actor.ageTicks = ages[i] * TICKS_PER_DAY; });
  updateGroups(w);
  const { builders } = w.groups[0].split;
  assert.ok(builders.includes(5));
  assert.ok(!builders.includes(4));
  assert.ok(!builders.includes(1));

  const blocked = readyToSplit();
  blocked.characters.slice(0, 2).forEach(a => { a.ageTicks = 10 * TICKS_PER_DAY; });
  updateGroups(blocked);
  assert.equal(blocked.groups[0].split, null, '両家で成体の期間が重ならなければ分家しない');
});

test('子育ての機会が途切れる家に、元の家で親が残る成体だけが移り、資材や個体を増やさない', () => {
  const w = family();
  const second = createGroup(w.population.nextGroupId++);
  w.groups.push(second);
  w.nests.push({ ...structuredClone(w.nest), id: second.id, x: 8, y: 10 });
  const [a, b, c, adult, older] = w.characters;
  c.traits.independence = 1;
  adult.groupId = older.groupId = second.id;
  older.ageTicks = 10 * TICKS_PER_DAY;
  second.foodMemory = [{ x: 11, y: 13, fruit: 2, lastSeen: w.tick }];
  const before = structuredClone({ nests: w.nests, population: w.population });
  const withoutPartner = structuredClone(w);
  withoutPartner.characters[0].ageTicks = older.ageTicks;
  updateGroups(withoutPartner);
  assert.deepEqual(withoutPartner.characters.map(a => a.groupId), [1, 1, 1, 2, 2]);

  updateGroups(w);
  assert.deepEqual([a, b, c, adult, older].map(a => a.groupId), [1, 1, 2, 2, 2]);
  assert.deepEqual({ nests: w.nests, population: w.population }, before);
  assert.equal(w.diary.filter(e => e.type === 'group-merge').length, 1);
  assert.equal(w.progress.saveTick, w.tick);
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('分家の二人は葉と小枝を実際に運び、両方の到着後に独立する。片方の到着後からも再現できる', () => {
  const w = crowded(), site = w.groups[0].split;
  assert.ok(distance(site, w.nest) > 0);
  w.characters[3].character.moveCooldown = 6;
  stepWorld(w);
  assert.equal(w.characters[4].character.carrying, 'leaf');
  assert.equal(w.characters[3].character.carrying, 'twig');
  assert.equal(w.nest.leaves, 1.2 - LEAF_BUNDLE);
  assert.equal(w.nest.twigs, 1.2 - LEAF_BUNDLE);
  for (let i = 0; !site.leaf && i < 100; i++) stepWorld(w);
  assert.ok(site.leaf && !site.twig);
  assert.equal(w.nests.length, 1);
  assert.deepEqual(validateWorld(w), { ok: true });
  const restored = bindPrimary(JSON.parse(JSON.stringify(w)));
  stepWorld(w, 6);
  stepWorld(restored, 6);
  assert.deepEqual(w, restored);
  assert.deepEqual(w.characters.map(a => a.groupId), [1, 1, 1, 2, 2]);
  assert.equal(w.nests[1].leaves, LEAF_BUNDLE);
  assert.equal(w.nests[1].twigs, LEAF_BUNDLE);
  assert.equal(w.diary.filter(e => e.type === 'group-split').length, 1);
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('材料不足では分家しない。建設中に場所がふさがれば届いた材料を一度だけ土に戻す', () => {
  const poor = readyToSplit();
  poor.nest.twigs = 0;
  updateGroups(poor);
  assert.equal(poor.groups[0].split, null);
  const w = crowded(), site = w.groups[0].split;
  w.characters[3].character.moveCooldown = 10;
  for (let i = 0; !site.leaf && i < 100; i++) stepWorld(w);
  const tile = tileAt(w, site.x, site.y);
  const fertility = tile.fertility;
  tile.stone = true;
  updateGroups(w);
  updateGroups(w);
  assert.equal(w.groups[0].split, null);
  assert.equal(w.groups.length, 1);
  assert.equal(tile.fertility, fertility + LEAF_BUNDLE * 0.06);
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('独立を中断すると運び終えた小枝の特徴を保ち、置き切れない分だけ土に還す', () => {
  const w = crowded(), site = w.groups[0].split;
  w.nest.materialTraits.branchSpread = 0.9;
  w.characters[4].character.moveCooldown = 10;
  for (let i = 0; !site.twig && i < 100; i++) stepWorld(w);
  assert.ok(site.twig && !site.leaf);
  const tile = tileAt(w, site.x, site.y);
  Object.assign(tile, { stone: true, fertility: 0.4, twigs: 0.9 });
  tile.materialTraits.branchSpread = 0.2;
  updateGroups(w);
  updateGroups(w);
  assert.equal(w.groups[0].split, null);
  assert.equal(tile.twigs, 1);
  assert.ok(Math.abs(tile.materialTraits.branchSpread - (0.9 * 0.2 + 0.1 * 0.9)) < 1e-9);
  assert.ok(Math.abs(tile.fertility - (0.4 + (LEAF_BUNDLE - 0.1) * 0.06)) < 1e-9);
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('一人になった群れは仲間と合流し、空いた寝床の資材は元の場所にだけ残る', () => {
  const w = family(3);
  const second = createGroup(w.population.nextGroupId++);
  const last = w.characters.at(-1);
  last.groupId = second.id;
  w.groups.push(second);
  w.nests.push({ ...structuredClone(w.nest), id: second.id, x: 8, y: 10 });
  updateGroups(w);
  assert.equal(w.groups.length, 1);
  assert.equal(last.groupId, 1);
  assert.equal(w.nests.length, 1);
  assert.equal(w.abandonedNests.length, 1);
  assert.equal(w.abandonedNests[0].x, 8);
  assert.equal(w.abandonedNests[0].leaves, 1.2);
  assert.equal(w.nest.leaves, 1.2);
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('濡れの更新は同じ寝床に一度だけ。移転により古い住所への作業が中断される', () => {
  const w = family(2), [leader, worker] = w.characters;
  const view = actorView(w, leader);
  tileAt(w, w.nest.x, w.nest.y).puddle = 1;
  updateHomeExperience(view);
  updateHomeExperience(actorView(w, worker));
  assert.equal(w.nest.dampExposure, 0.015);
  w.nest.dampExposure = 0.9;
  const target = { x: 19, y: 14 };
  Object.assign(tileAt(w, target.x, target.y), { grass: 0.6, wear: 0, puddle: 0, shallow: 0 });
  w.flowers = []; w.bushes = []; w.trees = [];
  Object.assign(leader.character, target, { target, intent: 'relocate', action: 'relocate' });
  Object.assign(worker.character, { intent: 'nestWork', action: 'nestWork', nestTask: 'fluff',
    target: { x: w.nest.x, y: w.nest.y } });
  assert.ok(completeRelocation(view));
  assert.equal(w.nest, w.nests[0]);
  assert.equal(w.nest.x, target.x);
  assert.equal(worker.character.nestTask, null);
  assert.equal(worker.character.target, null);
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('群れは踏まれて弱った茂みを避けるが、そこが目的地なら到達できる', () => {
  const w = family(2);
  const start = { x: 15, y: 14 }, spot = { x: 16, y: 14 }, end = { x: 17, y: 14 };
  for (const tile of w.tiles) Object.assign(tile, { wear: 0, grass: 0, puddle: 0, shallow: 0 });
  w.bushes = [{ ...spot, reserve: 0.2 }];
  assert.deepEqual(findPath(w, start, end), [spot, end]);
  tileAt(w, spot.x, spot.y).wear = 0.9;
  const before = structuredClone(w);
  const detour = findPath(w, start, end);
  assert.equal(detour.length, 4);
  assert.ok(detour.every(p => distance(p, spot)));
  assert.deepEqual(findPath(w, start, spot), [spot]);
  assert.deepEqual(w, before);
  w.bushes[0].reserve = 0.5;
  assert.deepEqual(findPath(w, start, end), [spot, end]);
});

test('群れに伝わるのは実際に見た食料。仲間の報告より新しい本人の観察が優先される', () => {
  const w = family(2);
  const view = actorView(w, w.characters[1]);
  const report = { x: 11, y: 13, fruit: 2, lastSeen: 397 };
  w.character.memory = [report];
  view.character.memory = [];
  updateGroups(w);
  assert.deepEqual(sharedFood(view), [report]);
  view.character.memory = [{ ...report, fruit: 0, lastSeen: 399 }];
  assert.equal(sharedFood(view)[0].fruit, 0);
  updateGroups(w);
  assert.deepEqual(w.groups[0].foodMemory, []);
});

test('幼体は親に近づき、空腹なら自分で食料を探す。仲間の出来事を自分の夢にはしない', () => {
  const w = family(3), [parent, other, child] = w.characters;
  const view = actorView(w, child);
  child.ageTicks = 12;
  child.parents = [parent.id, other.id];
  Object.assign(child.character, { x: 5, y: 14 });
  stepCharacter(view);
  assert.equal(child.character.intent, 'explore');
  assert.ok(distance(child.character.target, parent.character) < distance(child.character, parent.character));
  Object.assign(child.character, { hunger: 60, path: [], target: null });
  stepCharacter(view);
  assert.equal(child.character.intent, 'forage');
  w.diary.push({ type: 'play', actorId: parent.id, tick: w.tick });
  updatePersonality(view, false);
  assert.equal(child.personality.impression, null);
  updatePersonality(actorView(w, parent), false);
  assert.equal(parent.personality.impression, 'play');
});

test('老体は早めに休み、代謝の大きな個体は空腹が早い。混雑する寝床では回復が遅い', () => {
  const w = family(2), [older, younger] = w.characters;
  older.ageTicks = 10 * TICKS_PER_DAY;
  older.character.energy = younger.character.energy = 35;
  older.traits.metabolism = 0.9;
  younger.traits.metabolism = 0.1;
  stepCharacter(actorView(w, older));
  stepCharacter(actorView(w, younger));
  assert.equal(older.character.intent, 'sleep');
  assert.notEqual(younger.character.intent, 'sleep');
  assert.ok(older.character.hunger > younger.character.hunger);
  const crowded = family(5);
  Object.assign(crowded.character, older.character);
  stepCharacter(actorView(w, older));
  stepCharacter(actorView(crowded, crowded.characters[0]));
  assert.ok(older.character.energy > crowded.character.energy);
});
