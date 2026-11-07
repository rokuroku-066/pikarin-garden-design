import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateGarden } from '../../src/simulation/ecology.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

const dropSite = { x: 11, y: 11 }; // fixture の固定shapeは南東の陸地を選ぶ。
const fallenAt = world => tileAt(world, dropSite.x, dropSite.y);

function nursery(climate = 'mild') {
  const world = createWorld({ seed: `bush-litter-save-${climate}`, climate, season: 'winter' });
  world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.seeds = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: 0.7,
    moisture: 0.68, fertility: 1, shade: 0, wear: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  world.bushes = [{ id: 0, x: 10, y: 10, kind: 2, shape: 0xf2345678,
    growth: 1, vitality: 1, reserve: 0.65, phase: 'dormant', progress: 0.4 }];
  world.nextBushId = 1;
  Object.assign(world.nest, { x: 7, y: 10, leaves: 0, twigs: 0, comfort: 0.18, dampExposure: 0 });
  Object.assign(world.character, { x: 7, y: 10, previousX: 7, previousY: 10, action: 'explore', intent: 'explore',
    target: null, path: [], memory: [], experiences: [], carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, hunger: 10, energy: 95, light: 90, wetness: 0,
    actionTicks: 0, moveCooldown: 0, lastDecisionTick: 0, lastLeisureTick: 0, lastBuildTick: 0 });
  return world;
}

function version9(world) {
  const previous = structuredClone(world);
  delete previous.deadwood;
  return { ...previous, simulationVersion: 9 };
}

function previousState(climate) {
  const world = nursery(climate);
  world.tick = 720;
  Object.assign(world.bushes[0], { growth: 0.8, vitality: 0.4, reserve: 0.41, phase: 'bloom' });
  Object.assign(tileAt(world, 10, 10), { litter: 0.23, wear: 0.2, fertility: 0.7 });
  Object.assign(world.nest, { dampExposure: 0.61, leaves: 0.37, twigs: 0.28, repairs: 4 });
  world.abandonedNests = [{ x: 2, y: 2, leaves: 0.36, twigs: 0.41 }];
  Object.assign(world.stats, { nestMoves: 1, nestBuilds: 4, materialsGathered: 7, inspections: 6 });
  Object.assign(world.character, { x: 7, y: 12, previousX: 7, previousY: 12,
    action: 'walk', intent: 'inspect', inspectKind: 'bush', target: { x: 7, y: 10 }, lastLeisureTick: 720 });
  world.character.path = findPath(world, world.character, world.character.target);
  return version9(world);
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

function advanceGarden(world, count) {
  for (let i = 0; i < count; i++) { world.tick += 20; updateGarden(world); }
}

test('版9の主/予備を全状態・原文・初回予備を保持して移行し、過去の葉を補わない（CHECK-08/23）', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const previous = previousState(climate), raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source);
      assert.equal(loaded.migratedFrom, 9);
      assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
      assertLegacyFieldsEqual(version9(loaded.world), previous, '材料・葉量・観察・旧居・乱数を含め版以外は同じ');
      assert.equal(tileAt(loaded.world, 10, 10).litter, 0.23, '低い健全さから過去の落葉を推測しない');
      assert.deepEqual(validateWorld(loaded.world), { ok: true });
      assert.deepEqual(loadWorld(storage).world, loaded.world);
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw);
      const continuous = structuredClone(loaded.world);
      stepWorld(continuous, 600);
      stepWorld(loaded.world, 230);
      const resumed = resume(loaded.world);
      stepWorld(resumed, 370);
      assert.deepEqual(resumed, continuous);
      assert.deepEqual(validateWorld(resumed), { ok: true });
    }
  }
});

test('壊れた版9を補完で隠さず、未来版の主保存と旧版の正常予備を保護する', () => {
  const previous = previousState('mild');
  for (const mutate of [
    world => { world.bushes[0].vitality = -0.01; },
    world => { tileAt(world, 10, 10).litter = 1.01; },
    world => { delete world.nest.dampExposure; },
    world => { world.character.inspectKind = 'unknown'; },
  ]) {
    const broken = structuredClone(previous); mutate(broken);
    const raw = JSON.stringify(broken), storage = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(storage).world, null, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), null);
  }
  const raw = JSON.stringify({ ...previous, simulationVersion: SIMULATION_VERSION + 1 });
  const backup = JSON.stringify(previous), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
  const loaded = loadWorld(storage);
  assert.equal(loaded.source, 'backup');
  assert.equal(loaded.migratedFrom, 9);
  assertLegacyFieldsEqual(version9(loaded.world), previous);
  assert.equal(saveWorld(loaded.world, storage).ok, false);
  assert.equal(storage.getItem(SAVE_KEY), raw);
  assert.equal(storage.getItem(BACKUP_KEY), backup);
});

test('衰弱・葉の回復・枯死直前と直後から再開しても、落葉と分解の進行は一致する', () => {
  for (const stage of ['declining', 'recovering', 'withering']) {
    const initial = nursery();
    if (stage === 'recovering') {
      initial.config.season = 'summer'; initial.bushes[0].vitality = 0.2;
    } else if (stage === 'withering') {
      initial.bushes[0].reserve = 0.00001; tileAt(initial, 10, 10).wear = 1;
    }
    const continuous = structuredClone(initial);
    advanceGarden(continuous, 40);
    if (stage === 'recovering') assert.equal(fallenAt(continuous).litter, 0);
    else assert.ok(fallenAt(continuous).litter > 0);
    if (stage === 'withering') {
      assert.equal(continuous.bushes.length, 0);
      assert.equal(continuous.stats.bushesWithered, 1);
    }
    for (const checkpoint of [0, 1, 20]) {
      const interrupted = structuredClone(initial);
      advanceGarden(interrupted, checkpoint);
      const resumed = resume(interrupted);
      advanceGarden(resumed, 40 - checkpoint);
      assert.deepEqual(resumed, continuous, `${stage}/${checkpoint}`);
      assert.deepEqual(validateWorld(resumed), { ok: true });
    }
  }
});

test('木も既存材料もない場所で南縁の実落葉を拾い、歩いて運び寝床を補修し、途中再開で重複しない', () => {
  const initial = nursery();
  assert.ok(initial.tiles.every(tile => tile.litter === 0), '準備前に既存の葉在庫を持ち込まない');
  // 先に季節と庭だけを進め、材料を直接足さずに茂みの衰えと分解から落葉を得る。
  for (let i = 0; i < 200 && fallenAt(initial).litter < 0.24; i++) advanceGarden(initial, 1);
  assert.ok(fallenAt(initial).litter >= 0.24);
  assert.equal(initial.trees.length, 0);
  // 34では落ちた後の葉が隣へ移り得る。実採取源は下のcarryingFromで南縁を直接確かめる。
  assert.equal(initial.nest.leaves, 0);
  initial.character.lastLeisureTick = initial.tick;
  const world = structuredClone(initial), checkpoints = new Map();
  let elapsed = 0;
  for (; elapsed < 120 && world.stats.nestBuilds === 0; elapsed++) {
    const beforeLitter = fallenAt(world).litter, beforeGathered = world.stats.materialsGathered;
    stepWorld(world);
    const c = world.character;
    if (world.stats.materialsGathered > beforeGathered) {
      assert.equal(world.stats.materialsGathered, 1);
      assert.equal(c.carrying, 'leaf');
      assert.deepEqual(c.carryingFrom, dropSite);
      assert.ok(fallenAt(world).litter < beforeLitter, '実際に落ちた南縁から取り去る');
    }
    const moment = c.intent === 'gather' && c.path.length ? 'gather-walk'
      : c.action === 'gather' && c.actionTicks === 11 ? 'gather-before-pickup'
        : c.intent === 'build' && c.path.length ? 'carry-walk'
          : c.action === 'build' && c.actionTicks === 23 ? 'build-before-completion' : null;
    if (moment && !checkpoints.has(moment)) checkpoints.set(moment, { elapsed: elapsed + 1, world: structuredClone(world) });
  }
  assert.equal(world.stats.nestBuilds, 1);
  assert.equal(world.stats.materialsGathered, 1);
  assert.equal(world.nest.repairs, 1);
  assert.equal(world.nest.leaves, 0.16);
  assert.ok(world.stats.steps >= 10, '南縁までと寝床までの往復を実際に歩く');
  assert.equal(world.character.carrying, null);
  assert.deepEqual([...checkpoints.keys()].sort(), ['build-before-completion', 'carry-walk', 'gather-before-pickup', 'gather-walk']);
  for (const [label, checkpoint] of checkpoints) {
    const resumed = resume(checkpoint.world);
    stepWorld(resumed, elapsed - checkpoint.elapsed);
    assert.deepEqual(resumed, world, label);
  }
  const after = resume(world), continuous = structuredClone(world);
  stepWorld(after, 20); stepWorld(continuous, 20);
  assert.deepEqual(after, continuous);
  assert.equal(after.stats.nestBuilds, 1, '完了後の保存で材料を再び加算しない');
  assert.deepEqual(validateWorld(after), { ok: true });
});
