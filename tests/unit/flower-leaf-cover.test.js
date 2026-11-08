import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateFlowers, updateGarden } from '../../src/simulation/ecology.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { MAX_FLOWERS } from '../../src/core/config.js';

const POINT = { x: 10, y: 10 };
const spring = { temperature: 17, growthFactor: 1 };
const winter = { temperature: 2, growthFactor: 0.2 };
const ground = world => tileAt(world, POINT.x, POINT.y);
const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-12,
  `${label}: ${actual} / ${expected}`);

// 実際の花更新を調べる局所条件。木の追加落葉と自律歩行は混ぜない。
function nursery(litter = 0, phase = 'bloom') {
  const world = createWorld({ seed: 'flower-leaf-cover-regression', climate: 'mild', season: 'spring' });
  world.simulationVersion = 38; // 地上葉の廃止前の計算を明示版で検証する。
  world.tick = 600; world.weather = 'sunny';
  world.trees = []; world.bushes = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.6, moisture: 0.52, fertility: 0.4, wear: 0, visits: 0, shade: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  ground(world).litter = litter;
  world.flowers = [{ lightReserve: 0, id: 0, ...POINT, kind: 1, phase, progress: 0.2, vitality: 0.62, reserve: 0.65 }];
  world.nextFlowerId = 1;
  Object.assign(world.nest, { x: 10, y: 8, leaves: 0, twigs: 1, comfort: 0.35, dampExposure: 0 });
  Object.assign(world.character, { x: 3, y: 3, previousX: 3, previousY: 3,
    action: 'explore', intent: 'explore', target: null, path: [], memory: [], experiences: [],
    actionTicks: 0, moveCooldown: 0, hunger: 10, energy: 90, light: 90,
    carrying: null, carryingFrom: null, materialKind: null, inspectKind: null, inspectFlowerId: null,
    wetness: 0, lastDecisionTick: 0, lastLeisureTick: 600, lastBuildTick: 0 });
  return world;
}

function withoutFlowers(world) {
  const result = structuredClone(world);
  delete result.flowers;
  return result;
}

test('薄い葉は旧版の花の応答を完全に保ち、未補完の葉量も0として読む（CHECK-57）', () => {
  // 5d44051の実updateFlowersを20回進めた独立の旧基準。被覆式を期待値へ複写しない。
  const expected = { lightReserve: 0, id: 0, ...POINT, kind: 1, phase: 'bloom', progress: 0.4303999999999996,
    vitality: 0.6301920947301389, reserve: 0.6684000000000007 };
  for (const litter of [0, 0.16, 0.30, undefined]) {
    const world = nursery(litter);
    if (litter === undefined) delete ground(world).litter;
    const before = withoutFlowers(world);
    for (let i = 0; i < 20; i++) updateFlowers(world, 1, spring);
    assert.deepEqual(world.flowers, [expected], `葉量 ${litter}`);
    assert.deepEqual(withoutFlowers(world), before, '花以外の全状態と乱数を保つ');
  }
});

test('厚い葉ほど応答を抑えるが最大30%に留め、花や周囲の資源を即座に消さない', () => {
  const worlds = [0.30, 0.65, 1].map(litter => nursery(litter));
  for (const world of worlds) {
    const before = withoutFlowers(world);
    updateFlowers(world, 1, spring);
    assert.equal(world.flowers.length, 1);
    assert.equal(world.flowers[0].phase, 'bloom');
    assert.ok(world.flowers[0].reserve > 0.65, '適地では最大被覆でも蓄えを増やせる');
    assert.deepEqual(withoutFlowers(world), before, '葉・水・土・隣接セル・乱数を直接変えない');
  }
  const [thin, middle, thick] = worlds.map(world => world.flowers[0]);
  assert.ok(thin.vitality > middle.vitality && middle.vitality > thick.vitality);
  assert.ok(thin.progress > middle.progress && middle.progress > thick.progress);
  // この適地の旧目標0.64を70%残した時の最初の応答。草の55%抑制とは混同しない。
  close(thick.vitality, 0.61398, '最大被覆でも有限な健全さの応答');
});

test('厚い葉のある適地でも寒さと夜だけで枯死せず、同じ株が春に再開する', () => {
  const world = nursery(1, 'dormant'), flower = world.flowers[0], rng = world.rngState;
  flower.progress = 0;
  for (let i = 0; i < 720; i++) updateFlowers(world, 0, winter);
  assert.equal(world.flowers.length, 1);
  assert.equal(flower.phase, 'dormant'); assert.equal(flower.progress, 0);
  assert.ok(flower.reserve >= 0.65);
  assert.equal(world.stats.flowersWithered, 0);
  assert.equal(world.rngState, rng);
  for (let i = 0; i < 300 && flower.phase === 'dormant'; i++) updateFlowers(world, 1, spring);
  assert.notEqual(flower.phase, 'dormant'); assert.equal(world.flowers[0].id, 0);
});

test('実採取では一束だけ減り、花は次の環境更新から回復する', () => {
  const harvested = nursery(0.44), unharvested = structuredClone(harvested);
  Object.assign(harvested.character, { ...POINT, previousX: POINT.x, previousY: POINT.y,
    action: 'gather', intent: 'gather', target: { ...POINT }, path: [], materialKind: 'leaf',
    actionTicks: 0, moveCooldown: 0, gatherSource: null });
  const flowers = structuredClone(harvested.flowers), rng = harvested.rngState;
  const puddles = harvested.tiles.map(tile => tile.puddle);
  for (let i = 0; i < 12; i++) { harvested.tick++; stepCharacter(harvested); }
  assert.equal(harvested.character.carrying, 'leaf');
  assert.equal(harvested.stats.materialsGathered, 1);
  close(ground(harvested).litter, 0.28, '採取元の残量');
  close(harvested.tiles.reduce((total, tile) => total + tile.litter, 0) + 0.16,
    0.44, '実所持を含む葉量を保つ');
  assert.deepEqual(harvested.flowers, flowers);
  assert.deepEqual(harvested.tiles.map(tile => tile.puddle), puddles);
  assert.equal(harvested.rngState, rng);
  unharvested.tick = harvested.tick;
  updateGarden(harvested); updateGarden(unharvested);
  assert.ok(harvested.flowers[0].vitality > flowers[0].vitality);
  assert.ok(unharvested.flowers[0].vitality < flowers[0].vitality);
});

test('有限な葉が実分解で薄くなると、補充や植替えなしで同じ株が回復する', () => {
  const world = nursery(0.34), flower = world.flowers[0], rng = world.rngState;
  // 春の夜を固定し、段階の進行を混ぜず分解と回復を追う。自然な経過日数ではない。
  world.tick = 1800; flower.vitality = 0.634;
  const initial = flower.vitality;
  let minimum = initial, crossed = false;
  for (let i = 0; i < 800; i++) {
    const previousLitter = ground(world).litter;
    updateGarden(world);
    assert.ok(ground(world).litter <= previousLitter);
    assert.equal(ground(world).puddle, 0);
    assert.equal(world.rngState, rng);
    minimum = Math.min(minimum, flower.vitality);
    crossed ||= ground(world).litter <= 0.30;
  }
  assert.ok(crossed && minimum < initial && flower.vitality > initial);
  assert.equal(world.flowers.length, 1); assert.equal(world.flowers[0].id, 0);
  assert.ok(ground(world).fertility > 0.4, '分解した実葉の土への還元も続く');
});

test('葉が薄い適地へ実在親から定着し、親なし補充と上限超過は起こさない', () => {
  function landing(litter) {
    const world = nursery(0, 'seed');
    for (const tile of world.tiles) Object.assign(tile, { fertility: 0.21, shade: 0.65, litter });
    Object.assign(ground(world), { fertility: 0.8, shade: 0, litter: 0 });
    world.flowers[0].progress = 0.99999;
    return world;
  }
  const thick = landing(1), thin = landing(0.30);
  updateFlowers(thick, 1, spring); updateFlowers(thin, 1, spring);
  assert.equal(thick.flowers[0].phase, 'dormant', '親の種段階自体は完了する');
  assert.equal(thick.flowers.length, 1, '厚い葉で不適地となった着地先には増えない');
  assert.equal(thin.flowers.length, 2);
  const child = thin.flowers[1];
  assert.equal(child.kind, 1); assert.equal(child.phase, 'sprout'); assert.equal(child.reserve, 0.4);
  assert.ok(Math.abs(child.x - POINT.x) <= 3 && Math.abs(child.y - POINT.y) <= 3);
  const absent = landing(0); absent.flowers = [];
  const before = structuredClone(absent);
  for (let i = 0; i < 100; i++) updateFlowers(absent, 1, spring);
  assert.deepEqual(absent, before, '親がなければ適地にも自動補充しない');
  const capped = landing(0.30);
  for (let index = 0; capped.flowers.length < MAX_FLOWERS; index++) {
    capped.flowers.push({ ...capped.flowers[0], x: index % capped.width, y: Math.floor(index / capped.width),
      id: capped.nextFlowerId++, phase: 'dormant', progress: 0 });
  }
  const rng = capped.rngState;
  updateFlowers(capped, 1, spring);
  assert.equal(capped.flowers.length, MAX_FLOWERS);
  assert.equal(capped.rngState, rng, '満席では着地先の追加抽選をしない');
});
