import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { MAX_FLOWERS, TICKS_PER_DAY } from '../../src/core/config.js';
import { carriedSeeds } from '../../src/simulation/actors.js';
import { updateTravellingSeed, releaseFlowerSeeds, MAX_FLOWER_SEEDS } from '../../src/simulation/dispersal.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { enqueueOperation, previewOperation } from '../../src/progression/operations.js';
import { stepSocialTask } from '../../src/character/social-plans.js';

function garden() {
  const w = createWorld();
  w.tick = 10;
  const parent = w.flowers[0];
  w.trees = [];
  w.bushes = [];
  w.flowers = [];
  w.progress.unlocked.bloom = true;
  for (const tile of w.tiles) Object.assign(tile, { terrain: 'land', grass: 1, shallow: 0, wear: 0 });
  Object.assign(w.character, { x: 3, y: 0, path: [{ x: 4, y: 0 }], action: 'walk', intent: 'explore' });
  w.flowerSeeds.push({ id: w.nextFlowerSeedId++, x: 3, y: 0, flight: 0, age: 240, kind: 0,
    heritage: { ...parent.heritage }, parents: [parent.id] });
  return w;
}

const update = (w, moved = true) => updateTravellingSeed(w, w.characters[0], moved);
const collect = seed => ({ type: 'collect', kind: 'flower', id: seed.id, x: seed.x, y: seed.y });
function stop(w, x = 4, y = 0) {
  w.tick++;
  Object.assign(w.character, { x, y, path: [] });
  update(w, false);
}

test('地図端で踏んだ一粒を待ち時間も保ち、手持ち・乱数・由来を変えずに草の多い隣へ落とす', () => {
  const w = garden(), [a] = w.characters;
  const rng = w.rngState, original = structuredClone(w.flowerSeeds[0]);
  a.character.carrying = 'twig';
  update(w, false);
  assert.equal(a.travellingSeed, undefined);
  update(w);
  update(w, false);
  assert.equal(a.travellingSeed.id, 0);
  assert.equal(carriedSeeds(w), 1);
  assert.equal(w.flowerSeeds.length, 0);
  assert.equal(previewOperation(w, collect(original)).ok, false);
  tileAt(w, 5, 0).stone = true;
  tileAt(w, 3, 0).grass = 0.1;
  stop(w);
  assert.equal(w.rngState, rng);
  assert.equal(a.character.carrying, 'twig');
  assert.equal(carriedSeeds(w), 0);
  assert.deepEqual(w.flowerSeeds, [{ ...original, x: 4, y: 1,
    journey: { actorId: 1, tick: 10, from: { x: 3, y: 0 }, landedTick: 11 } }]);
  assert.equal(previewOperation(w, collect(original)).ok, false, '移送前の場所では採取できない');
  assert.equal(enqueueOperation(w, collect(w.flowerSeeds[0])).ok, true);
  stepWorld(w);
  assert.equal(w.flowerSeeds.length, 0);
  assert.equal(w.progress.seeds.at(-1).journey, undefined);
});

test('同じ場所に複数の種があっても、予約、手植え、飛行中、旅の済んだ種を残す', () => {
  const w = garden(), [a] = w.characters, [seed] = w.flowerSeeds;
  const other = structuredClone(a);
  other.id = 2;
  other.social.task = { kind: 'pick', seedId: 0, site: { x: 5, y: 0 } };
  w.characters.push(other);
  for (const fields of [{ plantedBy: 'player' }, { plantedBy: 'pikarin' }, { firstGift: true }, { flight: 20 },
    { journey: { actorId: 2, tick: 5, from: { x: 1, y: 0 }, landedTick: 8 } }]) {
    w.flowerSeeds.push({ ...seed, id: w.nextFlowerSeedId++, ...fields });
  }
  update(w);
  assert.equal(a.travellingSeed, undefined);
  w.flowerSeeds.push({ ...seed, id: 7 }, { ...seed, id: 6 });
  w.nextFlowerSeedId = 8;
  update(w);
  update(w);
  assert.equal(a.travellingSeed.id, 6);
  assert.equal(w.flowerSeeds.length, 7);
  stop(w);
  assert.deepEqual([w.flowerSeeds.at(-1).x, w.flowerSeeds.at(-1).y], [4, 1], '仲間がまく場所を避ける');
});

test('空き地がなければ足元へ。出発点での中断は記録せず、移動中に光に還ればその場へ返す', () => {
  const w = garden();
  update(w);
  const death = structuredClone(w);
  for (const tile of w.tiles) tile.grass = 0;
  tileAt(w, 4, 0).stone = tileAt(w, 3, 1).stone = tileAt(w, 2, 0).stone = true;
  stop(w, 3, 0);
  assert.equal(w.flowerSeeds.length, 1);
  assert.equal(w.flowerSeeds[0].journey, undefined);
  const [a] = death.characters;
  a.ageTicks = a.lifespan - 1;
  Object.assign(a.character, { x: 4, moveCooldown: 2, path: [{ x: 5, y: 0 }] });
  stepWorld(death);
  assert.equal(death.characters.length, 0);
  assert.equal(death.flowerSeeds.length, 1);
  const [seed] = death.flowerSeeds;
  assert.equal(seed.journey.landedTick, death.population.history[0].deathTick);
  assert.deepEqual([seed.id, seed.x, seed.y], [0, 4, 0]);
});

test('手で拾い直した種は、まく場所がなくて足元に戻っても元の旅を開花に結びつけない', () => {
  const w = garden();
  update(w);
  stop(w);
  const [seed] = w.flowerSeeds;
  Object.assign(w.character, { x: seed.x, y: seed.y, actionTicks: 20 });
  w.social.task = { kind: 'pick', seedId: seed.id, target: { x: seed.x, y: seed.y }, site: { x: 7, y: 7 } };
  stepSocialTask(w, { needsCare: () => false, start: () => false, finish() {} });
  assert.equal(w.social.task, null);
  assert.equal(w.flowerSeeds.length, 1);
  assert.equal(w.flowerSeeds[0].journey, undefined);
});

test('遠くの株が上限まで増えても種は同じ隣の草に落ちる', () => {
  const w = garden();
  update(w);
  const full = structuredClone(w);
  full.flowers = Array.from({ length: MAX_FLOWERS }, (_, i) => ({ x: i % w.width, y: 5 + Math.floor(i / w.width) }));
  stop(w);
  stop(full);
  assert.equal(w.flowerSeeds[0].x, 5);
  assert.deepEqual(w.flowerSeeds, full.flowerSeeds);
});

test('毛についている種も総数に含め、種房から余分に放たない', () => {
  const w = garden();
  const [seed] = w.flowerSeeds;
  for (let i = 1; i < MAX_FLOWER_SEEDS; i++) w.flowerSeeds.push({ ...seed, id: w.nextFlowerSeedId++ });
  update(w);
  const source = { phase: 'seed', reserve: 1 };
  assert.equal(releaseFlowerSeeds(w, source), 0);
  assert.equal(source.reserve, 1);
  stop(w);
  assert.equal(w.flowerSeeds.length, MAX_FLOWER_SEEDS);
  assert.equal(new Set(w.flowerSeeds.map(s => s.id)).size, MAX_FLOWER_SEEDS);
});

test('同じ庭で実際に毛が種を運んで咲かせるまで、刻みを変えてもすべての状態が一致する', () => {
  const a = createWorld(), b = createWorld();
  // 最初に花を咲かせるのは、庭で生まれた子のこともある。
  const bloomed = () => a.characters.some(actor => actor.seedBloom);
  while (a.tick < 9 * TICKS_PER_DAY && !bloomed()) stepWorld(a);
  assert.ok(bloomed());
  assert.deepEqual(stepWorld(b, a.tick), a);
});
