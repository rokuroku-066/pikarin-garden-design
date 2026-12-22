import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { homeLights } from '../../src/rendering/home-lights.js';
import { addSettlements } from '../../src/rendering/settlements.js';
import { restoreWorld } from '../../src/persistence/storage.js';
import { createWorld } from '../../src/simulation/world.js';

function household() {
  const w = createWorld();
  Object.assign(w.nest, { leaves: .48, twigs: .32, repairs: 1 });
  return w;
}

test('おかえりの灯りは、手入れした寝床の今の住人に合わせて入れ替わる', () => {
  const w = household(), nest = w.nest;
  for (const key of ['leaves', 'twigs', 'repairs']) {
    assert.deepEqual(homeLights(w, { ...nest, [key]: 0 }), []);
  }
  const first = w.characters[0];
  assert.equal(homeLights(w, nest)[0].color, '#ffbd91');
  first.personality.flowerVisits = [{ visits: 2, color: '#ff9588' }, { visits: 1, color: '#9ddfff' }];
  assert.equal(homeLights(w, nest)[0].color, '#ff9588');
  for (let id = 2; id <= 6; id++) w.characters.push({ ...first, id });
  const ids = place => homeLights(w, place).map(lamp => lamp.id);
  assert.deepEqual(ids(nest), [2, 3, 4, 5, 6]);
  for (const actor of w.characters.slice(0, 2)) actor.groupId = 2;
  assert.deepEqual(ids(nest), [3, 4, 5, 6]);
  assert.deepEqual(ids({ ...nest, id: 2 }), [1, 2]);
  w.characters.length = 0;
  assert.deepEqual(ids(nest), []);
});

function draw(w, darkness) {
  const objects = [], pixels = [], halos = [];
  addSettlements(objects, w, 12, 0, [], darkness);
  const lights = objects.find(o => o.kind === 'homeLights');
  const ctx = {
    globalAlpha: 1,
    save() {}, restore() { this.globalAlpha = 1; },
    createRadialGradient() { return { addColorStop() {} }; },
    fillRect(x, y, width, height) {
      if (typeof this.fillStyle !== 'string') halos.push(this.globalAlpha);
      else pixels.push([this.fillStyle, x, y, width, height]);
    },
  };
  lights.draw(ctx);
  return { pixels, halos, bounds: lights.bounds };
}

test('成長で形が変わり、夜にその子が近づくほど明るくなる。光や材料は消費しない', () => {
  const w = household();
  const before = structuredClone(w);
  assert.deepEqual(draw(w, 0).halos, []);
  const night = draw(w, 1);
  assert.deepEqual(draw(restoreWorld(JSON.parse(JSON.stringify(w))).world, 1), night);
  assert.deepEqual(w, before);
  const images = [0, 1, 2, 10].map(days => {
    w.characters[0].ageTicks = days * TICKS_PER_DAY;
    return draw(w, 1).pixels;
  });
  assert.equal(new Set(images.map(pixels => JSON.stringify(pixels))).size, 4);
  let previous = 0;
  for (const steps of [3, 2, 1, 0]) {
    w.character.x = w.nest.x + steps;
    const { halos } = draw(w, 1);
    if (steps === 3) assert.deepEqual(halos, []);
    else {
      assert.ok(halos[0] > previous);
      previous = halos[0];
    }
  }
  w.character.light = 0;
  assert.deepEqual(draw(w, 1).halos, []);
});

test('四隅でも5人分の灯りと金の房を庭の余白までに収める', () => {
  const w = household();
  w.characters[0].ageTicks = 10 * TICKS_PER_DAY;
  for (let id = 2; id <= 5; id++) w.characters.push({ ...w.characters[0], id });
  for (const x of [0, w.width - 1]) for (const y of [0, w.height - 1]) {
    Object.assign(w.nest, { x, y });
    const { pixels, bounds } = draw(w, 0);
    assert.ok(bounds.left >= -24 && bounds.right <= w.width * 12 + 24);
    assert.ok(bounds.top >= -44 && bounds.bottom <= w.height * 12 + 6);
    assert.ok(pixels.every(([color, px, py, width, height]) => color && px >= bounds.left && py >= bounds.top
      && px + width <= bounds.right && py + height <= bounds.bottom));
  }
});
