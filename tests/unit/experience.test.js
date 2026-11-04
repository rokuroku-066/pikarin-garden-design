import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { rememberSuccess, rememberFailure, fadeExperiences, experienceAt } from '../../src/character/experience.js';
import { TICKS_PER_DAY } from '../../src/core/config.js';

function openWorld() {
  const world = createWorld({ seed: '経験の比較' });
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, shade: 0, grass: 0.5 });
  world.trees = [];
  world.character.memory = [];
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    hunger: 50, energy: 90, light: 90, target: null, path: [], action: 'explore' });
  world.tick = 601;
  return world;
}

function addTree(world, x, y, fruit = 3) {
  const tree = { id: world.nextTreeId++, x, y, fruit, growth: 1, vitality: 1, exhaustion: 0, shape: 1 };
  world.trees.push(tree);
  return tree;
}

test('成功を徐々に覚え、記録された回数だけを一度日記に残す', () => {
  const world = openWorld(), point = { x: 10, y: 11 };
  rememberFailure(world, 'forage', point);
  assert.equal(world.character.experiences.length, 0);
  rememberSuccess(world, 'forage', point);
  assert.equal(experienceAt(world, 'forage', point).strength, 0.24);
  for (let i = 0; i < 3; i++) rememberSuccess(world, 'forage', point);
  assert.equal(world.diary.filter(entry => entry.type === 'familiar-place').length, 1);
  assert.match(world.diary.at(-1).text, /4回/);
  for (let i = 0; i < 10; i++) rememberSuccess(world, 'forage', point);
  assert.equal(world.diary.filter(entry => entry.type === 'familiar-place').length, 1);
  assert.equal(experienceAt(world, 'forage', point).successes, 14);
});

test('使わない経験は12日で半減し、弱い経験を忘れ、種類ごとの上限を保つ', () => {
  const world = openWorld(), point = { x: 5, y: 5 };
  world.tick = 0;
  rememberSuccess(world, 'forage', point);
  for (let tick = 20; tick <= TICKS_PER_DAY * 12; tick += 20) {
    world.tick = tick; fadeExperiences(world);
  }
  assert.ok(Math.abs(experienceAt(world, 'forage', point).strength - 0.12) < 1e-10);
  for (let tick = 20; tick <= TICKS_PER_DAY * 25; tick += 20) {
    world.tick += 20; fadeExperiences(world);
  }
  assert.equal(experienceAt(world, 'forage', point), undefined);
  for (const kind of ['forage', 'sunbathe']) {
    for (let x = 0; x < 32; x++) rememberSuccess(world, kind, { x, y: 4 });
    assert.equal(world.character.experiences.filter(item => item.kind === kind).length, 6);
  }
  assert.equal(world.character.experiences.length, 12);
});

test('同じ資源でも採集経験が通い先に作用し、強い空腹では近い実を優先する', () => {
  const base = openWorld();
  const near = addTree(base, 10, 11), familiar = addTree(base, 12, 10);
  const experienced = structuredClone(base), hungry = structuredClone(base);
  for (const world of [experienced, hungry]) {
    for (let i = 0; i < 5; i++) rememberSuccess(world, 'forage', familiar);
  }
  hungry.character.hunger = 85;
  for (const world of [base, experienced, hungry]) stepCharacter(world);
  assert.deepEqual(base.character.target, { x: near.x, y: near.y });
  assert.deepEqual(experienced.character.target, { x: familiar.x, y: familiar.y });
  assert.deepEqual(hungry.character.target, { x: near.x, y: near.y });
});

test('日光浴の経験より現在の日当たりを優先し、木陰が増えると場所を替える', () => {
  const world = openWorld(), point = { x: 10, y: 11 };
  for (const tile of world.tiles) tile.shade = 0.6;
  world.tiles[11 * world.width + 10].shade = 0;
  world.tiles[10 * world.width + 11].shade = 0;
  world.character.light = 20;
  for (let i = 0; i < 5; i++) rememberSuccess(world, 'sunbathe', point);
  stepCharacter(world);
  assert.deepEqual(world.character.target, point);
  Object.assign(world.character, { target: null, path: [], action: 'explore' });
  world.tiles[11 * world.width + 10].shade = 0.8;
  stepCharacter(world);
  assert.deepEqual(world.character.target, { x: 11, y: 10 });
});

test('実を採れた時だけ学び、空の採集先では経験が弱まる', () => {
  const world = openWorld(), tree = addTree(world, 10, 10);
  Object.assign(world.character, { action: 'forage', intent: 'forage', target: { x: 10, y: 10 }, actionTicks: 11 });
  stepCharacter(world);
  assert.equal(experienceAt(world, 'forage', tree).successes, 1);
  tree.fruit = 0;
  Object.assign(world.character, { carrying: null, carryingFrom: null, action: 'forage', intent: 'forage',
    target: { x: 10, y: 10 }, path: [], actionTicks: 11 });
  stepCharacter(world);
  const item = experienceAt(world, 'forage', tree);
  assert.equal(item.successes, 1);
  assert.ok(Math.abs(item.strength - 0.24 * 0.45) < 1e-12);
});

test('日光浴は実際の回復8以上で一回だけ学び、暗闇での滞在では学ばない', () => {
  const world = openWorld();
  Object.assign(world.character, { action: 'sunbathe', intent: 'sunbathe', target: { x: 10, y: 10 },
    light: 20, hunger: 10, actionTicks: 0 });
  stepWorld(world, 40);
  const item = experienceAt(world, 'sunbathe', world.character);
  assert.equal(item.successes, 1);
  assert.ok(world.character.sunbathGain >= 8);
  stepWorld(world, 40);
  assert.equal(item.successes, 1);
  const dark = openWorld(); dark.tick = 1801;
  Object.assign(dark.character, { action: 'sunbathe', intent: 'sunbathe', target: { x: 10, y: 10 }, light: 20 });
  stepCharacter(dark);
  assert.equal(dark.character.experiences.length, 0);
});
