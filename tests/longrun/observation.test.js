import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY, DAYS_PER_SEASON, SEASONS } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { enqueueOperation } from '../../src/progression/operations.js';
import { startHighlights, chooseHighlight } from '../../src/ui/highlights.js';
import { describeAction } from '../../src/ui/narrative.js';

const year = TICKS_PER_DAY * DAYS_PER_SEASON * SEASONS.length;
const scenarios = {
  mild: {},
  dry: { seed: 'dry-2', climate: 'dry', terrain: 'grove' },
  wet: { seed: 'wet-rain', climate: 'wet', terrain: 'waterside' },
};

for (const [name, config] of Object.entries(scenarios)) {
  test(name + ' 自動観察の5年間、再紹介・同一場面・代替わりと見どころ', t => {
    const world = createWorld(config);
    const camera = { actorId: 1 };
    startHighlights(camera);
    chooseHighlight(camera, world);
    assert.ok(enqueueOperation(world, { type: 'skip' }).ok);
    const visits = new Set(), introductions = new Set(), late = new Set(), seen = new Set(), fresh = new Set();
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
      if (tick >= 4 * year && shot.story) late.add(shot.story);
      const actor = world.characters.find(a => a.id === camera.actorId);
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
      longest, reactions, fireflies, light, late: [...late], fresh: fresh.size,
      births: world.population.births, meals: world.stats.meals }));
    assert.ok(introductions.size && reactions && fireflies);
    assert.ok(guestTicks <= introductions.size * 28);
    assert.ok(longest < 300, '同じ対象と字幕のまま75秒以上経過');
    for (const kind of ['birth', 'inherit', 'flower', 'renovation']) assert.ok(late.has(kind), kind);
  });
}
