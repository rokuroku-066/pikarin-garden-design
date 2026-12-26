import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { describeAction } from '../../src/ui/narrative.js';
import { chooseHighlight, startHighlights } from '../../src/ui/highlights.js';
import { inspect } from '../../src/ui/inspection.js';
import { campfireObject } from '../../src/rendering/campfire.js';
import { paintSeatedPoses, SEATED_DROP } from '../../src/rendering/seated-pose.js';
import { gardenPoint, gardenSceneLayout } from '../../src/rendering/scene-layout.js';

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

test('平面の焚火は地図端でも四人の間に見え、同じ時刻の炎と火の粉を再現する', () => {
  for (const [x, y] of [[36, 25], [2, 2], [45, 2], [2, 33], [45, 33]]) {
    const world = gathering(x, y), before = structuredClone(world);
    const scene = gardenSceneLayout(world);
    const rect = { left: 0, top: 0, width: scene.pixelWidth, height: scene.pixelHeight };
    const hit = gardenPoint(scene, rect, scene.offsetX + (x + .5) * scene.tile, scene.offsetY + (y + .5) * scene.tile);
    assert.deepEqual(hit.tile, { x, y });
    assert.equal(hit.actor, false);
    for (const { bounds, id } of scene.figures) {
      assert(bounds.left >= 0 && bounds.top >= 0);
      assert(bounds.left + bounds.width <= rect.width && bounds.top + bounds.height <= rect.height);
      const center = gardenPoint(scene, rect, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
      assert(center.actorIds.includes(id));
    }
    const draw = time => {
      const fire = campfireObject(world.campfire, scene.tile, time);
      const { left, right, top, bottom } = fire.bounds;
      const pixels = [];
      fire.draw({ fillRect(px, py, w, h) {
        assert(this.fillStyle && px >= left && px + w <= right && py >= top && py + h <= bottom);
        pixels.push([this.fillStyle, px, py]);
      } });
      return pixels;
    };
    const still = draw(0);
    assert.notDeepEqual(draw(350), still);
    assert.deepEqual(draw(0), still);
    assert.deepEqual(world, before);
  }
});

test('座った子は普段の顔を保ち、足を前へ投げ出して手は後ろに下ろす', () => {
  const faces = [], limbs = [];
  const canvas = {};
  const top = 500;
  paintSeatedPoses({ canvas,
    drawImage(source, ...args) {
      assert.equal(source, canvas);
      faces.push(args);
    },
    fillRect(x, y) {
      assert(this.fillStyle && x >= 0 && x < 44);
      const row = Math.floor((y - top) / 44);
      const line = y - top - row * 44;
      assert(line >= SEATED_DROP + 26 && line < 42, '目・口・頬に描き足さず足元で止める');
      limbs.push([row, x, line]);
    },
  }, top);
  assert.deepEqual(faces, [0, 1, 2].map(row => [0, row * 44, 44, 26, 0, top + row * 44 + SEATED_DROP, 44, 26]));
  const side = limbs.filter(([row]) => row === 1);
  assert(side.some(([, x, line]) => line === 41 && x > 30), '横向きの足が前に出る');
  assert(!side.some(([, x, line]) => line < 35 && x >= 39), '口の下で腕を前に出さない');
  assert(side.some(([, x, line]) => line === 41 && x < 9), '後ろへ垂らした手先が地面に届く');
  for (const row of [0, 2]) {
    const tips = limbs.filter(([r, , line]) => r === row && line === 39);
    assert(tips.some(([, x]) => x < 5) && tips.some(([, x]) => x >= 39), '正面と背面で両脇に手先が見える');
  }
});

test('歩いている間や点火中は座らず、到着時だけ選択範囲も座高に合わせる', () => {
  const world = gathering();
  const focus = scene => scene.figures.find(figure => figure.focused);
  const seated = focus(gardenSceneLayout(world));
  assert.equal(seated.seated, true);
  const walking = focus(gardenSceneLayout(world, { pose: { x: 33.9, y: 25, facing: 'right', moving: true } }));
  assert(!walking.seated);
  assert.equal(walking.bounds.height - seated.bounds.height, SEATED_DROP);
  world.character.fireTarget = world.campfire;
  world.campfire = null;
  Object.assign(world.character, { action: 'lightFire', intent: 'lightFire', carrying: 'twig' });
  const preparing = focus(gardenSceneLayout(world));
  assert(!preparing.seated);
  assert.equal(preparing.bounds.height, walking.bounds.height);
  assert.deepEqual(preparing.point, seated.point);
  Object.assign(world.character, { action: 'rest', intent: 'explore', carrying: null, fireTarget: null });
  assert(!focus(gardenSceneLayout(world)).seated);
});
