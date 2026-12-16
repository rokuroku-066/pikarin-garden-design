import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { nextRandom } from '../../src/core/random.js';
import { daylight } from '../../src/simulation/time.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { updateFlowers } from '../../src/simulation/ecology.js';
import { canStartLightSharing, canContinueLightSharing, lightSharingPlans,
  lightSharingPose, completeLightSharing } from '../../src/character/flower-light.js';
import { flowerLightGarden, arriveToShareLight } from '../support/flower-light-fixtures.js';

const close = (actual, expected, message = '') => assert.ok(Math.abs(actual - expected) < 1e-12,
  `${message}: ${actual} ≈ ${expected}`);
const spring = { temperature: 17, growthFactor: 1.1 };
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value); for (const child of Object.values(value)) freeze(child);
  }
  return value;
}
function withoutBank(world) {
  const copy = structuredClone(world);
  for (const flower of copy.flowers) delete flower.lightReserve;
  return copy;
}

test('余裕と実経路のある芽/つぼみだけ世話へ選び、横3不可なら従来の観察へ戻る（CHECK-67）', () => {
  const world = flowerLightGarden();
  Object.assign(world.character, { light: 70, energy: 60, hunger: 39.999 });
  assert.equal(canStartLightSharing(world), true);
  for (const [field, value] of [['light', 69.999], ['energy', 59.999], ['hunger', 40], ['carrying', 'fruit']]) {
    const changed = structuredClone(world); changed.character[field] = value;
    assert.equal(canStartLightSharing(changed), false, field);
  }
  const invalidFlowers = [
    ['開花', w => w.flowers[0].phase = 'bloom'], ['低活力', w => w.flowers[0].vitality = .14],
    ['根の蓄えなし', w => w.flowers[0].reserve = 0], ['既受取', w => w.flowers[0].lightReserve = .040001],
    ['6セル先', w => w.character.x = 8], ['足場が水', w => tileAt(w, 11, 10).terrain = 'water'],
    ['足場に別株', w => w.flowers.push({ ...w.flowers[0], id: 1, x: 11 })],
    ['不達', w => { for (const p of [[9, 10], [11, 10], [10, 9], [10, 11]]) tileAt(w, ...p).terrain = 'water'; }],
  ];
  for (const [label, change] of invalidFlowers) {
    const changed = flowerLightGarden(); change(changed);
    assert.deepEqual(lightSharingPlans(changed, changed.flowers[0]), [], label);
  }
  const edge = flowerLightGarden(); edge.character.x = 9;
  assert.equal(lightSharingPlans(edge, edge.flowers[0]).length, 1, '5セル先の株へ到達できる');
  const before = structuredClone(world);
  assert.deepEqual(lightSharingPlans(freeze(world), world.flowers[0]),
    [{ x: 11, y: 10, path: [{ x: 11, y: 10 }] }]);
  assert.deepEqual(world, before, '候補参照は世界と乱数を変えない');
  // 水際という別の観察対象を作らず、横足場だけを休眠株で塞ぐ。
  const fallback = flowerLightGarden(); fallback.character.x = 12;
  fallback.flowers.push({ ...fallback.flowers[0], id: 1, x: 11, phase: 'dormant' }); fallback.nextFlowerId = 2;
  stepCharacter(fallback); assert.equal(fallback.character.intent, 'inspect');
  assert.equal(fallback.character.inspectFlowerId, 0); assert.equal(fallback.character.lightTarget, null);
  const sprout = flowerLightGarden({ phase: 'sprout' }); stepCharacter(sprout);
  assert.equal(sprout.character.intent, 'shareLight');
});

test('一株一乱数で選び、実歩行後32tickに一度だけ光を移し、次の環境更新で吸収する', () => {
  const world = flowerLightGarden(), c = world.character, flower = world.flowers[0];
  const rngControl = structuredClone(world); nextRandom(rngControl);
  stepWorld(world);
  assert.equal(c.intent, 'shareLight'); assert.equal(c.action, 'walk');
  assert.deepEqual(c.lightTarget, { id: 0, x: 14, y: 10 });
  assert.equal(world.rngState, rngControl.rngState, '同株の観察/世話/足場で抽選を重ねない');
  assert.equal(flower.lightReserve, 0); assert.equal(world.stats.lightGifts, 0);
  stepWorld(world);
  assert.equal(c.x, 11); assert.equal(c.action, 'shareLight'); assert.equal(c.actionTicks, 0);
  assert.equal(c.facing, 'right'); assert.equal(world.stats.steps, 1);
  stepWorld(world, 31);
  assert.equal(c.actionTicks, 31); assert.equal(flower.lightReserve, 0); assert.equal(world.stats.lightGifts, 0);
  const beforeLight = c.light, beforeFlower = structuredClone(flower);
  const sunlight = daylight({ ...world, tick: world.tick + 1 }) * (1 - tileAt(world, c.x, c.y).shade);
  stepWorld(world);
  close(beforeLight + sunlight * .012 - .018 - c.light, 8, '通常身体更新以外の実消耗');
  close(flower.lightReserve, .16); assert.equal(world.stats.lightGifts, 1);
  assert.deepEqual({ ...flower, lightReserve: 0 }, { ...beforeFlower, lightGifts: 1 },
    '完了では蓄えと受取履歴だけを更新し、開花や進行を直接変えない');
  assert.equal(c.lightTarget, null); assert.equal(world.stats.inspections, 0);
  assert.equal(world.diary.filter(event => event.type === 'light-gift').length, 1);
  const after = structuredClone(world);
  assert.equal(completeLightSharing(world), null); assert.deepEqual(world, after);
  stepWorld(world, 6); // 次の環境更新tick640まで。歩行/描画だけでは吸収しない。
  assert.ok(flower.lightReserve < .16); assert.ok(flower.progress > beforeFlower.progress);
  assert.equal(world.stats.lightGifts, 1);
});

test('花の空きと本人60残しに実移転を制限し、微小な空きも有限な収支で扱う', () => {
  for (const [light, bank, expectedAmount] of [[90, 0, 8], [65, .04, 5], [90, .14, 1], [90, .16, 0]]) {
    const world = arriveToShareLight(flowerLightGarden({ bank })), c = world.character, flower = world.flowers[0];
    c.light = light; c.actionTicks = 32;
    const before = structuredClone(world), transfer = completeLightSharing(world);
    close(light - c.light, expectedAmount); close(flower.lightReserve - bank, expectedAmount * .02);
    assert.ok(c.light >= 60 && flower.lightReserve <= .16);
    if (expectedAmount === 0) { assert.equal(transfer, null); assert.deepEqual(world, before); }
    else {
      assert.equal(world.stats.lightGifts, 1); assert.ok(transfer.received > 0);
      assert.equal(flower.phase, before.flowers[0].phase); assert.equal(flower.progress, before.flowers[0].progress);
      assert.equal(flower.vitality, before.flowers[0].vitality); assert.equal(flower.reserve, before.flowers[0].reserve);
      assert.deepEqual(world.tiles, before.tiles); assert.equal(world.rngState, before.rngState);
    }
  }
  for (const [light, bank] of [[60 + Number.EPSILON * 64, 0], [90, .16 - 1e-12]]) {
    const world = arriveToShareLight(flowerLightGarden({ bank }));
    Object.assign(world.character, { light, actionTicks: 32 }); completeLightSharing(world);
    assert.ok(world.character.light >= 60 && world.flowers[0].lightReserve <= .16);
    close((light - world.character.light) * .02, world.flowers[0].lightReserve - bank);
  }
});

test('継続条件は開始条件と分け、雨/夜/体調/実株の変化で歩行中も完了直前も移転せず中断する', () => {
  const continuing = arriveToShareLight(flowerLightGarden());
  Object.assign(continuing.character, { light: 65, energy: 30, hunger: 45 });
  assert.equal(canStartLightSharing(continuing), false); assert.equal(canContinueLightSharing(continuing), true);
  const changes = [
    ['空腹', w => w.character.hunger = 48], ['体力', w => w.character.energy = 24.99],
    ['本人の光', w => w.character.light = 60], ['雨', w => w.weather = 'rain'], ['夜', w => w.tick = 1800],
    ['日射0', w => { w.tick = 0; w.config.season = 'autumn'; }],
    ['消失', w => w.flowers = []], ['移動', w => w.flowers[0].x++],
    ['開花', w => w.flowers[0].phase = 'bloom'], ['活力', w => w.flowers[0].vitality = .14],
    ['根の蓄え', w => w.flowers[0].reserve = 0], ['不適地', w => tileAt(w, 14, 10).wear = 1],
    ['寒さ', w => w.config.season = 'winter'],
  ];
  for (const stage of ['walking', 'last-tick']) for (const [label, change] of changes) {
    const world = arriveToShareLight(flowerLightGarden({ bank: .02 }));
    world.character.actionTicks = 31;
    if (stage === 'walking') Object.assign(world.character, { x: 10, action: 'walk', path: [{ x: 11, y: 10 }] });
    change(world); const flowers = structuredClone(world.flowers);
    assert.equal(lightSharingPose(world), null, label); stepCharacter(world);
    assert.equal(world.stats.lightGifts, 0, `${stage}/${label}`); assert.equal(world.character.lightTarget, null, `${stage}/${label}`);
    assert.deepEqual(world.flowers, flowers, '中断の身体更新で受取光や花の進行を作らない');
    assert.equal(world.diary.some(event => event.type === 'light-gift'), false);
  }
});

test('受取光の消費は通常成長の後・日射と適地の予算内で、進行上限の余りを使わない', () => {
  for (const kind of [0, 1, 2]) for (const light of [0, .55, 1]) {
    const assisted = flowerLightGarden({ kind, bank: .16 }), ordinary = flowerLightGarden({ kind });
    const before = structuredClone(assisted);
    updateFlowers(ordinary, light, spring); updateFlowers(assisted, light, spring);
    const flower = assisted.flowers[0], control = ordinary.flowers[0];
    const consumed = .16 - .0001 - flower.lightReserve, extra = flower.progress - control.progress;
    assert.ok(consumed >= -1e-15 && consumed <= .004 * light + 1e-12);
    if (light === 0) { close(consumed, 0); assert.equal(extra, 0); }
    else {
      assert.ok(consumed > 0 && extra > 0);
      // 両方が同じ環境係数を使うため、通常成長との比から消費との対応を調べる。
      close(extra / (control.progress - .1), consumed * 4 / (.052 * light));
    }
    assert.equal(flower.vitality, control.vitality); assert.equal(flower.reserve, control.reserve);
    assert.equal(flower.phase, control.phase); assert.equal(assisted.rngState, before.rngState);
    assert.deepEqual(assisted.tiles, before.tiles, '吸収で水・土・材料を加えない');
  }
  const ordinary = flowerLightGarden(); updateFlowers(ordinary, 1, spring);
  const normalGain = ordinary.flowers[0].progress - .1;
  const edge = flowerLightGarden({ bank: .16, progress: 1 - normalGain - .001 });
  updateFlowers(edge, 1, spring);
  assert.equal(edge.flowers[0].phase, 'bloom'); assert.equal(edge.flowers[0].progress, 0);
  assert.equal(edge.stats.flowersBloomed, 1);
  close(.16 - .0001 - edge.flowers[0].lightReserve, .001 / (normalGain * 4 / .052));
  const full = flowerLightGarden({ bank: .16, progress: .999 }); updateFlowers(full, 1, spring);
  assert.equal(full.flowers[0].phase, 'bloom'); close(full.flowers[0].lightReserve, .1599);
});

test('生育不能時は減衰だけで、新株の蓄え0と枯死時の既存還元を保つ', () => {
  const cases = [
    ['乾燥', w => tileAt(w, 14, 10).moisture = 0], ['陰', w => tileAt(w, 14, 10).shade = 1],
    ['踏圧', w => tileAt(w, 14, 10).wear = 1], ['水', w => tileAt(w, 14, 10).terrain = 'water'],
    ...['bloom', 'seed', 'dormant'].map(phase => [phase, w => w.flowers[0].phase = phase]),
    ['寒さ', () => {}, { temperature: 2, growthFactor: 1 }],
    ['成長係数0', () => {}, { temperature: 17, growthFactor: 0 }],
  ];
  for (const [label, change, season = spring] of cases) {
    const world = flowerLightGarden({ bank: .16 }); change(world); updateFlowers(world, 1, season);
    close(world.flowers[0].lightReserve, .1599, label); assert.ok(Number.isFinite(world.flowers[0].progress), label);
  }
  for (const bank of [0, .00005]) {
    const world = flowerLightGarden({ bank }); updateFlowers(world, 0, spring);
    assert.equal(world.flowers[0].lightReserve, 0, '残量以上には減衰しない');
  }
  const initial = createWorld();
  assert.ok(initial.flowers.every(flower => flower.lightReserve === 0));
  assert.equal(initial.character.lightTarget, null); assert.equal(initial.stats.lightGifts, 0);
  for (const version of [39, 40]) {
    const seeded = flowerLightGarden({ phase: 'seed', bank: .16, progress: .999 });
    seeded.simulationVersion = version;
    const uncharged = structuredClone(seeded); uncharged.flowers[0].lightReserve = 0;
    updateFlowers(seeded, 1, spring); updateFlowers(uncharged, 1, spring);
    if (version >= 40) {
      assert.equal(seeded.flowers.length, 1, '現行は種の飛行と着地を経てから生まれる');
      assert.equal(seeded.flowerSeeds.length, 2);
      for (let step = 0; step < 30 && seeded.flowers.length === 1; step++) {
        seeded.tick += 20; uncharged.tick += 20;
        updateFlowers(seeded, 1, spring); updateFlowers(uncharged, 1, spring);
      }
      assert.ok(seeded.flowers.length > 1);
    } else assert.equal(seeded.flowers.length, 2);
    assert.ok(seeded.flowers.slice(1).every(flower => flower.lightReserve === 0));
    assert.deepEqual(withoutBank(seeded), withoutBank(uncharged), '親の残光は種・子・乱数を変えない');
  }
  const dying = flowerLightGarden({ bank: .16 }); tileAt(dying, 14, 10).moisture = 0; dying.flowers[0].reserve = .00001;
  const control = structuredClone(dying); control.flowers[0].lightReserve = 0;
  updateFlowers(dying, 1, spring); updateFlowers(control, 1, spring);
  assert.equal(dying.flowers.length, 0); assert.deepEqual(dying, control, '枯死の落葉へ受取光を複製しない');
});

test('表示姿勢は到着した同株への正の予定移転0〜31tickだけ返し、参照で世界を変えない', () => {
  for (const side of ['left', 'right']) for (const actionTicks of [0, 1, 31]) {
    const world = arriveToShareLight(flowerLightGarden(), side); world.character.actionTicks = actionTicks;
    const before = structuredClone(world); freeze(world);
    for (let redraw = 0; redraw < 4; redraw++) {
      const pose = lightSharingPose(world);
      assert.equal(pose.flower, world.flowers[0]); assert.equal(pose.facing, side === 'left' ? 'right' : 'left');
      assert.equal(pose.amount, 8); assert.equal(pose.received, .16);
    }
    assert.deepEqual(world, before);
  }
  for (const change of [
    w => w.character.action = 'inspect', w => w.character.intent = 'inspect', w => w.character.carrying = 'fruit',
    w => w.character.target = null, w => w.character.target.x--, w => w.character.lightTarget.id = 99,
    w => w.character.path = [{ x: 11, y: 10 }], w => w.character.path = undefined,
    w => w.flowers[0].lightReserve = .16,
    ...[-1, .5, 32, NaN, Infinity, undefined].map(actionTicks => w => w.character.actionTicks = actionTicks),
  ]) {
    const world = arriveToShareLight(flowerLightGarden()); change(world);
    assert.equal(lightSharingPose(freeze(world)), null);
  }
  assert.equal(lightSharingPose({ character: null }), null, '主役なしの描画診断');
  const control = arriveToShareLight(flowerLightGarden()), viewed = structuredClone(control);
  for (let tick = 0; tick < 40; tick++) {
    for (let redraw = 0; redraw < 4; redraw++) lightSharingPose(viewed);
    stepWorld(control); stepWorld(viewed); assert.deepEqual(viewed, control);
  }
});
