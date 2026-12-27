import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { CAMPFIRE_TICKS, fireSiteAvailable, isWarming } from '../../src/simulation/campfire.js';
import { distance, findPath, tileAt } from '../../src/simulation/spatial.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tryGatherFirewood } from '../../src/character/campfire.js';
import { emotion } from '../../src/character/personality.js';
import { LEAF_BUNDLE } from '../../src/character/plant-leaves.js';
import { memoryStorage, saveWorld, loadWorld } from '../support/memory-storage.js';
import { storyGarden } from '../support/story-garden.js';

function until(world, condition, limit = 100) {
  for (let i = 0; i < limit && !condition(); i++) stepWorld(world);
  assert.ok(condition(), world.tick + ' tick で ' + condition);
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  return loadWorld(storage).world;
}

function place(c, x, y) {
  Object.assign(c, { x, y, previousX: x, previousY: y, action: 'explore', intent: 'explore',
    target: null, path: [], moveCooldown: 0, actionTicks: 0 });
}

function evening() {
  const w = createWorld();
  w.tick = 1100;
  place(w.character, 36, 25);
  tileAt(w, 37, 25).twigs = .32;
  return w;
}

test('石の輪と草木や寝床の間隔を斜めも含めて測り、大樹では広げる', () => {
  const w = evening(), site = { x: 36, y: 25 };
  const available = () => fireSiteAvailable(w, site);
  assert.ok(available());
  for (const [items, dx, dy] of [
    ['trees', 1, 1], ['trees', 3, 2], ['nests', 2, 1], ['abandonedNests', 2, 2],
    ['settlements', 3, 1], ['bushes', 2, 1], ['deadwood', 2, 0], ['flowers', 1, 1], ['foodCaches', 1, 0],
  ]) {
    w[items].push({ x: site.x + dx, y: site.y + dy });
    assert.equal(available(), false, items);
    w[items].pop();
  }
  const tree = { x: site.x + 4, y: site.y };
  w.trees.push(tree);
  assert.ok(available());
  tree.giant = 1;
  assert.equal(available(), false);
  tree.x = site.x + 7;
  assert.ok(available());
  tileAt(w, site.x - 1, site.y + 1).plume = { kind: 'gold', age: 8 };
  assert.equal(available(), false);
  assert.equal(fireSiteAvailable(w, { x: 0, y: 25 }), false);
});

test('木に囲まれて空き地がなければ焚火の採集を始めず、小枝も乱数もそのままにする', () => {
  const w = evening();
  for (const dx of [-4, 0, 4]) for (const dy of [-4, 0, 4]) {
    w.trees.push({ x: w.character.x + dx, y: w.character.y + dy });
  }
  const before = structuredClone(w);
  assert.equal(tryGatherFirewood(w, assert.fail), false);
  assert.deepEqual(w, before);
});

test('点火直前に斜め隣に木があれば一束を戻し、燃焼中なら再開後も火を消す', () => {
  const w = evening(), c = w.character;
  until(w, () => c.action === 'lightFire' && c.actionTicks === 15);
  const burning = stepWorld(structuredClone(w));
  const { x, y } = c.fireTarget;
  const block = garden => Object.assign(garden.trees[0], { x: x + 1, y: y + 1 });
  block(w);
  const tile = tileAt(w, c.x, c.y), before = tile.twigs;
  stepWorld(w);
  assert.equal(w.lastCampfireTick, null);
  assert.equal(c.carrying, null);
  assert.equal(tile.twigs, before + LEAF_BUNDLE);
  assert.ok(burning.campfire);
  block(burning);
  const copy = resume(burning);
  stepWorld(burning);
  assert.equal(burning.campfire, null);
  assert.notEqual(burning.character.intent, 'warmByFire');
  assert.equal(burning.lastCampfireTick, burning.tick - 1);
  assert.deepEqual(stepWorld(copy), burning);
});

test('小枝一束を拾い、運び、点火して暖まる。途中の保存と通し実行で庭と乱数が一致する', () => {
  const w = evening(), c = w.character, copies = [];
  const source = tileAt(w, 37, 25);
  until(w, () => c.action === 'gather' && c.actionTicks === 6);
  assert.deepEqual(c.target, { x: 37, y: 25 });
  assert.ok(c.fireTarget && !w.campfire);
  const twigs = source.twigs;
  copies.push(resume(w));
  until(w, () => c.intent === 'lightFire');
  assert.equal(c.carrying, 'twig');
  assert.equal(w.stats.materialsGathered, 1);
  assert.equal(source.twigs, twigs - LEAF_BUNDLE);
  assert.equal(c.action, 'walk');
  copies.push(resume(w));
  until(w, () => c.action === 'lightFire' && c.actionTicks === 15);
  assert.equal(c.carrying, 'twig');
  assert.equal(w.campfire, null);
  copies.push(resume(w));
  const site = c.fireTarget;
  stepWorld(w);
  assert.deepEqual(w.campfire, { ...site, litTick: w.tick });
  assert.equal(distance(c, site), 2);
  assert.equal(c.carrying, null);
  assert.equal(w.stats.nestBuilds, 0);
  assert.ok(isWarming(w, c));
  assert.equal(emotion(w), null);
  const energy = c.energy;
  copies.push(resume(w));
  stepWorld(w, CAMPFIRE_TICKS - 1);
  assert.ok(c.energy > energy && isWarming(w, c));
  stepWorld(w);
  assert.equal(w.campfire, null);
  assert.notEqual(c.intent, 'warmByFire');
  assert.equal(w.diary.filter(e => e.type === 'campfire').length, 1);
  assert.equal(w.diary.some(e => e.type === 'campfire-join'), false);
  assert.equal(c.fireTarget, null);
  for (const copy of [...copies, evening()]) assert.deepEqual(stepWorld(copy, w.tick - copy.tick), w);
});

test('採集前に小枝がなくなれば空振り、点火前の雨なら運んだ一束を足元に戻す', () => {
  const empty = evening();
  until(empty, () => !!empty.character.fireTarget);
  tileAt(empty, 37, 25).twigs = 0;
  stepWorld(empty);
  assert.equal(empty.character.fireTarget, null);
  assert.equal(empty.stats.materialsGathered, 0);

  const w = evening(), c = w.character;
  until(w, () => c.action === 'lightFire');
  const tile = tileAt(w, c.x, c.y), before = tile.twigs;
  w.weather = 'rain';
  stepWorld(w);
  assert.equal(tile.twigs, before + LEAF_BUNDLE);
  assert.equal(c.carrying, null);
  assert.equal(c.fireTarget, null);
  assert.equal(w.lastCampfireTick, null);
  assert.equal(w.diary.some(e => e.type === 'campfire'), false);
});

function together() {
  const { world: w } = storyGarden();
  w.tick += 1250;
  w.campfire = { x: 37, y: 25, litTick: w.tick };
  w.lastCampfireTick = w.tick;
  w.friends.nextPlay = w.tick + 200;
  const [a, b, c] = w.characters.map(a => a.character);
  place(a, 35, 25);
  Object.assign(a, { intent: 'warmByFire', action: 'warmByFire', target: { x: 35, y: 25 },
    facing: 'right', lastDecisionTick: w.tick });
  place(b, 41, 25);
  place(c, 37, 21);
  return w;
}

test('通りがかった二人が別の席まで歩き、到着して初めて一緒に囲む。雨で全員が離れる', () => {
  const w = together(), [host, walker, passer] = w.characters;
  const litTick = w.campfire.litTick;
  const c = walker.character, point = { x: 40, y: 26 };
  Object.assign(c, { intent: 'social', action: 'walk', target: point, path: findPath(w, c, point) });
  walker.social.task = { kind: 'stroll', target: point, index: 0, stops: [point, { x: 42, y: 26 }], detour: null };
  stepWorld(w);
  assert.equal(walker.social.task, null);
  assert.equal(walker.social.walks.lastDay, 0);
  assert.equal(w.diary.some(e => e.type === 'campfire-join'), false);
  assert.ok(w.characters.every(a => a.character.intent === 'warmByFire'));
  assert.equal(new Set(w.characters.map(a => JSON.stringify(a.character.target))).size, 3);
  assert.ok([walker, passer].every(a => a.character.path.length
    && !a.character.path.some(p => !distance(p, w.campfire))));
  const copy = resume(w);
  until(w, () => w.characters.every(a => isWarming(w, a.character)));
  assert.deepEqual(w.characters.map(a => a.character.facing), ['right', 'left', 'front']);
  assert.deepEqual(stepWorld(copy, w.tick - copy.tick), w);
  assert.equal(w.diary.filter(e => e.type === 'campfire-join').length, 2);
  host.character.hunger = 50;
  stepWorld(w);
  assert.ok(!isWarming(w, host.character) && isWarming(w, c));
  w.weather = 'rain';
  stepWorld(w);
  assert.equal(w.campfire, null);
  assert.ok(w.characters.every(a => a.character.intent !== 'warmByFire'));
  assert.equal(w.lastCampfireTick, litTick);
});

test('遠くの子や仕事中の子は合流せず、満席ではほかの子の席を取らない', () => {
  const w = together(), visitor = w.characters[1], c = visitor.character;
  const step = () => stepCharacter(actorView(w, visitor));
  place(c, 42, 25);
  step();
  assert.notEqual(c.intent, 'warmByFire');
  place(c, 41, 25);
  Object.assign(c, { action: 'forage', intent: 'forage', target: { x: 41, y: 25 } });
  step();
  assert.equal(c.intent, 'forage');
  place(c, 41, 25);
  for (const [x, y] of [[39, 25], [37, 23], [37, 27]]) {
    const other = structuredClone(w.characters[0]);
    other.id = w.characters.length + 1;
    Object.assign(other.character, { x, y, target: { x, y } });
    w.characters.push(other);
  }
  step();
  assert.notEqual(c.intent, 'warmByFire');
});

test('小枝が余っていても一晩に一か所だけ。燃えている間にも就寝を優先する', () => {
  const { world: w } = storyGarden();
  w.tick += 1100;
  w.friends.nextPlay = w.tick + 300;
  tileAt(w, 16, 14).twigs = .96;
  stepWorld(w);
  assert.equal(w.characters.filter(a => a.character.fireTarget).length, 1);
  until(w, () => !!w.campfire);
  const litTick = w.lastCampfireTick;
  const maker = w.characters.find(a => isWarming(w, a.character));
  maker.character.energy = 20;
  stepWorld(w);
  assert.equal(maker.character.intent, 'sleep');
  assert.ok(w.campfire);
  stepWorld(w, CAMPFIRE_TICKS + 60);
  assert.equal(w.campfire, null);
  assert.equal(w.lastCampfireTick, litTick);
  assert.ok(w.characters.every(a => !a.character.fireTarget && a.character.intent !== 'warmByFire'));
});

test('席への移動中に雨が降れば合流の記録を残さず、火の上の道も再び通れる', () => {
  const w = together(), fire = w.campfire;
  assert.equal(findPath(w, w.character, fire), null);
  stepWorld(w);
  assert.ok(w.characters[1].character.path.length);
  w.weather = 'rain';
  stepWorld(w);
  assert.equal(w.campfire, null);
  assert.ok(w.characters.every(a => a.character.intent !== 'warmByFire'));
  assert.ok(findPath(w, w.character, fire));
  assert.equal(w.diary.some(e => e.type === 'campfire-join'), false);
});
