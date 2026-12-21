import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY, DAYS_PER_SEASON, SEASONS } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { enqueueOperation } from '../../src/progression/operations.js';
import { startHighlights, chooseHighlight } from '../../src/ui/highlights.js';
import { describeAction } from '../../src/ui/narrative.js';
import { scenery } from '../../src/character/walks.js';
import { newTreasureBead } from '../../src/character/treasures.js';
import { garden59 } from '../support/previous-garden.js';

const year = TICKS_PER_DAY * DAYS_PER_SEASON * SEASONS.length;
const waterside = { seed: 'wet-rain', climate: 'wet', terrain: 'waterside' };
const scenarios = [
  { name: 'mild', create: () => createWorld(), expectRenovation: true },
  { name: 'dry', create: () => createWorld({ seed: 'dry-2', climate: 'dry', terrain: 'grove' }), expectRenovation: true },
  // 同じ水辺で増築まで進む旧版と、建物が未完成のまま群れが移る新版を見比べる。
  { name: 'wet', create: () => createWorld(waterside), expectRenovation: false },
  { name: 'wet 計算版59', create: () => garden59(waterside), expectRenovation: true },
];

for (const { name, create, expectRenovation } of scenarios) {
  test(name + ' 自動観察の5年間、再紹介・同一場面・代替わりと見どころ', t => {
    const world = create();
    const camera = { actorId: 1 };
    startHighlights(camera);
    chooseHighlight(camera, world);
    assert.ok(enqueueOperation(world, { type: 'skip' }).ok);
    const visits = new Set(), introductions = new Set(), late = new Set(), seen = new Set(), fresh = new Set();
    const moonNights = new Set(), beads = new Set(), sceneryPairs = new Set(), garlands = new Set();
    let walks = 0, varied = 0, renovation = false;
    let longest = 0, duration = 0, previous, guestTicks = 0, reactions = 0, fireflies = 0, light = 0;
    for (let tick = 1; tick <= 5 * year; tick++) {
      stepWorld(world);
      if (tick % TICKS_PER_DAY === 0) {
        assert.deepEqual(validateWorld(world), { ok: true }, '毎朝の保存 ' + tick);
        assert.ok(world.characters.length > 0);
      }
      if (tick === 5 * year) break;
      const guest = world.outings.guest;
      if (guest) visits.add(guest.since);
      const last = camera.tour.shot;
      chooseHighlight(camera, world);
      const shot = camera.tour.shot;
      if (shot.key === 'guest') {
        assert.equal(shot.guestSince, guest.since);
        guestTicks++;
        if (last?.key !== 'guest') {
          assert.ok(!introductions.has(guest.since), '同じ滞在の再紹介 ' + tick);
          introductions.add(guest.since);
        }
      }
      if (shot.met) reactions++;
      if (shot.key === 'firefly') fireflies++;
      if (shot.key === 'moon' && last?.key !== 'moon') {
        const night = Math.floor(tick / TICKS_PER_DAY);
        assert.ok(!moonNights.has(night));
        moonNights.add(night);
      }
      if (tick >= 4 * year) {
        if (shot.story) late.add(shot.story);
        renovation ||= world.settlements.some(site => site.renovator || site.renovations.at(-1)?.tick === tick);
      }
      const actor = world.characters.find(a => a.id === camera.actorId);
      if (shot.story === 'beads') {
        const bead = newTreasureBead(actor);
        assert.ok(bead);
        beads.add(actor.id + '/' + bead.tiedTick);
      }
      if (shot.story === 'garland') {
        assert.equal(camera.tour.garland.id, actor.id);
        assert.ok(tick - camera.tour.garland.seen < 20);
        garlands.add(camera.tour.garland.seen);
      }
      if (shot.story === 'stroll') {
        const task = actor.social.task;
        assert.equal(task?.kind, 'stroll');
        if (actor.character.action === 'social' && actor.character.actionTicks === 7 && task.index === 1) {
          const [first, second] = task.stops.map(p => scenery(world, p));
          sceneryPairs.add(first + '/' + second);
          walks++;
          if (first !== second) varied++;
        }
      }
      const text = shot.caption ?? describeAction(actorView(world, actor));
      if (text.includes('ひかりが戻って')) light++;
      const scene = shot.key + '/' + text;
      duration = scene === previous ? duration + 1 : 1;
      longest = Math.max(longest, duration);
      previous = scene;
      const phrase = text.replaceAll(/\d+号/g, '#号').replaceAll(/\d+回目/g, '#回目');
      if (tick < 4 * year) seen.add(phrase);
      else if (!seen.has(phrase)) fresh.add(phrase);
    }
    t.diagnostic(JSON.stringify({ visits: visits.size, introductions: introductions.size, guestTicks,
      longest, reactions, fireflies, light, late: [...late], fresh: fresh.size, moonNights: moonNights.size,
      beads: beads.size, garlands: garlands.size, walks, varied, sceneryPairs: sceneryPairs.size,
      births: world.population.births, meals: world.stats.meals }));
    assert.ok(introductions.size && reactions && fireflies);
    assert.ok(guestTicks <= introductions.size * 28);
    assert.ok(longest < 300, '同じ対象と字幕のまま75秒以上経過');
    assert.ok(varied > 0 && sceneryPairs.size > 1);
    assert.ok(moonNights.size > 1);
    assert.equal(renovation, expectRenovation, '5年目に増築を行う庭と未完成の庭を両方観察する');
    assert.equal(late.has('renovation'), renovation, '実際に増築した庭でだけ増築を映す');
    for (const kind of ['birth', 'inherit', 'flower', 'beads', 'stroll', 'garland']) {
      assert.ok(late.has(kind), kind);
    }
  });
}
