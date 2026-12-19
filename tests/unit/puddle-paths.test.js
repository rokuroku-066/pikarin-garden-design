import test from 'node:test';
import assert from 'node:assert/strict';
import { findPath, tileAt, distance } from '../../src/simulation/spatial.js';
import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { FOOTSTEP_WEAR, FOOTSTEP_GRASS_LOSS } from '../../src/core/config.js';

const start = { x: 1, y: 2 }, goal = { x: 7, y: 2 };
const straight = Array.from({ length: 6 }, (_, i) => ({ x: i + 2, y: 2 }));
const around = [{ x: 1, y: 1 }, ...Array.from({ length: 6 }, (_, i) => ({ x: i + 2, y: 1 })), goal];

function corridors(road = false) {
  const world = { width: 10, height: 5, rngState: 1234567, config: { personality: 'balanced' },
    tiles: Array.from({ length: 50 }, () => ({ terrain: 'water', grass: 0, wear: 0, puddle: 0 })) };
  for (const point of [start, ...straight, ...around]) Object.assign(tileAt(world, point.x, point.y), { terrain: 'land' });
  if (road) for (const point of around.slice(0, -1)) tileAt(world, point.x, point.y).wear = 1;
  return world;
}

function wetStraight(world) {
  for (const point of straight) tileAt(world, point.x, point.y).puddle = 1;
  return world;
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}

test('乾いた地面・浅い水では従来の短い道と踏み固めた道を選ぶ（CHECK-26）', () => {
  for (const road of [false, true]) {
    const world = corridors(road), expected = road ? around : straight;
    for (const puddle of [undefined, 0, 0.1, 0.2]) {
      for (const [index, tile] of world.tiles.entries()) {
        if (puddle === undefined) delete tile.puddle;
        else tile.puddle = index % 2 ? puddle : 0;
      }
      assert.deepEqual(findPath(world, start, goal), expected);
    }
  }
});

test('水量差のない同点経路でも累積演算順を保ち、丸めだけで通り道を変えない', () => {
  const world = { width: 3, height: 2, config: { personality: 'balanced' },
    tiles: [0, 0.6, 0, 0.4, 0.2, 0].map(grass => ({ terrain: 'land', grass, wear: 0, puddle: 0 })) };
  // 両経路の草量和は0.6。累積の丸めを含めると右→右→下が選ばれる。
  // 一歩分を括ってから累積へ加える変更は、乾燥時にも下→右→右へ変えてしまう。
  const expected = [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }];
  for (const puddle of [0, 0.1, 1]) {
    for (const tile of world.tiles) tile.puddle = puddle;
    assert.deepEqual(findPath(world, { x: 0, y: 0 }, { x: 2, y: 1 }), expected);
  }
});

test('探索の作業領域を使い回しても別の庭・行き止まり・探索中の別経路が混ざらない', () => {
  const dry = corridors(), wet = wetStraight(corridors()), blocked = corridors();
  const saved = findPath(dry, start, goal);
  for (const y of [1, 2]) tileAt(blocked, 4, y).terrain = 'water';
  assert.equal(findPath(blocked, start, goal), null);
  assert.deepEqual(findPath(wet, start, goal), around);
  const small = { width: 2, height: 1, tiles: [tileAt(dry, 1, 2), tileAt(dry, 2, 2)] };
  assert.deepEqual(findPath(small, { x: 0, y: 0 }, { x: 1, y: 0 }), [{ x: 1, y: 0 }]);

  // 外側の探索に候補が残っている時点で、同じ寸法の別の庭を探索する。
  let nested;
  Object.defineProperty(tileAt(dry, 3, 2), 'grass', {
    get() {
      nested ??= findPath(wet, start, goal);
      return 0;
    },
  });
  assert.deepEqual(findPath(dry, start, goal), straight);
  assert.deepEqual(nested, around);
  assert.deepEqual(saved, straight);
});

test('見える乾いた足場へ少し回り込み、雨が止んでも水が残れば避け、乾燥後は直行へ戻る', () => {
  const world = wetStraight(corridors());
  const route = findPath(world, start, goal);
  assert.equal(route.length, straight.length + 2);
  assert.deepEqual(route, around);
  assert.equal(route.filter(p => tileAt(world, p.x, p.y).puddle > 0.2).length, 1,
    '水のたまった目的地には最後に入る');
  for (const weather of ['rain', 'cloudy', 'sunny']) {
    world.weather = weather;
    assert.deepEqual(findPath(world, start, goal), route, '天候名で迂回を切り替えない');
  }
  for (const tile of world.tiles) tile.puddle = 0;
  assert.deepEqual(findPath(world, start, goal), straight);
});

test('近傍が一様に濡れていれば短い直線へ寄せず、従来の道の利点をそのまま保つ', () => {
  const world = corridors(true), dryRoute = findPath(world, start, goal);
  assert.deepEqual(dryRoute, around, '水がないときは少し長い踏み固めた道の方が安い');
  for (const puddle of [0.4, 0.8, 1]) {
    for (const tile of world.tiles) if (tile.terrain === 'land') tile.puddle = puddle;
    assert.deepEqual(findPath(world, start, goal), dryRoute,
      '視界内に乾いた陸地がなければ、水面セルを乾いた足場と誤認しない');
  }
});

test('視界外の最新水量は経路へ作用せず、基本6セルと好奇心旺盛7セルの境界を守る', () => {
  const world = corridors();
  for (const tile of world.tiles) tile.terrain = 'water';
  for (let x = 1; x <= 8; x++) {
    Object.assign(tileAt(world, x, 2), { terrain: 'land', wear: 1 });
    Object.assign(tileAt(world, x, 3), { terrain: 'land', wear: 0 });
  }
  const distantGoal = { x: 8, y: 3 }, distantWet = tileAt(world, 8, 2);
  const before = findPath(world, start, distantGoal);
  assert.ok(before.some(p => p.x === 8 && p.y === 2));
  distantWet.puddle = 1;
  assert.deepEqual(findPath(world, start, distantGoal), before, '7セル先は基本視界外');
  world.config.personality = 'curious';
  const curious = findPath(world, start, distantGoal);
  assert.ok(!curious.some(p => p.x === 8 && p.y === 2));
  assert.equal(curious.length, before.length);
  world.config.personality = 'balanced';
  const boundaryGoal = { x: 7, y: 3 };
  tileAt(world, 7, 2).puddle = 1;
  assert.ok(!findPath(world, start, boundaryGoal).some(p => p.x === 7 && p.y === 2),
    '6セル先の水は実際に選択へ反映される');
  const local = findPath(world, start, boundaryGoal);
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    if (distance(start, { x, y }) > 6) tileAt(world, x, y).puddle = 0;
  }
  assert.deepEqual(findPath(world, start, boundaryGoal), local);
});

test('唯一の濡れた通路と濡れた採食先・寝床へ到達でき、池や孤立地は通らない', () => {
  const world = wetStraight(corridors());
  for (const point of around.slice(0, -1)) tileAt(world, point.x, point.y).terrain = 'water';
  assert.deepEqual(findPath(world, start, goal), straight);
  assert.deepEqual(findPath(world, goal, goal), []);
  assert.equal(findPath(world, start, { x: 8, y: 2 }), null, '池は従来どおり歩行不可');
  tileAt(world, 9, 4).terrain = 'land';
  assert.equal(findPath(world, start, { x: 9, y: 4 }), null, '孤立した陸地も経路を捏造しない');
});

test('実通行した迂回路だけに草の減少と踏圧を残し、濡れた終点には足跡を付ける', () => {
  const fixture = wetStraight(corridors()), world = createWorld({ seed: '水たまりの実通行' });
  world.tick = 601; world.weather = 'cloudy';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = [];
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    const source = tileAt(fixture, x, y);
    Object.assign(tileAt(world, x, y), { terrain: source?.terrain ?? 'water',
      grass: 0.3, wear: 0, visits: 0, moisture: 0.5, puddle: source?.puddle ?? 0, footprints: 0 });
  }
  Object.assign(world.nest, goal);
  Object.assign(world.character, { ...start, previousX: start.x, previousY: start.y,
    action: 'walk', intent: 'sleep', target: { ...goal }, path: [], moveCooldown: 0,
    actionTicks: 0, hunger: 10, energy: 20, light: 70, carrying: null, carryingFrom: null,
    inspectKind: null, materialKind: null, memory: [], experiences: [] });
  world.character.path = findPath(world, world.character, goal);
  const path = structuredClone(world.character.path), before = structuredClone(world.tiles);
  assert.deepEqual(path, around);
  const steps = world.stats.steps;
  for (let tick = 0; tick < 80 && world.character.path.length; tick++) {
    world.tick++; stepCharacter(world);
  }
  assert.equal(world.character.action, 'sleep');
  assert.equal(world.stats.steps - steps, path.length);
  const used = new Set(path.map(p => p.y * world.width + p.x));
  for (const [index, tile] of world.tiles.entries()) {
    if (!used.has(index)) assert.deepEqual(tile, before[index], '通らない直線を先に踏み固めない');
    else {
      assert.equal(tile.visits, 1);
      assert.equal(tile.wear, FOOTSTEP_WEAR);
      assert.equal(tile.grass, 0.3 - FOOTSTEP_GRASS_LOSS);
    }
  }
  assert.equal(tileAt(world, goal.x, goal.y).footprints, 0.3);
});

test('経路計算は凍結した地面・入力位置・乱数を変更せず、同じ条件で同じ順序を返す', () => {
  const world = wetStraight(corridors()), before = structuredClone(world);
  freeze(world);
  const from = freeze({ ...start }), target = freeze({ ...goal });
  const expected = findPath(world, from, target);
  for (let repeat = 0; repeat < 5; repeat++) assert.deepEqual(findPath(world, from, target), expected);
  expected[0].x = 99;
  assert.deepEqual(findPath(world, from, target), around);
  assert.deepEqual(world, before);
  assert.deepEqual(from, start); assert.deepEqual(target, goal);
});
