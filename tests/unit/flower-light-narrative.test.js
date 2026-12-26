import { flowerTraits } from '../support/garden-traits.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { describeAction } from '../../src/ui/narrative.js';
import { createObservationUI } from '../../src/ui/observation.js';
import { createCharacterMotion } from '../../src/rendering/motion.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function fixture() {
  const w = createWorld({ seed: '小花へ光を分ける字幕', season: 'spring', speed: 1 });
  w.tick = 601; w.weather = 'sunny'; w.weatherTicks = 1000;
  w.trees = []; w.bushes = []; w.seeds = []; w.deadwood = []; w.abandonedNests = [];
  for (const t of w.tiles) Object.assign(t, { terrain: 'land', shore: false, moisture: .55,
    fertility: .7, shade: 0, puddle: 0, wear: 0 });
  w.flowers = [{ ...flowerTraits(), id: 0, x: 13, y: 10, kind: 0, phase: 'bud', progress: .6,
    vitality: .8, reserve: .7 }];
  w.nextFlowerId = 1;
  Object.assign(w.nest, { x: 10, y: 16 });
  Object.assign(w.character, { x: 10, y: 10, previousX: 10, previousY: 10, facing: 'right',
    action: 'shareLight', intent: 'shareLight', actionTicks: 16, target: { x: 10, y: 10 }, path: [],
    moveCooldown: 0, lightTarget: { id: 0, x: 13, y: 10 }, inspectFlowerId: null, inspectKind: null,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, cutTarget: null,
    light: 85, energy: 90, hunger: 15, wetness: 0 });
  assert.equal(validateWorld(w).ok, true);
  return w;
}

test('実株へ光を分ける途中だけ事実の字幕を出し、移動補間中は到着を先取りしない', () => {
  for (const tick of [0, 16, 31]) {
    const w = fixture(); w.character.actionTicks = tick;
    const before = JSON.stringify(w);
    assert.equal(describeAction(w), '小花へひかりを分けています');
    assert.equal(describeAction(w, { moving: false }), '小花へひかりを分けています');
    assert.equal(describeAction(w, { moving: true }), '小花のそばへ、ひかりを分けに');
    assert.equal(JSON.stringify(w), before);
  }
  const w = fixture(); w.character.action = 'walk';
  assert.equal(describeAction(w), '小花のそばへ、ひかりを分けに');
});

test('対象消失・生育不適・所持・完了後に、移転や開花を済ませた文を生成しない', () => {
  for (const change of [
    w => { w.character.lightTarget = null; },
    w => { w.character.lightTarget.id = 99; },
    w => { w.flowers = []; },
    w => { w.flowers[0].phase = 'bloom'; },
    w => { w.flowers[0].lightReserve = .16; },
    w => { w.character.carrying = 'leaf'; },
    w => { w.character.actionTicks = 32; },
    w => { w.weather = 'rain'; },
  ]) {
    const w = fixture(); change(w); const before = JSON.stringify(w);
    assert.equal(describeAction(w), 'ひと休みしています');
    assert.equal(JSON.stringify(w), before);
  }
});

test('同tickの到着補間・実移転・保存再開で字幕とariaが同じ事実へ切り替わる', () => {
  const elements = new Map(), document = { body: { dataset: {} }, getElementById(id) {
    if (!elements.has(id)) elements.set(id, { textContent: '', attributes: {},
      setAttribute(name, value) { this.attributes[name] = value; } });
    return elements.get(id);
  } };
  const ui = createObservationUI(document), motion = createCharacterMotion(), w = fixture();
  Object.assign(w.character, { x: 9, previousX: 9, action: 'walk', actionTicks: 0, path: [{ x: 10, y: 10 }] });
  motion.sample(w, 0); stepWorld(w); motion.sample(w, 10);
  const show = (world, pose, expected) => {
    const before = JSON.stringify(world); ui.update(world, true, pose);
    assert.equal(elements.get('current-action').textContent, expected);
    assert.ok(elements.get('garden').attributes['aria-label'].includes(`ぴかりんは${expected}。`));
    assert.equal(JSON.stringify(world), before);
  };
  show(w, motion.sample(w, 385), '小花のそばへ、ひかりを分けに');
  show(w, motion.sample(w, 760), '小花へひかりを分けています');
  stepWorld(w, 31);
  const store = memoryStorage(); assert.equal(saveWorld(w, store).ok, true);
  const restored = loadWorld(store).world; assert.deepEqual(restored, w);
  show(restored, null, '小花へひかりを分けています');
  stepWorld(w); stepWorld(restored); assert.deepEqual(restored, w);
  assert.equal(w.stats.lightGifts, 1);
  assert.notEqual(describeAction(w), '小花へひかりを分けています');
  show(restored, null, describeAction(w));
});
