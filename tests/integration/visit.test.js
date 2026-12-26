import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { chooseHighlight, startHighlights, stopHighlights } from '../../src/ui/highlights.js';
import { projectGarden } from '../support/projection.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';

function watch(world) {
  const camera = { actorId: 1 };
  startHighlights(camera);
  function at(tick) {
    world.tick = tick;
    const before = JSON.stringify(world);
    chooseHighlight(camera, world);
    const shot = camera.tour.shot;
    chooseHighlight(camera, world);
    assert.deepEqual(camera.tour.shot, shot, '同じ時刻の再表示');
    assert.equal(JSON.stringify(world) === before, true, '観察前後で記憶と乱数を保つ');
    return shot;
  }
  return { camera, at };
}

test('来訪中の紹介は一度。前の訪問を覚えた子に寄り、見届けた再会の後で別れを知らせる', () => {
  const w = createWorld(), { camera, at } = watch(w);
  const c = w.character;
  const guest = { kind: 'frog', since: 468, x: c.x + 3, y: c.y, from: { x: c.x + 2, y: c.y } };
  w.outings.guest = guest;
  w.outings.memories.push({ id: 1, met: { frog: 68 } });
  const intro = at(468);
  assert.equal(intro.key, 'guest');
  const center = () => projectGarden(w, gardenSceneLayout(w), { watch: true, tour: camera.tour }).center;
  assert.deepEqual(center(), { x: guest.x + .5, z: guest.y + .5 });
  assert.equal(at(496).key, 1);
  assert.equal(at(538).key, 1);
  const trip = { id: 1, kind: 'frog', since: 539, again: true };
  w.outings.trips.push(trip);
  const approach = at(539);
  assert.match(approach.caption, /またカエル.*近づいて/);
  assert.deepEqual(center(), { x: c.x + 2, z: c.y + .5 });
  trip.arrived = 544;
  assert.match(at(544).caption, /再会/);
  w.outings.trips.length = 0;
  assert.equal(at(715).key, 1);
  w.outings.guest = null;
  const end = at(716);
  assert.match(end.caption, /カエルが帰って/);
  assert.deepEqual(center(), { x: c.x + .5, z: c.y + .5 });
  assert.equal(at(736).caption, undefined);
  w.outings.guest = { ...guest, since: 868 };
  assert.equal(at(868).key, 'guest');
  stopHighlights(camera, w);
  assert.equal(camera.tour, null);
});

test('雨宿り中に見つけるところから見ても、登場紹介へ戻らず、会った記録のない再会を作らない', () => {
  const w = createWorld(), { at } = watch(w);
  Object.assign(w.character, { action: 'shelter', actionTicks: 20 });
  w.outings.guest = { kind: 'snail', since: 68, x: w.character.x, y: w.character.y };
  w.outings.memories.push({ id: 1, met: { snail: 68 } });
  const first = at(100);
  assert.match(first.caption, /雨宿りしながらカタツムリ/);
  assert.equal(first.met, true);
  w.character.action = 'explore';
  assert.equal(at(180).key, 1);
  w.outings.guest = null;
  assert.equal(at(320).caption, undefined, '途切れた観察で見送りを作らない');
});

test('雨の中で長く光を集めた子は、見ている間に増えた時だけ蓄えを伝える', () => {
  const w = createWorld(), { at } = watch(w);
  w.weather = 'rain';
  Object.assign(w.character, { action: 'sunbathe', intent: 'sunbathe', actionTicks: 1, light: 22 });
  assert.equal(at(50).caption, undefined);
  w.character.actionTicks = 129;
  assert.equal(at(178).caption, undefined);
  Object.assign(w.character, { actionTicks: 130, light: 36 });
  assert.match(at(179).caption, /3割/);
  w.character.action = 'rest';
  assert.equal(at(180).caption, undefined);
});

test('実際の滞在中に自動観察を続けても紹介は一度、観察をしない庭と進行が一致する', () => {
  const w = createWorld(), camera = { actorId: 1 };
  startHighlights(camera);
  const starts = [];
  for (let i = 1; i <= 720; i++) {
    stepWorld(w, 1);
    const previous = camera.tour.shot;
    chooseHighlight(camera, w);
    if (camera.tour.shot.key === 'guest' && previous?.key !== 'guest') starts.push(w.outings.guest.since);
  }
  assert.ok(starts.length);
  assert.deepEqual(starts, [...new Set(starts)]);
  assert.deepEqual(w, stepWorld(createWorld(), 720));
});
