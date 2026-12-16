import test from 'node:test';
import assert from 'node:assert/strict';

import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';

function memory(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
}
function resume(world) {
  const storage = memory(); assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

function garden({ growth = 1, children = true } = {}) {
  const world = createWorld({ seed: 'branch-save-controlled', season: 'spring', climate: 'mild' });
  world.tick = 601; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, moisture: .58, fertility: .9,
    grass: .6, shade: 0, wear: 0, visits: 0, puddle: .2, footprints: 0, litter: 0, twigs: 0 });
  world.trees = [{ id: 0, x: 14, y: 10, shape: 5, growth, fruit: 0, vitality: .95, exhaustion: .05 }];
  world.nextTreeId = 8; world.flowers = []; world.bushes = []; world.seeds = [];
  initializeTreeStructure(world.trees[0]);
  if (children) world.trees[0].branches.push({ parent: 1, direction: 1, length: .3, extra: ['保持'] },
    { parent: 0, direction: 3, length: .2 });
  world.deadwood = [{ id: 7, x: 5, y: 5, shape: 3, growth: 1, remaining: .4 }];
  initializeTreeStructure(world.deadwood[0]);
  world.deadwood[0].branches.push({ parent: 0, direction: 5, length: .7 }, { parent: 1, direction: 7, length: .4 });
  Object.assign(world.nest, { x: 10, y: 10, leaves: 2.4, twigs: 2.4, repairs: 9, dampExposure: .12 });
  world.abandonedNests = [];
  Object.assign(world.character, { x: 8, y: 10, previousX: 8, previousY: 10, action: 'rest', intent: 'explore',
    target: null, path: [], facing: 'right', actionTicks: 0, hunger: 15, energy: 90, light: 90, wetness: .2,
    moveCooldown: 0, carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, cutTarget: null,
    inspectKind: null, inspectFlowerId: null, memory: [], lastLeisureTick: world.tick, lastBuildTick: world.tick,
    experiences: [], sunbathGain: 0, sunbathRecorded: false });
  updateShade(world); updateNestComfort(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}
function cutting() {
  const world = garden();
  // 伐採を継続できる実条件として、足場近くの食料木を残す。
  for (const [id, y] of [[1, 8], [2, 12]]) {
    const food = { id, x: 12, y, shape: id + 7, growth: 1, fruit: 4, vitality: 1, exhaustion: .1 };
    initializeTreeStructure(food); world.trees.push(food);
  }
  world.nest.twigs = 0; updateNestComfort(world); updateShade(world);
  Object.assign(world.character, { x: 11, y: 10, previousX: 11, previousY: 10,
    action: 'chop', intent: 'chop', target: { x: 11, y: 10 }, path: [], facing: 'right', actionTicks: 47,
    materialKind: 'twig', cutTarget: { id: 0, x: 14, y: 10 } });
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

test('新しい枝の出生順・追加情報を保存し、不正な親・方向・長さ・上限を補正せず拒否する（CHECK-60）', () => {
  const current = garden();
  for (const tree of [current.trees[0], current.deadwood[0]]) tree.branches.push(
    { parent: 1, direction: 2, length: 0 }, { parent: 0, direction: 6, length: 1 });
  assert.deepEqual(resume(current), current, '親順へ並べ直さず出生順と未知フィールドを保持');
  const invalid = [
    ['欠落', t => { delete t.branches; }], ['配列以外', t => { t.branches = {}; }],
    ['主枝不足', t => { t.branches.length = 1; }], ['7節', t => { t.branches.push({ parent: 0, direction: 0, length: .1 }); }],
    ['節が非object', t => { t.branches[2] = null; }], ['主枝順', t => { t.branches.reverse(); }],
    ['成長量との不一致', t => { t.branches[0].length = .9; }],
    ['子が主枝', t => { t.branches[2].parent = -1; }], ['自己参照', t => { t.branches[2].parent = 2; }],
    ['未来親', t => { t.branches[2].parent = 5; }], ['深さ3', t => { t.branches[4].parent = 2; }],
    ['小数親', t => { t.branches[2].parent = .5; }], ['方向範囲外', t => { t.branches[2].direction = 8; }],
    ['負方向', t => { t.branches[2].direction = -1; }], ['小数方向', t => { t.branches[2].direction = 1.5; }],
    ['負長', t => { t.branches[2].length = -.01; }],
    ['過長', t => { t.branches[2].length = 1.01; }], ['長さ欠落', t => { delete t.branches[2].length; }],
    ['兄弟方向重複', t => { const siblings = t.branches.filter(branch => branch.parent === 0);
      siblings[1].direction = siblings[0].direction; }],
    ['片側3子', t => { t.branches[4].parent = 0; }],
    ['未成熟の親', t => { t.growth = .9; t.branches[0].length = .9; t.branches[1].length = .9; }],
  ];
  const backup = JSON.stringify(current, null, 1);
  for (const group of ['trees', 'deadwood']) for (const [name, mutate] of invalid) {
    const broken = structuredClone(current); mutate(broken[group][0]);
    const before = structuredClone(broken), raw = JSON.stringify(broken);
    assert.equal(validateWorld(broken).ok, false, `${group}/${name}`); assert.deepEqual(broken, before);
    assert.equal(loadWorld(memory({ [SAVE_KEY]: raw })).world, null);
    const storage = memory({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup }), loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.deepEqual(loaded.world, current);
    assert.equal(saveWorld(broken, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
  for (const length of [NaN, Infinity, -Infinity]) {
    const broken = structuredClone(current); broken.trees[0].branches[2].length = length;
    assert.equal(validateWorld(broken).ok, false, 'JSON変換前にも有限値を検査');
  }
});

test('主枝の完成・子枝の出生・伸長途中の再開は実環境更新と全状態が一致する（CHECK-60）', () => {
  for (const initial of [garden({ growth: .999, children: false }), garden()]) {
    const direct = structuredClone(initial); stepWorld(direct, 180);
    assert.ok(direct.trees[0].branches.length > 2, '実更新で子枝が存在することまで確認');
    if (initial.trees[0].branches.length > 2) {
      assert.ok(direct.trees[0].branches[2].length > initial.trees[0].branches[2].length);
      assert.deepEqual(direct.trees[0].branches[2].extra, initial.trees[0].branches[2].extra);
    }
    for (const checkpoint of [19, 20, 69]) {
      const point = structuredClone(initial); stepWorld(point, checkpoint);
      const continued = resume(point); stepWorld(continued, 180 - checkpoint);
      assert.deepEqual(continued, direct); assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

test('実伐採・枝の運搬と組込み・倒木の風化途中を再開しても履歴と材料を重複しない（CHECK-60）', () => {
  const initial = cutting(), control = structuredClone(initial), tree = control.trees[0];
  const branches = structuredClone(tree.branches);
  stepWorld(control);
  assert.equal(control.stats.treesFelled, initial.stats.treesFelled + 1);
  assert.equal(control.character.carrying, 'twig'); assert.ok(!control.trees.some(t => t.id === 0));
  const wood = control.deadwood.find(t => t.id === 0);
  assert.deepEqual(wood.branches, branches); assert.notEqual(wood.branches, tree.branches);
  assert.ok(wood.branches.every((branch, i) => branch !== tree.branches[i]));
  stepWorld(control, 179);
  assert.equal(control.stats.treesFelled, initial.stats.treesFelled + 1);
  assert.equal(control.stats.nestBuilds, initial.stats.nestBuilds + 1);
  assert.ok(control.deadwood.find(t => t.id === 7).remaining < initial.deadwood[0].remaining);
  assert.deepEqual(control.deadwood.find(t => t.id === 7).branches, initial.deadwood[0].branches);
  for (const checkpoint of [0, 1, 40, 90]) {
    const point = structuredClone(initial); stepWorld(point, checkpoint);
    const continued = resume(point); stepWorld(continued, 180 - checkpoint);
    assert.deepEqual(continued, control); assert.deepEqual(validateWorld(continued), { ok: true });
  }
});
