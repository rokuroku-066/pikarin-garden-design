import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { sunbathGain } from '../../src/character/sunlight.js';
import { sunbathPose } from '../../src/character/sunbath-pose.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';

function waiting() {
  const world = createWorld({ seed: '日光浴中の日陰を確かめる', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: .6, moisture: .75, shade: 1, wear: 0, visits: 0, puddle: 0,
    footprints: 0, litter: 0, twigs: 0 });
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    facing: 'front', action: 'sunbathe', intent: 'sunbathe', target: { x: 10, y: 10 },
    path: [], actionTicks: 18, moveCooldown: 0, lastDecisionTick: 560,
    hunger: 10, energy: 90, light: 40, wetness: 0,
    carrying: null, carryingFrom: null, materialKind: null, inspectKind: null, inspectFlowerId: null,
    memory: [], experiences: [], sunbathGain: 0, sunbathRecorded: false });
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

// 陰の変化を明示した局所条件。天候・環境更新は行わず、実身体更新と行動だけを進める。
function advance(world, count = 1) {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
}
const position = world => ({ x: world.character.x, y: world.character.y });
const plan = world => ({ target: structuredClone(world.character.target), path: structuredClone(world.character.path),
  lastDecisionTick: world.character.lastDecisionTick });
const currentVersion = world => ({ ...structuredClone(world), simulationVersion: SIMULATION_VERSION });

test('学習済みの日光浴も20tick境界で明所へ実際に歩き、到着後の受光だけを新たに学ぶ（CHECK-47）', () => {
  const world = waiting(), c = world.character, point = { x: 11, y: 10 };
  tileAt(world, point.x, point.y).shade = 0;
  c.sunbathGain = 8.2; c.sunbathRecorded = true;
  c.experiences.push({ kind: 'sunbathe', x: 10, y: 10, strength: .24,
    successes: 1, lastUsed: 580, announced: false });
  const previous = { ...structuredClone(world), simulationVersion: 20 };
  const initialPlan = plan(world), rng = world.rngState, steps = world.stats.steps;
  advance(world); advance(previous);
  assert.equal(c.actionTicks, 19); assert.deepEqual(plan(world), initialPlan);
  const light = c.light;
  advance(world); advance(previous);
  assert.deepEqual(position(world), { x: 10, y: 10 }, '候補を選ぶだけでは移動しない');
  assert.equal(world.stats.steps, steps); assert.ok(c.light < light, '選択自体で光を補わない');
  assert.equal(c.action, 'walk'); assert.equal(c.intent, 'sunbathe');
  assert.deepEqual(c.target, point); assert.deepEqual(c.path, [point]);
  assert.equal(c.actionTicks, 0); assert.equal(c.sunbathGain, 0); assert.equal(c.sunbathRecorded, false);
  assert.deepEqual(previous.character.target, initialPlan.target);
  assert.equal(previous.character.actionTicks, 20, '旧20の直接進行には新しい再選択を適用しない');
  assert.equal(c.experiences.length, 1); assert.equal(c.experiences[0].successes, 1);
  const beforeArrival = c.light, foot = { ...tileAt(world, point.x, point.y) };
  advance(world);
  assert.deepEqual(position(world), point); assert.equal(c.action, 'sunbathe'); assert.equal(c.actionTicks, 0);
  assert.ok(c.light < beforeArrival, '到着tickは歩行中の身体更新');
  assert.equal(world.stats.steps, steps + 1);
  assert.ok(tileAt(world, point.x, point.y).wear > foot.wear);
  assert.ok(tileAt(world, point.x, point.y).grass < foot.grass);
  assert.ok(tileAt(world, point.x, point.y).footprints > foot.footprints);
  assert.equal(c.experiences.length, 1, '到着だけでは成功扱いしない');
  const gain = sunbathPose(world).gain, atArrival = c.light;
  advance(world);
  assert.equal(c.light - atArrival, gain);
  advance(world, 30);
  assert.equal(c.experiences.find(item => item.x === point.x && item.y === point.y).successes, 1);
  assert.equal(c.experiences.find(item => item.x === 10 && item.y === 10).successes, 1);
  assert.equal(world.rngState, rng); assert.deepEqual(validateWorld(world), { ok: true });
});

test('正味回復が続く晴れ・曇り・雨では、より明るい隣があっても旧版と同じ計画を保つ', () => {
  for (const weather of ['sunny', 'cloudy', 'rain']) {
    const world = waiting(); world.weather = weather;
    tileAt(world, 10, 10).shade = .5; tileAt(world, 11, 10).shade = 0;
    const previous = { ...structuredClone(world), simulationVersion: 20 };
    const before = plan(world), light = world.character.light, rng = world.rngState;
    advance(world, 45); advance(previous, 45);
    assert.deepEqual(plan(world), before); assert.equal(world.character.actionTicks, 63);
    assert.ok(world.character.light > light); assert.equal(world.rngState, rng);
    assert.deepEqual(world, currentVersion(previous), `${weather}: 新しい探索を起こさない`);
  }
});

test('全面暗所と明所が到達不能な時は、複数の判定を越えて計画・経過・経験を保持する', () => {
  for (const inaccessible of [false, true]) {
    const world = waiting();
    if (inaccessible) {
      tileAt(world, 12, 10).shade = 0;
      for (const [x, y] of [[11, 10], [13, 10], [12, 9], [12, 11]]) tileAt(world, x, y).terrain = 'water';
      assert.equal(findPath(world, world.character, { x: 12, y: 10 }), null);
    }
    world.character.sunbathGain = 8; world.character.sunbathRecorded = true;
    const before = plan(world), rng = world.rngState, steps = world.stats.steps;
    advance(world, 62);
    assert.deepEqual(plan(world), before); assert.equal(world.character.actionTicks, 80);
    assert.equal(world.character.sunbathGain, 8); assert.equal(world.character.sunbathRecorded, true);
    assert.equal(world.character.action, 'sunbathe'); assert.equal(sunbathPose(world), null);
    assert.equal(world.stats.steps, steps); assert.equal(world.rngState, rng);
    assert.deepEqual(validateWorld(world), { ok: true });
  }
});

test('既存探索範囲と評価順を保ち、上位の到達不能候補を飛ばして回復できる足場を選ぶ', () => {
  const world = waiting(); world.character.actionTicks = 19;
  tileAt(world, 12, 10).shade = 0;
  for (const [x, y] of [[11, 10], [13, 10], [12, 9], [12, 11]]) tileAt(world, x, y).terrain = 'water';
  tileAt(world, 10, 12).shade = .5;
  advance(world);
  assert.deepEqual(world.character.target, { x: 10, y: 12 });
  assert.deepEqual(world.character.path, findPath(world, world.character, world.character.target));

  const bounded = waiting(); bounded.character.actionTicks = 19;
  // Manhattan7だけでは足りず、既存のdx/dy各6以内という探索窓も保つ。
  tileAt(bounded, 17, 10).shade = 0;
  tileAt(bounded, 16, 12).shade = 0;
  advance(bounded);
  assert.deepEqual(position(bounded), bounded.character.target); assert.equal(bounded.character.actionTicks, 20);
  tileAt(bounded, 16, 11).shade = .2;
  tileAt(bounded, 11, 10).shade = .8;
  const fresh = structuredClone(bounded);
  Object.assign(fresh.character, { light: 20, action: 'explore', intent: 'explore', target: null, path: [] });
  advance(fresh); advance(bounded, 20);
  assert.deepEqual(bounded.character.target, { x: 16, y: 11 });
  assert.deepEqual(bounded.character.target, fresh.character.target, '回復候補の順位は従来の日当たり選択と同じ');
  assert.deepEqual(bounded.character.path, fresh.character.path);
});

test('理論上の微小な正値でも丸め後0なら候補にせず、実増分が正なら日光浴を続ける', () => {
  const rounded = waiting(); rounded.character.actionTicks = 19;
  tileAt(rounded, 11, 10).shade = .975;
  assert.ok((1 - .975) * .32 - .008 > 0);
  assert.equal(sunbathGain(rounded, { x: 11, y: 10 }), 0);
  advance(rounded);
  assert.equal(rounded.character.actionTicks, 20); assert.deepEqual(rounded.character.target, position(rounded));
  tileAt(rounded, 10, 10).shade = .975;
  tileAt(rounded, 11, 10).shade = 0;
  advance(rounded, 20);
  assert.deepEqual(rounded.character.target, { x: 11, y: 10 }, '足元の純増0も再選択する');

  const tiny = waiting(); tiny.character.light = 0; tiny.character.actionTicks = 19;
  tileAt(tiny, 10, 10).shade = .975; tileAt(tiny, 11, 10).shade = 0;
  const before = structuredClone(tiny), gain = sunbathGain(tiny);
  assert.ok(gain > 0 && gain < 1e-12);
  assert.deepEqual(tiny, before, '共有判定は地点・乱数・統計を変更しない');
  advance(tiny);
  assert.equal(tiny.character.light, gain);
  assert.equal(tiny.character.actionTicks, 20); assert.deepEqual(tiny.character.target, position(tiny));
  assert.ok(sunbathPose(tiny));
});

test('夜・光の終了閾値や満量・空腹の終了判断は再選択に優先し、旧版と全状態が一致する', () => {
  for (const arrange of [
    w => { w.tick = 1801; w.character.energy = 60; },
    w => { w.character.light = 88; tileAt(w, 10, 10).shade = 0; },
    w => { w.character.light = 100; },
    w => { w.character.hunger = 82.99; w.character.light = 60; },
  ]) {
    const world = waiting(); world.character.actionTicks = 19; tileAt(world, 11, 10).shade = 0; arrange(world);
    const previous = { ...structuredClone(world), simulationVersion: 20 };
    advance(world); advance(previous);
    assert.notEqual(world.character.intent, 'sunbathe');
    assert.deepEqual(world, currentVersion(previous));
    assert.deepEqual(validateWorld(world), { ok: true });
  }
});
