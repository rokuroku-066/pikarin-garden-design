import test from 'node:test';
import assert from 'node:assert/strict';
import { DAYS_PER_SEASON, SEASONS, TICKS_PER_DAY, DEFAULT_CONFIG, ENVIRONMENT_INTERVAL } from '../../src/core/config.js';
import { FLOWER_COLORS, flowerColorName } from '../../src/core/color.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { daylight, seasonInfo } from '../../src/simulation/time.js';
import { chooseFlower, visitable } from '../../src/simulation/pollinators.js';
import { hashString } from '../../src/core/random.js';
import { hash } from '../../src/rendering/hash.js';
import { lilyPad } from '../../src/rendering/lily-pads.js';
import { reflectedPetals } from '../../src/rendering/fireflies.js';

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

function compareChoice(world, b, trails, stats) {
  const available = world.flowers.filter(f => visitable(world, f));
  // 蝶の後で追加された足あとを除く。環境更新で薄れた分は選択時点の強さを使う。
  const tiles = world.tiles.map((tile, i) => tile.flowerGlow === trails[i] ? tile
    : { ...tile, flowerGlow: trails[i]?.strength > 0 ? trails[i] : undefined });
  assert.equal(chooseFlower({ ...world, tiles }, b, available).id, b.targetFlowerId);
  const withoutGlow = { ...world, tiles: tiles.map(t => t.flowerGlow ? { ...t, flowerGlow: undefined } : t) };
  const alwaysOpen = available.map(f => ({ ...f, heritage: { ...f.heritage, bloomTime: 'any' } }));
  const withoutPreference = { ...world, tiles, coevolution: { ...world.coevolution, visitor: null } };
  // 花弁、蜜、蝶の好みは、ほかの条件をそろえて一つずつ比べる。
  const changed = [];
  if (chooseFlower(withoutGlow, b, available).id !== b.targetFlowerId) changed.push(stats.glow);
  if (chooseFlower({ ...world, tiles }, b, alwaysOpen).id !== b.targetFlowerId) changed.push(stats.opening);
  if (chooseFlower(withoutPreference, b, available).id !== b.targetFlowerId) changed.push(stats.preference);
  for (const effect of changed) effect.changed++;
  return changed;
}

test('一年の浮き葉、蝶の行き先、蛍が通る花あかり、開花した子株の色を観測する', t => {
  let glowVisits = 0, openingVisits = 0, preferenceVisits = 0, nearTrails = 0, open = 0;
  for (const seed of [DEFAULT_CONFIG.seed, '花粉と水鏡']) for (const climate of ['mild', 'dry', 'wet']) {
    const world = createWorld({ seed, climate });
    const water = [], days = new Set();
    const gardenSeed = hashString(seed);
    const blooms = new Set(), colors = new Set(), inherited = new Set();
    const fireflies = new Set();
    const effect = () => ({ changed: 0, completed: 0, crossed: 0 });
    const stats = { seed, climate, choices: 0, glow: effect(), opening: effect(), preference: effect(), pads: 0, open: 0 };
    for (const [i, tile] of world.tiles.entries()) if (tile.terrain === 'water') {
      const x = i % world.width, y = Math.floor(i / world.width);
      water.push({ x, y, h: hash(x, y, gardenSeed) });
    }
    let redirected = [];
    for (let tick = 1; tick <= TICKS_PER_DAY * DAYS_PER_SEASON * SEASONS.length; tick++) {
      const b = world.butterflies[0], deciding = b?.phase === 'wander' && b.roamTicks === 1;
      const trails = deciding && world.tiles.map(t => t.flowerGlow);
      const visits = world.stats.butterflyVisits, source = b?.lastFlowerId;
      const before = b && redirected.length && b.visitTicks
        ? world.flowers.find(f => f.id === b.targetFlowerId)?.pollen : null;
      stepWorld(world);
      if (tick === 1 || !(tick % ENVIRONMENT_INTERVAL)) {
        for (const f of world.fireflies) if (reflectedPetals(world, f)) fireflies.add(f.id);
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
        redirected = compareChoice(world, b, trails, stats);
      }
      if (world.stats.butterflyVisits > visits && redirected.length) {
        const pollen = world.flowers.find(f => f.id === b.lastFlowerId)?.pollen;
        for (const effect of redirected) {
          effect.completed++;
          if (pollen && pollen !== before && pollen.id === source) effect.crossed++;
        }
      }
      if (b?.phase !== 'flower') redirected = [];
      if (tick % TICKS_PER_DAY !== TICKS_PER_DAY / 4) continue;
      const sample = pond(world, water);
      assert.deepEqual(pond(JSON.parse(JSON.stringify(world)), water), sample);
      assert.ok(sample.positions.length < water.length);
      days.add(sample.positions.join(','));
      stats.pads += sample.positions.length;
      stats.open += sample.open;
    }
    t.diagnostic(JSON.stringify({ ...stats, arrangements: days.size, visits: world.stats.butterflyVisits,
      fireflies: world.fireflyTraffic.nextId, nearTrails: fireflies.size,
      blooms: blooms.size, colors: colors.size, newColors: inherited.size }));
    assert.ok(inherited.size > 0, '基本色のほかにも親と土地から生まれた色が咲く');
    assert.ok(days.size > 1 && stats.pads > 0);
    for (const { changed, completed, crossed } of [stats.glow, stats.opening, stats.preference]) {
      assert.ok(crossed <= completed && completed <= changed && changed <= stats.choices);
    }
    glowVisits += stats.glow.completed;
    openingVisits += stats.opening.completed;
    preferenceVisits += stats.preference.completed;
    assert.equal(world.coevolution.patches.reduce((sum, p) => sum + p.visits, 0), world.stats.butterflyVisits);
    nearTrails += fireflies.size;
    open += stats.open;
  }
  assert.ok(glowVisits && openingVisits && preferenceVisits && nearTrails && open);
});
