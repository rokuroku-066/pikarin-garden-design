import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

// 雨宿りと花の位置だけを整えた制御世界。以後は環境更新を含む実tickで進める。
function sheltered(climate = 'mild', elapsed = 79) {
  const world = createWorld({ seed: `rain-inspection-save-${climate}`, climate, season: 'spring' });
  world.tick = 600; world.weather = 'rain';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.5, moisture: 0.6, fertility: 0.6, shade: 0, wear: 0, visits: 0,
    puddle: 0.2, footprints: 0, litter: 0, twigs: 0 });
  world.trees = [{ x: 10, y: 10 }, { x: 12, y: 11 }, { x: 13, y: 9 }]
    .map((point, id) => ({ ...point, id, growth: 1, vitality: 1, exhaustion: 0, fruit: 3, shape: id + 1 }));
  world.nextTreeId = 8;
  world.deadwood = [
    { id: 7, x: 5, y: 5, shape: 0xffffffff, growth: 0.8, remaining: 0.4 },
    { id: 3, x: 5, y: 5, shape: 0, growth: 0.2, remaining: 0.9 },
  ];
  world.bushes = []; world.seeds = [];
  world.flowers = [{ lightReserve: 0, id: 0, x: 13, y: 10, kind: 0, phase: 'bloom',
    progress: 0.4, vitality: 1, reserve: 0.65 }];
  world.nextFlowerId = 1;
  Object.assign(world.nest, { x: 4, y: 4, leaves: 0.8, twigs: 0.7, comfort: 0.6, dampExposure: 0.41 });
  world.abandonedNests = [{ x: 6, y: 4, leaves: 0.3, twigs: 0.2 }];
  world.stats.nestMoves = 1;
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10, facing: 'front',
    action: 'shelter', intent: 'shelter', target: { x: 10, y: 10 }, path: [], actionTicks: elapsed,
    lastLeisureTick: 0, lastBuildTick: 600, lastDecisionTick: 600 - elapsed, moveCooldown: 0,
    hunger: 15, energy: 90, light: 90, wetness: 0.1, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, memory: [], experiences: [] });
  updateShade(world);
  initializeFixtureBranches(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function asVersion14(world) {
  return { ...structuredClone(world), simulationVersion: 14 };
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('版14の主/予備は版だけを更新し、倒木の順序・既存経路・全状態と原文を保持する（CHECK-08/31）', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const previous = asVersion14(sheltered(climate));
    Object.assign(previous.character, { action: 'walk', intent: 'explore', actionTicks: 4,
      target: { x: 14, y: 10 }, path: [11, 12, 13, 14].map(x => ({ x, y: 10 })) });
    const raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 14);
      assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
      assertLegacyFieldsEqual(asVersion14(loaded.world), previous, '版以外の既存項目を追加・削除・補正しない');
      assert.deepEqual(loaded.world.deadwood.map(wood => wood.id), [7, 3], '枯死順をID順に並べ替えない');
      assert.deepEqual(validateWorld(loaded.world), { ok: true });
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(loadWorld(storage).world, loaded.world, '読み込みで乱数・計画を変えない');
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw, '初回保存でも旧原文を予備に残す');
      assert.equal(loadWorld(storage).migratedFrom, undefined);
      const before = structuredClone(loaded.world);
      stepWorld(loaded.world);
      assert.deepEqual({ x: loaded.world.character.x, y: loaded.world.character.y }, previous.character.path[0]);
      assert.deepEqual(loaded.world.character.path, previous.character.path.slice(1));
      const continued = resume(loaded.world);
      stepWorld(continued, 79); stepWorld(before, 80);
      assert.deepEqual(continued, before);
    }
  }
  const older = asVersion14(sheltered());
  older.simulationVersion = 13; older.deadwood = 'unknown-in-version-13';
  const loaded = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(older) }));
  assert.equal(loaded.migratedFrom, 13);
  assert.deepEqual(loaded.world.deadwood, [], '旧13以前の未知項目は従来どおり初期化する');
  assert.deepEqual(validateWorld(loaded.world), { ok: true });
});

test('休息80/160直前から実歩行・到着・20tick完了をまたぐ保存再開が全状態一致する', () => {
  for (const elapsed of [79, 159]) {
    const initial = sheltered('mild', elapsed), world = structuredClone(initial);
    const checkpoints = new Map([['rest', { offset: 0, world: structuredClone(world) }]]);
    for (let offset = 1; offset <= 50; offset++) {
      stepWorld(world);
      const c = world.character;
      const stage = c.intent === 'inspect'
        ? c.action === 'walk' ? (c.x === 10 && c.y === 10 ? 'planned' : 'walking')
          : c.actionTicks === 0 ? 'arrived' : c.actionTicks === 7 ? 'observing'
            : c.actionTicks === 19 ? 'finishing' : null
        : world.stats.inspections === initial.stats.inspections + 1 ? 'completed' : null;
      if (stage && !checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
      if (stage === 'completed') break;
    }
    assert.deepEqual([...checkpoints.keys()], ['rest', 'planned', 'walking', 'arrived', 'observing', 'finishing', 'completed']);
    const continuous = structuredClone(initial); stepWorld(continuous, 80);
    assert.equal(continuous.stats.inspections, initial.stats.inspections + 1);
    assert.ok(continuous.stats.steps > initial.stats.steps);
    assert.ok(continuous.character.wetness > initial.character.wetness);
    assert.ok(continuous.deadwood[0].remaining < initial.deadwood[0].remaining, '実環境更新も保存再開へ含める');
    for (const [stage, checkpoint] of checkpoints) {
      const continued = resume(checkpoint.world);
      stepWorld(continued, 80 - checkpoint.offset);
      assert.deepEqual(continued, continuous, `${elapsed + 1}/${stage}: 世界・経路・乱数・一度だけの完了`);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

test('雨の観察中断の直前・直後を保存しても再開で完了や再選択を重複しない', () => {
  for (const [label, change] of [
    ['濡れの境界', world => { world.character.wetness = 0.849; }],
    ['対象の消失', world => { world.flowers = []; }],
    ['木陰の消失', world => { world.trees = []; updateShade(world); }],
  ]) {
    const world = sheltered(); stepWorld(world);
    assert.equal(world.character.intent, 'inspect');
    for (let tick = 0; tick < 20 && world.character.path.length; tick++) stepWorld(world);
    assert.equal(world.character.action, 'inspect');
    change(world);
    const before = resume(world), initialInspections = world.stats.inspections;
    stepWorld(world); stepWorld(before);
    assert.notEqual(world.character.intent, 'inspect', label);
    assert.equal(world.stats.inspections, initialInspections, label);
    assert.deepEqual(before, world, `${label}: 中断直前から一致`);
    const after = resume(world);
    stepWorld(world, 50); stepWorld(after, 50);
    assert.deepEqual(after, world, `${label}: 中断直後から一致`);
    assert.equal(after.stats.inspections, initialInspections, '未完了の観察は集計しない');
    assert.deepEqual(validateWorld(after), { ok: true });
  }
});

test('破損14の倒木・経路を移行で隠さず、未来版の主保存と正常な旧予備を保護する', () => {
  const previous = asVersion14(sheltered()), backup = JSON.stringify(previous);
  for (const mutate of [
    world => { delete world.deadwood; },
    world => { world.deadwood[0].remaining = 0; },
    world => { world.deadwood[0].id = world.trees[0].id; },
    world => { world.character.wetness = 1.01; },
    world => { world.character.path = [{ x: 12, y: 10 }]; },
  ]) {
    const broken = structuredClone(previous); mutate(broken);
    const raw = JSON.stringify(broken), alone = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(alone).world, null, String(mutate));
    assert.equal(alone.getItem(SAVE_KEY), raw);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup }), loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 14);
    assertLegacyFieldsEqual(asVersion14(loaded.world), previous);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), backup, '破損した主保存を正常な予備へ写さない');
  }
  for (const field of ['version', 'simulationVersion']) {
    const future = sheltered(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 14);
    assertLegacyFieldsEqual(asVersion14(loaded.world), previous);
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
