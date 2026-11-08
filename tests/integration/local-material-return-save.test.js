import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { updateNestComfort } from '../../src/simulation/ecology.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

// 地形・在庫・採取中の姿勢は制御条件。その後の採取・運搬・返却は実際の固定tickで進める。
function gathering(kind = 'leaf', version = SIMULATION_VERSION) {
  const world = createWorld({ seed: '足元へ戻す材料の保存', season: 'spring' });
  const plant = structuredClone(world.trees[0]);
  world.simulationVersion = version;
  world.tick = 601; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: 0.5, shade: 0, grass: 0.5, puddle: 0, footprints: 0,
    litter: 0, twigs: 0, fertility: 0.3 });
  Object.assign(world.nest, { x: 10, y: 10, dampExposure: 0.71,
    leaves: kind === 'leaf' ? 0 : 1, twigs: kind === 'twig' ? 0 : 1, repairs: 0 });
  world.abandonedNests = [{ x: 2, y: 2, leaves: 0.25, twigs: 0.43 }];
  world.stats.nestMoves = 1;
  const field = kind === 'leaf' ? 'litter' : 'twigs';
  if (kind !== 'leaf' || version < 39) {
    tileAt(world, 12, 10)[field] = 0.48;
    tileAt(world, 11, 10)[field] = 0.9;
  }
  Object.assign(world.character, { x: 12, y: 10, previousX: 12, previousY: 10,
    action: 'gather', intent: 'gather', target: { x: 12, y: 10 }, path: [],
    actionTicks: 11, moveCooldown: 0, hunger: 15, energy: 90, light: 90, wetness: 0,
    carrying: null, carryingFrom: null, materialKind: kind, inspectKind: null,
    memory: [], experiences: [], lastDecisionTick: 601, lastLeisureTick: 601, lastBuildTick: 601 });
  if (kind === 'leaf' && version >= 39) {
    Object.assign(plant, { x: 13, y: 10, vitality: 1 });
    world.trees = [plant];
    world.character.gatherSource = 'tree';
    world.character.gatherTarget = { id: plant.id, x: 13, y: 10 };
  }
  updateNestComfort(world);
  if (version === SIMULATION_VERSION) assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function advanceScenario(world, from, to) {
  for (let index = from + 1; index <= to; index++) {
    if (index === 3) {
      // 運搬先の変更に依存せず、実際に到達した足元を満杯近くにする制御条件。
      const c = world.character, field = c.carrying === 'leaf' ? 'litter' : 'twigs';
      if (c.carrying !== 'leaf' || world.simulationVersion < 39) tileAt(world, c.x, c.y)[field] = 0.9;
      c.hunger = 60;
    }
    stepWorld(world);
  }
}

function carrying(kind = 'leaf', version = SIMULATION_VERSION) {
  const world = gathering(kind, version);
  // 旧12のfixtureは旧版の中心帰路を実際に計画してから保存する。
  world.simulationVersion = version;
  advanceScenario(world, 0, 2);
  assert.equal(world.character.carrying, kind);
  assert.deepEqual(world.character.carryingFrom, { x: kind === 'leaf' && version >= 39 ? 13 : 12, y: 10 });
  if (version < 28) {
    assert.deepEqual(world.character.target, { x: 10, y: 10 });
    assert.deepEqual({ x: world.character.x, y: world.character.y }, { x: 11, y: 10 });
  } else assert.deepEqual(world.character.target, { x: 10, y: 9 });
  assert.equal(world.character.intent, 'build');
  assert.equal(world.stats.materialsGathered, 1);
  assert.ok(loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(world) })).world);
  return world;
}

function asVersion12(world) {
  const previous = structuredClone(world);
  delete previous.deadwood;
  return { ...previous, simulationVersion: 12 };
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('版12の主/予備は運搬中の全状態と原文を保持し、初回保存で旧原文を予備に残す（CHECK-08/14）', () => {
  for (const kind of ['leaf', 'twig']) {
    // 版12と13の項目は同じ。移行中には材料を返さず、過去の遠隔返却も推測しない。
    const previous = asVersion12(carrying(kind, 12)), raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 12);
      assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
      assertLegacyFieldsEqual(asVersion12(loaded.world), previous, '地面・持ち物・採取元・経路・旧居・乱数・履歴を保持');
      assert.deepEqual(validateWorld(loaded.world), { ok: true });
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(loadWorld(storage).world, loaded.world);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw);
      const reference = structuredClone(loaded.world), field = kind === 'leaf' ? 'litter' : 'twigs';
      advanceScenario(loaded.world, 2, 3);
      assert.equal(tileAt(loaded.world, 11, 10)[field], kind === 'leaf' ? 0 : 1, '中断した葉は土へ、枝は在庫へ返す');
      assert.equal(tileAt(loaded.world, 12, 10)[field], tileAt(reference, 12, 10)[field]);
      assert.equal(loaded.world.character.carrying, null);
      assert.deepEqual(validateWorld(loaded.world), { ok: true });
    }
  }
});

test('実採取前・運搬中・返却直前直後の保存再開は連続実行と一致し、材料を二重に返さない', () => {
  for (const kind of ['leaf', 'twig']) {
    const initial = gathering(kind), control = structuredClone(initial), field = kind === 'leaf' ? 'litter' : 'twigs';
    advanceScenario(control, 0, 2);
    const foot = tileAt(control, control.character.x, control.character.y), beforeReturn = structuredClone(control.tiles);
    assert.notEqual(foot, tileAt(control, 12, 10), '採取元から実際に歩いた先で返す');
    advanceScenario(control, 2, 3);
    assert.equal(foot[field], kind === 'leaf' ? 0 : 1);
    assert.ok(Math.abs(foot.fertility - (kind === 'leaf' ? 0.3096 : 0.3036)) < 1e-12);
    assert.ok(Math.abs(tileAt(control, 12, 10)[field] - (kind === 'leaf' ? 0 : 0.32)) < 1e-12);
    for (const [index, tile] of control.tiles.entries()) if (tile !== foot) assert.deepEqual(tile, beforeReturn[index]);
    assert.equal(control.stats.materialsGathered, 1); assert.equal(control.stats.nestBuilds, 0);
    assert.equal(control.character.carrying, null);
    assert.equal(control.character.carryingFrom, null); assert.equal(control.character.materialKind, null);
    const returned = structuredClone(foot);
    advanceScenario(control, 3, 4);
    assert.equal(foot[field], returned[field]); assert.equal(foot.fertility, returned.fertility);
    advanceScenario(control, 4, 120);
    for (const checkpoint of [0, 1, 2, 3]) {
      const world = structuredClone(initial);
      advanceScenario(world, 0, checkpoint);
      const continued = resume(world);
      advanceScenario(continued, checkpoint, 120);
      assert.deepEqual(continued, control, `${kind}: ${checkpoint}tickで保存再開`);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

test('破損した版12の持ち物・採取元・経路を移行で直さず、正常予備と原文を守る', () => {
  const previous = asVersion12(carrying('leaf', 12)), backup = JSON.stringify(previous);
  for (const mutate of [
    world => { world.character.carrying = 'stone'; },
    world => { world.character.carryingFrom.x = world.width; },
    world => { world.character.materialKind = 'stone'; },
    world => { world.character.path[0] = { x: 9, y: 10 }; },
  ]) {
    const broken = structuredClone(previous); mutate(broken);
    const raw = JSON.stringify(broken), alone = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(alone).world, null); assert.equal(alone.getItem(SAVE_KEY), raw);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 12);
    assertLegacyFieldsEqual(asVersion12(loaded.world), previous);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), backup, '破損原文で正常予備を置き換えない');
  }
});

test('未来版の主保存は、版12の予備から再開できても上書きしない', () => {
  const previous = asVersion12(carrying('leaf', 12)), backup = JSON.stringify(previous);
  for (const field of ['version', 'simulationVersion']) {
    const future = carrying(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 12);
    assertLegacyFieldsEqual(asVersion12(loaded.world), previous);
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
