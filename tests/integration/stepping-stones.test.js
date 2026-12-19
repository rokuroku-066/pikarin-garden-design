import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { enqueueOperation, previewOperation } from '../../src/progression/garden.js';
import { decodeBackup } from '../../src/persistence/backup.js';
import { BACKUP_KEY, SAVE_KEY, loadWorld, saveWorld, validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

const stones = [16, 17, 18, 19, 20].map(x => ({ type: 'stone', x, y: 14 }));
const goal = { x: 21, y: 14 };

function wetPath() {
  const world = createWorld();
  for (const tile of world.tiles) Object.assign(tile, { grass: 0, wear: 0 });
  for (const { x, y } of stones) Object.assign(tileAt(world, x, y), { puddle: 1, moisture: 1 });
  return world;
}

test('手入れの予告と再判定で池・乾いた場所・重複・残高不足の飛び石を除き、水分と花を残す', () => {
  const world = wetPath();
  const water = world.tiles.findIndex(tile => tile.terrain === 'water');
  const pond = { type: 'stone', x: water % world.width, y: Math.floor(water / world.width) };
  const shallow = { type: 'stone', x: 13, y: 14 };
  tileAt(world, shallow.x, shallow.y).shallow = 0.6;
  const snapshot = structuredClone(world);
  for (const point of [pond, { type: 'stone', ...goal }, { type: 'stone', x: -1, y: 14 }]) {
    assert.equal(enqueueOperation(world, point).ok, false);
  }
  assert.equal(previewOperation(world, shallow).cost, 3);
  assert.deepEqual(world, snapshot);
  for (const point of [shallow, shallow, ...stones]) assert(enqueueOperation(world, point).ok);
  stepWorld(world);
  assert.equal(world.progress.today['飛び石を置く'], '-18000000');
  assert.equal(previewOperation(world, shallow).ok, false);
  for (const { x, y } of [shallow, ...stones]) {
    assert.deepEqual(tileAt(world, x, y), { ...tileAt(snapshot, x, y), stone: true });
  }
  assert.deepEqual(world.flowers, snapshot.flowers);
  const other = { type: 'stone', x: 11, y: 14 };
  tileAt(world, other.x, other.y).puddle = 1;
  assert.match(enqueueOperation(world, other).reason, /光/);
  const stale = wetPath();
  enqueueOperation(stale, stones[0]);
  tileAt(stale, 16, 14).puddle = 0;
  stepWorld(stale);
  assert.equal(stale.progress.lastResult.ok, false);
  assert.equal(stale.progress.today['飛び石を置く'], undefined);
});

test('石のある道を通って実際に到着した最初の近道だけを記録し、途中の再開と通し実行が一致する', () => {
  const world = wetPath(), c = world.character;
  assert.equal(findPath(world, c, goal).length, 8);
  for (const stone of stones) enqueueOperation(world, stone);
  stepWorld(world);
  const start = { x: c.x, y: c.y };
  const path = findPath(world, c, goal);
  assert.equal(path.length, 6);
  Object.assign(c, { target: goal, intent: 'explore', action: 'walk', path, moveCooldown: 0 });
  stepWorld(world);
  assert.deepEqual(c.shortcut, { x: 16, y: 14, savedSteps: 2 });
  assert.equal(tileAt(world, 16, 14).footprints, 0);
  assert.equal(world.records.memories.length, 0);
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const resumed = loadWorld(storage).world;
  stepWorld(world, 15);
  stepWorld(resumed, 15);
  assert.deepEqual(resumed, world);
  assert.equal(c.x, goal.x);
  assert.equal(world.records.memories[0].type, 'stone-crossing');
  Object.assign(c, { target: start, action: 'walk', path: findPath(world, c, start) });
  stepWorld(world, 18);
  assert.equal(world.records.memories.filter(item => item.type === 'stone-crossing').length, 1);
  tileAt(world, 16, 14).stone = 1;
  assert.equal(validateWorld(world).ok, false);
});

test('同じ道で2匹が同時に近道しても、先に到着した子の一度だけを記録する', () => {
  const world = wetPath();
  for (const stone of stones) enqueueOperation(world, stone);
  stepWorld(world);
  const c = world.character;
  Object.assign(c, { target: goal, intent: 'explore', action: 'walk', path: findPath(world, c, goal), moveCooldown: 0 });
  const other = structuredClone(world.characters[0]);
  other.id = world.population.nextId++;
  other.origin = 'visitor';
  world.population.arrivals++;
  world.characters.push(other);
  stepWorld(world);
  assert.ok(c.shortcut && other.character.shortcut);
  c.moveCooldown++;
  stepWorld(world, 15);
  assert.deepEqual(validateWorld(world), { ok: true });
  stepWorld(world);
  assert.ok(!c.shortcut && !other.character.shortcut);
  const memories = world.records.memories.filter(e => e.type === 'stone-crossing');
  assert.deepEqual(memories.map(e => e.actorId), [other.id]);
});

test('飛び石の予約時に保存した主保存・予備・書き出しから同じ進行を再現する', async () => {
  const current = wetPath();
  stepWorld(current, 5);
  assert.ok(enqueueOperation(current, stones[0]).ok);
  const raw = JSON.stringify(current);
  const storage = memoryStorage({ [SAVE_KEY]: raw });
  const restored = loadWorld(storage);
  assert.equal(restored.source, 'primary');
  assert.deepEqual(restored.world, current);
  assert.equal(storage.getItem(SAVE_KEY), raw);
  assert.deepEqual((await decodeBackup(new Blob([raw]))).world, current);
  assert.deepEqual(loadWorld(memoryStorage({ [BACKUP_KEY]: raw })).world, current);
  stepWorld(current, 500);
  stepWorld(restored.world, 500);
  assert.deepEqual(restored.world, current);
  assert.deepEqual(saveWorld(restored.world, storage), { ok: true });
  assert.equal(storage.getItem(BACKUP_KEY), raw);
});
