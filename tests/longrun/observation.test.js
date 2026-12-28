import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY, DAYS_PER_SEASON, SEASONS } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { startHighlights, chooseHighlight } from '../../src/ui/highlights.js';
import { describeAction } from '../../src/ui/narrative.js';
import { scenery } from '../../src/character/walks.js';
import { newTreasureBead } from '../../src/character/treasures.js';

const year = TICKS_PER_DAY * DAYS_PER_SEASON * SEASONS.length;
const scenarios = [
  { name: 'mild' },
  { name: 'dry', config: { seed: 'dry-2', climate: 'dry', terrain: 'grove' } },
  { name: 'wet', config: { seed: 'wet-pond', climate: 'wet', terrain: 'waterside' } },
  { name: 'wet 再定住', config: { seed: 'wet-rain', climate: 'wet', terrain: 'waterside' },
    emptyMornings: 1 },
];

for (const { name, config, emptyMornings = 0 } of scenarios) {
  test(name + ' 自動観察の5年間、再紹介・同一場面・代替わりと見どころ', t => {
    const world = createWorld(config);
    const camera = { actorId: 1 };
    startHighlights(camera);
    chooseHighlight(camera, world);
    const visits = new Set(), introductions = new Set(), late = new Set(), seen = new Set(), fresh = new Set();
    const moonNights = new Set(), beads = new Set(), sceneryPairs = new Set(), garlands = new Set();
    const renovationDays = new Set();
    let walks = 0, varied = 0;
    let vacant = 0, resettled = 0;
    let longest = 0, duration = 0, previous, guestTicks = 0, reactions = 0, fireflies = 0, light = 0;
    for (let tick = 1; tick <= 5 * year; tick++) {
      stepWorld(world);
      if (tick % TICKS_PER_DAY === 0) {
        assert.deepEqual(validateWorld(world), { ok: true }, '毎朝の保存 ' + tick);
        if (!world.characters.length) {
          // 夜明け直前に無人になると定住に必要な半日分の測定がまだそろわない。
          vacant++;
          assert.ok(vacant <= emptyMornings);
          assert.ok(tick - world.population.history.at(-1).deathTick < TICKS_PER_DAY / 2);
          assert.ok(world.population.samples.length < 4);
        }
      }
      if (tick === 5 * year) break;
      const guest = world.outings.guest;
      if (guest) visits.add(guest.since);
      const last = camera.tour.shot;
      chooseHighlight(camera, world);
      const shot = camera.tour.shot;
      if (!world.characters.length) assert.ok(!Number.isInteger(shot?.key), 'いなくなった子を追わない');
      if (vacant > resettled && world.characters.length) {
        const [arrival] = world.characters;
        assert.equal(arrival.origin, 'visitor');
        assert.equal(arrival.bornTick, tick);
        assert.equal(shot?.key, arrival.id);
        resettled++;
      }
      // 最後の住人が光に還ってから次の定住まで、来訪者や夜景もない時間がある。
      if (!shot) {
        assert.equal(world.characters.length, 0, '住人がいれば観察対象が選ばれる');
        previous = undefined;
        duration = 0;
        continue;
      }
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
        // 誕生時刻によって工事の日も変わる。作業中か完成を知らせる間だけ、本人を映す。
        for (const site of world.settlements) {
          const last = site.renovations.at(-1);
          if (site.renovator || last?.tick === tick) renovationDays.add(Math.floor(tick / TICKS_PER_DAY));
        }
        if (shot.story === 'renovation') {
          assert.ok(world.settlements.some(site => {
            const last = site.renovations.at(-1);
            return site.renovator?.id === shot.key || last?.id === shot.key && tick - last.tick < 32;
          }), '実際に増築した子と建物があるときだけ映す');
        }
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
    assert.equal(resettled, emptyMornings, '無人の朝の次の朝には定住した子を映す');
    assert.ok(introductions.size && reactions && fireflies);
    assert.ok(guestTicks <= introductions.size * 28);
    assert.ok(longest < 300, '同じ対象と字幕のまま75秒以上経過');
    assert.ok(varied > 0 && sceneryPairs.size > 1);
    assert.ok(moonNights.size > 1);
    assert.ok(renovationDays.size > 0 && renovationDays.size < year / TICKS_PER_DAY,
      '各庭の5年目に増築がある日とない日の両方を観察する');
    for (const kind of ['birth', 'inherit', 'flower', 'beads', 'stroll', 'garland', 'renovation']) {
      assert.ok(late.has(kind), kind);
    }
  });
}
