import test from 'node:test';
import assert from 'node:assert/strict';
import { DAYS_PER_SEASON, TICKS_PER_DAY } from '../../src/core/config.js';
import { restoreWorld } from '../../src/persistence/storage.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { ADULT_AGE } from '../../src/simulation/actors.js';
import { stepWorld } from '../../src/simulation/world.js';
import { createPhotographer } from '../../src/ui/backup.js';
import { familyStory, familyStories } from '../../src/ui/family-story.js';
import { photoCrop, previousSeasonPhoto } from '../../src/ui/year-photos.js';
import { storyGarden } from '../support/story-garden.js';

test('撮影に失敗した写真だけを見送り、次の写真は保存する', () => {
  const messages = [], saved = [];
  const session = { savePhoto(id, blob) { saved.push([id, blob]); return { ok: true }; } };
  const image = new Blob(['garden']);
  const capture = createPhotographer(session, text => messages.push(text), world => {
    if (world.tick === 1) throw new Error('撮影失敗');
    return { toBlob: callback => callback(image) };
  });
  capture({ tick: 1 }, { photoId: 'first' });
  assert.deepEqual(saved, []);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /撮影できません/);
  capture({ tick: 2 }, { photoId: 'second' });
  assert.deepEqual(saved, [['second', image]]);
});

test('親のお手本と初めてのまねを区別し、後の同じしぐさでは再掲しない', () => {
  const { world, child } = storyGarden();
  const end = world.tick;
  const entry = child.personality.familyHabits.bow;
  delete entry.learnedTick;
  world.tick = entry.seenTick;
  const seen = familyStory(world, child);
  assert.equal(seen.kind, 'watch');
  assert.match(seen.caption, /3号.*1号.*初めて見た/);
  assert.doesNotMatch(seen.caption, /できた|覚えた/);
  world.tick = entry.learnedTick = end;
  const learned = familyStory(world, child);
  assert.equal(learned.kind, 'inherit');
  assert.match(learned.caption, /3号.*24日目.*1号.*できた/);
  world.tick += 31;
  assert.equal(familyStory(world, child).tick, end);
  world.tick++;
  child.personality.gesture = { kind: 'bow', tick: world.tick, double: entry.double };
  assert.equal(familyStory(world, child), null);
});

test('同じ株の同じ花色を先に眺めた家族だけと結ぶ。光に還った後はお気に入りの一輪を使う', () => {
  const { world, child, first } = storyGarden();
  const prior = first.personality.flowerVisits[0];
  const visit = child.personality.flowerVisits[0];
  world.tick = visit.firstTick;
  assert.equal(familyStory(world, child).kind, 'flower');
  const saved = { ...prior };
  for (const changed of [{ id: prior.id + 1 }, { x: prior.x + 1 }, { y: prior.y + 1 },
    { color: '#ffffff' }, { firstTick: visit.firstTick }]) {
    Object.assign(prior, saved, changed);
    assert.equal(familyStory(world, child), null);
  }
  Object.assign(prior, saved);
  child.parents = [];
  assert.equal(familyStory(world, child), null);
  child.parents = [1, 2];
  world.characters.shift();
  world.population.history.push({ ...first, cause: 'age', deathTick: world.tick - 1, favoriteFlower: prior });
  assert.match(familyStory(world, child).caption, /親の1号.*花/);
  delete world.population.history[0].favoriteFlower;
  assert.equal(familyStory(world, child), null);
});

test('誕生と成長を親子の物語でたどり、短命の子を成体として描かない', () => {
  const { world, child, first } = storyGarden();
  world.tick = child.bornTick;
  assert.equal(familyStory(world, child).kind, 'birth');
  assert.equal(familyStory(world, first), null);
  assert.equal(familyStories(world, first)[0].child.id, child.id);
  world.tick += ADULT_AGE;
  assert.equal(familyStory(world, child).kind, 'grown');
  const departed = { ...child, cause: 'hunger', deathTick: world.tick - 1, ageTicks: ADULT_AGE - 1 };
  assert.deepEqual(familyStories(world, departed).map(item => item.kind), ['birth']);
});

test('表示・再開前後で家族の記録と世界・乱数が変わらない', () => {
  const { world, child } = storyGarden();
  const copy = structuredClone(world);
  const stories = familyStories(world, child);
  assert.deepEqual(stories.map(item => item.kind), ['inherit', 'flower', 'grown', 'birth']);
  const [parent, other] = world.characters;
  assert.deepEqual(familyStories(world, parent).map(item => item.kind), ['inherit', 'birth']);
  assert.equal(familyStories(world, parent)[0].caption, stories[0].caption);
  assert.deepEqual(familyStories(world, other).map(item => item.kind), ['birth']);
  const resumed = restoreWorld(JSON.parse(JSON.stringify(world))).world;
  assert.deepEqual(stories, familyStories(resumed, resumed.characters.at(-1)));
  assert.equal(familyStory(world, child).caption, familyStory(resumed, resumed.characters.at(-1)).caption);
  assert.deepEqual(world, copy);
  stepWorld(world, 40);
  stepWorld(resumed, 40);
  assert.deepEqual(world, resumed);
});

test('開始した季節によらず、前年同季の最後の一枚だけを選ぶ', () => {
  const { world, previous } = storyGarden();
  const prior = world.records.photos[0];
  assert.equal(previousSeasonPhoto(previous), undefined);
  world.records.photos.push({ ...prior, type: 'bloom' });
  assert.equal(previousSeasonPhoto(world), prior);
  const length = DAYS_PER_SEASON * TICKS_PER_DAY;
  world.tick += length - 1;
  assert.equal(previousSeasonPhoto(world), prior);
  world.tick++;
  assert.equal(previousSeasonPhoto(world), undefined);
  const next = { ...prior, tick: 2 * length };
  world.records.photos.push(next);
  assert.equal(previousSeasonPhoto(world), next);
});

test('地図の四隅でも撮影範囲はそろい、写真の説明欄が写らない', () => {
  const { world } = storyGarden();
  const layout = gardenSceneLayout(world);
  const full = photoCrop(layout);
  assert.equal(full.height, layout.pixelHeight);
  const center = photoCrop(layout, world.nest);
  for (const x of [0, world.width - 1]) for (const y of [0, world.height - 1]) {
    const area = photoCrop(layout, { x, y });
    assert.equal(area.width, center.width);
    assert.equal(area.height, center.height);
    assert(area.x >= 0 && area.x + area.width <= full.width);
    assert(area.y >= 0 && area.y + area.height <= full.height);
    const px = layout.offsetX + (x + 0.5) * layout.tile;
    const py = layout.offsetY + (y + 0.5) * layout.tile;
    assert(px >= area.x && px < area.x + area.width);
    assert(py >= area.y && py < area.y + area.height);
  }
});
