import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { describeAction } from '../../src/ui/narrative.js';
import { chooseHighlight, startHighlights } from '../../src/ui/highlights.js';
import { inspect } from '../../src/ui/inspection.js';

function gathering(x = 36, y = 25) {
  const world = createWorld();
  world.tick = 1200;
  world.campfire = { x, y, litTick: world.tick };
  for (const [i, [dx, dy]] of [[-2, 0], [2, 0], [0, -2], [0, 2]].entries()) {
    if (i) world.characters.push({ ...structuredClone(world.characters[0]), id: i + 1 });
    const target = { x: x + dx, y: y + dy };
    Object.assign(world.characters[i].character, target, { target, intent: 'warmByFire', action: 'warmByFire' });
  }
  return world;
}

test('焚火用の小枝の採集・運搬・点火を、寝床の小枝や移動中の表示と区別する', () => {
  const world = createWorld();
  const c = world.character;
  Object.assign(c, { intent: 'gather', action: 'gather', materialKind: 'twig' });
  assert.match(describeAction(world), /寝床/);
  c.fireTarget = { x: c.x + 2, y: c.y };
  assert.match(describeAction(world, { moving: true }), /焚火.*拾いに/);
  assert.match(describeAction(world), /焚火.*集めて/);
  Object.assign(c, { intent: 'lightFire', action: 'lightFire', carrying: 'twig' });
  assert.match(describeAction(world, { moving: true }), /小枝.*焚火の場所へ/);
  assert.match(describeAction(world), /火をおこして/);
});

test('火にあたる子だけが字幕と土地の調査に現れ、離れたり消火したりすると表示も変わる', t => {
  const world = gathering();
  const [first, second, third, fourth] = world.characters;
  for (const actor of [second, third, fourth]) actor.character.action = 'walk';
  const nodes = [];
  globalThis.document = { createElement: () => ({}) };
  t.after(() => { delete globalThis.document; });
  const refresh = inspect(world, { append(...items) { nodes.push(...items); } }, {}, world.campfire);
  const detail = nodes[0];
  assert.match(describeAction(world), /焚火のそばで/);
  assert.match(describeAction(actorView(world, second)), /焚火のそばへ/);
  assert.match(detail.textContent, /1号が焚火/);
  second.character.action = 'warmByFire';
  refresh();
  assert.match(detail.textContent, /1号、2号が焚火/);
  assert.match(describeAction(world), /2号と、焚火を囲んで/);
  assert.match(describeAction(actorView(world, second), { moving: true }), /焚火のそばへ/);
  fourth.character.action = 'warmByFire';
  assert.match(describeAction(actorView(world, second)), /3匹で焚火/);
  first.character.action = fourth.character.action = 'explore';
  const before = structuredClone(world);
  const camera = { actorId: 3 };
  startHighlights(camera);
  chooseHighlight(camera, world);
  assert.equal(camera.tour.shot.story, 'campfire');
  assert.equal(camera.actorId, second.id);
  refresh();
  assert.match(detail.textContent, /2号が焚火/);
  assert.deepEqual(world, before);
  world.campfire = null;
  refresh();
  assert.doesNotMatch(detail.textContent, /焚火/);
  assert.doesNotMatch(describeAction(world), /焚火/);
});
