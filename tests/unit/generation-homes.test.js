import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { updateHomeExperience, updateNestComfort, completeRelocation, recordNestRepair,
  neutralArchitecture } from '../../src/simulation/homes.js';
import { materialProfile } from '../../src/simulation/heritage.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≈ ${expected}`);
function garden() {
  const w = createWorld({ seed: '世代の材料と寝床', season: 'spring' });
  w.tick = 600; w.weather = 'sunny';
  for (const tile of w.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: .6,
    moisture: .5, fertility: .4, shade: 0, wear: 0, puddle: 0, litter: 0, twigs: 0 });
  w.trees = []; w.flowers = []; w.bushes = []; w.seeds = []; w.deadwood = [];
  Object.assign(w.nest, { x: 10, y: 10, leaves: .4, twigs: .4, dampExposure: 0 });
  Object.assign(w.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    hunger: 15, energy: 95, light: 95, action: 'explore', intent: 'explore',
    target: null, path: [], carrying: null, carryingFrom: null, materialKind: null,
    carriedTraits: null, fruitHeritage: null, actionTicks: 0, moveCooldown: 0,
    memory: [], experiences: [], lastBuildTick: 600, lastLeisureTick: 600 });
  return w;
}
function act(w, intent, point, ticks) {
  Object.assign(w.character, { ...point, previousX: point.x, previousY: point.y,
    action: intent === 'carry' ? 'eat' : intent, intent, target: { ...point }, path: [], actionTicks: ticks });
  w.tick++; stepCharacter(w);
}

test('CHECK-83: 近くで実際に観測した濡れの方向だけが補修配置へ残る', () => {
  const w = garden();
  tileAt(w, 11, 10).puddle = 1;
  for (let i = 0; i < 30; i++) { w.tick += 20; updateHomeExperience(w); }
  assert.ok(w.nest.architecture.wet[1] > .3);
  assert.equal(w.nest.architecture.wet[0], 0);
  const known = structuredClone(w.nest.architecture.wet);
  w.character.x = 20; tileAt(w, 9, 10).puddle = 1;
  w.tick += 20; updateHomeExperience(w);
  assert.deepEqual(w.nest.architecture.wet, known);
  recordNestRepair(w, 'leaf', { leafWidth: 1, branchSpread: .5 }, .16);
  assert.ok(w.nest.architecture.rim[1] > 0);
  assert.equal(w.nest.architecture.rim[3], 0);
  assert.ok(w.nest.architecture.aspect > .5);
});

test('CHECK-83: 縁の利点には材料の負担があり、材料0では快適さを作らない', () => {
  const w = garden();
  w.nest.architecture.rim.fill(0); updateNestComfort(w); const shallowDry = w.nest.comfort;
  w.nest.architecture.rim.fill(1); updateNestComfort(w);
  assert.ok(w.nest.comfort < shallowDry);
  w.nest.leaves = w.nest.twigs = 2; tileAt(w, 10, 10).puddle = 1;
  w.nest.architecture.rim.fill(0); updateNestComfort(w); const shallowWet = w.nest.comfort;
  w.nest.architecture.rim.fill(1); updateNestComfort(w);
  assert.ok(w.nest.comfort > shallowWet);
  w.nest.leaves = w.nest.twigs = 0; updateNestComfort(w);
  assert.equal(w.nest.comfort, 0);
});

test('CHECK-83: 実地採取した葉の特徴が一束へ移り、組み込みで実受入量を混合する', () => {
  const w = garden(), source = { x: 10, y: 9, leaves: .32, twigs: 0 };
  w.abandonedNests = [source];
  w.character.gatherSource = 'abandonedNest'; source.materialTraits = { leafWidth: 1, branchSpread: .2 };
  w.character.materialKind = 'leaf';
  act(w, 'gather', { x: 10, y: 9 }, 11);
  assert.equal(w.character.carrying, 'leaf');
  close(source.leaves, .16);
  assert.deepEqual(w.character.carriedTraits, source.materialTraits);
  source.materialTraits.leafWidth = 0;
  assert.equal(w.character.carriedTraits.leafWidth, 1, '運搬は採取時の値を保存する');
  const before = w.nest.leaves;
  act(w, 'build', { x: 10, y: 9 }, 23);
  close(w.nest.leaves, before + .16);
  close(w.nest.materialTraits.leafWidth, (before * .5 + .16) / (before + .16));
  assert.equal(w.nest.materialTraits.branchSpread, .5, '葉で枝の特徴を書き換えない');
  assert.equal(w.character.carriedTraits, null);
  assert.equal(w.character.carrying, null);
  assert.ok(w.nest.architecture.rim.some(value => value > 0));
});

test('CHECK-83: 中断した葉は足元の土へ還元し、地上の特徴を混合しない', () => {
  const w = garden(), ground = tileAt(w, 10, 9);
  ground.litter = 0; ground.materialTraits.leafWidth = 0;
  Object.assign(w.character, { carrying: 'leaf', materialKind: 'leaf', carryingFrom: { x: 12, y: 10 },
    carriedTraits: { leafWidth: 1, branchSpread: .5 }, hunger: 60 });
  act(w, 'build', { x: 10, y: 9 }, 23);
  close(ground.litter, 0); close(ground.materialTraits.leafWidth, 0);
  assert.equal(w.character.carriedTraits, null);
  assert.equal(w.nest.leaves, .4);
  close(ground.fertility, .4 + .16 * .06);
});

test('CHECK-83: 移転は形の雛型を継承し、材料と以前の形は旧居へ残す', () => {
  const w = garden();
  Object.assign(w.nest.architecture, { generation: 3, rim: [.1, .8, .2, 0], aspect: .7, weave: .2, wet: [0, .8, 0, 0] });
  w.nest.materialTraits = { leafWidth: .9, branchSpread: .2 };
  w.nest.dampExposure = .8;
  const prior = structuredClone(w.nest), rng = w.rngState;
  Object.assign(w.character, { x: 14, y: 10, intent: 'relocate', target: { x: 14, y: 10 }, path: [] });
  assert.equal(completeRelocation(w), true);
  assert.equal(w.nest.architecture.generation, 4);
  assert.deepEqual(w.nest.architecture.rim, prior.architecture.rim);
  assert.deepEqual(w.nest.architecture.wet, [0, 0, 0, 0]);
  assert.equal(w.nest.leaves + w.nest.twigs, 0);
  assert.deepEqual(w.abandonedNests[0].architecture, prior.architecture);
  assert.deepEqual(w.abandonedNests[0].materialTraits, prior.materialTraits);
  w.nest.architecture.rim[1] = 0;
  assert.equal(w.abandonedNests[0].architecture.rim[1], .8, '旧居の形を参照共有しない');
  assert.equal(w.rngState, rng);
});

test('CHECK-82: 採った実の系統が親木消失後も食事の種へ届く', () => {
  const w = garden();
  const heritage = { family: 1234, generation: 7, leafWidth: .2, branchSpread: .8, height: .4, flowerCluster: .6 };
  w.trees.push({ id: 0, x: 10, y: 10, growth: 1, fruit: 2, heritage });
  act(w, 'forage', { x: 10, y: 10 }, 11);
  assert.equal(w.character.carrying, 'fruit');
  assert.deepEqual(w.character.fruitHeritage, heritage);
  w.trees = [];
  act(w, 'carry', { x: 11, y: 10 }, 23);
  assert.equal(w.seeds.length, 1);
  assert.equal(w.seeds[0].heritage.family, heritage.family);
  assert.equal(w.seeds[0].heritage.generation, 8);
  assert.equal(w.seeds[0].x, 11);
  const changed = ['leafWidth', 'branchSpread', 'height', 'flowerCluster'].filter(key => w.seeds[0].heritage[key] !== heritage[key]);
  assert.ok(changed.length <= 1);
  assert.equal(w.character.fruitHeritage, null);
});

test('CHECK-83: 旧居材の再採取も形質を保持し、空の在庫は復活させない', () => {
  const w = garden();
  w.abandonedNests.push({ x: 10, y: 9, leaves: .16, twigs: 0,
    architecture: neutralArchitecture(), materialTraits: { leafWidth: .1, branchSpread: .9 } });
  Object.assign(w.character, { gatherSource: 'abandonedNest', materialKind: 'leaf' });
  act(w, 'gather', { x: 10, y: 9 }, 11);
  assert.equal(w.abandonedNests.length, 0);
  assert.equal(w.character.carriedTraits.leafWidth, .1);
  assert.equal(materialProfile(tileAt(w, 10, 9)).leafWidth, .5);
});
