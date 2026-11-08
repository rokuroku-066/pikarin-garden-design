import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { updateShade } from '../../src/simulation/environment.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { distance, findPath, tileAt } from '../../src/simulation/spatial.js';
import { MAX_DEADWOOD, SIMULATION_VERSION } from '../../src/core/config.js';

const HOME = { x: 10, y: 10 }, CUT_ID = 100, BUNDLE = 0.16;
const close = (actual, expected, message = '') => assert.ok(Math.abs(actual - expected) < 1e-10,
  `${message}: ${actual} / ${expected}`);

function clearing(side = 1) {
  const world = createWorld({ seed: '寝床の枝を木から運ぶ', climate: 'dry', season: 'spring' });
  world.tick = 400; world.weather = 'sunny';
  // 伐採の選択と実工程を隔離し、追加の仕立ては作業間隔中に置く。
  world.character.lastNestWorkTick = world.tick;
  world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: 0.5,
    fertility: 0.4, moisture: 0.5, shade: 0, wear: 0, visits: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  world.trees = [
    { id: CUT_ID, x: HOME.x + side * 5, y: HOME.y, growth: 0.6, fruit: 0, shape: 127, vitality: 0.7, exhaustion: 0.6 },
    { id: 101, x: HOME.x + side * 2, y: HOME.y - 2, growth: 1, fruit: 2, shape: 23, vitality: 1, exhaustion: 0.1 },
    { id: 102, x: HOME.x + side * 2, y: HOME.y + 2, growth: 1, fruit: 2, shape: 49, vitality: 1, exhaustion: 0.1 },
  ];
  world.nextTreeId = 200;
  Object.assign(world.nest, HOME, { leaves: 0.8, twigs: 0, comfort: 0, repairs: 0, dampExposure: 0 });
  Object.assign(world.character, HOME, { previousX: HOME.x, previousY: HOME.y,
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0, moveCooldown: 0,
    hunger: 10, energy: 95, light: 95, wetness: 0, carrying: null, carryingFrom: null,
    materialKind: null, gatherSource: null, cutTarget: null, inspectKind: null, inspectFlowerId: null,
    memory: [], experiences: [], lastBuildTick: 0, lastLeisureTick: world.tick, lastDecisionTick: 0 });
  updateNestComfort(world); updateShade(world);
  return world;
}

// 伐採の一回の受け渡しは環境の供給/分解と分離し、最後に実stepWorldも確認する。
function advance(world, count = 1) {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
}
function until(world, condition, limit = 180) {
  for (let i = 0; i < limit && !condition(); i++) advance(world);
  assert.ok(condition(), `${limit}tick以内に目的の段階へ到達する`);
}
function beginWork(world) {
  advance(world);
  assert.equal(world.character.intent, 'chop', '材料不足から自律的に伐採を選ぶ');
  until(world, () => world.character.action === 'chop' && world.character.path.length === 0);
}
function tree(world) { return world.trees.find(item => item.id === CUT_ID); }
function woodMass(world) {
  return world.deadwood.reduce((sum, wood) => sum + 0.45 * wood.growth * wood.remaining, 0)
    + world.tiles.reduce((sum, tile) => sum + tile.twigs, 0) + world.nest.twigs
    + (world.character.carrying === 'twig' ? BUNDLE : 0);
}
function isolate(world, point) {
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    tileAt(world, point.x + dx, point.y + dy).terrain = 'water';
  }
}

test('枝の不足から木を選び、豊富な葉だけには作業を奪われない', () => {
  const world = clearing();
  tileAt(world, HOME.x, HOME.y).litter = 1;
  const original = structuredClone(tree(world));
  advance(world);
  assert.equal(world.character.intent, 'chop');
  assert.deepEqual(world.character.cutTarget, { id: original.id, x: original.x, y: original.y });
  assert.equal(world.character.materialKind, 'twig');
  assert.equal(world.character.carrying, null);
  assert.deepEqual(tree(world), original, '選択だけで木を傷めたり材料を得たりしない');
  assert.equal(world.deadwood.length, 0); assert.equal(world.stats.treesFelled, 0);
});

test('近い地上/旧居の枝を拾い、木の足場と往復が同点でも既存在庫を採る', () => {
  for (const source of ['ground', 'abandonedNest']) for (const range of ['near', 'tie']) {
    const world = clearing(), point = range === 'near' ? { x: 11, y: 10 } : { x: 10, y: 8 };
    const outward = findPath(world, world.character, point), homeward = findPath(world, point, world.nest);
    assert.deepEqual([outward.length, homeward.length], range === 'near' ? [1, 1] : [2, 2]);
    if (source === 'ground') tileAt(world, point.x, point.y).twigs = BUNDLE;
    else world.abandonedNests.push({ ...point, leaves: 0, twigs: BUNDLE });
    advance(world);
    assert.equal(world.character.intent, 'gather', source);
    assert.equal(world.character.materialKind, 'twig', source);
    assert.deepEqual(world.character.target, point);
    assert.equal(world.character.gatherSource, source === 'ground' ? null : 'abandonedNest');
    assert.equal(world.character.cutTarget, null); assert.equal(world.stats.treesFelled, 0);
  }
});

test('視界内の地上/旧居の枝より木の往復が近ければ伐り、同じ往路なら帰路も比較する', () => {
  for (const source of ['ground', 'abandonedNest']) for (const difference of ['outward', 'homeward']) {
    const world = clearing(), point = difference === 'outward' ? { x: 7, y: 10 } : { x: 10, y: 8 };
    if (difference === 'homeward') world.nest.x = 14;
    if (source === 'ground') tileAt(world, point.x, point.y).twigs = BUNDLE;
    else world.abandonedNests.push({ ...point, leaves: 0, twigs: BUNDLE });
    const foot = { x: 12, y: 10 };
    assert.deepEqual([findPath(world, world.character, foot).length, findPath(world, foot, world.nest).length], [2, 2]);
    assert.deepEqual([findPath(world, world.character, point).length, findPath(world, point, world.nest).length],
      difference === 'outward' ? [3, 3] : [2, 6]);
    advance(world);
    assert.equal(world.character.intent, 'chop', `${source}: ${difference}`);
    assert.deepEqual(world.character.target, foot);
    assert.equal(world.character.cutTarget.id, CUT_ID);
    assert.equal(source === 'ground' ? tileAt(world, point.x, point.y).twigs : world.abandonedNests[0].twigs,
      BUNDLE, '選択時に既存の枝を減らさない');
    assert.equal(world.character.carrying, null); assert.equal(world.stats.treesFelled, 0);
  }
});

test('到達できる迂回が必要なら直線距離で決めず、地上/旧居の枝と木の実往復を比較する', () => {
  for (const source of ['ground', 'abandonedNest']) for (const detour of ['stock', 'tree']) {
    const world = clearing(), point = detour === 'stock' ? { x: 10, y: 8 } : { x: 10, y: 7 };
    if (source === 'ground') tileAt(world, point.x, point.y).twigs = BUNDLE;
    else world.abandonedNests.push({ ...point, leaves: 0, twigs: BUNDLE });
    const withoutDetour = structuredClone(world);
    advance(withoutDetour);
    assert.equal(withoutDetour.character.intent, detour === 'stock' ? 'gather' : 'chop');
    if (detour === 'stock') tileAt(world, 10, 9).terrain = 'water';
    else for (const y of [9, 10, 11]) tileAt(world, 11, y).terrain = 'water';
    const foot = { x: 12, y: 10 }, outward = findPath(world, world.character, point);
    const homeward = findPath(world, point, world.nest);
    assert.ok(outward && homeward, '枝は迂回して往復できる');
    assert.deepEqual([outward.length, homeward.length], detour === 'stock' ? [4, 4] : [3, 3]);
    assert.deepEqual([findPath(world, world.character, foot).length, findPath(world, foot, world.nest).length],
      detour === 'stock' ? [2, 2] : [6, 6]);
    advance(world);
    assert.equal(world.character.intent, detour === 'stock' ? 'chop' : 'gather', `${source}: ${detour}`);
    assert.deepEqual(world.character.target, detour === 'stock' ? foot : point);
    assert.equal(world.character.carrying, null); assert.equal(world.stats.treesFelled, 0);
  }
});

test('一束未満・視界外・到達不能の枝を合算して伐採を禁止しない', () => {
  for (const condition of ['small', 'distant', 'unreachable']) {
    const world = clearing();
    if (condition === 'small') {
      tileAt(world, 11, 10).twigs = 0.159;
      world.abandonedNests.push({ x: 11, y: 10, leaves: 0, twigs: 0.159 });
    } else {
      const point = condition === 'distant' ? { x: 3, y: 10 } : { x: 7, y: 10 };
      tileAt(world, point.x, point.y).twigs = BUNDLE;
      world.abandonedNests.push({ ...point, leaves: 0, twigs: BUNDLE });
      if (condition === 'unreachable') isolate(world, point);
    }
    advance(world); assert.equal(world.character.intent, 'chop', condition);
  }
});

test('成長・実・材料容量と葉枝の釣り合いの境界を守る', () => {
  for (const [label, change, accepted] of [
    ['成長ちょうど', w => { tree(w).growth = 0.45; }, true],
    ['成長不足', w => { tree(w).growth = 0.45 - 1e-8; }, false],
    ['実が一個未満', w => { tree(w).fruit = 1 - 1e-8; }, true],
    ['採れる実', w => { tree(w).fruit = 1; }, false],
    ['枝と葉が等量', w => { w.nest.twigs = w.nest.leaves; }, true],
    ['葉の方が不足', w => { w.nest.twigs = w.nest.leaves + 1e-8; }, false],
    ['容量ちょうど', w => { w.nest.leaves = 2.4; w.nest.twigs = 2.24; }, true],
    ['容量不足', w => { w.nest.leaves = 2.4; w.nest.twigs = 2.24 + 1e-8; }, false],
  ]) {
    const world = clearing(); change(world); advance(world);
    assert.equal(world.character.intent === 'chop', accepted, label);
    assert.equal(world.character.carrying, null); assert.equal(world.stats.treesFelled, 0);
  }
});

test('食料は到達できる近隣の成木2本と整数4個を残す', () => {
  for (const [label, change, accepted] of [
    ['成木2本に2個ずつ', () => {}, true],
    ['一方は成熟境界', w => { w.trees[1].growth = 0.8; }, true],
    ['成木一本に4個', w => { w.trees[1].fruit = 4; w.trees[2].fruit = 0; }, false],
    ['小数を足すと4個', w => { w.trees[1].fruit = 1.9; w.trees[2].fruit = 2.1; }, false],
    ['一方が未成熟', w => { w.trees[1].growth = 0.8 - 1e-8; }, false],
    ['一方が視界外', w => { w.trees[1].x = 17; }, false],
    ['一方が到達不能', w => { isolate(w, w.trees[1]); }, false],
  ]) {
    const world = clearing(); change(world); advance(world);
    assert.equal(world.character.intent === 'chop', accepted, label);
    assert.equal(world.trees.length, 3); assert.equal(world.stats.treesFelled, 0);
  }
});

test('出発地点か作業足場の片方でしか見えない食料を当てにしない', () => {
  for (const condition of ['departureOnly', 'workplaceOnly']) {
    const world = clearing(); tree(world).x = 16;
    if (condition === 'departureOnly') {
      Object.assign(world.trees[1], { x: 6, y: 10 });
      Object.assign(world.trees[2], { x: 10, y: 6 });
    } else {
      Object.assign(world.trees[1], { x: 17, y: 9 });
    }
    advance(world);
    assert.notEqual(world.character.intent, 'chop', condition);
    assert.equal(world.character.cutTarget, null); assert.equal(world.stats.treesFelled, 0);
  }
});

test('認知6セル・寝床12セル・作業間隔・足場と帰路を確認して出発する', () => {
  for (const [label, change, accepted] of [
    ['木まで6セル', w => { tree(w).x = 16; }, true],
    ['木まで7セル', w => { tree(w).x = 17; }, false],
    ['寝床まで12セル', w => { w.nest.x = 22; }, true],
    ['寝床まで13セル', w => { w.nest.x = 23; }, false],
    ['120tickの間隔', w => { w.character.lastBuildTick = w.tick + 1 - 120; }, true],
    ['119tickの間隔', w => { w.character.lastBuildTick = w.tick + 1 - 119; }, false],
    ['左右に足場なし', w => { tileAt(w, 12, 10).terrain = 'water'; tileAt(w, 18, 10).terrain = 'water'; }, false],
    ['寝床への帰路なし', w => { Object.assign(w.nest, { x: 5, y: 10 }); isolate(w, w.nest); }, false],
  ]) {
    const world = clearing(); change(world); advance(world);
    assert.equal(world.character.intent === 'chop', accepted, label);
  }
});

test('開始時の空腹だけでなく、往復・伐採・組み込みと移動待ちを見積もる', () => {
  const ready = clearing(); ready.character.hunger = 44;
  advance(ready); assert.equal(ready.character.intent, 'chop');
  const hungry = clearing(); hungry.character.hunger = 46;
  advance(hungry); assert.notEqual(hungry.character.intent, 'chop');
  assert.ok(hungry.character.hunger < 48, '出発時は生活中断の閾値未満');
  const waiting = clearing(); waiting.character.hunger = 44; waiting.character.moveCooldown = 40;
  advance(waiting); assert.notEqual(waiting.character.intent, 'chop', '残っている移動待ちも含める');
});

test('新規の左右3セルへ実際に歩き、木へ向いて48tick完了するまでは伐らない', () => {
  for (const side of [1, -1]) {
    const world = clearing(side), original = structuredClone(tree(world));
    beginWork(world);
    assert.equal(world.stats.steps, 2);
    assert.equal(world.character.y, original.y);
    assert.equal(Math.abs(world.character.x - original.x), 3);
    assert.equal(world.character.facing, side > 0 ? 'right' : 'left');
    assert.equal(world.character.actionTicks, 0);
    advance(world, 47);
    assert.deepEqual(tree(world), original);
    assert.equal(world.character.carrying, null); assert.equal(world.stats.treesFelled, 0);
    advance(world);
    assert.equal(tree(world), undefined); assert.equal(world.stats.treesFelled, 1);
    assert.equal(world.character.carrying, 'twig'); assert.equal(world.character.cutTarget, null);
  }
});

test('左右どちらも食料と往復を満たしていても、間の1/2セルが水ならその側からは伐らない', () => {
  for (const leftGap of [1, 2]) for (const rightGap of [1, 2]) {
    const world = clearing();
    // 両足場から同じ食料が6セル以内にあり、陸地なら両側の実経路が成立する。
    world.trees[1].x = 14; world.trees[2].x = 14;
    const original = structuredClone(tree(world));
    for (const blockedSide of [-1, 1]) {
      const oneSide = structuredClone(world);
      const gap = blockedSide < 0 ? leftGap : rightGap;
      tileAt(oneSide, original.x + blockedSide * gap, original.y).terrain = 'water';
      advance(oneSide);
      assert.equal(oneSide.character.intent, 'chop');
      assert.deepEqual(oneSide.character.target, { x: original.x - blockedSide * 3, y: original.y },
        '水を挟む側を使わず、陸地の続く反対側へ歩く');
    }
    tileAt(world, original.x - leftGap, original.y).terrain = 'water';
    tileAt(world, original.x + rightGap, original.y).terrain = 'water';
    for (const side of [-1, 1]) {
      const foot = { x: original.x + side * 3, y: original.y };
      assert.ok(findPath(world, world.character, foot), '足場への経路自体は水面を迂回して成立する');
      assert.ok(findPath(world, foot, world.nest), '寝床への帰路も成立する');
    }
    advance(world);
    assert.notEqual(world.character.intent, 'chop');
    assert.equal(world.character.cutTarget, null);
    assert.deepEqual(tree(world), original); assert.equal(world.stats.treesFelled, 0);
  }
});

test('歩行中/47tick作業中に間の1/2セルが水へ変わると、木と材料を減らさず切り上げる', () => {
  for (const side of [-1, 1]) for (const phase of ['walking', 'chopping']) for (const gap of [1, 2]) {
    const world = clearing(side);
    if (phase === 'walking') advance(world);
    else { beginWork(world); advance(world, 47); }
    const original = structuredClone(tree(world)), mass = woodMass(world);
    assert.equal(world.character.intent, 'chop');
    assert.equal(world.character.path.length > 0, phase === 'walking');
    tileAt(world, original.x - side * gap, original.y).terrain = 'water';
    advance(world);
    assert.notEqual(world.character.intent, 'chop');
    assert.equal(world.character.cutTarget, null); assert.equal(world.character.carrying, null);
    assert.deepEqual(tree(world), original); assert.equal(world.stats.treesFelled, 0);
    assert.equal(world.stats.materialsGathered, 0); close(woodMass(world), mass);
  }
});

test('保存済みの新3セル/旧1セルの移動と作業は、現行版でも対象と足場を替えず続けられる', () => {
  for (const span of [1, 3]) for (const side of [-1, 1]) for (const phase of ['walking', 'chopping']) {
    const previous = clearing(side);
    if (span === 1) previous.simulationVersion = 23;
    if (phase === 'walking') advance(previous);
    else { beginWork(previous); advance(previous, 17); }
    assert.equal(previous.character.intent, 'chop');
    assert.equal(distance(previous.character.target, previous.character.cutTarget), span);
    // 保存形式の移行検証は専用統合試験で行い、ここでは版以外を保持した計画の実行を確認する。
    const world = JSON.parse(JSON.stringify(previous)); world.simulationVersion = SIMULATION_VERSION;
    const plan = structuredClone(world.character), original = structuredClone(tree(world));
    advance(world);
    assert.deepEqual(world.character.target, plan.target);
    assert.deepEqual(world.character.cutTarget, plan.cutTarget);
    assert.equal(world.character.lastBuildTick, plan.lastBuildTick, '作業開始時刻を再設定しない');
    if (phase === 'walking') assert.deepEqual(world.character.path, plan.path.slice(1), '保存した経路を一歩進める');
    else assert.equal(world.character.actionTicks, 18, '保存した作業時間の次tickから続ける');
    until(world, () => world.character.action === 'chop' && world.character.path.length === 0);
    assert.deepEqual({ x: world.character.x, y: world.character.y }, plan.target);
    assert.equal(world.character.facing, side > 0 ? 'right' : 'left');
    advance(world, 47 - world.character.actionTicks);
    assert.deepEqual(tree(world), original); assert.equal(world.stats.treesFelled, 0);
    advance(world);
    assert.equal(tree(world), undefined); assert.equal(world.stats.treesFelled, 1);
    assert.equal(world.character.carrying, 'twig'); close(woodMass(world), 0.45 * original.growth);
  }
});

test('伐採の一束と倒木残量を保存し、木陰・根元の葉・実食料と自然枯死を分離する', () => {
  const world = clearing(); beginWork(world);
  const original = structuredClone(tree(world)), food = structuredClone(world.trees.filter(t => t.id !== CUT_ID));
  const shadeBefore = tileAt(world, original.x, original.y).shade, withered = world.stats.withered;
  const gathered = world.stats.materialsGathered, seeds = structuredClone(world.seeds);
  const fertilityBefore = tileAt(world, original.x, original.y).fertility;
  advance(world, 48);
  const wood = world.deadwood.find(item => item.id === CUT_ID);
  assert.deepEqual({ id: wood.id, x: wood.x, y: wood.y, shape: wood.shape, growth: wood.growth },
    { id: original.id, x: original.x, y: original.y, shape: original.shape, growth: original.growth });
  close(0.45 * wood.growth * wood.remaining + BUNDLE, 0.45 * original.growth, '元の木材から一束を取り出す');
  close(woodMass(world), 0.45 * original.growth, '地上・所持・寝床・倒木の収支');
  close(tileAt(world, original.x, original.y).litter, 0);
  close(tileAt(world, original.x, original.y).fertility, Math.min(1, fertilityBefore + original.growth * 0.3 * 0.06));
  assert.ok(tileAt(world, original.x, original.y).shade < shadeBefore);
  assert.deepEqual(world.trees, food, '残した食料木を消費しない'); assert.deepEqual(world.seeds, seeds);
  assert.equal(world.stats.withered, withered); assert.equal(world.stats.materialsGathered, gathered + 1);
  assert.deepEqual(world.character.carryingFrom, { x: original.x, y: original.y });
  assert.equal(world.diary.filter(entry => entry.type === 'tree-fell').length, 1);
  advance(world); assert.equal(world.stats.treesFelled, 1, '完了の次tickで再び伐らない');
});

test('倒木上限では古い残材だけを根元へ還元し、新しい木からの一束と重複しない', () => {
  const world = clearing();
  world.deadwood = Array.from({ length: MAX_DEADWOOD }, (_, i) => ({ id: i, x: i + 1, y: 2,
    shape: i * 3, growth: 1, remaining: 0.5 }));
  const oldest = world.deadwood[0], root = tileAt(world, oldest.x, oldest.y);
  root.twigs = 0.95; root.fertility = 0.4;
  const rest = structuredClone(world.deadwood.slice(1));
  beginWork(world); advance(world, 48);
  assert.equal(world.deadwood.length, MAX_DEADWOOD);
  assert.deepEqual(world.deadwood.slice(0, -1), rest);
  assert.equal(world.deadwood.at(-1).id, CUT_ID);
  close(root.twigs, 1); close(root.fertility, 0.4 + (0.45 * 0.5 - 0.05) * 0.06);
  close(BUNDLE + 0.45 * world.deadwood.at(-1).growth * world.deadwood.at(-1).remaining, 0.45 * 0.6);
  assert.equal(world.stats.treesFelled, 1); assert.equal(world.stats.withered, 0);
});

test('対象の消失・同座標の別ID・同IDの別座標・結実・食料喪失・満床で伐る前に中止する', () => {
  for (const [label, change] of [
    ['消失', w => { w.trees = w.trees.filter(t => t.id !== CUT_ID); }],
    ['同座標の別木', w => { tree(w).id = 103; }],
    ['同IDの別座標', w => { tree(w).x++; }],
    ['結実', w => { tree(w).fruit = 1; }],
    ['残す食料の不足', w => { w.trees[1].fruit = 1; }],
    ['満床', w => { w.nest.twigs = 2.4; w.nest.leaves = 2.4; }],
  ]) {
    const world = clearing(); beginWork(world); advance(world, 47); change(world);
    const plants = structuredClone(world.trees), mass = woodMass(world);
    advance(world);
    assert.equal(world.stats.treesFelled, 0, label); assert.equal(world.stats.materialsGathered, 0, label);
    assert.deepEqual(world.trees, plants, label); assert.equal(world.deadwood.length, 0, label);
    assert.equal(world.character.cutTarget, null, label); assert.equal(world.character.carrying, null, label);
    assert.notEqual(world.character.intent, 'chop', label); close(woodMass(world), mass, label);
  }
});

test('迂回中は視界外の木の消失を先読みせず、6セルへ戻った次の判断で中断する', () => {
  const world = clearing(); advance(world);
  assert.equal(world.character.intent, 'chop');
  // 保存され得る迂回途中を用意し、対象の原座標へ実際の一歩ずつで近づく。
  Object.assign(world.character, { x: 4, y: 10, previousX: 4, previousY: 10, moveCooldown: 0,
    path: Array.from({ length: 8 }, (_, i) => ({ x: i + 5, y: 10 })) });
  world.trees = world.trees.filter(item => item.id !== CUT_ID);
  advance(world);
  assert.equal(world.character.x, 5); assert.equal(world.character.intent, 'chop');
  assert.equal(world.character.cutTarget.id, CUT_ID, '見えない段階では覚えた対象を保つ');
  until(world, () => world.character.x === 9);
  assert.equal(world.character.intent, 'chop', '移動で認知境界へ戻ったところ');
  advance(world);
  assert.notEqual(world.character.intent, 'chop'); assert.equal(world.character.cutTarget, null);
  assert.equal(world.character.carrying, null); assert.equal(world.stats.treesFelled, 0);
  assert.equal(world.deadwood.length, 0);
});

test('伐る前は空腹・疲労・光不足・雨・夜を優先し、木や材料を減らさない', () => {
  for (const [label, change] of [
    ['空腹', w => { w.character.hunger = 48; }],
    ['疲労', w => { w.character.energy = 24; }],
    ['光不足', w => { w.character.light = 47; }],
    ['雨', w => { w.weather = 'rain'; }],
    ['夜', w => { w.tick = 1500; w.character.energy = 90; }],
  ]) {
    const world = clearing(); beginWork(world); advance(world, 47);
    const original = structuredClone(tree(world)); change(world); advance(world);
    assert.deepEqual(tree(world), original, label); assert.equal(world.stats.treesFelled, 0, label);
    assert.equal(world.character.cutTarget, null, label); assert.equal(world.character.carrying, null, label);
    assert.notEqual(world.character.intent, 'chop', label); close(woodMass(world), 0, label);
  }
});

test('伐採後に生活を優先した場合は実所持の一束を足元へ一度だけ戻す', () => {
  const world = clearing(); beginWork(world); advance(world, 48);
  const point = { x: world.character.x, y: world.character.y }, amount = woodMass(world);
  assert.equal(world.character.carrying, 'twig');
  world.character.hunger = 60; advance(world);
  assert.equal(world.character.carrying, null); assert.equal(world.character.carryingFrom, null);
  assert.equal(world.character.cutTarget, null); close(tileAt(world, point.x, point.y).twigs, BUNDLE);
  close(woodMass(world), amount); assert.equal(world.stats.nestBuilds, 0);
  advance(world); close(tileAt(world, point.x, point.y).twigs, BUNDLE);
  assert.equal(world.stats.treesFelled, 1); close(woodMass(world), amount);
});

test('伐った場所から実際に帰還し、24tickの組み込み後に寝床の枝が増える', () => {
  const world = clearing(); beginWork(world); advance(world, 48);
  assert.equal(world.nest.twigs, 0);
  assert.ok(distance(world.character, world.nest) > 0);
  until(world, () => world.character.action === 'build' && world.character.path.length === 0);
  assert.deepEqual(world.character.target, { x: world.nest.x, y: world.nest.y - 1 });
  assert.equal(world.character.x, world.nest.x); assert.equal(world.character.y, world.nest.y - 1);
  assert.equal(world.character.facing, 'front'); assert.equal(world.stats.steps, 5);
  advance(world, 23); assert.equal(world.nest.twigs, 0); assert.equal(world.character.carrying, 'twig');
  advance(world); close(world.nest.twigs, BUNDLE);
  assert.equal(world.character.carrying, null); assert.equal(world.character.cutTarget, null);
  assert.equal(world.stats.nestBuilds, 1); assert.equal(world.nest.repairs, 1);
  assert.equal(world.stats.treesFelled, 1); close(woodMass(world), 0.45 * 0.6);
});

test('環境更新を含むstepWorldでも伐採から一束の帰還と組み込みまで続く', () => {
  const world = clearing(), start = world.tick;
  for (let i = 0; i < 180 && world.stats.nestBuilds === 0; i++) stepWorld(world);
  assert.equal(world.stats.treesFelled, 1); assert.equal(world.stats.nestBuilds, 1);
  assert.equal(tree(world), undefined); assert.equal(world.character.carrying, null);
  assert.ok(world.tick - start >= 48 + 24, '身体と庭を更新しながら作業時間を進める');
  assert.ok(world.nest.twigs > 0.15 && world.nest.twigs <= BUNDLE);
  assert.equal(world.stats.withered, 0); assert.equal(world.trees.length, 2);
  assert.ok(world.trees.reduce((sum, item) => sum + Math.floor(item.fruit), 0) >= 4);
});
