import assert from 'node:assert/strict';
import test from 'node:test';
import { care, groundChange } from '../../src/progression/care.js';
import { previewOperation } from '../../src/progression/garden.js';
import { tileAt, neighbors } from '../../src/simulation/spatial.js';
import { createWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';

test('仲間に追従中も共鳴の予告に庭の地形を使い、光の残高や花を変えない', () => {
  const world = createWorld();
  world.progress.powers.resonance = true;
  const flower = world.flowers[0];
  flower.lightReserve = 0;
  const op = { type: 'light', id: flower.id };
  const before = structuredClone(world);
  const preview = previewOperation(actorView(world, world.characters[0]), op);
  assert.equal(preview.ok, true);
  assert.deepEqual(preview, previewOperation(world, op));
  assert.deepEqual(world, before);
});

test('地面の予告は水たまりを先に乾かし、水分・肥沃度・草・踏み固めを範囲内に収める', () => {
  const tile = Object.freeze({ terrain: 'land', moisture: 0.95, puddle: 0.25,
    fertility: 0.95, grass: 0.2, wear: 0.9 });
  assert.deepEqual(groundChange(tile, 'water'), { moisture: 1 });
  assert.deepEqual(groundChange(tile, 'soil'), { fertility: 1 });
  assert.deepEqual(groundChange(tile, 'path'), { grass: 0, wear: 1 });
  const dry = groundChange(tile, 'dry');
  assert.equal(dry.moisture, tile.moisture);
  assert(Math.abs(dry.puddle - 0.05) < 1e-10);
  const next = groundChange({ ...tile, ...dry }, 'dry');
  assert.equal(next.puddle, 0);
  assert(Math.abs(next.moisture - 0.8) < 1e-10);
  assert.equal(groundChange({ ...tile, terrain: 'water' }, 'dry'), null);
});

test('一括手入れの予告は世界を変更せず、池と満水を除いた対象・費用・変化量が実行時と一致する', () => {
  const world = createWorld();
  const { x, y } = world.nest;
  const op = { type: 'water', x, y, area: true };
  world.progress.powers.spread = true;
  const nearby = neighbors(world, x, y);
  for (const point of [op, ...nearby]) {
    Object.assign(tileAt(world, point.x, point.y), { terrain: 'land', moisture: 0.5 });
  }
  tileAt(world, nearby[0].x, nearby[0].y).terrain = 'water';
  tileAt(world, nearby[1].x, nearby[1].y).moisture = 1;
  const before = structuredClone(world);
  const preview = previewOperation(world, op);
  assert.equal(preview.targets.length, nearby.length - 1);
  assert.equal(preview.cost, preview.targets.length * 2);
  assert.deepEqual(world, before);
  assert.deepEqual(care(world, op, true), preview);
  for (const point of [op, ...nearby]) {
    const old = tileAt(before, point.x, point.y);
    const current = tileAt(world, point.x, point.y);
    assert.deepEqual(current, { ...old, ...groundChange(old, op.type) });
  }
});
