import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { constructionCaption, tryConstruction, updateSettlements } from '../../src/simulation/settlements.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { canStoreFruitAt } from '../../src/character/food-cache.js';
import { openPlantingSite } from '../../src/progression/lineage.js';
import { makeOrnament } from '../../src/simulation/ornaments.js';
import { addSettlements, paintSettlement } from '../../src/rendering/settlements.js';
import { saveWorld, loadWorld, validateWorld } from '../../src/persistence/storage.js';
import { finishBuilding, startBuilding } from '../support/building.js';
import { memoryStorage } from '../support/memory-storage.js';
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
  assert.equal(makeOrnament(w, { type: 'pinwheel', x: site.x, y: site.y }, false).ok, false);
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
  for (const version of [57, 58]) {
    const w = resume(finishBuilding(version));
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
    for (const key of ['center', 'overview', 'selection', 'right', 'bottom']) {
      assert.equal(storyPicture(w, { ...camera, [key]: 1 }), undefined);
    }
    assert.equal(storyPicture(w, { actorId: 1, tour: { shot: { key: 1, story: 'birth' } } }), undefined);
    w.tick += 31;
    assert.equal(storyPicture(w, camera).label, '完成！');
    w.tick++;
    assert.equal(storyPicture(w, camera), undefined);
  }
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

function pauseNearSite(version) {
  const w = finishBuilding(version), [{ x, y }] = w.settlements;
  w.tick = 4 * TICKS_PER_DAY + 600;
  // 足を止めている間は宝物を拾いに行かない体内光にそろえる。
  Object.assign(w.character, { x, y, previousX: x, previousY: y, target: { x, y }, path: [],
    action: 'explore', intent: 'explore', actionTicks: 0, energy: 80, hunger: 10, light: 44 });
  return w;
}

test('増築途中の復元と雨での中断。版57の探索と経路・乱数・作業時間・材料は変わらない', () => {
  const w = pauseNearSite(), old = pauseNearSite(57), [site] = w.settlements;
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
  stepWorld(old, 8);
  assert.equal(old.settlements[0].renovations, undefined);
  assert.equal(constructionCaption(old, 1), null);
  assert.deepEqual(validateWorld(old), { ok: true });
  for (const key of ['rngState', 'characters', 'nests', 'population']) assert.deepEqual(w[key], old[key]);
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

test('草原・森・水辺で集落が異なり、貯蔵庫は在庫と鮮度を描く。通常幅と狭幅で再描画が一致する', () => {
  for (const [terrain, kind] of [['meadow', 'arch'], ['grove', 'lodge'], ['waterside', 'lookout']]) {
    const world = startBuilding(terrain), [site] = world.settlements;
    assert.equal(site.kind, kind);
    const fruits = [], figures = [{ point: { x: 2, y: 2 }, scale: 1, depth: 0.2 }];
    world.foodCaches = [{ x: 0, y: 0, fruits }];
    for (let id = 2; id <= 4; id++) {
      world.population.history.push({ id, generation: id - 1, traits: { appearance: { cheek: 'peach' } } });
    }
    for (const tile of [8, 12]) {
      site.renovations = [];
      const render = kind => {
        const objects = [], pixels = [];
        const ctx = { fillRect(...args) { pixels.push([this.fillStyle, ...args]); } };
        addSettlements(objects, world, tile, 700, figures);
        const item = objects.find(entry => entry.kind === kind);
        item.draw(ctx);
        if (kind === 'cache') assert.ok(item.y <= figures[0].depth);
        return pixels;
      };
      let previous;
      for (let i = 0; i <= 4; i++) {
        site.parts = Array.from({ length: i }, (_, n) => ({ tick: n * TICKS_PER_DAY }));
        const before = structuredClone(world);
        const pixels = render('settlement');
        assert.notDeepEqual(previous, pixels);
        assert.deepEqual(pixels, render('settlement'));
        assert.deepEqual(world, before);
        previous = pixels;
      }
      let border = render('border');
      assert.ok(border.length > 0);
      for (let id = 1; id <= 4; id++) {
        if (id === 4) site.renovations.shift();
        site.renovations.push({ slot: (id - 1) % 3, id, tick: TICKS_PER_DAY * (id + 4), remade: id === 4 });
        const before = structuredClone(world);
        const image = render('settlement'), edge = render('border');
        assert.notDeepEqual(previous, image);
        assert.notDeepEqual(border, edge);
        assert.deepEqual(image, render('settlement'));
        assert.deepEqual(edge, render('border'));
        const preview = [];
        const canvas = { getContext: () => ({ fillRect(...args) { preview.push([this.fillStyle, ...args]); } }) };
        paintSettlement(canvas, world, site);
        assert.ok(preview.every(([color, x, y, w, h]) =>
          color && x >= 0 && y >= 0 && x + w <= canvas.width && y + h <= canvas.height));
        assert.deepEqual(world, before);
        previous = image;
        border = edge;
      }
      fruits.length = 0;
      const sizes = [];
      for (const freshness of [1, 0.55, 0.2]) {
        fruits.push({ freshness });
        const pixels = render('cache');
        assert.ok(pixels.some(([color]) => color === ['#ff8743', '#ba703d', '#978267'][sizes.length]));
        sizes.push(pixels.length);
      }
      assert.ok(sizes[0] < sizes[1] && sizes[1] < sizes[2]);
    }
  }
});

test('水辺の展望台は岸まで板を渡し、仕上げで手すりを付ける。池の向こうや陸地だけには架けない', () => {
  const w = startBuilding('waterside'), [site] = w.settlements;
  const render = tile => {
    const objects = [], pixels = [];
    addSettlements(objects, w, tile, 0, []);
    objects.find(item => item.kind === 'bridge')?.draw({ fillRect(...args) { pixels.push(args); } });
    return pixels;
  };
  site.parts = [{}, {}, {}];
  assert.ok(render(12).length > 0, '標準の水辺では岸の展望台へ陸から架かる');
  for (const tile of [8, 12]) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (const cell of w.tiles) Object.assign(cell, { terrain: 'land', shore: false, shallow: 0 });
      site.parts = [{}, {}, {}];
      assert.deepEqual(render(tile), []);
      const shore = tileAt(w, site.x + 3 * dx, site.y + 3 * dy);
      Object.assign(shore, { shore: true, shallow: 0.4 });
      site.parts.pop();
      assert.deepEqual(render(tile), []);
      site.parts.push({});
      const boards = render(tile);
      assert.ok(boards.length > 0);
      site.parts.push({});
      const before = structuredClone(w);
      const finished = render(tile);
      assert.ok(finished.length > boards.length);
      assert.deepEqual(w, before);
      shore.shallow = 0;
      assert.deepEqual(render(tile), finished);
      tileAt(w, site.x + dx, site.y + dy).terrain = 'water';
      assert.deepEqual(render(tile), []);
    }
  }
});
