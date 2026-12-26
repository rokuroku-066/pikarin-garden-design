import assert from 'node:assert/strict';
import test from 'node:test';
import { villageFeatures } from '../../src/rendering/village.js';
import { tileAt } from '../../src/simulation/spatial.js';

function garden(width = 12, height = 8) {
  return {
    width, height, groups: [{ id: 1 }, { id: 2 }, { id: 3 }], flowers: [], rng: 41,
    tiles: Array.from({ length: width * height }, () => ({ terrain: 'land', wear: 0 })),
    settlements: [{ groupId: 1, x: 5, y: 2, home: { x: 2, y: 0 }, parts: [{}, {}, {}, { tick: 10 }] }],
  };
}

function features(world) {
  const village = villageFeatures(world);
  const points = new Map();
  if (!village) return points;
  for (const [i, tile] of world.tiles.entries()) {
    const feature = village.features.get(i);
    if (!village.paths[i] && !feature) continue;
    points.set([i % world.width, Math.floor(i / world.width)].join(','), feature ?? village.paths[i]);
  }
  return points;
}

test('踏み跡の分岐では寝床へ向かう最短の一本道を選び、草に戻った区間をつながない', () => {
  const w = garden();
  for (const [x, y] of [[5, 1], [5, 0], [4, 0], [3, 0], [4, 2], [3, 2], [2, 2], [2, 1]]) {
    tileAt(w, x, y).wear = .2;
  }
  const image = features(w);
  assert(image.has('5,1') && image.has('3,0') && !image.has('4,2'));
  tileAt(w, 5, 1).wear = 0;
  assert(features(w).has('4,2') && !features(w).has('3,0'));
  tileAt(w, 2, 1).wear = 0;
  assert(!features(w).has('4,2'));
});

test('先に完成した建物のうちいちばん近い一棟に道を結び、表示する子や再開で敷石が変わらない', () => {
  const w = garden(18);
  const site = w.settlements[0];
  w.settlements.push({ ...site, x: 15, home: { x: 15, y: 7 }, groupId: 2, parts: [{}, {}, {}, { tick: 20 }] },
    { ...site, x: 11, home: { x: 11, y: 7 }, groupId: 3, parts: [{}, {}, {}, { tick: 30 }] });
  for (let x = 6; x < 15; x++) if (x !== 11) tileAt(w, x, 2).wear = 1;
  w.settlements.reverse();
  const saved = JSON.stringify(w);
  const image = features(w);
  assert(image.has('13,2') && !image.has('7,2'));
  assert.equal(JSON.stringify(w), saved);
  const resumed = JSON.parse(saved);
  resumed.settlements.reverse();
  resumed.actor = { id: 3, x: 0, y: 0 };
  assert.deepEqual(features(resumed), image);
  resumed.settlements.pop();
  assert(!features(resumed).has('13,2'));
});

test('往来があっても24歩を超える遠くの集落まで敷石を延ばさない', () => {
  const w = garden(32);
  const other = { x: 29, y: 2, groupId: 2, home: { x: 29, y: 6 }, parts: [{}, {}, {}, { tick: 20 }] };
  w.settlements.push(other);
  for (let x = 6; x <= 29; x++) tileAt(w, x, 2).wear = 1;
  assert(features(w).has('17,2'));
  other.x++;
  assert(!features(w).has('17,2'));
});

test('完成で広場、増築で柵、近くの開花で花壇が現れ、移転で片付く', () => {
  const w = garden();
  const site = w.settlements[0], last = site.parts.pop();
  w.flowers = [{ x: 1, y: 0, phase: 'bloom', heritage: { color: '#9ddfff' } },
    { x: 5, y: 1, phase: 'bud' }, { x: 11, y: 7, phase: 'bloom' }];
  assert.equal(features(w).size, 0);
  site.parts.push(last);
  const first = features(w);
  assert(first.has('5,3') && !first.has('3,3'));
  assert(first.get('1,0').color === '#9ddfff');
  assert(!first.has('5,1') && !first.has('11,7'));
  site.renovations = [{}];
  assert(features(w).has('3,3') && !features(w).has('3,4'));
  site.renovations.push({});
  w.flowers[0].phase = 'dormant';
  const later = features(w);
  assert(later.has('3,4') && !later.has('1,0'));
  w.settlements.length = 0;
  assert.equal(features(w).size, 0);
});

test('地図端に沿った広場や柵が隣の行に折り返さない', () => {
  const w = garden();
  Object.assign(w.settlements[0], { x: 0, y: 5, home: { x: 10, y: 4 }, renovations: [{}, {}] });
  tileAt(w, 11, 4).wear = 1;
  assert.deepEqual([...features(w).keys()], ['0,6', '1,6', '2,6', '0,7', '1,7', '2,7']);
});
