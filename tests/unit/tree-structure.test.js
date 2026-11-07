import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateEnvironment, updateShade } from '../../src/simulation/environment.js';
import { leaveDeadwood, updateDeadwood } from '../../src/simulation/deadwood.js';
import { initializeTreeStructure, branchSegments, treeCrownLobes, prepareTreeCrown,
  treeShadeAt, growTreeBranches } from '../../src/simulation/tree-structure.js';

const SUBJECT = 100, BLOCKER = 101;
const SEASON = { foliage: 1, growthFactor: 1 };

// 自然経過とは分けた制御配置。枝更新の回数を経過日数として扱わない。
function clearing({ growth = 1, neighbors = false } = {}) {
  const world = createWorld({ seed: 'branch-cut-control' });
  world.tick = 600; world.weather = 'sunny';
  world.seeds = []; world.deadwood = []; world.bushes = []; world.flowers = []; world.abandonedNests = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, moisture: .58,
    fertility: .8, grass: .2, wear: 0, footprints: 0, litter: 0, twigs: 0, puddle: 0 });
  world.trees = [{ id: SUBJECT, x: 20, y: 15, growth, vitality: 1, shape: 0, exhaustion: .1, fruit: 0 }];
  if (neighbors) world.trees.push(
    { id: BLOCKER, x: 16, y: 15, growth: 1, vitality: 1, shape: 5, exhaustion: .2, fruit: 0 },
    { id: 102, x: 13, y: 12, growth: 1, vitality: 1, shape: 7, exhaustion: .1, fruit: 4 },
    { id: 103, x: 13, y: 18, growth: 1, vitality: 1, shape: 9, exhaustion: .1, fruit: 4 });
  world.nextTreeId = 104;
  for (const tree of world.trees) initializeTreeStructure(tree);
  Object.assign(world.nest, { twigs: .3, leaves: 1.2 });
  Object.assign(world.character, { x: 13, y: 15, previousX: 13, previousY: 15, action: 'rest', intent: 'explore',
    path: [], target: null, cutTarget: null, carrying: null, carryingFrom: null, materialKind: null,
    actionTicks: 0, moveCooldown: 0, gatherSource: null, inspectKind: null, inspectFlowerId: null });
  updateShade(world);
  return world;
}

const subject = world => world.trees.find(tree => tree.id === SUBJECT);
function snapshots(trees) {
  return trees.map(original => {
    const tree = structuredClone(original);
    return { tree, crown: prepareTreeCrown(tree, SEASON.foliage) };
  });
}
function grow(world, assimilation = .8, canopies = snapshots(world.trees)) {
  return growTreeBranches(world, subject(world), { assimilation, season: SEASON, canopies });
}
function legacyState(world) {
  const copy = structuredClone(world); copy.simulationVersion = 26;
  for (const tree of [...copy.trees, ...copy.deadwood]) delete tree.branches;
  return copy;
}

test('中立な2主枝は乱数と日陰を変えず、若木の実成長と旧状態を保つ（CHECK-60）', () => {
  const world = clearing({ growth: .3 }), tree = subject(world);
  // 旧26との分枝比較に37の寝床分解による土の還元を混ぜない。
  world.simulationVersion = 36;
  // 中立枝の旧経路との比較に、34の葉輸送だけを混ぜない。
  for (const tile of world.tiles) if (tile.terrain === 'land') tile.puddle = 1;
  const initial = structuredClone(world);
  initializeTreeStructure(tree);
  assert.deepEqual(world, initial, '初期化の再実行では状態を変更しない');
  assert.deepEqual(tree.branches, [{ parent: -1, direction: 4, length: .3 },
    { parent: -1, direction: 0, length: .3 }]);
  const old = legacyState(world);
  updateShade(old); updateShade(world);
  assert.deepEqual(legacyState(world), old, '中立枝の有無で日陰や乱数を変えない');
  for (let i = 0; i < 40; i++) {
    world.tick += 20; old.tick += 20;
    updateEnvironment(world); updateEnvironment(old);
    assert.equal(tree.branches.length, 2);
    assert.ok(tree.branches.every(branch => branch.length === tree.growth));
    assert.deepEqual(legacyState(world), old, '主枝だけの間は既存の生育・資源・乱数も同じ');
  }
  assert.ok(tree.growth > initial.trees[0].growth);
});

test('実環境の夜は子枝を伸ばさず、乾燥は湿った土より伸長を抑える（CHECK-60）', () => {
  const length = {};
  for (const [name, moisture, tick] of [['dry', 0, 600], ['moist', .58, 600], ['night', .58, 1800]]) {
    const world = clearing(); world.tick = tick;
    for (const tile of world.tiles) tile.moisture = moisture;
    updateShade(world); updateEnvironment(world);
    length[name] = subject(world).branches.slice(2).reduce((sum, branch) => sum + branch.length, 0);
  }
  assert.equal(length.night, 0);
  assert.ok(length.dry > 0 && length.dry < length.moist, '既存の水分下限により乾燥は絶対停止ではない');
  for (const [assimilation, vitality, growthFactor] of [[0, 1, 1], [.8, .035, 1], [.8, 1, 0]]) {
    const world = clearing(), tree = subject(world); tree.vitality = vitality;
    const before = structuredClone(world);
    growTreeBranches(world, tree, { assimilation, season: { ...SEASON, growthFactor }, canopies: snapshots(world.trees) });
    assert.deepEqual(world, before, '同化・健全さ・季節の条件を満たさない時は出生も消耗も増やさない');
  }
});

test('自己の日陰を除き、他木で暗い先端では待ち、入力順や保存済みshadeに左右されない（CHECK-60）', () => {
  const world = clearing({ neighbors: true }), canopy = snapshots(world.trees), before = structuredClone(world);
  for (const tile of world.tiles) tile.shade = 1;
  const forward = structuredClone(subject(world)), reverse = structuredClone(forward), savedShade = structuredClone(forward);
  const canopyBefore = structuredClone(canopy), rng = world.rngState;
  growTreeBranches(world, forward, { assimilation: .8, season: SEASON, canopies: canopy });
  growTreeBranches(world, reverse, { assimilation: .8, season: SEASON, canopies: canopy.slice().reverse() });
  growTreeBranches(before, savedShade, { assimilation: .8, season: SEASON, canopies: canopy });
  assert.deepEqual(forward, reverse); assert.deepEqual(forward, savedShade); assert.deepEqual(canopy, canopyBefore);
  assert.equal(world.rngState, rng); assert.deepEqual(world.trees, before.trees);
  const alone = clearing(), self = structuredClone(subject(alone)), empty = structuredClone(self);
  growTreeBranches(alone, self, { assimilation: .8, season: SEASON, canopies: snapshots(alone.trees) });
  growTreeBranches(alone, empty, { assimilation: .8, season: SEASON, canopies: [] });
  assert.deepEqual(self, empty); assert.ok(self.branches.length > 2);
  let id = 200;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    if (dx === 0 && dy === 0) continue;
    const other = { ...subject(alone), id: id++, x: 20 + dx, y: 15 + dy };
    initializeTreeStructure(other, { overwrite: true }); alone.trees.push(other);
  }
  const dark = structuredClone(subject(alone)); grow(alone);
  assert.deepEqual(subject(alone), dark, '完全に遮光された付け根に長さ0の子を先に作らない');
});

test('周囲の木の実伐採後は空いた側へ新しい子を伸ばし、既存枝の向きと付け根を保つ（CHECK-60）', () => {
  const cut = clearing({ neighbors: true });
  for (let i = 0; i < 160; i++) grow(cut);
  const before = structuredClone(subject(cut).branches), oldSegments = branchSegments(subject(cut));
  assert.equal(before.length, 4); assert.ok(before.slice(2).every(branch => branch.length < .45));
  Object.assign(cut.character, { target: { x: 13, y: 15 }, cutTarget: { id: BLOCKER, x: 16, y: 15 },
    action: 'chop', intent: 'chop', facing: 'right', actionTicks: 47, materialKind: 'twig' });
  const uncut = structuredClone(cut), rng = cut.rngState, water = cut.tiles.map(tile => tile.puddle);
  stepWorld(cut);
  assert.equal(cut.stats.treesFelled, 1); assert.equal(cut.character.carrying, 'twig');
  assert.ok(!cut.trees.some(tree => tree.id === BLOCKER));
  assert.equal(cut.rngState, rng); assert.deepEqual(cut.tiles.map(tile => tile.puddle), water);
  for (let i = 0; i < 900; i++) { grow(cut); grow(uncut); }
  const after = subject(cut).branches, later = branchSegments(subject(cut));
  assert.equal(after.length, 6);
  for (let i = 0; i < before.length; i++) {
    assert.equal(after[i].parent, before[i].parent); assert.equal(after[i].direction, before[i].direction);
    assert.ok(after[i].length >= before[i].length); assert.deepEqual(later[i].from, oldSegments[i].from);
  }
  assert.deepEqual(later.slice(0, 2), oldSegments.slice(0, 2));
  const opened = later.filter(segment => segment.parent === 0)[1];
  const blocked = branchSegments(subject(uncut)).filter(segment => segment.parent === 0)[1];
  assert.ok(opened.to.x < opened.from.x && blocked.to.x >= blocked.from.x,
    '固定方向配列の照合ではなく、伐採で空いた西側への実伸長を確認する');
});

test('枝数と伸長は有限で満長後に止まり、衰弱・季節では木部を縮めず葉だけが戻る（CHECK-60）', () => {
  const world = clearing(), tree = subject(world), before = structuredClone(world);
  for (let i = 0; i < 6000 && (tree.branches.length < 6 || tree.branches.some(branch => branch.length < 1)); i++) {
    const result = grow(world);
    assert.ok(result.added <= 1 && tree.branches.length <= 6);
    assert.ok(tree.branches.every(branch => Number.isFinite(branch.length) && branch.length >= 0 && branch.length <= 1));
  }
  assert.equal(tree.branches.length, 6); assert.ok(tree.branches.every(branch => branch.length === 1));
  assert.ok(tree.exhaustion > before.trees[0].exhaustion && tree.exhaustion <= 1);
  const full = structuredClone(world);
  for (let i = 0; i < 20; i++) grow(world, 1);
  assert.deepEqual(world, full, '満長後は枝・消耗・乱数・資源を変えない');
  const oldFields = structuredClone(world);
  delete oldFields.trees[0].branches; delete before.trees[0].branches;
  oldFields.trees[0].exhaustion = before.trees[0].exhaustion;
  assert.deepEqual(oldFields, before, '伸長以外の実・材料・生活状態は増えない');
  const wood = branchSegments(tree), healthy = treeCrownLobes(tree);
  tree.vitality = .08;
  assert.deepEqual(branchSegments(tree), wood);
  assert.ok(treeCrownLobes(tree, .48).every((lobe, i) => lobe.radius < healthy[i].radius));
  tree.vitality = 1; assert.deepEqual(treeCrownLobes(tree), healthy);
  const crown = prepareTreeCrown(tree), unchanged = structuredClone(world);
  assert.ok(crown.bounds <= 6);
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    const shade = treeShadeAt(tree, x, y, 1, crown);
    assert.ok(Number.isFinite(shade) && shade >= 0 && shade <= 1);
  }
  assert.deepEqual(world, unchanged, '派生形と日陰の読取りは世界を変更しない');
});

test('倒木へ枝を深く複製し、風化しても枝履歴を保ち、枝数で採取量を増やさない（CHECK-60）', () => {
  const world = clearing(), tree = subject(world);
  tree.branches.push({ parent: 0, direction: 3, length: 1 }, { parent: 1, direction: 1, length: 1 },
    { parent: 0, direction: 5, length: 1 }, { parent: 1, direction: 7, length: 1 });
  const branches = structuredClone(tree.branches), rng = world.rngState;
  const wood = leaveDeadwood(world, tree, .16);
  assert.deepEqual(wood.branches, branches); assert.notEqual(wood.branches, tree.branches);
  assert.ok(wood.branches.every((branch, i) => branch !== tree.branches[i]));
  tree.branches.at(-1).length = .9; assert.deepEqual(wood.branches, branches);
  world.trees = [];
  for (let i = 0; i < 10000 && world.deadwood.length; i++) {
    updateDeadwood(world, { temperature: 24 }); assert.deepEqual(wood.branches, branches);
  }
  assert.equal(world.deadwood.length, 0);
  assert.ok(Math.abs(world.tiles[15 * world.width + 20].twigs + .16 - .45) < 1e-10,
    '実採取一束と風化還元を合わせても従来の木一本分だけ');
  assert.equal(world.rngState, rng);
});
