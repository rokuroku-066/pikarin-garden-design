import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { FOOTSTEP_WEAR, FOOTSTEP_GRASS_LOSS } from '../../src/core/config.js';
import { canHeapAt, leafGatheringReady, leafGatheringCandidate,
  leafPileDestination } from '../../src/character/leaf-piles.js';

const SOURCE = { x: 11, y: 10 }, HEAP = { x: 13, y: 10 };
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-10,
  `${message}: ${actual} / ${expected}`);

function garden(source = SOURCE, heap = HEAP) {
  const w = createWorld({ seed: '近くの落ち葉を寄せる', season: 'spring' });
  w.simulationVersion = 38; // 地上葉の廃止前の計算を明示版で検証する。
  w.tick = 600; w.weather = 'sunny';
  w.trees = []; w.bushes = []; w.flowers = []; w.seeds = []; w.deadwood = []; w.abandonedNests = [];
  for (const tile of w.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: 0.8, shade: 0, grass: 0.5, fertility: 0.3, puddle: 0.1,
    litter: 0, twigs: 0, wear: 0, visits: 0, footprints: 0 });
  Object.assign(w.nest, { x: 3, y: 3, leaves: 1, twigs: 1, comfort: 1, dampExposure: 0 });
  Object.assign(w.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0, moveCooldown: 0,
    hunger: 15, energy: 90, light: 90, wetness: 0, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, inspectFlowerId: null, memory: [], experiences: [],
    lastLeisureTick: 0, lastBuildTick: 600, lastDecisionTick: 600 });
  tileAt(w, source.x, source.y).litter = 0.32;
  tileAt(w, heap.x, heap.y).litter = 0.48;
  return w;
}

// 地形・在庫は制御条件。分解/追加供給を止めた上で、身体・選択・歩行・移送は実処理を使う。
function advance(w, count = 1) {
  for (let i = 0; i < count; i++) { w.tick++; stepCharacter(w); }
}
function until(w, condition, maximum = 100) {
  for (let i = 0; i < maximum && !condition(); i++) advance(w);
  assert.ok(condition(), `${maximum}tick以内に目的の実行段階へ到達する`);
}
const leaves = w => w.tiles.reduce((sum, tile) => sum + tile.litter, 0)
  + (w.character.carrying === 'leaf' ? 0.16 : 0);

function raking() {
  const w = garden(); advance(w);
  assert.equal(w.character.intent, 'rake');
  assert.deepEqual(w.character.target, SOURCE);
  until(w, () => w.character.intent === 'rake' && w.character.path.length === 0);
  assert.equal(w.character.actionTicks, 0);
  return w;
}
function carrying() {
  const w = raking(); advance(w, 12);
  assert.equal(w.character.intent, 'heap');
  assert.equal(w.character.carrying, 'leaf');
  assert.deepEqual(w.character.carryingFrom, SOURCE);
  assert.deepEqual(w.character.target, HEAP);
  return w;
}

test('実在葉を12tickで一束採り、実際に運んで20tick後に一度だけ寄せる', () => {
  const w = raking(), initial = leaves(w), nest = structuredClone(w.nest);
  advance(w, 11);
  assert.equal(w.character.carrying, null);
  close(tileAt(w, SOURCE.x, SOURCE.y).litter, 0.30, '採取元への実一歩で.02減った量');
  advance(w);
  assert.equal(w.character.intent, 'heap');
  assert.equal(w.character.action, 'walk');
  assert.equal(w.stats.materialsGathered, 1);
  close(tileAt(w, SOURCE.x, SOURCE.y).litter, 0.14, '源だけから一束減る');
  close(tileAt(w, HEAP.x, HEAP.y).litter, 0.48, '到着前に葉は転送されない');
  close(leaves(w), initial, '所持分を含む有限量');
  until(w, () => w.character.intent === 'heap' && !w.character.path.length);
  assert.deepEqual({ x: w.character.x, y: w.character.y }, HEAP);
  assert.equal(w.character.actionTicks, 0);
  const stoppedGround = structuredClone(w.tiles);
  advance(w, 19);
  assert.deepEqual(w.tiles, stoppedGround, '静止作業中は足跡/踏圧も葉も増えない');
  assert.equal(w.stats.leafHeaps, 0);
  advance(w);
  assert.equal(w.stats.leafHeaps, 1);
  assert.equal(w.stats.nestBuilds, 0);
  assert.deepEqual(w.nest, nest, '葉寄せは寝床へ材料を組み込まない');
  assert.equal(w.character.carrying, null);
  assert.equal(w.character.carryingFrom, null);
  close(tileAt(w, HEAP.x, HEAP.y).litter, 0.62, '目的地への一歩で.02減った後に一束追加');
  close(leaves(w), initial - .02, '運搬先での踏砕きを含めて量を生成しない');
  for (let index = 0; index < w.tiles.length; index++) {
    if (index !== HEAP.y * w.width + HEAP.x) assert.deepEqual(w.tiles[index], stoppedGround[index], '到着セル以外は不変');
  }
  const ended = structuredClone(w), count = w.stats.leafHeaps;
  advance(w, 40); advance(ended, 40);
  assert.deepEqual(w, ended, '同じ状態・乱数から同じ次の行動');
  assert.equal(w.stats.leafHeaps, count, '寄せた葉を重複加算しない');
  assert.ok(leaves(w) <= initial - .02 + 1e-10, '完了後の歩行でも葉を生成しない');
});

test('葉を運ぶ実歩行だけが通行・踏圧・濡れた足跡を残す', () => {
  const w = carrying();
  until(w, () => !w.character.path.length);
  assert.equal(w.stats.steps, 3, '採取元へ1歩、寄せ先へ2歩');
  for (const x of [11, 12, 13]) {
    const tile = tileAt(w, x, 10);
    assert.equal(tile.visits, 1);
    close(tile.wear, FOOTSTEP_WEAR, '実際の一歩分の踏圧');
    close(tile.grass, 0.5 - FOOTSTEP_GRASS_LOSS, '実際の一歩分の草');
    close(tile.footprints, 0.3, '濡れた地面の足跡');
  }
  assert.equal(tileAt(w, 10, 10).visits, 0, '立っていた場所を訪問に数え直さない');
  const ground = structuredClone(w.tiles);
  advance(w, 19);
  assert.deepEqual(w.tiles, ground, '寄せる仕草を歩行として数えない');
});

test('昼の余裕と寄り道間隔、実在葉と空きのある置き先が揃う時だけ始まる', () => {
  const cases = [
    ['空腹', w => w.character.hunger = 38], ['疲れ', w => w.character.energy = 69],
    ['光不足', w => w.character.light = 49], ['雨', w => w.weather = 'rain'],
    ['夜', w => w.tick = 1800], ['間隔不足', w => w.character.lastLeisureTick = w.tick - 118],
    ['手に実', w => w.character.carrying = 'fruit'],
    ['葉不足', w => tileAt(w, SOURCE.x, SOURCE.y).litter = 0.159],
    ['薄い置き先', w => tileAt(w, HEAP.x, HEAP.y).litter = 0.1],
    ['満杯', w => tileAt(w, HEAP.x, HEAP.y).litter = 0.85],
    ['深い水たまり', w => tileAt(w, HEAP.x, HEAP.y).puddle = 0.151],
    ['寝床', w => Object.assign(w.nest, HEAP)],
    ['木の根元', w => w.trees.push({ id: 0, ...HEAP, growth: 1, vitality: 1, exhaustion: 0, fruit: 0, shape: 1 })],
    ['茂みの根元', w => w.bushes.push({ id: 0, ...HEAP, growth: 1, vitality: 1, reserve: 1, phase: 'dormant', progress: 0, kind: 0, shape: 1 })],
    ['花の根元', w => w.flowers.push({ id: 0, ...HEAP, kind: 0, phase: 'dormant', progress: 0, vitality: 1, reserve: 1 })],
  ];
  for (const [label, change] of cases) {
    const w = garden(); change(w); const before = leaves(w);
    advance(w);
    assert.notEqual(w.character.intent, 'rake', label);
    assert.notEqual(w.character.intent, 'heap', label);
    assert.equal(w.stats.leafHeaps, 0, label);
    close(leaves(w), before, `${label}では葉を動かさない`);
  }
});

test('採取まで4歩・運搬2歩の境界を守り、水越しの遠回りは選ばない', () => {
  const atLimit = garden({ x: 14, y: 10 }, { x: 16, y: 10 }); advance(atLimit);
  assert.equal(atLimit.character.intent, 'rake');
  assert.equal(atLimit.character.path.length, 4);
  const cases = [
    ['採取元が5歩', () => garden({ x: 15, y: 10 }, { x: 17, y: 10 })],
    ['寄せ先が3歩', () => garden(SOURCE, { x: 14, y: 10 })],
    ['採取元へ水越し', () => {
      const w = garden({ x: 12, y: 10 }, { x: 14, y: 10 });
      for (let y = 6; y <= 14; y++) tileAt(w, 11, y).terrain = 'water'; return w;
    }],
    ['寄せ先へ水越し', () => {
      const w = garden(); tileAt(w, 12, 10).terrain = 'water'; return w;
    }],
    ['採取の途中だけ深い', () => {
      const w = garden({ x: 14, y: 10 }, { x: 16, y: 10 });
      tileAt(w, 12, 10).puddle = 0.151; return w;
    }],
    ['運搬の途中だけ深い', () => {
      const w = garden(); tileAt(w, 12, 10).puddle = 0.151; return w;
    }],
  ];
  for (const [label, make] of cases) {
    const w = make(); advance(w);
    assert.notEqual(w.character.intent, 'rake', label);
    assert.equal(w.stats.materialsGathered, 0, label);
  }
});

test('拾う途中に源が減るか寄せ先が埋まれば、採取前に止める', () => {
  for (const [label, change] of [
    ['源の減少', w => tileAt(w, SOURCE.x, SOURCE.y).litter = 0.1],
    ['寄せ先が満杯', w => tileAt(w, HEAP.x, HEAP.y).litter = 1],
  ]) {
    const w = raking(); advance(w, 6); change(w);
    const before = leaves(w), source = tileAt(w, SOURCE.x, SOURCE.y).litter;
    advance(w, 7);
    assert.equal(w.stats.materialsGathered, 0, label);
    assert.equal(w.stats.leafHeaps, 0, label);
    assert.equal(w.character.carrying, null, label);
    close(tileAt(w, SOURCE.x, SOURCE.y).litter, source, label);
    close(leaves(w), before, label);
  }
});

test('葉の運搬中も身体・雨・夜を優先し、足元だけへ一度返す', () => {
  for (const [label, change] of [
    ['空腹', w => w.character.hunger = 60], ['疲れ', w => w.character.energy = 10],
    ['光不足', w => w.character.light = 10], ['雨', w => w.weather = 'rain'],
    ['夜', w => { w.tick = 1800; w.character.energy = 80; }],
  ]) {
    const w = carrying(); until(w, () => w.character.x === 12);
    assert.deepEqual({ x: w.character.x, y: w.character.y }, { x: 12, y: 10 });
    const foot = tileAt(w, 12, 10); foot.litter = label === '空腹' ? 0.95 : 0;
    change(w); const before = structuredClone(w.tiles), steps = w.stats.steps;
    advance(w);
    assert.equal(w.character.carrying, null, label);
    assert.equal(w.character.carryingFrom, null, label);
    assert.notEqual(w.character.intent, 'heap', label);
    assert.equal(w.stats.steps, steps, `${label}: 中断したtickには移動しない`);
    assert.equal(w.stats.leafHeaps, 0, `${label}: 返却を山完成へ数えない`);
    close(foot.litter, label === '空腹' ? 1 : 0.16, `${label}: 足元の葉`);
    close(foot.fertility, 0.3 + (label === '空腹' ? 0.11 * 0.06 : 0), `${label}: 余剰は同じ土へ`);
    for (let i = 0; i < w.tiles.length; i++) if (w.tiles[i] !== foot) assert.deepEqual(w.tiles[i], before[i], `${label}: 遠隔返却なし`);
    const returned = { litter: foot.litter, fertility: foot.fertility };
    advance(w, 2);
    assert.deepEqual({ litter: foot.litter, fertility: foot.fertility }, returned, `${label}: 二重返却なし`);
  }
});

test('到着後に山が満杯なら局所返却し、完成した山を薄い元へ即逆送しない', () => {
  const full = carrying(); until(full, () => !full.character.path.length);
  const tile = tileAt(full, HEAP.x, HEAP.y), fertilityBeforeReturn = tile.fertility; tile.litter = 1;
  advance(full, 20);
  assert.equal(full.character.carrying, null);
  assert.equal(full.stats.leafHeaps, 0, '満杯への返却を成功として記録しない');
  close(tile.litter, 1, '地面の上限');
  close(tile.fertility, fertilityBeforeReturn + 0.16 * 0.06, '通行済みの土へ余剰を局所還元');

  const done = carrying(); until(done, () => done.stats.leafHeaps === 1);
  // 葉量と現在位置は完成直後のまま、間隔/既存目的だけを解いて次の選択を検査する。
  done.character.lastLeisureTick = 0;
  done.character.target = null; done.character.path = [];
  const before = tileAt(done, HEAP.x, HEAP.y).litter;
  advance(done);
  assert.ok(done.character.intent !== 'rake' || done.character.target.x !== HEAP.x || done.character.target.y !== HEAP.y,
    '濃い山を採取し薄い元へ戻す候補を作らない');
  close(tileAt(done, HEAP.x, HEAP.y).litter, before, '完成した山はその場に残る');
});

test('同量の実在葉から一方へ集め、候補検査は境界値・入力世界・乱数を保つ', () => {
  const w = garden();
  Object.assign(w.character, { energy: 70, light: 50 });
  for (const tile of w.tiles) tile.puddle = 0.15;
  tileAt(w, SOURCE.x, SOURCE.y).litter = 0.18;
  tileAt(w, HEAP.x, HEAP.y).litter = 0.18;
  const before = structuredClone(w);
  const freeze = object => {
    if (object && typeof object === 'object' && !Object.isFrozen(object)) {
      Object.values(object).forEach(freeze); Object.freeze(object);
    }
    return object;
  };
  freeze(w);
  assert.equal(leafGatheringReady(w), true, '選択時の元気/光の境界（次tickの身体消費とは別）');
  const first = leafGatheringCandidate(w);
  assert.deepEqual({ x: first.x, y: first.y }, SOURCE, '同量でも近くの実在葉から始める');
  assert.deepEqual(leafGatheringCandidate(w), first, '再参照で抽選/順序が変わらない');
  assert.deepEqual(leafPileDestination(w, SOURCE), { ...HEAP, path: [{ x: 12, y: 10 }, HEAP] });
  assert.deepEqual(w, before, '世界/RNG/統計/日記は候補照会で変わらない');

  const full = garden(); tileAt(full, HEAP.x, HEAP.y).litter = 0.84;
  assert.equal(canHeapAt(full, HEAP), true, '一束でちょうど上限まで入る');
  tileAt(full, HEAP.x, HEAP.y).litter = 0.840001;
  assert.equal(canHeapAt(full, HEAP), false, '一束が入らない置き先を選ばない');

  const equalLeaves = structuredClone(before);
  Object.assign(equalLeaves.character, { energy: 90, light: 90 });
  until(equalLeaves, () => equalLeaves.stats.leafHeaps === 1);
  close(tileAt(equalLeaves, SOURCE.x, SOURCE.y).litter, 0, '元の一束を使い切る');
  close(tileAt(equalLeaves, HEAP.x, HEAP.y).litter, 0.32, '両地点の一歩分を除いた二束が同じ場所へ集まる');
  assert.equal(leafGatheringCandidate(equalLeaves), null, '葉の補充なしに同じ山を逆へ運び続けない');
});
