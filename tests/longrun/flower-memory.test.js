import test from 'node:test';
import assert from 'node:assert/strict';
import { ENVIRONMENT_INTERVAL, MAX_EXPERIENCES, TICKS_PER_DAY } from '../../src/core/config.js';
import { currentDream } from '../../src/character/personality.js';
import { sharedFlower } from '../../src/character/shelter-pose.js';
import { actorView } from '../../src/simulation/actors.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld } from '../../src/persistence/storage.js';

test('3気候で自然に出会う花と散歩中の再会、道に残る色と夢を観測する', context => {
  let revisits = 0, shared = 0;
  for (const climate of ['mild', 'dry', 'wet']) {
    const w = createWorld({ climate });
    const counts = { climate, inspected: 0, strolls: 0, strollFlowers: 0, again: 0, nextDay: 0,
      dreams: 0, coloredDreams: 0, peak: 0, sharedScenes: 0, sharedTicks: 0 };
    const lastShared = new Map();
    let lit = 0, frames = 0;
    const colors = new Set();
    // 日記の上限で消える前に、全員が経験した瞬間だけを数える。
    for (let i = 0; i < 12 * TICKS_PER_DAY; i++) {
      stepWorld(w);
      for (const actor of w.characters) {
        const p = actor.personality, c = actor.character;
        const recall = c.action === 'shelter' && sharedFlower(actorView(w, actor));
        if (recall && actor.id < recall.partnerId) {
          const partner = w.characters.find(a => a.id === recall.partnerId);
          assert.deepEqual(sharedFlower(actorView(w, partner)), { ...recall, partnerId: actor.id });
          const key = [actor.id, partner.id, recall.id].join('/');
          if (lastShared.get(key) !== w.tick - 1) counts.sharedScenes++;
          lastShared.set(key, w.tick);
          counts.sharedTicks++;
        }
        const visit = p.flowerVisits?.at(-1);
        if (visit?.lastTick === w.tick) {
          assert.ok(p.flowerVisits.length <= MAX_EXPERIENCES);
          assert.ok(w.flowers.some(f => f.id === visit.id && f.phase === 'bloom' && f.heritage.color === visit.color));
          colors.add(visit.color);
          if (visit.visits > 1) counts.again++;
          if (actor.social.task?.kind === 'stroll') counts.strollFlowers++;
          else counts.inspected++;
        }
        if (c.actionTicks === 12 && currentDream(actorView(w, actor)) === 'flower') {
          counts.dreams++;
          if (p.flowerDreamColor) {
            assert.equal(p.flowerDreamColor, visit.color);
            counts.coloredDreams++;
          }
        }
      }
      for (let j = w.diary.length - 1; j >= 0 && w.diary[j].tick === w.tick; j--) {
        if (w.diary[j].type === 'flower-reunion') counts.nextDay++;
        if (w.diary[j].type === 'stroll') counts.strolls++;
      }
      if (w.tick % ENVIRONMENT_INTERVAL === 0) {
        const cells = w.tiles.filter(tile => tile.flowerGlow).length;
        counts.peak = Math.max(counts.peak, cells);
        lit += cells;
        frames++;
      }
      if (w.tick % TICKS_PER_DAY === 0) assert.deepEqual(validateWorld(w), { ok: true });
    }
    context.diagnostic(JSON.stringify({ ...counts, colors: colors.size, meanLit: lit / frames }));
    assert.ok(counts.inspected && counts.again && counts.coloredDreams && counts.peak);
    assert.ok(counts.nextDay <= counts.again);
    revisits += counts.strollFlowers;
    shared += counts.sharedScenes;
  }
  assert.ok(revisits > 0, '操作をしなくても散歩で花を眺める機会がある');
  assert.ok(shared > 0, '雨宿りする二人が同じ一輪を覚えている場面がある');
});
