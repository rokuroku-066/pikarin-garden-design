import test from 'node:test';
import assert from 'node:assert/strict';
import { BIRTH_TICKS, WATCH_TICKS } from '../../src/character/birth.js';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { actorView } from '../../src/simulation/actors.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { familyStories } from '../../src/ui/family-story.js';
import { chooseHighlight, startHighlights, stopHighlights } from '../../src/ui/highlights.js';
import { describeAction } from '../../src/ui/narrative.js';

test('両親が光を集めて子を見守るまで同じ親を追い、誕生前の字幕や物語に子を出さない', () => {
  const morning = 2 * TICKS_PER_DAY;
  const world = stepWorld(createWorld(), morning - BIRTH_TICKS);
  const expected = stepWorld(structuredClone(world), BIRTH_TICKS + WATCH_TICKS);
  const camera = { actorId: 2 };
  startHighlights(camera);
  const [first, second] = world.characters;
  const caption = actor => describeAction(actorView(world, actor));
  const births = () => familyStories(world, first).filter(item => item.kind === 'birth');
  assert.equal(births().length, 0);
  assert.match(caption(first), /2号.*子を産む.*ひかり/);
  while (world.tick < morning + WATCH_TICKS) {
    const before = world.tick < morning;
    chooseHighlight(camera, world);
    assert.equal(camera.actorId, second.id);
    const { story, caption: text } = camera.tour.shot;
    assert.equal(story, before ? 'giveBirth' : 'birth');
    assert.ok(text.includes(caption(second)));
    if (before) {
      assert.match(text, /2号.*1号.*ひかり/);
      assert.doesNotMatch(text, /3号|生まれた|見守/);
    } else {
      const child = world.characters[2];
      assert.match(text, /2号.*1号.*3号を見守/);
      assert.match(caption(first), /2号.*3号を見守/);
      if (world.tick === morning) {
        assert.match(caption(child), /1号.*2号.*生まれました/);
        const other = { actorId: child.id };
        startHighlights(other);
        chooseHighlight(other, world);
        assert.ok(child.parents.includes(other.actorId));
        stopHighlights(other, world);
        assert.equal(other.actorId, child.id);
      } else assert.doesNotMatch(caption(child), /生まれました|見守/);
    }
    stepWorld(world);
  }
  chooseHighlight(camera, world);
  assert.doesNotMatch(caption(first), /見守/);
  assert.doesNotMatch(camera.tour.shot.caption ?? '', /見守/);
  assert.deepEqual(births().map(item => item.child.id), [3]);
  assert.deepEqual(world, expected);
});
