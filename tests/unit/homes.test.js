import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { socialAction } from '../../src/character/social.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { updateNestComfort } from '../../src/simulation/ecology.js';
import { MAX_ABANDONED_NESTS } from '../../src/core/config.js';
import { initializeHomes, updateHomeExperience, relocationCandidates, canRelocateTo,
  completeRelocation, updateAbandonedNests, neutralArchitecture } from '../../src/simulation/homes.js';

const HOME = { x: 10, y: 10 };
const DESTINATION = { x: 14, y: 10 };
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-10,
  `${message ?? '値が一致する'}: ${actual} ≈ ${expected}`);

function garden() {
  const world = createWorld({ seed: '寝床の移転を確認', season: 'spring' });
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0, shade: 0, wear: 0, moisture: 0.5, fertility: 0.3, puddle: 0,
    footprints: 0, litter: 0, twigs: 0 });
  world.trees = []; world.flowers = []; world.bushes = [];
  world.tick = 600; world.weather = 'sunny';
  Object.assign(world.nest, HOME, { leaves: 0.8, twigs: 0.6, repairs: 7, dampExposure: 0.8 });
  updateNestComfort(world);
  world.abandonedNests = [];
  world.stats.nestMoves = 0;
  Object.assign(world.character, HOME, { previousX: 10, previousY: 10,
    energy: 90, hunger: 15, light: 90, action: 'explore', intent: 'explore',
    target: null, path: [], actionTicks: 0, moveCooldown: 0, memory: [],
    carrying: null, carryingFrom: null, materialKind: null, inspectKind: null,
    lastLeisureTick: 600, lastBuildTick: 600, wetness: 0 });
  tileAt(world, DESTINATION.x, DESTINATION.y).grass = 0.5;
  return world;
}

function advance(world, count = 1) {
  for (let index = 0; index < count; index++) {
    world.tick++;
    stepCharacter(world);
  }
}

function until(world, condition, limit = 80) {
  for (let index = 0; index < limit && !condition(); index++) advance(world);
  assert.ok(condition(), `${limit}tick以内に到達する`);
}

function arrived(world, point = DESTINATION) {
  Object.assign(world.character, point, { previousX: point.x, previousY: point.y,
    target: { ...point }, path: [], action: 'relocate', intent: 'relocate', actionTicks: 32 });
}

test('旧世界の初期化は追加状態だけを補い、経験・旧居・乱数を作り直さない', () => {
  const world = garden();
  delete world.nest.dampExposure; delete world.abandonedNests; delete world.stats.nestMoves;
  const expected = structuredClone(world);
  expected.nest.dampExposure = 0; expected.abandonedNests = []; expected.stats.nestMoves = 0;
  initializeHomes(world);
  assert.deepEqual(world, expected);
  world.nest.dampExposure = 0.7;
  world.stats.nestMoves = 2;
  world.abandonedNests = [{ x: 2, y: 2, leaves: 0.4, twigs: 0.2 }];
  const initialized = structuredClone(world);
  initializeHomes(world);
  assert.deepEqual(world, initialized);
});

test('寝床の濡れは近傍2セルで経験し、離れた場所からは推測しない', () => {
  const world = garden(); world.nest.dampExposure = 0;
  tileAt(world, HOME.x, HOME.y).puddle = 1;
  world.character.x = 12;
  updateHomeExperience(world);
  close(world.nest.dampExposure, 0.015);
  world.tick += 20; world.character.x = 13;
  updateHomeExperience(world);
  close(world.nest.dampExposure, 0.015);
  world.tick += 20; world.character.x = 10; world.character.y = 12;
  updateHomeExperience(world);
  close(world.nest.dampExposure, 0.015 + (1 - 0.015) * 0.015);
});

test('濡れ経験は20tickの境界だけで更新する', () => {
  const world = garden(); world.nest.dampExposure = 0;
  tileAt(world, HOME.x, HOME.y).puddle = 1;
  for (let tick = 601; tick < 620; tick++) { world.tick = tick; updateHomeExperience(world); }
  assert.equal(world.nest.dampExposure, 0);
  world.tick = 620; updateHomeExperience(world);
  close(world.nest.dampExposure, 0.015);
});

test('短い雨では移転せず、濡れの継続で経験し、乾くと回復する', () => {
  const world = garden(); world.nest.dampExposure = 0;
  tileAt(world, HOME.x, HOME.y).puddle = 1;
  const rng = world.rngState;
  for (let i = 0; i < 10; i++) { world.tick += 20; updateHomeExperience(world); }
  assert.ok(world.nest.dampExposure < 0.55);
  assert.deepEqual(relocationCandidates(world), []);
  for (let i = 0; i < 50; i++) { world.tick += 20; updateHomeExperience(world); }
  assert.ok(world.nest.dampExposure > 0.55);
  assert.ok(relocationCandidates(world).length > 0);
  tileAt(world, HOME.x, HOME.y).puddle = 0;
  for (let i = 0; i < 80; i++) { world.tick += 20; updateHomeExperience(world); }
  assert.ok(world.nest.dampExposure < 0.22);
  assert.deepEqual(relocationCandidates(world), []);
  assert.equal(world.rngState, rng);
});

test('日陰だけでは濡れ経験を増やさず、移転を始めない', () => {
  const world = garden(); world.nest.dampExposure = 0;
  tileAt(world, HOME.x, HOME.y).shade = 1;
  for (let i = 0; i < 120; i++) { world.tick += 20; updateHomeExperience(world); }
  assert.equal(world.nest.dampExposure, 0);
  assert.deepEqual(relocationCandidates(world), []);
});

test('候補は現在地の視界と旧寝床からの距離を両方満たす', () => {
  const world = garden();
  const listed = point => relocationCandidates(world).some(item => item.x === point.x && item.y === point.y);
  assert.equal(canRelocateTo(world, DESTINATION), true);
  const closeHome = { x: 13, y: 10 }, far = { x: 17, y: 10 };
  tileAt(world, closeHome.x, closeHome.y).grass = 0.5;
  tileAt(world, far.x, far.y).grass = 0.5;
  assert.equal(canRelocateTo(world, closeHome), false);
  assert.equal(listed(closeHome), false);
  assert.equal(listed(far), false);
  world.config.personality = 'curious';
  assert.equal(listed(far), true);
  world.character.x = 25;
  assert.equal(listed(DESTINATION), false);
  assert.equal(canRelocateTo(world, { x: -1, y: 0 }), false);
});

test('他家や建設予定地の隣は引っ越し先に提案できるが、同じ敷地は提案も定着もできない', () => {
  for (const planned of [false, true]) {
    const world = garden();
    const site = { x: 15, y: 10 };
    tileAt(world, site.x, site.y).grass = 0.5;
    const neighbor = { ...world.nest, id: 2, x: 25 };
    world.nests.push(neighbor);
    world.groups.push({ id: 2, split: planned ? site : null });
    if (!planned) Object.assign(neighbor, site);
    const suggest = point => socialAction(world, { type: 'suggest', ...point }).ok;
    assert.equal(suggest(DESTINATION), true);
    assert.equal(canRelocateTo(world, DESTINATION), true);
    assert.equal(suggest(site), false);
    assert.equal(canRelocateTo(world, site), false);
    arrived(world);
    Object.assign(planned ? site : neighbor, DESTINATION);
    assert.equal(completeRelocation(world), false);
    assert.equal(world.stats.nestMoves, 0);

    world.simulationVersion = 60;
    Object.assign(planned ? site : neighbor, { x: 15 });
    assert.equal(canRelocateTo(world, DESTINATION), false);
    assert.equal(suggest(DESTINATION), planned, '旧版の提案は既存の寝床までの距離だけを調べる');
  }
});

test('同じ実りと足場なら他家や建設予定地から採りづらい側に移る', () => {
  const world = garden();
  tileAt(world, 6, 10).grass = 0.5;
  world.character.memory = [5, 15].map(x => ({ x, y: 10, fruit: 3, lastSeen: world.tick }));
  const preferred = () => relocationCandidates(world)[0].x;
  assert.equal(preferred(), 6, '競合がなければ同点で西側');
  const neighbor = { ...world.nest, id: 2, x: 4 };
  world.nests.push(neighbor);
  const group = { id: 2, split: null };
  world.groups.push(group);
  assert.equal(preferred(), 14, '西の実は隣家が近い');
  Object.assign(neighbor, { x: 10, y: 4 });
  assert.equal(preferred(), 6, 'どちらの実にも同じだけ通える隣家');
  group.split = { x: 4, y: 10 };
  const before = structuredClone(world);
  assert.equal(preferred(), 14, '建設予定の西側を避ける');
  assert.deepEqual(world, before);
});

test('候補は濡れ経験・乾きの差・草・踏圧の境界を守る', () => {
  const changes = [
    { name: '濡れ経験不足', nest: { dampExposure: 0.549 }, valid: false },
    { name: '水量上限超え', tile: { puddle: 0.221 }, valid: false },
    { name: '水量上限ちょうど', tile: { puddle: 0.22 }, valid: true },
    { name: '乾きの差不足', nest: { dampExposure: 0.55 }, tile: { puddle: 0.21 }, valid: false },
    { name: '乾きの差を満たす', nest: { dampExposure: 0.55 }, tile: { puddle: 0.2 }, valid: true },
    { name: '草量下限', tile: { grass: 0.15 }, valid: false },
    { name: '踏圧上限', tile: { wear: 0.55 }, valid: false },
    { name: '水地形', tile: { terrain: 'water' }, valid: false },
  ];
  for (const change of changes) {
    const world = garden();
    Object.assign(world.nest, change.nest);
    Object.assign(tileAt(world, DESTINATION.x, DESTINATION.y), change.tile);
    assert.equal(canRelocateTo(world, DESTINATION), change.valid, change.name);
  }
});

test('木・花・茂みの根元を候補にせず、隣の植物は勝手に消さない', () => {
  for (const field of ['trees', 'flowers', 'bushes']) {
    const world = garden();
    world[field].push({ ...DESTINATION });
    assert.equal(canRelocateTo(world, DESTINATION), false, field);
    world[field][0].x++;
    assert.equal(canRelocateTo(world, DESTINATION), true, `${field}の隣`);
    assert.equal(world[field].length, 1);
  }
});

test('候補探索は決定的で、世界・乱数・記憶を変更しない', () => {
  const world = garden();
  tileAt(world, 10, 15).grass = 0.5;
  tileAt(world, 15, 10).grass = 0.5;
  world.character.memory = [{ x: 16, y: 10, fruit: 3, lastSeen: 600 }];
  const before = structuredClone(world);
  const first = relocationCandidates(world);
  assert.ok(first.length >= 3);
  assert.deepEqual(relocationCandidates(world), first);
  assert.deepEqual(world, before);
});

test('自分の次の一歩で草や踏圧の条件を外れる場所へは移転を始めない', () => {
  for (const tileState of [{ grass: 0.2 }, { wear: 0.5 }]) {
    const world = garden();
    Object.assign(tileAt(world, DESTINATION.x, DESTINATION.y), tileState);
    assert.equal(canRelocateTo(world, DESTINATION), true, '現在の土地条件だけなら適地');
    assert.deepEqual(relocationCandidates(world), [], '未到着地点には最後の一歩の余裕も必要');
    advance(world);
    assert.notEqual(world.character.intent, 'relocate');
    assert.equal(world.stats.nestMoves, 0);
  }
});

test('最後の一歩を踏んでも境界を満たす候補なら到着して定着できる', () => {
  const world = garden();
  Object.assign(tileAt(world, DESTINATION.x, DESTINATION.y), { grass: 0.206, wear: 0.474 });
  assert.ok(relocationCandidates(world).some(point => point.x === DESTINATION.x && point.y === DESTINATION.y));
  advance(world);
  assert.equal(world.character.intent, 'relocate');
  until(world, () => world.character.path.length === 0);
  close(tileAt(world, DESTINATION.x, DESTINATION.y).grass, 0.151);
  close(tileAt(world, DESTINATION.x, DESTINATION.y).wear, 0.549);
  advance(world, 32);
  assert.equal(world.stats.nestMoves, 1);
  assert.equal(world.nest.x, DESTINATION.x);
});

test('すでに立っている候補には架空の一歩を加えず、その場で整える', () => {
  const world = garden();
  Object.assign(world.character, DESTINATION, { previousX: DESTINATION.x, previousY: DESTINATION.y });
  Object.assign(tileAt(world, DESTINATION.x, DESTINATION.y), { grass: 0.2, wear: 0.5 });
  assert.ok(relocationCandidates(world).some(point => point.x === DESTINATION.x && point.y === DESTINATION.y));
  advance(world);
  assert.equal(world.character.action, 'relocate');
  assert.equal(world.character.path.length, 0);
  advance(world, 32);
  assert.equal(world.stats.nestMoves, 1);
  assert.equal(world.stats.steps, 0);
  assert.equal(tileAt(world, DESTINATION.x, DESTINATION.y).grass, 0.2);
  assert.equal(tileAt(world, DESTINATION.x, DESTINATION.y).wear, 0.5);
});

test('到着前や不適地では寝床を切り替えず、到着完了で材料を旧座標に残す', () => {
  const world = garden();
  world.character.target = { ...DESTINATION }; world.character.intent = 'relocate';
  const before = structuredClone(world);
  assert.equal(completeRelocation(world), false);
  assert.deepEqual(world, before);
  arrived(world);
  const rng = world.rngState;
  assert.equal(completeRelocation(world), true);
  assert.equal(world.nest.x, DESTINATION.x); assert.equal(world.nest.y, DESTINATION.y);
  assert.equal(world.nest.leaves, 0); assert.equal(world.nest.twigs, 0);
  assert.equal(world.nest.comfort, 0); assert.equal(world.nest.dampExposure, 0);
  assert.equal(world.abandonedNests.length, 1);
  assert.equal(world.abandonedNests[0].x, HOME.x); assert.equal(world.abandonedNests[0].y, HOME.y);
  assert.equal(world.abandonedNests[0].leaves, 0.8); assert.equal(world.abandonedNests[0].twigs, 0.6);
  assert.equal(world.stats.nestMoves, 1);
  assert.equal(world.rngState, rng);
  const events = world.diary.filter(entry => entry.type === 'nest-move');
  assert.equal(events.length, 1);
  assert.match(events[0].text, /11, 11/);
  assert.match(events[0].text, /15, 11/);
  const after = structuredClone(world);
  assert.equal(completeRelocation(world), false);
  assert.deepEqual(world, after, '同じ到着を再処理しない');
});

test('到着後に濡れた候補へは定着せず、現役の材料を保持する', () => {
  const world = garden(); arrived(world);
  tileAt(world, DESTINATION.x, DESTINATION.y).puddle = 0.3;
  const before = structuredClone(world);
  assert.equal(completeRelocation(world), false);
  assert.deepEqual(world, before);
});

test('到着した座標でも別行動・経路途中・持ち物ありなら移転を完了しない', () => {
  for (const state of [{ intent: 'explore' }, { target: null },
    { path: [{ x: 15, y: 10 }] }, { carrying: 'leaf' }]) {
    const world = garden(); arrived(world);
    Object.assign(world.character, state);
    const before = structuredClone(world);
    assert.equal(completeRelocation(world), false);
    assert.deepEqual(world, before);
  }
});

test('実際に歩いて到着し、32tick整え終わるまで睡眠先と材料を移さない', () => {
  const world = garden();
  advance(world);
  assert.equal(world.character.intent, 'relocate');
  assert.ok(world.character.path.length > 0);
  assert.equal(world.nest.x, HOME.x);
  until(world, () => world.character.path.length === 0);
  assert.equal(world.character.action, 'relocate');
  assert.equal(world.nest.x, HOME.x);
  assert.equal(world.stats.nestMoves, 0);
  assert.equal(world.diary.filter(entry => entry.type === 'nest-move').length, 0);
  advance(world, 31);
  assert.equal(world.nest.x, HOME.x);
  assert.equal(world.nest.leaves, 0.8);
  advance(world);
  assert.equal(world.nest.x, DESTINATION.x);
  assert.equal(world.stats.nestMoves, 1);
  assert.equal(world.abandonedNests.length, 1);
});

test('移転中の空腹・眠気・光不足・雨では旧居を残して生活へ戻る', () => {
  for (const state of [{ hunger: 60 }, { energy: 10 }, { light: 10 }, { rain: true }]) {
    const world = garden(); advance(world);
    assert.equal(world.character.intent, 'relocate');
    if (state.rain) world.weather = 'rain';
    else Object.assign(world.character, state);
    advance(world);
    assert.notEqual(world.character.intent, 'relocate');
    assert.equal(world.nest.x, HOME.x); assert.equal(world.nest.leaves, 0.8);
    assert.equal(world.stats.nestMoves, 0); assert.equal(world.abandonedNests.length, 0);
  }
});

test('定着作業中の候補悪化や植物の発生でも旧居を保持する', () => {
  for (const blocked of ['puddle', 'flower']) {
    const world = garden(); arrived(world); world.character.actionTicks = 31;
    if (blocked === 'puddle') tileAt(world, DESTINATION.x, DESTINATION.y).puddle = 0.3;
    else world.flowers.push({ id: 0, ...DESTINATION, kind: 0, phase: 'sprout', progress: 0, vitality: 0.8, reserve: 0.5 });
    advance(world);
    assert.notEqual(world.character.intent, 'relocate');
    assert.equal(world.nest.x, HOME.x); assert.equal(world.nest.leaves, 0.8);
    assert.equal(world.stats.nestMoves, 0); assert.equal(world.abandonedNests.length, 0);
  }
});

test('迂回で見えなくなった候補の変化は、再び視界に入ってから確認する', () => {
  const world = garden(), target = { x: 16, y: 10 };
  tileAt(world, DESTINATION.x, DESTINATION.y).grass = 0;
  tileAt(world, target.x, target.y).grass = 0.5;
  Object.assign(world.character, { action: 'walk', intent: 'relocate', target,
    path: [[10, 9], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8], [15, 8], [16, 8], [16, 9], [16, 10]]
      .map(([x, y]) => ({ x, y })) });
  advance(world);
  assert.equal(world.character.y, 9);
  tileAt(world, target.x, target.y).puddle = 0.3;
  advance(world, 3);
  assert.equal(world.character.intent, 'relocate', '視界外の水量変化で目的を変更しない');
  assert.equal(world.character.y, 8);
  until(world, () => world.character.x === 12 && world.character.y === 8);
  advance(world);
  assert.notEqual(world.character.intent, 'relocate');
  assert.equal(world.nest.x, HOME.x); assert.equal(world.stats.nestMoves, 0);
});

test('見えていても到達不能な候補へ移転を開始しない', () => {
  const world = garden();
  for (const [x, y] of [[13, 10], [14, 9], [15, 10], [14, 11]]) tileAt(world, x, y).terrain = 'water';
  advance(world);
  assert.notEqual(world.character.intent, 'relocate');
  assert.equal(world.stats.nestMoves, 0);
  assert.equal(world.nest.x, HOME.x);
});

test('持ち物がある時は運搬と組み込みを優先し、移転を始めない', () => {
  for (const carrying of ['fruit', 'leaf', 'twig']) {
    const world = garden();
    world.character.carrying = carrying;
    world.character.carryingFrom = { ...HOME };
    world.character.materialKind = carrying === 'fruit' ? null : carrying;
    advance(world);
    assert.notEqual(world.character.intent, 'relocate', carrying);
    assert.equal(world.stats.nestMoves, 0);
    assert.equal(world.nest.x, HOME.x);
  }
});

test('旧居の上限超過では最古の材料だけを元の地面へ戻し、余剰を土へ還元する', () => {
  const world = garden();
  assert.equal(MAX_ABANDONED_NESTS, 4);
  world.abandonedNests = [
    { x: 1, y: 1, leaves: 0.3, twigs: 0.2 },
    { x: 2, y: 1, leaves: 0.4, twigs: 0.3 },
    { x: 3, y: 1, leaves: 0.5, twigs: 0.4 },
    { x: 4, y: 1, leaves: 0.6, twigs: 0.5 },
  ];
  const oldGround = tileAt(world, 1, 1);
  Object.assign(oldGround, { litter: 0, twigs: 0.95, fertility: 0.3 });
  const surviving = structuredClone(world.abandonedNests.slice(1));
  arrived(world);
  assert.equal(completeRelocation(world), true);
  assert.equal(world.abandonedNests.length, 4);
  assert.deepEqual(world.abandonedNests.slice(0, 3), surviving);
  assert.deepEqual(world.abandonedNests[3], { ...HOME, leaves: 0.8, twigs: 0.6,
    architecture: neutralArchitecture(), materialTraits: { leafWidth: .5, branchSpread: .5 } });
  assert.equal(oldGround.litter, 0); assert.equal(oldGround.twigs, 1);
  close(oldGround.fertility, 0.3 + (0.3 + 0.15) * 0.06);
  assert.equal(tileAt(world, HOME.x, HOME.y).litter, 0);
  assert.equal(tileAt(world, DESTINATION.x, DESTINATION.y).litter, 0);
});

test('上限いっぱいでも旧居の再利用を先に除き、その場の材料だけを引き継ぐ', () => {
  const world = garden();
  world.abandonedNests = [
    { ...DESTINATION, leaves: 0.4, twigs: 0.3 },
    { x: 2, y: 1, leaves: 0.2, twigs: 0.1 },
    { x: 3, y: 1, leaves: 0.3, twigs: 0.2 },
    { x: 4, y: 1, leaves: 0.5, twigs: 0.4 },
  ];
  const surviving = structuredClone(world.abandonedNests.slice(1));
  const materialBefore = world.nest.leaves + world.nest.twigs
    + world.abandonedNests.reduce((sum, site) => sum + site.leaves + site.twigs, 0);
  arrived(world);
  assert.equal(completeRelocation(world), true);
  assert.equal(world.abandonedNests.length, 4);
  assert.equal(world.nest.leaves, 0.4); assert.equal(world.nest.twigs, 0.3);
  close(world.nest.comfort, 0.4 * 0.65 + 0.3 * 0.35);
  assert.deepEqual(world.abandonedNests.slice(0, 3), surviving);
  assert.deepEqual(world.abandonedNests[3], { ...HOME, leaves: 0.8, twigs: 0.6,
    architecture: neutralArchitecture(), materialTraits: { leafWidth: .5, branchSpread: .5 } });
  const materialAfter = world.nest.leaves + world.nest.twigs
    + world.abandonedNests.reduce((sum, site) => sum + site.leaves + site.twigs, 0);
  close(materialAfter, materialBefore, '材料の総量を保存する');
  assert.equal(world.tiles.reduce((sum, tile) => sum + tile.litter + tile.twigs, 0), 0);
});

test('旧居は雨の時ほど早く風化し、失われた量だけ同じセルの土へ戻る', () => {
  for (const weather of ['sunny', 'rain']) {
    const world = garden(); world.weather = weather;
    world.abandonedNests = [{ x: 2, y: 2, leaves: 0.4, twigs: 0.3 }];
    const beforeNest = structuredClone(world.nest), rng = world.rngState;
    const leavesLost = weather === 'rain' ? 0.00055 : 0.00016;
    const twigsLost = weather === 'rain' ? 0.00015 : 0.00005;
    updateAbandonedNests(world);
    close(world.abandonedNests[0].leaves, 0.4 - leavesLost);
    close(world.abandonedNests[0].twigs, 0.3 - twigsLost);
    close(tileAt(world, 2, 2).fertility, 0.3 + (leavesLost + twigsLost) * 0.06);
    assert.equal(tileAt(world, 2, 2).litter, 0);
    assert.deepEqual(world.nest, beforeNest);
    assert.equal(world.rngState, rng);
  }
});

test('使い切った旧居は消え、微量を過剰分解せず、他の跡を残す', () => {
  const world = garden();
  world.abandonedNests = [
    { x: 2, y: 2, leaves: 0.0001, twigs: 0.00002 },
    { x: 3, y: 2, leaves: 0, twigs: 0.1 },
  ];
  updateAbandonedNests(world);
  assert.equal(world.abandonedNests.length, 1);
  assert.equal(world.abandonedNests[0].x, 3);
  close(tileAt(world, 2, 2).fertility, 0.3 + 0.00012 * 0.06);
  close(world.abandonedNests[0].twigs, 0.1 - 0.00005);
});
