import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { withNeutralGenerations } from '../support/generation-fixtures.js';
import { memoryStorage } from './memory-storage.js';

// 廃止した地上葉の7つの保存試験を集約。旧規則で検証してから39へ移す。
const VERSIONS = [9, 16, 17, 25, 28, 31, 33];
const leafSite = { x: 12, y: 10 };
const stages = version => ['walk', 'gather', 'carry-leaf', 'carry-twig', 'carry-fruit', 'inspect',
  ...(version >= 17 ? ['rake', 'heap'] : [])];

function legacyGarden(version, stage = 'walk') {
  const world = createWorld({ seed: `retired-leaves-${version}` });
  world.simulationVersion = version; world.tick = 601; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .58, fertility: .6, grass: .65, shade: 0, wear: 0, visits: 0,
    litter: 0, twigs: .1, puddle: .1, footprints: 0 });
  Object.assign(tileAt(world, leafSite.x, leafSite.y), { litter: .48, visits: 9, wear: .7, footprints: .2 });
  Object.assign(tileAt(world, 30, 22), { litter: 1, fertility: .99 });
  Object.assign(tileAt(world, 29, 22), { litter: 0, fertility: .6 });
  world.trees = [{ id: 0, x: 18, y: 12, growth: 1, shape: 1234, vitality: .85,
    exhaustion: .2, fruit: 2.3 }];
  initializeTreeStructure(world.trees[0]);
  if (version >= 27) world.trees[0].branches.push({ parent: 1, direction: 7, length: .3, note: '出生順' },
    { parent: 0, direction: 5, length: .7 });
  world.deadwood = version >= 14 ? [{ id: 1, x: 4, y: 4, growth: 1, shape: 5, remaining: .4 }] : [];
  for (const wood of world.deadwood) initializeTreeStructure(wood);
  world.nextTreeId = 2; world.bushes = []; world.seeds = [];
  world.flowers = ['sprout', 'bud', 'bloom', 'seed', 'dormant'].map((phase, id) => ({
    lightReserve: 0, id, x: 12 + id, y: 16, kind: 1, phase, progress: [.37, .61, .28, .79, .43][id],
    vitality: .58 + id * .01, reserve: .63 + id * .02,
  }));
  world.nextFlowerId = 5;
  Object.assign(world.nest, { x: 10, y: 9, leaves: .4, twigs: .7, dampExposure: .12 });
  world.abandonedNests = [{ x: 7, y: 7, leaves: .3, twigs: .5 }];
  world.stats.leafHeaps = version >= 17 ? 7 : 0;
  const c = world.character;
  Object.assign(c, { x: 10, y: 10, previousX: 10, previousY: 10, facing: 'right',
    action: 'walk', intent: 'gather', target: { ...leafSite }, path: [{ x: 11, y: 10 }, { ...leafSite }],
    carrying: null, carryingFrom: null, materialKind: 'leaf', gatherSource: null, gatherTarget: null,
    cutTarget: null, inspectKind: null, inspectFlowerId: null, actionTicks: 5, moveCooldown: 1,
    hunger: 15, energy: 90, light: 90, wetness: .2, memory: [], experiences: [], lastBuildTick: 600 });
  if (stage === 'gather' || stage === 'rake') Object.assign(c, { x: 12, previousX: 12, path: [],
    action: stage, intent: stage, actionTicks: 11, moveCooldown: 0 });
  if (stage.startsWith('carry-') || stage === 'heap') {
    const kind = stage === 'heap' ? 'leaf' : stage.slice(6);
    Object.assign(c, { x: 12, previousX: 12, action: kind === 'fruit' ? 'carry' : 'walk',
      intent: stage === 'heap' ? 'heap' : kind === 'fruit' ? 'carry' : 'build',
      carrying: kind, carryingFrom: { ...leafSite }, materialKind: kind === 'fruit' ? null : kind,
      target: { x: 10, y: 9 }, path: [{ x: 11, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 9 }] });
  }
  if (stage === 'inspect') Object.assign(c, { action: 'walk', intent: 'inspect', inspectKind: 'flower',
    inspectFlowerId: version >= 16 ? 0 : null, materialKind: null, target: { x: 12, y: 15 },
    path: [{ x: 11, y: 10 }, { x: 12, y: 10 }, ...[11, 12, 13, 14, 15].map(y => ({ x: 12, y }))] });
  world.extra = { retained: [version, stage, '移行で推測しない'] };
  updateShade(world);
  return world;
}

function expectedCurrent(previous) {
  const expected = withNeutralGenerations({ ...structuredClone(previous), simulationVersion: SIMULATION_VERSION });
  if (previous.simulationVersion < 27) for (const tree of [...expected.trees, ...expected.deadwood]) {
    initializeTreeStructure(tree, { overwrite: true });
  }
  return expected;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined); assert.deepEqual(loaded.world, world);
  return loaded.world;
}

for (const version of VERSIONS) test(`旧${version}の主/予備から葉だけ土へ返し、運搬済み材料と非葉の計画・原文を保つ（CHECK-08/93）`, () => {
  for (const stage of stages(version)) for (const source of ['primary', 'backup']) {
    const previous = legacyGarden(version, stage), raw = JSON.stringify(previous, null, 1);
    const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
      : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(storage), expected = expectedCurrent(previous);
    assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, version);
    assert.deepEqual(loaded.world, expected, `${version}/${stage}: 廃止対象と中立補完以外を保持`);
    assert.ok(loaded.world.tiles.every(tile => tile.litter === 0));
    assert.equal(tileAt(loaded.world, 12, 10).fertility, .6 + .48 * .06);
    assert.equal(tileAt(loaded.world, 30, 22).fertility, 1, '土の上限を越して移送しない');
    assert.equal(tileAt(loaded.world, 29, 22).fertility, .6, '別地点へ葉の量を再配分しない');
    assert.equal(loaded.world.rngState, previous.rngState); assert.equal(loaded.world.tick, previous.tick);
    assert.equal(loaded.world.nest.leaves, previous.nest.leaves);
    assert.equal(loaded.world.abandonedNests[0].leaves, previous.abandonedNests[0].leaves);
    if (['walk', 'gather', 'rake', 'heap'].includes(stage)) {
      assert.equal(loaded.world.character.intent, 'explore'); assert.deepEqual(loaded.world.character.path, []);
    } else assert.deepEqual(loaded.world.character.path, previous.character.path);
    if (stage.startsWith('carry-') || stage === 'heap') {
      assert.equal(loaded.world.character.carrying, previous.character.carrying);
      assert.deepEqual(loaded.world.character.carryingFrom, previous.character.carryingFrom);
    }
    assert.deepEqual(validateWorld(loaded.world), { ok: true });
    assert.deepEqual(loadWorld(storage).world, loaded.world, '読み込みだけで二重還元しない');
    assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), raw, '最初の新版保存で旧原文を保持');
  }
});

test('廃止した計画の解除後と葉/枝/実の運搬途中から再開しても、処理を重複しない（CHECK-93）', () => {
  for (const version of VERSIONS) for (const stage of stages(version)) {
    const previous = legacyGarden(version, stage);
    const initial = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(previous) })).world;
    const direct = structuredClone(initial); stepWorld(direct, 100);
    for (const checkpoint of [0, 1, 19, 40]) {
      const partial = structuredClone(initial); stepWorld(partial, checkpoint);
      const continued = resume(partial); stepWorld(continued, 100 - checkpoint);
      assert.deepEqual(continued, direct, `${version}/${stage}/${checkpoint}`);
      assert.deepEqual(validateWorld(continued), { ok: true });
      assert.ok(continued.tiles.every(tile => tile.litter === 0));
      assert.equal(continued.stats.leafHeaps, initial.stats.leafHeaps, '過去の葉山実績を増やさない');
    }
  }
});

for (const version of VERSIONS) test(`旧${version}の壊れた地面・花・経路を消去で隠さず、正常予備と未来版原文を守る（CHECK-08/93）`, () => {
  const previous = legacyGarden(version, 'carry-leaf'), backup = JSON.stringify(previous);
  const expected = expectedCurrent(previous);
  const mutations = [w => { tileAt(w, 12, 10).litter = -.001; },
    w => { tileAt(w, 12, 10).litter = 1.001; }, w => { tileAt(w, 12, 10).grass = 1.01; },
    w => { w.flowers[0].progress = 1.01; }, w => { delete w.flowers[0].reserve; },
    w => { w.character.path[0] = { x: 3, y: 3 }; }];
  if (version >= 17) mutations.push(w => { w.stats.leafHeaps = -1; });
  if (version >= 27) mutations.push(w => { w.trees[0].branches[2].direction = 8; });
  for (const mutate of mutations) {
    const broken = structuredClone(previous); mutate(broken); const raw = JSON.stringify(broken);
    assert.equal(loadWorld(memoryStorage({ [SAVE_KEY]: raw })).world, null, String(mutate));
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup }), loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.deepEqual(loaded.world, expected);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), backup, '破損主保存を正常予備へ写さない');
  }
  for (const field of ['version', 'simulationVersion']) {
    const future = structuredClone(expected); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.deepEqual(loaded.world, expected);
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
