import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateGarden } from '../../src/simulation/ecology.js';
import { expandWorld } from '../../src/simulation/expansion.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { LEGACY_WIDTH, LEGACY_HEIGHT } from '../../src/core/config.js';

function ground({ season = 'spring', weather = 'rain', tick = 600, wear = 0, puddle = 0.4, legacy = false } = {}) {
  const world = createWorld({ seed: 'trampled-rain-regression', season }, { legacySize: legacy });
  world.tick = tick; world.weather = weather;
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.abandonedNests = [];
  world.character.memory = [];
  // 木を除いた制御地面なので、初期樹冠から計算済みの日陰も残さない。
  for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false,
    wear, moisture: 0.5, shade: 0, puddle, litter: 0, twigs: 0 });
  return world;
}

test('未通行の地面は昼の雨・晴天・冬の夜で版11の既知水量を保つ（CHECK-28）', () => {
  // 変更前HEAD36826efの実updateGardenから取得。旧領域の両端と拡張域の端を含む。
  const points = [[0, 0], [31, 23], [39, 29]];
  const cases = [
    [{ weather: 'rain' }, [0.4040444182524651, 0.4103093533174002, 0.4085638987719457]],
    [{ weather: 'sunny' }, [0.39371119866822996, 0.394690094772126, 0.39441736749939876]],
    [{ season: 'winter', weather: 'rain', tick: 1800 }, [0.40502045454545454, 0.41128538961038963, 0.4095399350649351]],
  ];
  for (const [options, expected] of cases) {
    const world = ground(options);
    // 固定実測値は雪のない39までの液体降水。40の雪/雨配分はhydrology/canopy-rainで検証する。
    world.simulationVersion = 39;
    updateGarden(world);
    assert.deepEqual(points.map(([x, y]) => tileAt(world, x, y).puddle), expected);
  }
});

test('雨の蓄積は踏圧に応じて増え、同じ材料の寝床にも実際の濡れが戻る', () => {
  for (const season of ['spring', 'summer', 'autumn', 'winter']) {
    const worlds = [0, 0.5, 1].map(wear => ground({ season, wear }));
    for (const world of worlds) updateGarden(world);
    for (let index = 0; index < worlds[0].tiles.length; index++) {
      const water = worlds.map(world => world.tiles[index].puddle);
      assert.ok(water[0] < water[1] && water[1] < water[2] && water[2] < 1);
    }
    assert.equal(worlds[0].nest.leaves, worlds[2].nest.leaves);
    assert.equal(worlds[0].nest.twigs, worlds[2].nest.twigs);
    assert.ok(worlds[2].nest.comfort < worlds[0].nest.comfort,
      '同量の材料でも、踏まれて雨が溜まった寝床の居心地は低くなる');
    if (season === 'spring') assert.equal(worlds[2].tiles[0].puddle, 0.4053698727979197,
      '暫定採用した雨だけ.20の試案と同じ一更新。排水も変える第一案へ戻さない');
  }
});

test('無雨では踏圧の有無で排水を変えず、乾いた0から水を生まない', () => {
  for (const options of [
    { season: 'summer', weather: 'sunny', tick: 600 },
    { season: 'winter', weather: 'cloudy', tick: 600 },
    { season: 'autumn', weather: 'sunny', tick: 1800 },
  ]) for (const puddle of [0, 0.4]) {
    const unworn = ground({ ...options, puddle }), worn = ground({ ...options, puddle, wear: 1 });
    for (let update = 0; update < 8; update++) { updateGarden(unworn); updateGarden(worn); }
    assert.deepEqual(worn.tiles.map(cell => cell.puddle), unworn.tiles.map(cell => cell.puddle));
    assert.deepEqual(worn.nest, unworn.nest);
    assert.ok(worn.tiles.every(cell => puddle === 0 ? cell.puddle === 0 : cell.puddle > 0 && cell.puddle < puddle));
  }
});

test('最大踏圧でも上限を越えず、水域セルは更新せず、無雨が続けば水は尽きる', () => {
  const world = ground({ wear: 1, puddle: 1, tick: 1800 });
  // 排水の確認は一つの陸地だけとし、同じ計算を全セルへ長く反復しない。
  for (const cell of world.tiles) Object.assign(cell, { terrain: 'water', puddle: 0.73 });
  const land = tileAt(world, world.nest.x, world.nest.y);
  Object.assign(land, { terrain: 'land', moisture: 1, puddle: 1 });
  const waterBefore = structuredClone(world.tiles[0]);
  for (let update = 0; update < 20; update++) updateGarden(world);
  assert.equal(land.puddle, 1);
  world.weather = 'cloudy';
  for (let update = 0; land.puddle > 0 && update < 2000; update++) {
    const before = land.puddle;
    updateGarden(world);
    assert.ok(Number.isFinite(land.puddle) && land.puddle >= 0 && land.puddle < before);
  }
  assert.equal(land.puddle, 0);
  updateGarden(world);
  assert.equal(land.puddle, 0);
  assert.deepEqual(world.tiles[0], waterBefore);
});

test('地図を広げても同じ旧座標の雨と排水は一致し、追加領域で添字を取り違えない', () => {
  const legacy = ground({ legacy: true });
  legacy.tiles.forEach((cell, index) => { cell.wear = [0, 0.5, 1][index % 3]; cell.shore = index % 2 === 0; });
  const expanded = expandWorld(structuredClone(legacy));
  for (const weather of ['rain', 'sunny']) {
    legacy.weather = weather; expanded.weather = weather;
    updateGarden(legacy); updateGarden(expanded);
    for (let y = 0; y < LEGACY_HEIGHT; y++) for (let x = 0; x < LEGACY_WIDTH; x++) {
      assert.deepEqual(tileAt(expanded, x, y), tileAt(legacy, x, y), `旧座標(${x},${y})`);
    }
  }
});

test('雨の地面更新は既存経路・行動・乱数・統計を変えず、同じ状態なら同じ結果になる', () => {
  const world = ground({ wear: 1 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    action: 'walk', intent: 'sleep', target: { x: 12, y: 10 },
    path: [{ x: 11, y: 10 }, { x: 12, y: 10 }] });
  const before = structuredClone(world), repeated = structuredClone(world), path = world.character.path;
  Object.freeze(world.character); Object.freeze(path); Object.freeze(world.stats); Object.freeze(world.diary);
  updateGarden(world); updateGarden(repeated);
  assert.deepEqual(world, repeated);
  assert.strictEqual(world.character.path, path);
  for (const field of ['character', 'rngState', 'stats', 'diary', 'tick', 'weather', 'trees', 'flowers', 'bushes', 'seeds'])
    assert.deepEqual(world[field], before[field], field);
  assert.ok(world.tiles.some((cell, i) => cell.puddle !== before.tiles[i].puddle));
  for (const [index, cell] of world.tiles.entries()) for (const field of ['terrain', 'wear', 'grass', 'moisture'])
    assert.equal(cell[field], before.tiles[index][field], `地面.${field}`);
});
