import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateGarden } from '../../src/simulation/ecology.js';
import { updateShade } from '../../src/simulation/environment.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { daylight } from '../../src/simulation/time.js';
import { completeWoodcutting } from '../../src/character/woodcutting.js';
import { liquidPrecipitation, snowfallFraction } from '../../src/simulation/hydrology.js';

const POINT = { x: 10, y: 12 }, SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const initial = createWorld({ seed: '樹冠と雨の回帰' });
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-12,
  `${message}: ${actual} / ${expected}`);

function ground({ season = 'spring', weather = 'sunny', night = false, shade = 0, wear = 0.5, puddle = 0.4,
  simulationVersion = 39 } = {}) {
  const world = structuredClone(initial);
  // 計算39の遮雨・日射係数を回帰として保持。40の液体/雪配分は末尾で同時刻対照と比べる。
  world.simulationVersion = simulationVersion;
  world.config.season = season; world.tick = night ? 1800 : 600; world.weather = weather;
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: 0.5, fertility: 0.5, grass: 0.4, wear, shade, puddle, litter: 0, twigs: 0 });
  return world;
}

function waterAfter(options) {
  const world = ground(options), rng = world.rngState;
  updateGarden(world);
  assert.equal(world.rngState, rng, '地面の遮雨・蒸発で乱数を消費しない');
  return tileAt(world, POINT.x, POINT.y).puddle;
}

test('夜の雨と無雨の差から、樹冠による流入の減少だけを確認する（CHECK-55）', () => {
  for (const season of SEASONS) for (const wear of [0, 1]) {
    const options = { season, wear, night: true };
    const dry = waterAfter(options), openRain = waterAfter({ ...options, weather: 'rain' });
    const openInflow = openRain - dry;
    assert.ok(openInflow > 0);
    const inflows = [0, 0.5, 1].map(shade => {
      const dryShade = waterAfter({ ...options, shade });
      assert.equal(dryShade, dry, '日射のない無雨時は日陰で固有排水を変えない');
      const inflow = waterAfter({ ...options, shade, weather: 'rain' }) - dryShade;
      close(inflow, openInflow * (1 - 0.65 * shade), '地面固有係数や踏圧を保った遮雨');
      return inflow;
    });
    assert.ok(inflows[0] > inflows[1] && inflows[1] > inflows[2] && inflows[2] > 0);
  }
});

test('晴れと曇りでは日射蒸発だけが日陰で遅れ、四季とも固有排水が残る', () => {
  for (const season of SEASONS) for (const weather of ['sunny', 'cloudy']) {
    const options = { season, weather }, dryNight = waterAfter({ ...options, night: true });
    const openSolarLoss = dryNight - waterAfter(options);
    assert.ok(openSolarLoss > 0 && dryNight < 0.4);
    const levels = [0, 0.5, 1].map(shade => {
      assert.equal(waterAfter({ ...options, shade, night: true }), dryNight);
      const level = waterAfter({ ...options, shade });
      close(dryNight - level, openSolarLoss * (1 - 0.7 * shade), '日射だけを遮り、固有排水を引かない');
      return level;
    });
    assert.ok(levels[0] < levels[1] && levels[1] < levels[2] && levels[2] < 0.4);
  }
});

test('昼の雨でも遮雨と日射蒸発の両方が働き、水量全体へ係数を掛けない', () => {
  for (const season of SEASONS) {
    const rainLight = daylight(ground({ season, weather: 'rain' }));
    const sunLight = daylight(ground({ season }));
    for (const shade of [0, 0.5, 1]) {
      const options = { season, shade }, dryNight = waterAfter({ ...options, night: true });
      // 排水式をテスト内へ複写せず、夜の雨と晴れから独立に測った流入・蒸発を使う。
      const inflow = waterAfter({ ...options, weather: 'rain', night: true }) - dryNight;
      const sunnyEvaporation = dryNight - waterAfter(options);
      const expected = dryNight + inflow - sunnyEvaporation * rainLight / sunLight;
      close(waterAfter({ ...options, weather: 'rain' }), expected, '雨中の弱い日射も遮る');
    }
  }
});

test('成長・健全さ・季節から更新された実樹冠の範囲だけで雨の流入が変わる', () => {
  const results = [];
  for (const season of ['summer', 'winter']) {
    const open = ground({ season, weather: 'rain', night: true }); updateGarden(open);
    for (const [kind, growth, vitality] of [['young', 0.2, 1], ['healthy', 1, 1], ['weak', 1, 0.2]]) {
      const world = ground({ season, weather: 'rain', night: true });
      world.trees = [{ id: 100, ...POINT, growth, vitality, exhaustion: 0.1, fruit: 0, shape: 31 }];
      updateShade(world);
      const shades = world.tiles.map(tile => tile.shade), rng = world.rngState;
      updateGarden(world);
      assert.equal(world.rngState, rng);
      assert.deepEqual(world.tiles.map(tile => tile.shade), shades, '水更新のために日陰を再抽選しない');
      for (const [index, tile] of world.tiles.entries()) {
        if (shades[index] === 0) assert.equal(tile.puddle, open.tiles[index].puddle, '樹冠の外は以前の雨量');
        else assert.ok(tile.puddle < open.tiles[index].puddle, '樹冠の内側でだけ雨が減る');
      }
      results.push({ season, kind, shade: tileAt(world, POINT.x, POINT.y).shade, water: tileAt(world, POINT.x, POINT.y).puddle });
    }
    const at = kind => results.find(result => result.season === season && result.kind === kind);
    for (const kind of ['young', 'weak']) {
      assert.ok(at('healthy').shade > at(kind).shade);
      assert.ok(at('healthy').water < at(kind).water);
    }
  }
  const mature = season => results.find(result => result.season === season && result.kind === 'healthy');
  assert.ok(mature('summer').shade > mature('winter').shade);
  assert.ok(mature('summer').water < mature('winter').water);
});

test('実伐採は木陰だけを直ちに更新し、水量は次の地面更新から変える', () => {
  const world = ground(), home = { x: 10, y: 10 }, target = { id: 100, x: 15, y: 10 }, foot = { x: 12, y: 10 };
  world.trees = [
    { ...target, growth: 0.6, fruit: 0, shape: 127, vitality: 0.7, exhaustion: 0.6 },
    { id: 101, x: 12, y: 8, growth: 1, fruit: 2, shape: 23, vitality: 1, exhaustion: 0.1 },
    { id: 102, x: 12, y: 12, growth: 1, fruit: 2, shape: 49, vitality: 1, exhaustion: 0.1 },
  ];
  world.nextTreeId = 103;
  Object.assign(world.nest, home, { leaves: 0.8, twigs: 0 });
  Object.assign(world.character, foot, { previousX: foot.x, previousY: foot.y, facing: 'right',
    action: 'chop', intent: 'chop', target: { ...foot }, path: [], cutTarget: target, actionTicks: 48,
    carrying: null, carryingFrom: null, materialKind: 'twig', gatherSource: null });
  updateShade(world);
  const before = structuredClone(world), water = world.tiles.map(tile => tile.puddle);
  assert.ok(tileAt(world, target.x, target.y).shade > 0);
  assert.equal(completeWoodcutting(world), true, '実在する対象と3セル足場・残る食料で完遂する');
  assert.ok(!world.trees.some(tree => tree.id === target.id));
  assert.equal(tileAt(world, target.x, target.y).shade, 0);
  assert.deepEqual(world.tiles.map(tile => tile.puddle), water, '伐採完了の瞬間には過去の水を引き直さない');
  for (const weather of ['sunny', 'rain']) {
    const uncut = structuredClone(before), cut = structuredClone(world);
    uncut.weather = cut.weather = weather;
    updateGarden(uncut); updateGarden(cut);
    const oldWater = tileAt(uncut, target.x, target.y).puddle, newWater = tileAt(cut, target.x, target.y).puddle;
    assert.ok(weather === 'sunny' ? newWater < oldWater : newWater > oldWater,
      '次の実更新で、開けた地面は日射で乾きやすく雨を直接受ける');
  }
});

test('最大の日陰でも水量の上限・水域を保ち、無雨で乾き切った後に水を生成しない', () => {
  // 乾燥完遂は一つの陸地で確認し、地図全体を長時間反復しない。
  for (const night of [false, true]) {
    const world = ground({ season: 'winter', weather: 'rain', night, shade: 1, wear: 1, puddle: 1 });
    for (const tile of world.tiles) Object.assign(tile, { terrain: 'water', puddle: 0.73 });
    Object.assign(world.nest, POINT);
    const land = tileAt(world, POINT.x, POINT.y);
    Object.assign(land, { terrain: 'land', puddle: 1, moisture: 1 });
    const waterBefore = structuredClone(world.tiles[0]);
    for (let i = 0; i < 20; i++) updateGarden(world);
    assert.equal(land.puddle, 1, '遮雨後も飽和した水量を上限へ収める');
    world.weather = 'sunny';
    let updates = 0;
    while (land.puddle > 0 && updates < 2000) {
      const before = land.puddle; updateGarden(world); updates++;
      assert.ok(Number.isFinite(land.puddle) && land.puddle >= 0 && land.puddle < before);
    }
    assert.equal(land.puddle, 0, '夜の濃い木陰でも固有排水を止めない');
    for (let i = 0; i < 12; i++) updateGarden(world);
    assert.equal(land.puddle, 0);
    assert.deepEqual(world.tiles[0], waterBefore, '木陰があっても水域は陸地として更新しない');
  }
});

test('現行の四季・昼夜では液体の降水だけが水たまりへ入り、雪は雨と二重計上しない', () => {
  let snowy = 0, rainy = 0;
  for (const season of SEASONS) for (const night of [false, true]) for (const shade of [0, 0.5, 1]) {
    const options = { season, night, shade };
    const oldDry = waterAfter({ ...options, simulationVersion: 39 });
    const oldRain = waterAfter({ ...options, weather: 'rain', simulationVersion: 39 });
    const current = ground({ ...options, weather: 'rain', simulationVersion: 40 });
    const liquid = liquidPrecipitation(current);
    // 雨天の弱い日射による排水をそのまま揃えるため、旧版の雨と現行の雨を比較する。
    const rainWithoutInflow = ground({ ...options, weather: 'rain', simulationVersion: 39 });
    const sunny = ground({ ...options, simulationVersion: 39 });
    const rainLight = daylight(rainWithoutInflow), sunLight = daylight(sunny);
    const nightDry = waterAfter({ ...options, night: true, simulationVersion: 39 });
    const evaporation = nightDry - oldDry;
    // 日射がない夜は排水だけ。昼は既存試験で確認した日射比を用いる。
    const dryAtRainLight = night ? oldDry : nightDry - evaporation * rainLight / sunLight;
    const oldInflow = oldRain - dryAtRainLight;
    updateGarden(current);
    const actual = tileAt(current, POINT.x, POINT.y).puddle;
    close(actual, dryAtRainLight + oldInflow * liquid, '同じ時刻・地面の降水を液体割合で配分');
    close(snowfallFraction(current) + liquid, 1, '降水の配分を増やさない');
    if (liquid < 1) { snowy++; assert.ok(actual < oldRain); }
    else { rainy++; assert.equal(actual, oldRain); }
  }
  assert.ok(snowy > 0 && rainy > 0, '降雪する冬と温かい雨の両方を確認する');
});
