import { assertLegacyFieldsEqual, withNeutralGenerations } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

function workingGarden(stage = 'carrying') {
  const world = createWorld({ seed: '落葉分布と途中作業の保持' });
  world.tick = 619; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .58, fertility: .6, grass: .5, shade: 0, wear: 0,
    litter: .17, twigs: .23, puddle: .1, footprints: .2 });
  const branches = [{ parent: -1, direction: 4, length: 1 }, { parent: -1, direction: 0, length: 1 },
    { parent: 1, direction: 7, length: .3, note: '出生順を保つ' }, { parent: 0, direction: 5, length: .7 }];
  world.trees = [{ id: 0, x: 18, y: 12, growth: 1, shape: 1234, vitality: .85,
    exhaustion: .2, fruit: 2.3, branches }];
  world.deadwood = [{ id: 1, x: 4, y: 4, growth: 1, shape: 5, remaining: .4, branches: structuredClone(branches) }];
  world.nextTreeId = 2; world.flowers = []; world.bushes = []; world.seeds = [];
  Object.assign(world.nest, { x: 10, y: 10, leaves: .4, twigs: .7, dampExposure: .12 });
  world.abandonedNests = [{ x: 7, y: 7, leaves: .3, twigs: .5 }];
  Object.assign(world.character, { x: 12, y: 9, previousX: 13, previousY: 9, facing: 'left',
    action: 'walk', intent: 'build', target: { x: 10, y: 9 }, path: [{ x: 11, y: 9 }, { x: 10, y: 9 }],
    carrying: 'leaf', carryingFrom: { x: 14, y: 9 }, materialKind: 'leaf', gatherSource: null,
    cutTarget: null, inspectKind: null, inspectFlowerId: null, actionTicks: 5, moveCooldown: 1,
    hunger: 15, energy: 90, light: 90, wetness: .2, memory: [], experiences: [], lastBuildTick: 600 });
  if (stage === 'building') Object.assign(world.character, { x: 10, y: 9, previousX: 11, previousY: 9,
    facing: 'front', action: 'build', path: [], actionTicks: 23, moveCooldown: 0 });
  world.extra = { unknown: ['版変更で捨てない'] };
  tileAt(world, 17, 11).litter = 0;
  updateShade(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}
const upgraded = world => withNeutralGenerations({ ...structuredClone(world), simulationVersion: SIMULATION_VERSION });

test('旧28の主/予備は枝・落葉・運搬/作業・RNGと原文を版以外すべて保持する（CHECK-63）', () => {
  for (const stage of ['carrying', 'building']) for (const source of ['primary', 'backup']) {
    const old = workingGarden(stage); old.simulationVersion = 28;
    const raw = JSON.stringify(old, null, 1), expected = upgraded(old);
    const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
      : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 28);
    assert.deepEqual(loaded.world, expected, '生木/倒木の枝と全地面・向き・経路・所持・未知項目を含む');
    assert.deepEqual(loadWorld(storage).world, expected, '読み込みで落葉分布を補正しない');
    assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), raw, '初回新版保存も旧原文を残す');
    assert.deepEqual(loadWorld(storage).world, expected);
    assert.equal(loadWorld(storage).migratedFrom, undefined);
  }
});

test('旧28の不正枝を修復せず正常予備へ戻し、未来版主保存は上書きしない', () => {
  const old = workingGarden(); old.simulationVersion = 28;
  const backup = JSON.stringify(old), expected = upgraded(old);
  for (const field of ['trees', 'deadwood']) {
    const broken = structuredClone(old); broken[field][0].branches[2].direction = 8;
    const raw = JSON.stringify(broken), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    assert.equal(loadWorld(memoryStorage({ [SAVE_KEY]: raw })).world, null);
    assert.equal(loadWorld(storage).source, 'backup'); assertLegacyFieldsEqual(loadWorld(storage).world, expected);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.deepEqual(saveWorld(expected, storage), { ok: true }); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
  const future = { ...expected, simulationVersion: SIMULATION_VERSION + 1 }, raw = JSON.stringify(future);
  const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
  assert.deepEqual(loadWorld(storage).world, expected);
  assert.equal(saveWorld(expected, storage).ok, false);
  assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
});

test('実落葉更新と北での組み込みをまたぐ途中再開が連続進行と一致する', () => {
  const initial = workingGarden(), continuous = structuredClone(initial), checkpoints = [];
  const outsideBefore = tileAt(initial, 17, 11).litter;
  for (let offset = 0; offset <= 120; offset++) {
    if ([0, 1, 8, 31].includes(offset)) checkpoints.push({ offset, world: structuredClone(continuous) });
    if (offset < 120) stepWorld(continuous);
  }
  assert.ok(tileAt(checkpoints[1].world, 17, 11).litter > outsideBefore, '最初の環境更新で旧十字外にも実落葉が加わる');
  assert.equal(continuous.stats.nestBuilds, initial.stats.nestBuilds + 1);
  assert.ok(continuous.deadwood[0].remaining < initial.deadwood[0].remaining);
  for (const { offset, world } of checkpoints) {
    const storage = memoryStorage(); assert.deepEqual(saveWorld(world, storage), { ok: true });
    const loaded = loadWorld(storage); assert.equal(loaded.migratedFrom, undefined);
    assert.deepEqual(loaded.world, world);
    stepWorld(loaded.world, 120 - offset);
    assert.deepEqual(loaded.world, continuous, `途中${offset}tickから全状態一致`);
    assert.deepEqual(validateWorld(loaded.world), { ok: true });
  }
});
