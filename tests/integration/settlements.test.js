import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { constructionCaption, tryConstruction, updateSettlements } from '../../src/simulation/settlements.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { canStoreFruitAt } from '../../src/character/food-cache.js';
import { openPlantingSite } from '../../src/progression/lineage.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { finishBuilding, startBuilding } from '../support/building.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';
import { chooseHighlight, startHighlights } from '../../src/ui/highlights.js';
import { storyPicture } from '../../src/ui/story-picture.js';

function resume(w) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(w, storage), { ok: true });
  const restored = loadWorld(storage).world;
  assert.deepEqual(restored, w);
  return restored;
}

test('集落の敷地はほかの用途と重複せず、運搬途中と組み立て途中の再開で一束だけ届く', () => {
  const w = startBuilding(), [site] = w.settlements;
  assert.equal(openPlantingSite(w, site), false);
  assert.equal(canStoreFruitAt(w, site), false);
  const moving = resume(w);
  for (let i = 0; i < 50 && w.character.path.length; i++) stepWorld(w);
  assert.equal(w.character.action, 'build');
  assert.match(constructionCaption(w, 1), /土台/);
  const working = resume(w);
  stepWorld(w, 24);
  assert.equal(site.parts.length, 1);
  assert.equal(site.builder, null);
  assert.equal(w.character.carrying, null);
  assert.equal(w.diary.filter(entry => entry.type === 'settlement').length, 1);
  for (const other of [moving, working]) {
    stepWorld(other, w.tick - other.tick);
    assert.deepEqual(other, w);
  }
  assert.equal(tryConstruction(actorView(w, w.characters[0]), assert.fail), false);
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('完成記録と現物の時刻・作り手・群れ・場所を照合し、短い間だけ全体像を映す', () => {
  const w = resume(finishBuilding());
  const before = structuredClone(w);
  const camera = { actorId: 1 };
  startHighlights(camera);
  chooseHighlight(camera, w);
  assert.equal(camera.tour.shot.story, 'completion');
  assert.equal(camera.tour.shot.caption, w.records.memories.findLast(e => e.type === 'settlement').text);
  assert.equal(storyPicture(w, camera).site, w.settlements[0]);
  assert.deepEqual(w, before);
  for (const key of ['actorId', 'x', 'y', 'tick', 'groupId']) {
    const copy = structuredClone(w);
    copy.records.memories.findLast(e => e.type === 'settlement')[key]++;
    assert.equal(storyPicture(copy, camera), undefined);
  }
  for (const key of ['center', 'overview', 'selection', 'right']) {
    assert.equal(storyPicture(w, { ...camera, [key]: 1 }), undefined);
  }
  assert.equal(storyPicture(w, { actorId: 1, tour: { shot: { key: 1, story: 'birth' } } }), undefined);
  w.tick += 31;
  assert.equal(storyPicture(w, camera).label, '完成！');
  w.tick++;
  assert.equal(storyPicture(w, camera), undefined);
});

test('一日一束ずつ四工程で完成し、移転で敷地の実材料だけが地面へ一度戻る', () => {
  const w = finishBuilding(), [site] = w.settlements;
  const tile = tileAt(w, site.x, site.y);
  tile.twigs = 0;
  tile.fertility = 0.5;
  w.nest.x++;
  updateSettlements(w);
  updateSettlements(w);
  assert.equal(w.settlements.length, 0);
  assert.equal(tile.twigs, 0.32);
  assert.equal(tile.fertility, 0.5 + 0.32 * 0.06);
});

function pauseNearSite() {
  const w = finishBuilding(), [{ x, y }] = w.settlements;
  w.tick = 4 * TICKS_PER_DAY + 600;
  // 翌日に進めたので、完成直後の寄り道も終えてから建物のそばで休む。
  w.outings.trips = [];
  // 足を止めている間は宝物を拾いに行かない体内光にそろえる。
  Object.assign(w.character, { x, y, previousX: x, previousY: y, target: { x, y }, path: [],
    action: 'explore', intent: 'explore', actionTicks: 0, energy: 80, hunger: 10, light: 44 });
  return w;
}

test('増築途中の復元と雨での中断、完成した時刻と作り手の記録', () => {
  const w = pauseNearSite(), [site] = w.settlements;
  stepWorld(w, 4);
  assert.match(constructionCaption(w, 1), /縁台を組んで/);
  assert.equal(storyPicture(w, { actorId: 1 }).slot, 0);
  const restored = resume(w);
  const broken = structuredClone(w);
  broken.settlements[0].renovator.since--;
  assert.equal(validateWorld(broken).ok, false);
  const late = structuredClone(w);
  late.characters[0].bornTick = w.tick;
  assert.equal(validateWorld(late).ok, false);
  const rain = structuredClone(w);
  rain.weather = 'rain';
  stepWorld(rain);
  assert.equal(rain.settlements[0].renovator, null);
  assert.equal(storyPicture(rain, { actorId: 1 }), undefined);
  assert.equal(rain.settlements[0].renovations.length, 0);
  assert.deepEqual(validateWorld(rain), { ok: true });
  stepWorld(restored, 4);
  stepWorld(w, 4);
  assert.deepEqual(w, restored);
  assert.match(constructionCaption(w, 1), /縁台ができた/);
  assert.equal(storyPicture(w, { actorId: 1 }).label, '縁台が完成！');
  assert.equal(w.diary.filter(e => e.type === 'renovation').length, 1);
  assert.deepEqual(site.renovations, [{ slot: 0, id: 1, tick: w.tick, remade: false }]);
  stepWorld(w, 32);
  assert.equal(constructionCaption(w, 1), null);
});

test('三箇所を古い順に模様替えし、二巡目の途中も復元できる。移転時に増築分を複製しない', () => {
  const w = pauseNearSite(), [site] = w.settlements;
  stepWorld(w, 8);
  const visitor = createWorld().characters[0];
  for (let id = 2; id <= 7; id++) {
    w.tick += TICKS_PER_DAY;
    const previous = w.characters.at(-1).character;
    previous.actionTicks = 1;
    updateSettlements(w);
    assert.equal(site.renovator, null, '同じ子で続けない');
    previous.actionTicks = 8;
    const actor = structuredClone(visitor);
    Object.assign(actor, { id: w.population.nextId++, origin: 'visitor', bornTick: w.tick - 300,
      character: structuredClone(w.character) });
    w.population.arrivals++;
    w.characters.push(actor);
    for (let i = 1; i <= 8; i++) {
      w.tick++;
      actor.character.actionTicks = i;
      updateSettlements(w);
    }
    const work = site.renovations;
    assert.equal(work.length, Math.min(3, id));
    assert.deepEqual(work.at(-1), { slot: (id - 1) % 3, id, tick: w.tick, remade: id > 3 });
    if (id > 3) assert.match(constructionCaption(w, id), /模様替え/);
    resume(w);
  }
  for (const damage of [
    r => { r[0].id = 90; },
    r => { r[2].id = r[1].id; },
    r => { r[1].slot = 0; },
    r => { r[1].tick = r[0].tick; },
    r => { r[2].remade = false; },
    r => { r.push(r[0]); },
  ]) {
    const bad = structuredClone(w);
    damage(bad.settlements[0].renovations);
    assert.equal(validateWorld(bad).ok, false);
  }
  const tile = tileAt(w, site.x, site.y);
  tile.twigs = 0;
  tile.fertility = 0.5;
  w.nest.x++;
  updateSettlements(w);
  updateSettlements(w);
  assert.equal(w.settlements.length, 0);
  assert.equal(tile.twigs, 0.32);
  assert.equal(tile.fertility, 0.5 + 0.32 * 0.06);
});

test('持ち出し前の不足と雨、足場の冠水、存在しない担当者や工程の破損を区別する', () => {
  const poor = createWorld();
  const view = actorView(poor, poor.characters[0]);
  assert.equal(tryConstruction(view, assert.fail), false);
  poor.nest.twigs = 2;
  poor.weather = 'rain';
  assert.equal(tryConstruction(view, assert.fail), false);
  assert.equal(poor.nest.twigs, 2);
  const w = startBuilding();
  for (const damage of [
    site => { site.builder = 9; },
    site => { site.parts = [{ tick: 0 }, { tick: 1 }]; },
    site => { site.materialTraits.leafWidth = -1; },
    site => { site.home.x++; },
  ]) {
    const bad = structuredClone(w);
    damage(bad.settlements[0]);
    assert.equal(validateWorld(bad).ok, false);
  }
  const rain = structuredClone(w);
  rain.weather = 'rain';
  const ground = tileAt(rain, rain.character.x, rain.character.y);
  const twigs = ground.twigs;
  stepWorld(rain);
  assert.equal(rain.settlements.length, 0);
  assert.equal(ground.twigs, twigs + 0.16);
  assert.equal(rain.character.carrying, null);
  assert.deepEqual(validateWorld(rain), { ok: true });
  const [site] = w.settlements;
  const tile = tileAt(w, site.x, site.y);
  tile.puddle = 1;
  for (let i = 0; i < 50 && site.builder; i++) stepWorld(w);
  assert.equal(site.parts.length, 0);
  assert.equal(w.settlements.length, 0);
  assert.equal(w.character.carrying, null);
});

test('着工時に寝床を囲む花、木立、岸に応じて集落の種類が決まる', () => {
  for (const [terrain, kind] of [['meadow', 'arch'], ['grove', 'lodge'], ['waterside', 'lookout']]) {
    const world = createWorld({ terrain });
    if (terrain === 'meadow') {
      // 草原にも木立ができるので、食料の木を一本残し、花が咲きそろった時に着工する。
      world.trees = [world.trees[0]];
      for (const flower of world.flowers) flower.phase = 'bloom';
    }
    startBuilding(world);
    assert.equal(world.settlements[0].kind, kind);
  }
});
