import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { WIDTH, HEIGHT } from '../../src/core/config.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

test('現行版は40×30の全セルを必要とし、壊れた拡張保存を正常な予備へ退避しない', () => {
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
