import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { WIDTH, HEIGHT, PREVIOUS_WIDTH } from '../../src/core/config.js';
import { saveWorld, loadWorld, restoreWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { enqueueOperation } from '../../src/progression/garden.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { memoryStorage } from '../support/memory-storage.js';
import { previousGarden } from '../support/previous-garden.js';

for (const version of [51, 52]) test(`計算版${version}の移動中の庭を40×30から48×36に一度だけ広げる`, () => {
  const old = previousGarden(createWorld({ seed: 'map-border-resume' }));
  old.simulationVersion = version;
  old.tiles.at(-1).visits = 7;
  stepWorld(old, 6);
  assert.ok(old.character.path.length > 0);
  const raw = JSON.stringify(old), storage = memoryStorage({ [SAVE_KEY]: raw });
  const { world, source } = loadWorld(storage);
  assert.equal(source, 'primary');
  assert.deepEqual([world.width, world.height], [48, 36]);
  assert.deepEqual(previousGarden(world), old, '地形・移動先・記憶・計算版・時刻・乱数を維持');
  assert.deepEqual(validateWorld(world), { ok: true });
  assert.equal(storage.getItem(SAVE_KEY), raw);

  world.tiles.at(-1).visits = 3;
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  assert.equal(storage.getItem(BACKUP_KEY), raw);
  const resumed = loadWorld(storage).world;
  assert.deepEqual(resumed, world, '追加した土地の履歴も再生成しない');
  stepWorld(world, 240); stepWorld(resumed, 240);
  assert.deepEqual(resumed, world);
  assert.ok(resumed.stats.steps > old.stats.steps);
});

test('旧地図の右下で予約した一括給水だけは、再保存後も元の範囲に収まる', () => {
  const old = previousGarden(createWorld());
  old.progress.powers.spread = true;
  const op = { type: 'water', x: 39, y: 29, area: true };
  const reserved = enqueueOperation(old, op);
  assert.equal(reserved.cost, 6);
  const before = structuredClone(old);
  const { world } = restoreWorld(old);
  assert.deepEqual(old, before, '移行元の予約を書き換えない');
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const resumed = loadWorld(storage).world;
  const east = tileAt(resumed, 40, 29), south = tileAt(resumed, 39, 30);
  const moisture = [east.moisture, south.moisture];
  stepWorld(resumed);
  assert.deepEqual(resumed.progress.lastResult, reserved);
  assert.deepEqual([east.moisture, south.moisture], moisture);

  const next = enqueueOperation(resumed, op);
  assert.equal(next.cost, 10);
  stepWorld(resumed);
  assert.deepEqual(resumed.progress.lastResult, next);
  assert.deepEqual([east.moisture, south.moisture], moisture.map(value => value + .2));
});

test('旧地図の検証や拡張が失敗したら、正常な予備から広げる', () => {
  const current = createWorld(), old = previousGarden(current), good = JSON.stringify(old);
  for (const mutate of [
    w => { w.character.memory = [{ x: PREVIOUS_WIDTH, y: 0, fruit: 1, lastSeen: 0 }]; },
    w => { w.tiles.pop(); },
    w => { w.height = HEIGHT; w.tiles = current.tiles.filter((_, i) => i % WIDTH < PREVIOUS_WIDTH); },
    w => {
      for (const [i, tile] of w.tiles.entries()) {
        if (i % w.width === w.width - 1 || i >= w.tiles.length - w.width) tile.terrain = 'water';
      }
      assert.deepEqual(validateWorld(w), { ok: true }, '保存は有効だが、東・南へ歩いて行けない');
    },
  ]) {
    const damaged = structuredClone(old);
    mutate(damaged);
    const raw = JSON.stringify(damaged), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: good });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup', String(mutate));
    assert.deepEqual(loaded.world, current);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), good);
  }
});

test('退出中の蝶と小鳥は現在位置から拡張後の庭の外へ飛ぶ', () => {
  const old = previousGarden(createWorld());
  old.butterflies = [{ x: 39, y: 12 }, { x: 15, y: 29 }].map(({ x, y }, id) => ({
    id, x, y, phase: 'leave', remainingTicks: 0, roamTicks: 0, visitTicks: 0, targetFlowerId: null, lastFlowerId: null,
    destination: id === 0 ? { x: 41, y } : { x, y: 31 },
  }));
  old.butterflyTraffic.nextId = old.butterflies.length;
  // x=22 は拡張によって西端の方が近くなる。
  for (const [x, exit] of [[22, -3], [37, WIDTH + 2]]) {
    old.bird = { phase: 'leave', treeId: 0, x, y: 8, target: { x: 42, y: 8 }, rest: 0, heritage: null, watchUntil: 0 };
    const { world } = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(old) }));
    assert.deepEqual(validateWorld(world), { ok: true });
    assert.deepEqual(world.bird, { ...old.bird, target: { x: exit, y: 8 } });
    assert.deepEqual(world.butterflies, [
      { ...old.butterflies[0], destination: { x: WIDTH + 1, y: 12 } },
      { ...old.butterflies[1], destination: { x: 15, y: HEIGHT + 1 } },
    ]);
    stepWorld(world, 180);
    assert.equal(world.bird, null);
    assert.equal(world.butterflies.length, 0);
  }
});

test('現行の庭は48×36の全セルを必要とし、壊れた拡張保存を正常な予備へ退避しない', () => {
  for (const mutate of [
    world => { world.width -= 1; },
    world => { world.height -= 1; },
    world => { world.tiles.pop(); },
    world => { delete world.tiles[HEIGHT * WIDTH - 1].puddle; },
    world => { world.character.x = WIDTH; },
    world => { world.character.y = HEIGHT; },
  ]) {
    const world = createWorld(), storage = memoryStorage();
    assert.deepEqual(saveWorld(world, storage), { ok: true });
    const normal = storage.getItem(SAVE_KEY);
    mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), normal);
    assert.equal(storage.getItem(BACKUP_KEY), null);
    const raw = JSON.stringify(world), recovery = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: normal });
    assert.equal(loadWorld(recovery).source, 'backup');
    assert.equal(recovery.getItem(SAVE_KEY), raw);
    assert.equal(recovery.getItem(BACKUP_KEY), normal);
  }
});

test('追加領域の端にある植物・経路・記憶を欠損なく保存し再開できる', () => {
  const world = createWorld({ seed: 'map-border-resume' });
  world.trees.push({ ...structuredClone(world.trees[0]), id: world.nextTreeId++, x: WIDTH - 1, y: HEIGHT - 3 });
  world.flowers.push({ ...world.flowers[0], id: world.nextFlowerId++, x: WIDTH - 2, y: HEIGHT - 3 });
  world.bushes.push({ ...world.bushes[0], id: world.nextBushId++, x: WIDTH - 4, y: HEIGHT - 2 });
  world.seeds.push({ x: WIDTH - 2, y: HEIGHT - 2, age: 1 });
  Object.assign(world.character, { x: WIDTH - 2, y: HEIGHT - 1,
    previousX: WIDTH - 3, previousY: HEIGHT - 1, action: 'walk', intent: 'forage',
    target: { x: WIDTH - 1, y: HEIGHT - 3 },
    path: [1, 2, 3].map(step => ({ x: WIDTH - 1, y: HEIGHT - step })) });
  world.character.memory = [{ x: WIDTH - 1, y: HEIGHT - 3, fruit: 2, lastSeen: world.tick }];
  world.character.experiences = [{ kind: 'forage', x: WIDTH - 1, y: HEIGHT - 3,
    strength: 0.5, successes: 2, lastUsed: world.tick, announced: false }];
  const storage = memoryStorage();
  assert.deepEqual(validateWorld(world), { ok: true });
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const resumed = loadWorld(storage).world;
  assert.deepEqual(resumed, world);
  stepWorld(world, 240); stepWorld(resumed, 240);
  assert.deepEqual(resumed, world);
  assert.ok(world.stats.steps > 0);
  assert.deepEqual(validateWorld(world), { ok: true });
});
