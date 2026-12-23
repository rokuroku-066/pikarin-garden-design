import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';
import { updateGuest, outingScene } from '../../src/simulation/outings.js';
import { describeAction } from '../../src/ui/narrative.js';
import { actorView } from '../../src/simulation/actors.js';
import { chooseHighlight, startHighlights, stopHighlights } from '../../src/ui/highlights.js';
import { characterScene, drawUmbrella, leafUmbrellas, nestDecoration } from '../../src/rendering/outings.js';
import { gardenSceneLayout, gardenSceneViewport } from '../../src/rendering/scene-layout.js';

test('風の葉、来訪者、失敗の途中を実際に保存し、運搬物と行動の続きが一致する', () => {
  const w = createWorld();
  const seen = new Set();
  // 小鳥が遠くへ運んだ種が芽吹く庭では、カエルとの出会いは3日目。
  for (let i = 0; i < 3 * TICKS_PER_DAY; i++) {
    stepWorld(w);
    const moment = w.outings.pauses[0] ?? w.outings.trips[0];
    if (!moment || seen.has(moment.kind)) continue;
    seen.add(moment.kind);
    const actor = w.characters.find(a => a.id === moment.id);
    const scene = outingScene(w, actor.id);
    assert.equal(describeAction(actorView(w, actor)), scene.caption);
    const storage = memoryStorage();
    assert.deepEqual(saveWorld(w, storage), { ok: true });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'primary');
    assert.deepEqual(stepWorld(loaded.world, 35), stepWorld(structuredClone(w), 35));
    const bad = structuredClone(w);
    (bad.outings.pauses[0] ?? bad.outings.trips[0]).to.x = w.width;
    assert.equal(validateWorld(bad).ok, false);
    if (scene.kind === 'roll') {
      assert.equal(actor.character.carrying, 'fruit');
      const next = stepWorld(structuredClone(w), 5);
      assert.equal(next.characters.find(a => a.id === actor.id).character.carrying, 'fruit');
      assert.equal(next.stats.fruitHarvested, w.stats.fruitHarvested);
    }
  }
  for (const kind of ['wind', 'squirrel', 'frog', 'snag', 'slip', 'roll']) assert.ok(seen.has(kind), kind);
});

test('風に飛ばされた贈り花は一輪のまま、途中再開と雨で中断した時も失わない', () => {
  const w = createWorld();
  w.tick = w.character.lastDecisionTick = 1;
  const flower = { x: 15, y: 14, id: 1, family: 0, color: '#ffbbaa' };
  w.social.decoration = flower;
  stepWorld(w);
  assert.equal(nestDecoration(w, w.characters[0]), null);
  assert.match(describeAction(w), /花飾り/);
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(w, storage), { ok: true });
  const resumed = loadWorld(storage).world;
  const rain = structuredClone(w);
  rain.weather = 'rain';
  stepWorld(rain);
  assert.deepEqual(nestDecoration(rain, rain.characters[0]), flower);
  assert.deepEqual(stepWorld(w, 40), stepWorld(resumed, 40));
  assert.deepEqual(nestDecoration(w, w.characters[0]), flower);
  assert.equal(w.diary.filter(e => e.type === 'wind-gift').length, 1);
});

test('雨のカタツムリを雨宿りしながら眺め、去ったら字幕を戻す。来訪記録の破損を拒否する', () => {
  const w = createWorld({ climate: 'wet' });
  w.weather = 'rain';
  w.tick = 68;
  updateGuest(w);
  const g = w.outings.guest;
  assert.equal(g.kind, 'snail');
  Object.assign(w.character, { x: g.x, y: g.y, target: { x: g.x, y: g.y },
    action: 'shelter', intent: 'shelter', actionTicks: 16 });
  stepWorld(w);
  assert.match(describeAction(w), /カタツムリ/);
  const bad = structuredClone(w);
  bad.outings.guest.since = w.tick + 1;
  assert.equal(validateWorld(bad).ok, false);
  stepWorld(w, 248);
  assert.equal(w.outings.guest, null);
  assert.doesNotMatch(describeAction(w), /カタツムリ/);
});

test('探索中の6通りのしぐさは落ち着いた時だけ。雨の相合い傘は雪や荷物で解除する', () => {
  const w = createWorld();
  const c = w.character;
  const f = { id: 1, scale: 1, point: { x: 80, y: 40 } };
  Object.assign(c, { intent: 'explore', action: 'explore', actionTicks: 6, target: { x: c.x, y: c.y } });
  const choices = new Set();
  for (let i = 0; i < 80; i++) {
    c.lastDecisionTick = i;
    const pose = characterScene(w, f, null, { visualTime: 100 });
    if (pose) choices.add(pose.kind);
    assert.equal(characterScene(w, f, null, { visualTime: 0 }), undefined);
    assert.equal(characterScene(w, f, null, { visualTime: 100, moving: true }), undefined);
  }
  assert.equal(choices.size, 6);
  w.weather = 'rain';
  c.path = [{ x: c.x + 1, y: c.y }];
  const b = structuredClone(w.characters[0]);
  b.id = 2;
  w.characters.push(b);
  const figures = [f, { id: 2, scale: 1, point: { x: 120, y: 42 } }];
  const paired = leafUmbrellas(w, figures);
  assert.equal(paired.size, 1);
  assert.ok(paired.get(1).radius >= 45);
  b.character.carrying = 'twig';
  assert.equal(leafUmbrellas(w, figures).get(1).radius, 27);
  w.config.season = 'winter';
  assert.equal(leafUmbrellas(w, figures).size, 0);
});

test('手前を横切る葉っぱの傘は、見守る子と隣の仲間の顔に重なる所だけ透ける', () => {
  const w = createWorld();
  w.weather = 'rain';
  w.character.path = [];
  const walker = structuredClone(w.characters[0]);
  walker.id = 2;
  walker.character.path = [{ x: 12, y: 14 }];
  w.characters.push(walker);
  w.characters.push({ ...structuredClone(w.characters[0]), id: 3 });
  const before = structuredClone(w);
  for (const scale of [1, .6]) {
    const focus = { id: 1, focused: true, point: { x: 62, y: 53 + 25 * scale }, scale, depth: 1 };
    const neighbor = { id: 3, point: { x: 98, y: 78 }, scale: 1, depth: 1 };
    const other = { id: 2, point: { x: 80, y: 100 }, scale: 1, depth: 2 };
    const shade = () => leafUmbrellas(w, [focus, neighbor, other].sort((a, b) => a.depth - b.depth)).get(2);
    const marks = [];
    const ctx = { globalAlpha: .8, fillRect(x, y, width, height) {
      marks.push({ x, y, opacity: this.globalAlpha, height });
    } };
    drawUmbrella(ctx, 80, 100, shade(), 0);
    for (const { point } of [focus, neighbor]) {
      const eye = marks.filter(m => m.x === point.x && m.y <= 53 && m.y + m.height > 53);
      assert.ok(eye.length && eye.every(m => m.opacity < .1));
    }
    const edge = marks.filter(m => m.x === 80 && m.y === 40);
    assert.ok(edge.length && edge.every(m => m.opacity === .8));
    assert.equal(ctx.globalAlpha, .8);
    other.point.x += 80;
    assert.equal(shade().faces, undefined);
    other.point.x = 80;
    other.depth = .9;
    assert.equal(shade().faces, undefined);
    // 足元の高さが同じときも、傘より先に描かれる子だけが対象。
    other.depth = focus.depth;
    other.point.y = neighbor.point.y;
    other.scale = .6;
    assert.equal(leafUmbrellas(w, [neighbor, other, focus]).get(2).faces.length, 1);
  }
  assert.deepEqual(w, before);
});

test('自動観察は眠っている子から遊ぶ子へ。倍率、途中の視点、復帰先と世界の不変を確認', () => {
  const w = stepWorld(createWorld(), 2400);
  const [a, b] = w.characters;
  a.character.action = 'sleep';
  a.treasures.viewing = null;
  b.character.action = 'explore';
  b.character.x = 46;
  b.social.task = { kind: 'play' };
  const before = structuredClone(w);
  const camera = { actorId: a.id, watch: true, elapsed: 25 };
  startHighlights(camera);
  const start = gardenSceneViewport(gardenSceneLayout(w, { actorId: a.id }), 1280, 800, camera);
  chooseHighlight(camera, w);
  assert.equal(camera.actorId, b.id);
  const layout = gardenSceneLayout(w, { actorId: b.id });
  const pan = gardenSceneViewport(layout, 1280, 800, camera);
  const end = gardenSceneViewport(layout, 1280, 800, { ...camera, reduced: true });
  assert.equal(start.placement.width, pan.placement.width);
  assert.ok(start.placement.left > pan.placement.left && pan.placement.left > end.placement.left);
  stopHighlights(camera, w);
  assert.equal(camera.actorId, a.id);
  assert.deepEqual(w, before);
});
