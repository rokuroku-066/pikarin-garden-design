import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { construction, constructionCaption } from '../../src/simulation/settlements.js';

export function startBuilding(terrain = 'meadow', version) {
  const w = createWorld({ terrain });
  if (version) w.simulationVersion = version;
  w.nest.leaves = w.nest.twigs = 1.4;
  stepWorld(w);
  const site = construction(w, 1);
  assert.ok(site);
  assert.equal(site.parts.length, 0);
  assert.equal(w.character.carrying, 'twig');
  assert.equal(w.nest.twigs, 1.4 - 0.16);
  assert.match(constructionCaption(w, 1), /小枝を運ぶ/);
  return w;
}

export function finishBuilding(version) {
  const w = startBuilding('meadow', version), [site] = w.settlements;
  for (let i = 0; i < 4; i++) {
    if (i) {
      // この朝の着工に必要な在庫を維持し、時間帯と作業間隔を前の朝とそろえる。
      w.tick = TICKS_PER_DAY * i;
      const { x, y } = w.nest;
      Object.assign(w.character, { x, y, previousX: x, previousY: y, target: null, path: [],
        action: 'explore', intent: 'explore', lastBuildTick: w.tick, lastLeisureTick: w.tick,
        lastCacheTick: w.tick, lastNestWorkTick: w.tick });
      stepWorld(w);
      assert.equal(w.character.carrying, i === 2 ? 'twig' : 'leaf');
    }
    for (let j = 0; j < 60 && site.builder; j++) stepWorld(w);
    assert.equal(site.parts.length, i + 1);
  }
  assert.equal(w.records.memories.filter(entry => entry.type === 'settlement').length, 1);
  return w;
}
