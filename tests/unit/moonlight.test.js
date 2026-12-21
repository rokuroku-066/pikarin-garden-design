import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY as day } from '../../src/core/config.js';
import { createWorld } from '../../src/simulation/world.js';
import { drawMoonWater, moonlight, moonPhase, moonPool } from '../../src/rendering/moonlight.js';
import { startHighlights, chooseHighlight } from '../../src/ui/highlights.js';

test('朝に月が進み、11晩で一巡する。季節が戻っても同じ月に戻らない', () => {
  const night = n => moonPhase(n * day + 1800);
  assert.equal(night(2).fraction, 1);
  assert.equal(night(8).fraction, 0);
  assert.equal(night(0).phase, night(11).phase);
  assert.notEqual(night(0).phase, night(24).phase);
  assert.deepEqual(night(2), moonPhase(2 * day + 1799));
  assert.notEqual(night(2).phase, moonPhase(3 * day).phase);
});

test('晴夜に水面の範囲内で揺れ、雨と昼、狭い水路では月が消える', () => {
  const w = createWorld();
  w.tick = 2 * day + 1800;
  const before = structuredClone(w);
  const moon = moonlight(w);
  assert.ok(moon.x != null && moon.y != null);
  assert.ok(moonlight({ ...w, tick: w.tick + 120 }).x > moon.x);
  for (const tile of [8, 12]) {
    const px = Math.round(moon.x) * tile, py = Math.round(moon.y) * tile;
    const sample = t => {
      const result = [];
      const ctx = { fillRect(x, y, width, height) {
        assert.ok(x >= px && x + width <= px + tile && y >= py && y + height <= py + tile);
        result.push([x, y, width, this.fillStyle]);
      } };
      drawMoonWater(ctx, moon, px, py, tile, 4, t);
      return result;
    };
    assert.ok(sample(0).length);
    assert.deepEqual(sample(0), sample(0));
    assert.notDeepEqual(sample(0), sample(3000));
  }
  assert.deepEqual(w, before);
  assert.equal(moonlight({ ...w, tick: 600 }), null);
  for (const weather of ['cloudy', 'rain']) assert.equal(moonlight({ ...w, weather }), null);
  for (let i = 0; i < w.tiles.length; i++) w.tiles[i].terrain = i % w.width === 0 ? 'water' : 'land';
  assert.equal(moonPool(w), undefined);
  assert.equal(moonlight(w).x, null);
});

test('真夜中の月を短く一度だけ映し、天候が変わればすぐに追従へ戻る', () => {
  const w = createWorld();
  w.tick = 1800;
  w.trees = w.bushes = [];
  w.character.action = 'sleep';
  const camera = { actorId: 1 };
  startHighlights(camera);
  const watch = () => {
    const before = structuredClone(w);
    chooseHighlight(camera, w);
    assert.deepEqual(w, before);
    return camera.tour.shot.key;
  };
  assert.equal(watch(), 'moon');
  w.tick += 43;
  assert.equal(watch(), 'moon');
  w.tick++;
  assert.equal(watch(), 1);
  w.tick = 1850;
  assert.equal(watch(), 1);
  w.tick = day + 1800;
  assert.equal(watch(), 'moon');
  w.weather = 'rain';
  assert.equal(watch(), 1);
});
