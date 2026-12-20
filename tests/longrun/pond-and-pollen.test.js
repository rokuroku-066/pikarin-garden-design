import test from 'node:test';
import assert from 'node:assert/strict';
import { DAYS_PER_SEASON, SEASONS, TICKS_PER_DAY, DEFAULT_CONFIG, ENVIRONMENT_INTERVAL } from '../../src/core/config.js';
import { FLOWER_COLORS, flowerColorName } from '../../src/core/color.js';
import { createWorld, stepWorld, seasonInfo } from '../../src/simulation/world.js';
import { daylight } from '../../src/simulation/time.js';
import { chooseFlower, visitable } from '../../src/simulation/pollinators.js';
import { hash, seedNumber } from '../../src/rendering/renderer.js';
import { lilyPad } from '../../src/rendering/lily-pads.js';

function pond(world, cells) {
  const { foliage } = seasonInfo(world), light = daylight(world);
  const positions = [];
  let open = 0;
  for (const { x, y, h } of cells) {
    const pad = lilyPad(world, x, y, h, foliage, light);
    if (!pad) continue;
    positions.push(y * world.width + x);
    if (pad.open) open++;
  }
  return { positions, open };
}

test('一年の昼の浮き葉、蝶の行き先、開花した子株の色を観測する', t => {
  let changed = 0, carried = 0, open = 0;
  for (const seed of [DEFAULT_CONFIG.seed, '花粉と水鏡']) for (const climate of ['mild', 'dry', 'wet']) {
    const world = createWorld({ seed, climate });
    const water = [], days = new Set();
    const blooms = new Set(), colors = new Set(), inherited = new Set();
    const stats = { seed, climate, choices: 0, changed: 0, completed: 0, crossed: 0, pads: 0, open: 0 };
    for (const [i, tile] of world.tiles.entries()) if (tile.terrain === 'water') {
      const x = i % world.width, y = Math.floor(i / world.width);
      water.push({ x, y, h: hash(x, y, seedNumber(seed)) });
    }
    let redirected = null;
    for (let tick = 1; tick <= TICKS_PER_DAY * DAYS_PER_SEASON * SEASONS.length; tick++) {
      const b = world.butterflies[0], deciding = b?.phase === 'wander' && b.roamTicks === 1;
      const visits = world.stats.butterflyVisits, source = b?.lastFlowerId;
      const before = b && b === redirected && b.visitTicks
        ? world.flowers.find(f => f.id === b.targetFlowerId)?.pollen : null;
      stepWorld(world);
      if (tick === 1 || !(tick % ENVIRONMENT_INTERVAL)) {
        for (const f of world.flowers) {
          if (f.phase !== 'bloom' || blooms.has(f.id)) continue;
          blooms.add(f.id);
          const { color, generation } = f.heritage;
          assert.ok(flowerColorName(color));
          colors.add(color);
          if (generation > 0 && !FLOWER_COLORS[color]) inherited.add(color);
        }
      }
      if (deciding && b.phase === 'flower') {
        stats.choices++;
        // 同じ選択時点に、足跡だけが効かない場合の行き先と比較する。
        const available = world.flowers.filter(f => visitable(world, f));
        const previous = chooseFlower({ simulationVersion: 51 }, b, available);
        redirected = previous.id === b.targetFlowerId ? null : b;
        if (redirected) stats.changed++;
      }
      if (world.stats.butterflyVisits > visits && b === redirected) {
        stats.completed++;
        const pollen = world.flowers.find(f => f.id === b.lastFlowerId)?.pollen;
        if (pollen && pollen !== before && !pollen.manual && pollen.id === source) stats.crossed++;
      }
      if (tick % TICKS_PER_DAY !== TICKS_PER_DAY / 4) continue;
      const sample = pond(world, water);
      assert.deepEqual(pond(JSON.parse(JSON.stringify(world)), water), sample);
      assert.ok(sample.positions.length < water.length);
      days.add(sample.positions.join(','));
      stats.pads += sample.positions.length;
      stats.open += sample.open;
    }
    t.diagnostic(JSON.stringify({ ...stats, arrangements: days.size, visits: world.stats.butterflyVisits,
      blooms: blooms.size, colors: colors.size, newColors: inherited.size }));
    assert.ok(inherited.size > 0, '基本色のほかにも親と土地から生まれた色が咲く');
    assert.ok(days.size > 1 && stats.pads > 0);
    changed += stats.changed;
    carried += stats.completed;
    open += stats.open;
  }
  assert.ok(changed && carried && open);
});
