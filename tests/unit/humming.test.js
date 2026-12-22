import assert from 'node:assert/strict';
import test from 'node:test';
import { restoreWorld } from '../../src/persistence/storage.js';
import { drawHumming } from '../../src/rendering/humming.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { describeAction } from '../../src/ui/narrative.js';
import { storyGarden } from '../support/story-garden.js';

function garden(times) {
  const { world } = storyGarden();
  world.friends.links.push({ a: 1, b: 2, seen: world.tick, times });
  return world;
}

const singers = (world, actorId = 1) => gardenSceneLayout(world, { actorId }).figures
  .filter(f => f.humming).sort((a, b) => a.id - b.id);
const voices = world => singers(world).map(f => f.id);

test('鼻歌は仲良しのふたりで先唱を交代し、花飾りが咲くと歌声と花色が重なる', () => {
  const w = garden(3);
  const bond = w.friends.links[0];
  const phrase = times => {
    bond.times = times;
    return Array.from({ length: 20 }, (_, age) => {
      w.tick = bond.seen + age;
      return voices(w).join('');
    });
  };
  assert.ok(phrase(2).every(s => !s));
  assert.deepEqual(phrase(3), [...Array(10).fill('1'), ...Array(10).fill('2')]);
  assert.deepEqual(phrase(6), [...Array(10).fill('2'), ...Array(10).fill('1')]);
  assert.equal(phrase(15).filter(s => s === '12').length, 2);
  assert.equal(phrase(90).filter(s => s === '12').length, 12);
  w.tick = bond.seen + 10;
  const before = structuredClone(w);
  const duet = singers(w).map(f => f.humming);
  assert.equal(duet[0].color, w.personality.flowerVisits[0].color);
  assert.equal(duet[1].color, '#fffdf5');
  assert.equal(duet[0].flag, duet[1].color);
  assert.equal(duet[1].flag, duet[0].color);
  assert.match(describeAction(w, null, duet[0]), /2号と、鼻歌/);
  const saved = restoreWorld(JSON.parse(JSON.stringify(w)));
  assert.equal(saved.error, null);
  assert.deepEqual(singers(saved.world, 2).map(f => f.humming), duet);
  assert.deepEqual(w, before);
  w.tick = bond.seen + 20;
  assert.deepEqual(voices(w), []);
});

test('片方からの仲良しはひとりで歌い、ふたりからの仲良しや作業を優先する', () => {
  const w = garden(4);
  w.friends.links.push({ a: 1, b: 3, seen: w.tick, times: 3 });
  assert.deepEqual(voices(w), [3]);
  w.tick += 10;
  assert.deepEqual(voices(w), []);
  w.tick -= 10;
  w.friends.links[0].times = 6;
  w.friends.links.reverse();
  assert.deepEqual(voices(w), [2]);
  for (const interrupt of [
    a => { a.character.action = 'sleep'; }, a => { a.character.action = 'eat'; },
    a => { a.character.action = 'gather'; }, a => { a.character.carrying = 'leaf'; },
    a => { a.social.response = { kind: 'pet' }; }, a => { a.character.x += 5; },
    a => { a.groupId++; }, a => { a.personality.gesture = { kind: 'bow' }; },
  ]) {
    const world = garden(3);
    interrupt(world.characters[1]);
    assert.deepEqual(voices(world), []);
  }
});

test('地図の上端では頭の脇に音符をよける。別の子と重なれば省き、動きの軽減時は位置を固定する', () => {
  const figures = [{ id: 1, humming: { age: 0, color: '#ffeeaa', flag: '#aaeeff' },
    bounds: { left: 1, top: 7, width: 44, height: 46 } }];
  function draw(time) {
    const pixels = [];
    drawHumming({ canvas: { width: 96 }, save() {}, restore() {},
      fillRect(x, y) { pixels.push({ x, y, color: this.fillStyle }); } }, figures, time);
    return pixels;
  }
  const still = draw(0), start = draw(1);
  assert.ok(start.some(p => p.color === '#aaeeff'));
  assert.ok(start.some(p => p.color === '#ffeeaa'));
  assert.ok(start.every(({ x, y }) => x >= 45 && x < 96 && y >= 0));
  figures[0].humming.age = 9;
  assert.notDeepEqual(draw(1), start);
  assert.deepEqual(draw(0), still);
  figures.push({ id: 2, bounds: { left: 46, top: 0, width: 44, height: 46 } });
  assert.deepEqual(draw(1), []);
});
