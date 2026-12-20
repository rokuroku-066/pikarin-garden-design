import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { familySunbaths } from '../../src/character/family-sunbath.js';
import { SUNBATH_EXPERIENCE_GAIN } from '../../src/character/sunlight.js';
import { describeAction } from '../../src/ui/narrative.js';
import { gardenSceneLayout, gardenSceneViewport } from '../../src/rendering/scene-layout.js';

function together(count = 2) {
  const w = createWorld();
  w.tick = 600;
  w.weather = 'sunny';
  const first = w.characters[0];
  for (let id = 2; id <= count; id++) w.characters.push({ ...structuredClone(first), id, parents: [1] });
  for (const a of w.characters) {
    const point = { x: a.id - 1, y: 0 };
    w.tiles[point.x].shade = 0;
    Object.assign(a.character, point, { target: point, action: 'sunbathe', intent: 'sunbathe',
      actionTicks: 20, moveCooldown: 2, light: 4 * SUNBATH_EXPERIENCE_GAIN });
  }
  return w;
}

test('親子のひなたぼっこは先にそろった組、近い組、個体番号の順で見守る子によらず決まる', () => {
  const w = together(4);
  const [a, b, c, d] = w.characters;
  b.parents = [];
  c.parents = d.parents = [1, 2];
  const pairs = () => Array.from(familySunbaths(w), ([id, partner]) => [id, partner.partnerId]);
  assert.deepEqual(pairs(), [[2, 3], [3, 2], [1, 4], [4, 1]]);
  b.character.actionTicks--;
  assert.deepEqual(pairs(), [[1, 3], [3, 1], [2, 4], [4, 2]]);
  assert.match(describeAction(actorView(w, c)), /^親の1号と、両手にひかり/);
  assert.match(describeAction(actorView(w, a)), /^子の3号と、両手にひかり/);
  w.characters.reverse();
  assert.deepEqual(pairs(), [[1, 3], [3, 1], [2, 4], [4, 2]]);
});

test('両手を寄せる調子は体内光が時計。子が親に続き、社交的な子ほどそろう', () => {
  const w = together();
  const [a, b] = w.characters;
  const lift = () => Array.from(familySunbaths(w).values(), pose => pose.lift);
  b.traits.sociality = 0;
  a.character.light += SUNBATH_EXPERIENCE_GAIN;
  const [parent, child] = lift();
  assert.ok(parent > child);
  b.traits.sociality = 1;
  assert.deepEqual(lift(), [parent, parent]);
  b.traits.sociality = 0;
  b.character.light += SUNBATH_EXPERIENCE_GAIN / 2;
  assert.ok(lift()[0] < lift()[1]);
  assert.equal(lift()[1], parent);
});

test('日陰で光が増えない、歩行中、なでられる、手がふさがる、別の群れなどで両方ともやめる', () => {
  for (const interrupt of [
    (a, w) => { w.tiles[a.character.x].shade = 1; },
    a => { a.character.light = 100; },
    a => { a.character.actionTicks = 2; },
    a => { a.character.action = 'walk'; },
    a => { a.character.carrying = 'twig'; },
    a => { a.treasures.carrying = { kind: 'stone' }; },
    a => { a.treasures.viewing = { kind: 'leaf' }; },
    a => { a.social.response = { kind: 'pet' }; },
    a => { a.personality.feeling = { kind: 'proud' }; },
    a => { a.personality.gesture = { kind: 'hop' }; },
    a => { a.groupId++; },
    a => { a.parents = []; },
    a => { a.character.x = a.character.target.x = 10; },
  ]) {
    const w = together();
    interrupt(w.characters[1], w);
    assert.equal(familySunbaths(w).size, 0);
    assert.doesNotMatch(describeAction(w), /両手にひかり/);
  }
});

test('地図端の二人の足元と世界は保ち、歩行の補間中は重ねず、自由視点・全景を動かさない', () => {
  const w = together();
  w.characters[1].ageTicks = 24;
  const saved = structuredClone(w);
  for (const compact of [false, true]) {
    const one = gardenSceneLayout(w, { compact, actorId: 1 });
    const two = gardenSceneLayout(structuredClone(w), { compact, actorId: 2 });
    const solo = structuredClone(w);
    solo.characters[1].parents = [];
    const plain = gardenSceneLayout(solo, { compact });
    for (const figure of one.figures) {
      const other = two.figures.find(f => f.id === figure.id);
      assert.ok(figure.familySunbath);
      assert.deepEqual(figure.familySunbath, other.familySunbath);
      assert.deepEqual(figure.point, other.point);
      assert.deepEqual(figure.point, plain.figures.find(f => f.id === figure.id).point);
      assert.ok(figure.bounds.left >= 0 && figure.bounds.top >= 0);
    }
    for (const camera of [{ center: { x: 20, y: 20 } }, { overview: true }]) {
      assert.deepEqual(gardenSceneViewport(one, 375, 800, camera), gardenSceneViewport(plain, 375, 800, camera));
    }
    const poses = new Map([[2, { x: 1, y: 0, moving: true, facing: 'right' }]]);
    assert.ok(!gardenSceneLayout(w, { compact, poses }).figures.some(f => f.familySunbath));
  }
  assert.deepEqual(w, saved);
});
