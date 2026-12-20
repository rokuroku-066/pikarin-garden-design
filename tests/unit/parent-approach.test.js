import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { LOOK_AROUND_TICKS, TICKS_PER_DAY } from '../../src/core/config.js';
import { parentApproach } from '../../src/character/parent-approach.js';
import { describeAction } from '../../src/ui/narrative.js';
import { gardenSceneLayout, gardenSceneViewport } from '../../src/rendering/scene-layout.js';

function arrival() {
  const w = createWorld();
  w.tick = 1000;
  const parent = w.characters[0];
  Object.assign(parent.character, { x: 0, y: 0, action: 'inspect', intent: 'inspect', actionTicks: 8 });
  const child = { ...structuredClone(parent), id: 3, parents: [1, 2], ageTicks: 500 };
  Object.assign(child.character, { x: 1, y: 0, previousX: 2, previousY: 0, target: { x: 1, y: 0 },
    action: 'explore', intent: 'explore', actionTicks: 4, moveCooldown: 2, lastDecisionTick: 990 });
  w.characters.push(child);
  return { w, child, parent, view: actorView(w, child) };
}

test('親の隣までの最後の一歩と、近い親の番号を照合する', () => {
  const { w, child, parent, view } = arrival();
  const other = { ...structuredClone(parent), id: 2 };
  w.characters.unshift(other);
  assert.match(describeAction(view), /親の1号のそばで、ばんざい/);
  other.character.x = 1;
  assert.match(describeAction(view), /親の2号のそばで、ばんざい/);
  other.character.x = 2;
  assert.equal(parentApproach(w, child).partnerId, 1);
  parent.groupId++;
  assert.equal(parentApproach(w, child), null);
});

test('幼体は一歩の中ほどで弾み、着いたら社交性の高い子ほど早く手を上げる', () => {
  const { w, child, view } = arrival();
  const c = child.character;
  const step = x => ({ moving: true, x, y: 0, facing: 'left' });
  const pose = x => parentApproach(w, child, step(x));
  Object.assign(c, { x: 2, path: [c.target], action: 'walk' });
  assert.match(describeAction(view), /親の1号のそばへ/);
  assert.equal(pose(3).bounce, 0);
  assert.equal(pose(2).bounce, 0);
  const young = pose(2.5).bounce;
  child.ageTicks = TICKS_PER_DAY - 1;
  assert.ok(young > pose(2.5).bounce && pose(2.5).bounce > 0);
  Object.assign(c, { x: 1, path: [], action: 'explore', actionTicks: 2 });
  assert.equal(parentApproach(w, child).bounce, 0);
  assert.ok(pose(1.5).bounce > 0);
  c.actionTicks = 4;
  assert.match(describeAction(view, step(1.1)), /そばへ/);
  child.traits.sociality = 0;
  const shy = parentApproach(w, child).lift;
  child.traits.sociality = 1;
  const outgoing = parentApproach(w, child).lift;
  assert.ok(outgoing > shy);
  w.tick += LOOK_AROUND_TICKS - 1 - c.actionTicks;
  c.actionTicks = LOOK_AROUND_TICKS - 1;
  assert.ok(parentApproach(w, child).lift < outgoing);
});

test('足踏み、別の行動、親の不在、持ち物や交流ではばんざいしない', () => {
  for (const interrupt of [
    a => { a.ageTicks = TICKS_PER_DAY; },
    a => { a.parents = []; },
    a => { a.character.lastDecisionTick = 996; },
    a => { a.character.actionTicks = LOOK_AROUND_TICKS; },
    a => { a.character.intent = 'forage'; },
    a => { a.character.carrying = 'fruit'; },
    a => { a.travellingSeed = {}; },
    a => { a.social.response = { kind: 'pet' }; },
    a => { a.treasures.carrying = { kind: 'stone' }; },
    a => { a.personality.feeling = { kind: 'joy' }; },
    a => { a.personality.gesture = { kind: 'hop' }; },
    (_, p) => { p.character.action = 'sleep'; },
    (_, p) => { p.character.path = [{ x: 0, y: 1 }]; },
    (_, p) => { p.character.x = 3; },
  ]) {
    const { w, child, parent, view } = arrival();
    interrupt(child, parent);
    assert.equal(parentApproach(w, child), null);
    assert.doesNotMatch(describeAction(view), /ばんざい/);
  }
  const { w, parent, view } = arrival();
  Object.assign(parent.character, { action: 'explore', intent: 'explore', target: { x: 0, y: 0 } });
  assert.match(describeAction(view), /手を振って/);
  assert.ok(!gardenSceneLayout(w).figures.some(f => f.approach));
});

test('地図端でも足元と世界を保ち、見守る子を替えても再開しても同じ姿を描く', () => {
  const { w, child } = arrival();
  const saved = structuredClone(w);
  for (const compact of [false, true]) {
    const options = { compact, actorId: child.id };
    const scene = gardenSceneLayout(w, options);
    const resumed = gardenSceneLayout(structuredClone(saved), { compact, actorId: 1 });
    const noParent = structuredClone(w);
    noParent.characters[1].parents = [];
    const plain = gardenSceneLayout(noParent, options);
    for (const figure of scene.figures) {
      const same = resumed.figures.find(f => f.id === figure.id);
      assert.deepEqual(same.approach, figure.approach);
      assert.deepEqual(figure.point, plain.figures.find(f => f.id === figure.id).point);
      assert.ok(figure.bounds.left >= 0 && figure.bounds.top >= 0);
    }
    assert.equal(scene.figures.find(f => f.focused).approach.partnerId, 1);
    for (const camera of [{ center: { x: 20, y: 16 } }, { overview: true }]) {
      assert.deepEqual(gardenSceneViewport(scene, 375, 800, camera), gardenSceneViewport(plain, 375, 800, camera));
    }
  }
  assert.deepEqual(w, saved);
});

test('親に近づく途中は親子の大きさの差だけ視点を補い、倍率を変えない', () => {
  const { w, child, parent } = arrival();
  Object.assign(parent.character, { x: 15, y: 12 });
  Object.assign(child.character, { x: 16, y: 12, previousX: 16, previousY: 13,
    target: { x: 16, y: 12 }, actionTicks: 1 });
  const pose = { x: 16, y: 12.5, moving: true, facing: 'back' };
  const options = { actorId: child.id, compact: true };
  const previous = gardenSceneLayout(w, { ...options, pose: { ...pose, y: 13, moving: false } });
  const scene = gardenSceneLayout(w, { ...options, pose, previous });
  assert.equal(scene.pairWidth, undefined);
  assert.ok(scene.figures.find(f => f.focused).approach.bounce > 0);
  const { visibleBounds } = gardenSceneViewport(scene, 375, 800);
  const plain = gardenSceneViewport({ ...scene, partnerShift: 0 }, 375, 800);
  assert.ok(plain.visibleBounds.left > scene.figures.find(f => f.id === parent.id).bounds.left);
  for (const { bounds } of scene.figures) {
    assert.ok(bounds.left >= visibleBounds.left - 0.5);
    assert.ok(bounds.left + bounds.width <= visibleBounds.right + 0.5);
  }
});
