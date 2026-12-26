import { flowerTraits } from '../support/garden-traits.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { describeAction } from '../../src/ui/narrative.js';
import { rememberSuccess } from '../../src/character/experience.js';
import { createCharacterMotion } from '../../src/rendering/motion.js';
import { createObservationUI } from '../../src/ui/observation.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function budObservation() {
  const world = createWorld({ seed: '眺めているつぼみの字幕' });
  world.tick = 600; world.weather = 'sunny'; world.bushes = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, puddle: 0 });
  world.flowers = [0, 1].map(id => ({ ...flowerTraits(), id, x: 10 + id, y: 10, kind: 2,
    phase: 'bud', progress: .8, vitality: .5, reserve: .7 }));
  world.nextFlowerId = 2;
  Object.assign(world.character, { x: 10, y: 9, previousX: 10, previousY: 9, facing: 'front',
    action: 'inspect', intent: 'inspect', inspectKind: 'flower', inspectFlowerId: 0,
    target: { x: 10, y: 9 }, path: [], actionTicks: 7, moveCooldown: 0 });
  return world;
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}

test('移動表示は保存された目的を使い、雨宿りを必ず木の下と決めつけない', () => {
  const w = createWorld(); w.character.action = 'walk'; w.character.intent = 'forage';
  assert.equal(describeAction(w), '覚えている実の木へ');
  w.character.action = 'shelter';
  assert.equal(describeAction(w), '雨宿りしながらひと休みしています');
});

test('通い先の表示は蓄えた経験を使い、未知の場所へ親しさを付け足さない', () => {
  const world = createWorld();
  Object.assign(world.character, { action: 'walk', intent: 'sunbathe', target: { ...world.nest } });
  assert.equal(describeAction(world), '日当たりを探して歩いています');
  for (let i = 0; i < 4; i++) rememberSuccess(world, 'sunbathe', world.nest);
  assert.equal(describeAction(world), 'ひかりを蓄えた場所へ');
});

test('到着した世界でも補間中は目的地の文を使い、補間の指定がなければ到着した行動を示す', () => {
  const cases = [
    [{ intent: 'chop', action: 'chop' }, '寝床の枝を集めに、木のそばへ', '寝床の材料にする木を伐っています'],
    [{ intent: 'inspect', action: 'inspect', inspectKind: 'flower' }, '花のそばへ寄り道', '花を眺めています'],
    [{ intent: 'gather', action: 'gather', gatherSource: 'abandonedNest' }, '古い寝床の材料を拾いに', '古い寝床から材料を取り出しています'],
    [{ intent: 'build', action: 'build', carrying: 'twig' }, '材料を運んで、寝床へ', '寝床に材料を重ねています'],
    [{ intent: 'gather', action: 'gather', gatherSource: 'tree' }, '木のそばへ、寝床の葉を集めに', '木から葉を集めています'],
    [{ intent: 'carry', action: 'eat', carrying: 'fruit' }, '実を運んで、お食事の場所へ', '木の実をいただきます'],
  ];
  for (const [state, moving, arrived] of cases) {
    const world = createWorld(); Object.assign(world.character, state);
    const before = JSON.stringify(world);
    assert.equal(describeAction(world, { moving: true }), moving);
    assert.equal(describeAction(world, { moving: false }), arrived);
    assert.equal(describeAction(world), arrived);
    assert.equal(JSON.stringify(world), before);
  }
});

test('補間中には雨宿りや受光の先行表示を使わず、通い先の既存経験は保つ', () => {
  const world = createWorld(); world.weather = 'rain';
  Object.assign(world.character, { action: 'shelter', intent: 'shelter', target: { ...world.nest },
    path: [], actionTicks: 20 });
  assert.equal(describeAction(world, { moving: true }), '雨をしのげる場所へ');
  Object.assign(world.character, { action: 'sunbathe', intent: 'sunbathe' });
  assert.equal(describeAction(world, { moving: true }), '日当たりを探して歩いています');
  for (let i = 0; i < 4; i++) rememberSuccess(world, 'sunbathe', world.nest);
  assert.equal(describeAction(world, { moving: true }), 'ひかりを蓄えた場所へ');
});

test('同tickで補間が終わっても、共有poseから行動文とariaが一緒に切り替わる', () => {
  const elements = new Map();
  const document = { body: { dataset: {} }, getElementById(id) {
    if (!elements.has(id)) elements.set(id, { textContent: '', attributes: {},
      setAttribute(name, value) { this.attributes[name] = value; } });
    return elements.get(id);
  } };
  const world = createWorld(), motion = createCharacterMotion(), ui = createObservationUI(document);
  motion.sample(world, 0);
  Object.assign(world.character, { x: world.character.x - 1, facing: 'right',
    moveCooldown: 2, action: 'chop', intent: 'chop' });
  world.tick++;
  const before = JSON.stringify(world);
  ui.update(world, true, motion.sample(world, 10));
  assert.equal(elements.get('current-action').textContent, '寝床の枝を集めに、木のそばへ');
  assert.ok(elements.get('garden').attributes['aria-label'].includes(elements.get('current-action').textContent));
  ui.update(world, true, motion.sample(world, 760));
  assert.equal(elements.get('current-action').textContent, '寝床の材料にする木を伐っています');
  assert.ok(elements.get('garden').attributes['aria-label'].includes(elements.get('current-action').textContent));
  assert.equal(JSON.stringify(world), before);
});

test('到着した同じ小花のつぼみだけを伝え、隣接と横3セル・雨中観察でも世界を変えない（CHECK-66）', () => {
  for (const [x, y] of [[10, 9], [9, 10], [11, 10], [10, 11], [10, 10], [7, 10], [13, 10]]) {
    for (const weather of ['sunny', 'rain']) {
      const world = budObservation(); world.weather = weather;
      Object.assign(world.character, { x, y, previousX: x, previousY: y, target: { x, y } });
      const before = JSON.stringify(world); freeze(world);
      assert.equal(describeAction(world), 'つぼみを眺めています');
      assert.equal(describeAction(world, freeze({ moving: false })), 'つぼみを眺めています');
      assert.equal(JSON.stringify(world), before);
    }
  }
});

test('補間・未到着・不明ID・花後・別対象では、近くのつぼみを推測せず行動に合った文を出す', () => {
  const cases = [
    ['補間中', () => {}, { moving: true }, '花のそばへ寄り道'],
    ['歩行中', w => { w.character.action = 'walk'; }, undefined, '花のそばへ寄り道'],
    ['別行動', w => { w.character.action = 'rest'; }],
    ['残経路', w => { w.character.path = [{ x: 10, y: 8 }]; }],
    ['経路不明', w => { w.character.path = null; }],
    ['目標なし', w => { w.character.target = null; }],
    ['未到着', w => { w.character.target.y = 8; }],
    ...[null, '0', .5, 99].map(id => [`ID:${id}`, w => { w.character.inspectFlowerId = id; }]),
    ['消失', w => { w.flowers.shift(); }],
    ...['bloom', 'sprout', 'seed', 'dormant'].map(phase => [phase, w => { w.flowers[0].phase = phase; }]),
    ...[[8, 10], [10, 8], [9, 9], [6, 10]].map(([x, y]) => [`足場:${x},${y}`, w => {
      Object.assign(w.character, { x, y, target: { x, y } });
    }]),
    ['茂み', w => { w.character.inspectKind = 'bush'; }, undefined, '花の茂みを眺めています'],
  ];
  for (const [label, arrange, pose, expected = '花を眺めています'] of cases) {
    const world = budObservation(); arrange(world); const before = JSON.stringify(world);
    assert.equal(describeAction(world, pose), expected, label);
    assert.equal(JSON.stringify(world), before);
  }
  const shelter = budObservation(); shelter.weather = 'rain';
  Object.assign(shelter.character, { action: 'shelter', intent: 'shelter', actionTicks: 12,
    inspectKind: null, inspectFlowerId: null });
  assert.equal(describeAction(shelter), '雨宿りしながら花を眺めています');
});

test('つぼみ字幕とariaは同tickの補間終了・段階変化・消失を共有し、実保存再開でも一致する', () => {
  const elements = new Map(), document = { body: { dataset: {} }, getElementById(id) {
    if (!elements.has(id)) elements.set(id, { textContent: '', attributes: {},
      setAttribute(name, value) { this.attributes[name] = value; } });
    return elements.get(id);
  } };
  const world = budObservation(), motion = createCharacterMotion(), ui = createObservationUI(document);
  world.character.y = 8; motion.sample(world, 0);
  world.character.y = 9; world.character.moveCooldown = 2; world.tick++;
  const show = (state, pose, expected) => {
    const before = JSON.stringify(state); ui.update(state, true, pose);
    assert.equal(elements.get('current-action').textContent, expected);
    assert.ok(elements.get('garden').attributes['aria-label'].includes(expected));
    assert.equal(JSON.stringify(state), before);
  };
  show(world, motion.sample(world, 10), '花のそばへ寄り道');
  show(world, motion.sample(world, 760), 'つぼみを眺めています');
  const storage = memoryStorage(); assert.deepEqual(saveWorld(world, storage), { ok: true });
  const restored = loadWorld(storage); assert.deepEqual(restored.world, world);
  const freshMotion = createCharacterMotion();
  show(restored.world, freshMotion.sample(restored.world, 0, true), 'つぼみを眺めています');
  world.flowers[0].phase = 'bloom'; world.tick++;
  show(world, { moving: false }, '花を眺めています');
  world.flowers.shift(); world.tick++;
  show(world, { moving: false }, '花を眺めています');
});
