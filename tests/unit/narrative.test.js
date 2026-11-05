import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { describeAction } from '../../src/ui/narrative.js';
import { rememberSuccess } from '../../src/character/experience.js';
import { createCharacterMotion } from '../../src/rendering/motion.js';
import { createObservationUI } from '../../src/ui/observation.js';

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

test('到着した世界でも補間中は目的地の文を使い、未指定の旧表示を保つ', () => {
  const cases = [
    [{ intent: 'chop', action: 'chop' }, '寝床の枝を集めに、木のそばへ', '寝床の材料にする木を伐っています'],
    [{ intent: 'inspect', action: 'inspect', inspectKind: 'flower' }, '花のそばへ寄り道', '花を眺めています'],
    [{ intent: 'gather', action: 'gather', gatherSource: 'abandonedNest' }, '古い寝床の材料を拾いに', '古い寝床から材料を取り出しています'],
    [{ intent: 'build', action: 'build', carrying: 'twig' }, '材料を運んで、寝床へ', '寝床に材料を重ねています'],
    [{ intent: 'heap', action: 'heap', carrying: 'leaf' }, '落ち葉を運んで、ひとところへ', '落ち葉を重ねて寄せています'],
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
