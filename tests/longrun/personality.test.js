import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { currentDream, learnedHabits, validPersonality } from '../../src/character/personality.js';
import { validTreasures } from '../../src/character/treasures.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { actorView } from '../../src/simulation/actors.js';

test('3気候で仲間の癖・宝物・夢を観察しても経路・食事・資源・乱数を保つ', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const w = createWorld({ seed: '暮らしの観察 ' + climate, climate });
    const previous = structuredClone(w);
    let dreamed = false;
    for (let i = 0; i < 3 * TICKS_PER_DAY; i++) {
      stepWorld(w);
      stepWorld(previous);
      assert.equal(w.rngState, previous.rngState);
      assert.equal(w.character.x, previous.character.x);
      assert.equal(w.character.y, previous.character.y);
      assert.equal(w.character.action, previous.character.action);
      for (const actor of w.characters) {
        const view = actorView(w, actor);
        assert.ok(validPersonality(view) && validTreasures(view));
        if (currentDream(view)) dreamed = true;
        learnedHabits(view);
      }
    }
    assert.ok(dreamed, climate);
    assert.ok(learnedHabits(w).length > 0, climate);
    assert.ok(w.treasures.items.length > 0 && w.treasures.items.length <= 3, climate);
    assert.deepEqual(validateWorld(w), { ok: true });
    assert.deepEqual(w, previous, climate);
  }
});
