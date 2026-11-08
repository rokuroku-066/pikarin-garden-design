import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateEnvironment } from '../../src/simulation/environment.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { ENVIRONMENT_INTERVAL, TICKS_PER_DAY } from '../../src/core/config.js';

const POINT = { x: 12, y: 10 };
const UPDATES_PER_DAY = TICKS_PER_DAY / ENVIRONMENT_INTERVAL;
const ground = world => tileAt(world, POINT.x, POINT.y);
const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-12,
  `${label}: ${actual} / ${expected}`);

// 草への局所作用を調べる制御条件。植物の追加供給・天候選択・自律歩行を止める。
// 暦と分解は実更新で進め、途中で葉を補充しない。自然な庭の進行とは区別する。
function garden(litter = 0) {
  const world = createWorld({ seed: 'leaf-cover-local-control', climate: 'mild',
    season: 'spring', terrain: 'meadow' });
  world.simulationVersion = 38; // 地上葉の廃止前の計算を明示版で検証する。
  world.tick = 600; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = [];
  world.deadwood = []; world.abandonedNests = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.82, moisture: 0.5, fertility: 0.8, wear: 0, visits: 0, shade: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  ground(world).litter = litter;
  Object.assign(world.nest, { x: 12, y: 8, leaves: 0, twigs: 1, comfort: 0.35, dampExposure: 0 });
  Object.assign(world.character, { x: 3, y: 3, previousX: 3, previousY: 3,
    action: 'explore', intent: 'explore', target: null, path: [], memory: [], experiences: [],
    actionTicks: 0, moveCooldown: 0, hunger: 10, energy: 90, light: 90,
    carrying: null, carryingFrom: null, materialKind: null, inspectKind: null, inspectFlowerId: null,
    wetness: 0, lastDecisionTick: 0, lastLeisureTick: 0, lastBuildTick: 0 });
  return world;
}

function advanceEnvironment(world, updates = 1) {
  for (let i = 0; i < updates; i++) {
    world.tick = (Math.floor(world.tick / ENVIRONMENT_INTERVAL) + 1) * ENVIRONMENT_INTERVAL;
    updateEnvironment(world);
  }
}

test('落葉0と一束分0.16は、従来の草の応答を保つ（CHECK-36）', () => {
  // d028280の実updateEnvironmentで記録した独立の旧結果。新しい被覆式は複製しない。
  // 0.16の翌日値が0より少し高いのは、既存の分解による肥沃度への還元を含むため。
  for (const [litter, dayOne] of [[0, 0.8277895896606251], [0.16, 0.8280584476071549]]) {
    const world = garden(litter);
    advanceEnvironment(world);
    close(ground(world).grass, 0.8200993495105063, `葉${litter}: 最初の更新`);
    advanceEnvironment(world, UPDATES_PER_DAY - 1);
    close(ground(world).grass, dayOne, `葉${litter}: 一日後の旧応答`);
  }
});

test('厚い葉は草を即座に消さず、同じ条件では厚いほど徐々に抑える', () => {
  const worlds = [0, 0.32, 1].map(garden);
  for (const world of worlds) advanceEnvironment(world);
  const first = worlds.map(world => ground(world).grass);
  assert.ok(first[0] > 0.82, '被覆なしでは回復する条件');
  assert.ok(first[0] > first[1] && first[1] > first[2], '葉量に対応する応答');
  assert.ok(first[1] < 0.82 && first[2] > 0.82 * 0.99, '最初の更新は小さな減少に留まる');
  for (const world of worlds) advanceEnvironment(world, UPDATES_PER_DAY - 1);
  const later = worlds.map(world => ground(world).grass);
  assert.ok(later[0] > later[1] && later[1] > later[2]);
  assert.ok(later[2] < first[2] - 0.1 && later[2] > 0, '複数更新で差が蓄積し、草は残る');
});

test('有限な葉が実際に分解すると、補充なしでも下草が低下後に回復する', () => {
  const world = garden(0.32), initial = structuredClone(ground(world));
  let minimum = initial.grass, minimumTick = world.tick, freeCoverTick = null;
  for (let i = 0; i < 12 * UPDATES_PER_DAY; i++) {
    const before = ground(world).litter;
    advanceEnvironment(world);
    assert.ok(ground(world).litter <= before, '葉を強制補充せず既存分解へ渡す');
    if (ground(world).grass < minimum) {
      minimum = ground(world).grass; minimumTick = world.tick;
    }
    if (freeCoverTick === null && ground(world).litter <= 0.16) freeCoverTick = world.tick;
  }
  assert.ok(minimum < initial.grass - 0.02, '厚い間には草が低下する');
  assert.ok(freeCoverTick !== null && minimumTick < freeCoverTick, '実分解で少量域まで戻る');
  assert.ok(ground(world).grass > minimum + 0.01, 'その後の実更新で草が戻る');
  assert.ok(ground(world).fertility > initial.fertility, '既存の土への還元も継続する');
  // 季節係数も動くため、全期間の単調増加や初期値への完全復帰は要求しない。
});

test('実採取は草を直接変えず、葉が減った次の環境更新から回復する', () => {
  const world = garden(0.32);
  advanceEnvironment(world, UPDATES_PER_DAY);
  // 到着済みの採取姿勢だけを配置し、葉の減算と所持は本物の12tick処理へ任せる。
  Object.assign(world.character, { ...POINT, previousX: POINT.x, previousY: POINT.y,
    action: 'gather', intent: 'gather', target: { ...POINT }, path: [],
    materialKind: 'leaf', actionTicks: 0, moveCooldown: 0 });
  const unharvested = structuredClone(world), before = structuredClone(ground(world));
  const gathered = world.stats.materialsGathered, rng = world.rngState;
  const materialBefore = world.tiles.reduce((sum, tile) => sum + tile.litter, 0) + world.nest.leaves;
  for (let tick = 0; tick < 12; tick++) { world.tick++; stepCharacter(world); }
  assert.equal(world.character.carrying, 'leaf');
  assert.equal(world.stats.materialsGathered, gathered + 1);
  close(before.litter - ground(world).litter, 0.16, '実在する一束だけを採る');
  close(world.tiles.reduce((sum, tile) => sum + tile.litter, 0) + world.nest.leaves + 0.16,
    materialBefore, '所持分を含む葉量');
  assert.equal(ground(world).grass, before.grass, '採取の仕草で草を即回復させない');
  assert.equal(world.rngState, rng);
  assert.ok(ground(world).litter < 0.16 && ground(unharvested).litter > 0.16);
  unharvested.tick = world.tick; // この12tickに環境更新境界はない。以後は両者の歩行を止める。
  advanceEnvironment(world); advanceEnvironment(unharvested);
  assert.ok(ground(world).grass > before.grass, '次の環境更新で回復へ向かう');
  assert.ok(ground(unharvested).grass < before.grass, '同履歴の未採取対照では抑制が続く');
});

test('被覆の差は対象の草だけへ作用し、隣接地・材料・身体・乱数へ直接波及しない', () => {
  const thin = garden(0.16);
  // 被覆の局所作用だけを比較するため、両世界で34の葉輸送を止める。
  for (const tile of thin.tiles) if (tile.terrain === 'land') tile.puddle = 1;
  const thick = structuredClone(thin);
  ground(thick).litter = 1;
  ground(thin).twigs = ground(thick).twigs = 0.4;
  const rng = thin.rngState;
  for (let i = 0; i < UPDATES_PER_DAY; i++) {
    const thinLeaf = ground(thin).litter, thickLeaf = ground(thick).litter;
    advanceEnvironment(thin); advanceEnvironment(thick);
    close(thinLeaf - ground(thin).litter, thickLeaf - ground(thick).litter,
      'どちらも十分な葉がある間の分解量は同じ');
    assert.equal(thin.rngState, rng); assert.equal(thick.rngState, rng);
  }
  assert.ok(ground(thick).grass < ground(thin).grass);
  // 最初から異なる葉量と、その局所応答である草以外は、全セル・世界項目を比較する。
  const a = structuredClone(thin), b = structuredClone(thick);
  for (const copy of [a, b]) { delete ground(copy).grass; delete ground(copy).litter; }
  assert.deepEqual(a, b, '隣接セルも、対象の枝/肥沃度/水量も、行動/統計も同じ');
});

test('水域の厚い葉は被覆更新の対象外で、陸地へ影響しない', () => {
  const world = garden(1);
  Object.assign(ground(world), { terrain: 'water', moisture: 1, grass: 0, twigs: 0.4 });
  const control = structuredClone(world); ground(control).litter = 0;
  const water = structuredClone(ground(world)), rng = world.rngState;
  advanceEnvironment(world, 4); advanceEnvironment(control, 4);
  assert.deepEqual(ground(world), water, '水域の在庫や土を更新しない');
  assert.equal(world.rngState, rng);
  ground(control).litter = 1; // 初期の水域在庫差だけを除いて全世界を比較する。
  assert.deepEqual(world, control, '水域の葉が隣接する陸地へ被覆を広げない');
});
