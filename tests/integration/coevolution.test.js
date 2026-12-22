import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { chooseFlower, POLLINATION_TICKS, updatePollinators } from '../../src/simulation/pollinators.js';
import { coevolutionDetail, flowerPreference, frogHabitat, inheritPreference, midgeDensity,
  updateCoevolution } from '../../src/simulation/coevolution.js';
import { releaseFlowerSeeds } from '../../src/simulation/dispersal.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { socialCandidates } from '../../src/character/social-plans.js';
import { addCoevolution } from '../../src/rendering/coevolution.js';
import { drawButterfly } from '../../src/rendering/emergence.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';
import { flowerLightGarden } from '../support/flower-light-fixtures.js';

function resume(w) {
  const store = memoryStorage();
  assert.deepEqual(saveWorld(w, store), { ok: true });
  return loadWorld(store).world;
}

function meadow() {
  const w = createWorld();
  w.tick = 600;
  w.flowers.length = 2;
  for (const [i, f] of w.flowers.entries()) {
    Object.assign(f, { x: 5 + i * 6, y: 7, phase: 'bloom', vitality: 1, reserve: 1, progress: .3 });
    Object.assign(f.heritage, { color: i ? '#ff9588' : '#9ddfff', branchSpread: .8, flowerCluster: .9, bloomTime: 'any' });
  }
  w.butterflyTraffic.nextArrivalTick = w.tick;
  updatePollinators(w);
  Object.assign(w.butterflies[0], { x: 8, y: 7 });
  Object.assign(w.coevolution.visitor, { color: '#ff9588', spread: .8 });
  return w;
}

test('同じ距離の花でも蝶の好む色と形、蜜を分け合う小虫の密度で行き先が変わる', () => {
  const w = meadow(), [a, b] = w.flowers, visitor = w.coevolution.visitor;
  const choose = () => chooseFlower(w, w.butterflies[0], [a, b]);
  assert.equal(choose(), b);
  visitor.color = a.heritage.color;
  assert.equal(choose(), a);
  a.heritage.color = b.heritage.color = visitor.color;
  a.heritage.branchSpread = .2;
  assert.equal(choose(), b);
  visitor.spread = .2;
  assert.equal(choose(), a);
  Object.assign(a, { x: 14 });
  Object.assign(b, { x: 16 });
  w.butterflies[0].x = 15;
  b.heritage.branchSpread = a.heritage.branchSpread;
  w.coevolution.patches[0].midges = 1;
  assert.equal(choose(), b);
  w.coevolution.patches[0].midges = 0;
  assert.equal(choose(), a);
});

test('滞在を終えた花が種を多く残し、そこで次に飛来する蝶の好みが変わる。雨なら中断する', () => {
  const w = meadow(), [first, target] = w.flowers;
  Object.assign(w.butterflies[0], { x: target.x, y: target.y, targetFlowerId: target.id, lastFlowerId: first.id,
    phase: 'flower', visitTicks: POLLINATION_TICKS - 1, destination: null, roamTicks: 0 });
  const saved = resume(w), rain = structuredClone(w);
  rain.weather = 'rain';
  stepWorld(w);
  stepWorld(rain);
  assert.deepEqual(w, stepWorld(saved));
  assert.equal(rain.flowers[1].pollination, 0);
  assert.equal(rain.coevolution.patches[0].visits, 0);
  assert.equal(w.coevolution.patches[0].visits, 1);
  assert.deepEqual(w.coevolution.patches.slice(1), rain.coevolution.patches.slice(1));
  assert.equal(target.pollination, 1);
  assert.equal(target.pollen.id, first.id);
  const ctx = { fillRect() {} };
  const before = structuredClone(w);
  drawButterfly(ctx, w.butterflies[0], w, 12, 120);
  assert.match(coevolutionDetail(w, target), /蝶/);
  assert.deepEqual(before, w);
  for (const garden of [w, rain]) inheritPreference(garden, 1, target);
  assert.notDeepEqual(w.coevolution.visitor, rain.coevolution.visitor);
  target.phase = 'seed';
  assert.equal(releaseFlowerSeeds(w, target), 3);
  assert.equal(target.reserve, 1 - 3 * .008);
  assert.ok(w.flowerSeeds.every(s => s.parents[0] === target.id && s.parents[1] === first.id));
});

test('本人と仲間が眺めた花色が注光と手で運ぶ種の選択に影響し、別の群れの好みは使わない', () => {
  const w = flowerLightGarden();
  w.rngState = 36;
  const [a] = w.flowers;
  a.heritage = { color: '#9ddfff' };
  const b = { ...a, x: 6, id: w.nextFlowerId++, heritage: { color: '#ff9588' } };
  w.flowers.push(b);
  const neutral = structuredClone(w);
  stepCharacter(neutral);
  assert.equal(neutral.character.lightTarget.id, a.id);
  w.personality.flowerVisits = [{ id: 2, color: b.heritage.color, visits: 1 }];
  const favorite = structuredClone(w);
  stepCharacter(favorite);
  assert.equal(favorite.character.lightTarget.id, b.id);
  assert.equal(neutral.rngState, favorite.rngState);
  Object.assign(w.nest, { x: 11, y: 11 });
  w.social.learned.home = [2, 3, 4];
  w.flowerSeeds = [a, b].map((f, i) => ({ x: 9 + 2 * i, y: 10, age: 0, flight: 0,
    kind: 0, id: i, heritage: f.heritage }));
  const seed = () => socialCandidates(w).find(candidate => candidate.task.kind === 'pick').task.seedId;
  assert.equal(seed(), 1);
  const learning = structuredClone(w);
  learning.social.learned.home = [];
  const picked = () => socialCandidates(learning).find(candidate => candidate.task.kind === 'pick')?.task;
  const [memory] = learning.personality.flowerVisits;
  Object.assign(memory, { x: b.x, y: b.y });
  assert.equal(picked(), undefined);
  memory.visits++;
  assert.equal(picked().seedId, 1);
  const site = picked().site;
  assert.equal(Math.abs(site.x - b.x) + Math.abs(site.y - b.y), 1);
  const peer = structuredClone(w.characters[0]);
  peer.id++;
  w.characters.push(peer);
  delete w.personality.flowerVisits;
  assert.ok(flowerPreference(w, b) > flowerPreference(w, a));
  assert.equal(seed(), 1);
  peer.groupId++;
  assert.equal(seed(), 0);
});

test('開花で小虫が増え、カエルの採食で減り、シラサギのいる岸を次のカエルが避ける', () => {
  const w = createWorld();
  const i = w.tiles.findIndex(t => t.shore);
  const shore = { x: i % w.width, y: Math.floor(i / w.width) };
  const flower = w.flowers[0];
  Object.assign(flower, shore, { phase: 'bloom', vitality: 1 });
  const update = () => { w.tick += 20; updateCoevolution(w); };
  for (let j = 0; j < 20; j++) update();
  const full = midgeDensity(w, shore);
  assert.ok(full > .15 && frogHabitat(w, shore) > 1);
  for (let visit = 0; visit < 2 && !w.coevolution.heron; visit++) {
    if (visit) {
      w.outings.guest = null;
      for (let j = 0; j < 8; j++) update();
    }
    w.outings.guest = { kind: 'frog', ...shore, from: shore, since: w.tick, moved: w.tick };
    for (let j = 0; j < 11 && !w.coevolution.heron; j++) update();
  }
  assert.ok(midgeDensity(w, shore) < full);
  assert.ok(w.coevolution.heron);
  const bird = w.coevolution.heron;
  assert.equal(tileAt(w, bird.x, bird.y).terrain, 'water');
  assert.equal(frogHabitat(w, shore), 0);
  const saved = resume(w);
  for (const tile of [8, 12]) {
    const objects = [];
    addCoevolution(objects, w, tile, tile === 8 ? 0 : 1000);
    assert.ok(objects.some(o => o.kind === 'heron'));
    for (const object of objects) object.draw({ fillRect() {} });
  }
  assert.deepEqual(saved, w);
  assert.deepEqual(stepWorld(saved, 520), stepWorld(w, 520));
  assert.notEqual(w.coevolution.heron?.since, bird.since);
});

test('蝶の好み・小虫の密度・シラサギの時刻と場所が整合しない保存を拒否する', () => {
  const w = meadow();
  assert.deepEqual(validateWorld(w), { ok: true });
  for (const change of [
    s => { s.visitor.id++; }, s => { s.visitor.color = 'red'; }, s => { s.patches.pop(); },
    s => { s.patches[3].spread = -1; }, s => { s.patches[5].midges = 2; },
    s => { s.patches[2].visits = 1; }, s => { s.patches[0].feeding = NaN; },
    s => { s.heron = { x: 0, y: 0, since: w.tick }; },
    s => { s.heron = { x: 23, y: 6, since: w.tick + 20 }; },
  ]) {
    const bad = structuredClone(w);
    change(bad.coevolution);
    assert.equal(validateWorld(bad).ok, false, String(change));
  }
});
