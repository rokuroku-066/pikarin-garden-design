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
import { characterScene, leafUmbrellas, nestDecoration } from '../../src/rendering/outings.js';
import { projectGarden } from '../support/projection.js';
import { createCamera } from '../../src/rendering/three/camera.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';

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
  const walkers = w.characters.map((actor, i) => ({ actor, figure: {}, x: 10 + 1.8 * i, z: 10, size: 1.65 }));
  const paired = leafUmbrellas(w, walkers);
  assert.equal(paired.size, 1);
  assert.ok(paired.get(1).radius > 1.8);
  b.character.carrying = 'twig';
  assert.equal(leafUmbrellas(w, walkers).get(1).radius, .675 * 1.65);
  w.config.season = 'winter';
  assert.equal(leafUmbrellas(w, walkers).size, 0);
});

test('自動観察は寝顔に寄った構図から遊ぶ子に向かい、倍率と角度を滑らかに戻す', () => {
  const w = stepWorld(createWorld(), 2400);
  const [a, b] = w.characters;
  Object.assign(a.character, { action: 'sleep', actionTicks: 68 });
  a.treasures.viewing = null;
  b.character.action = 'explore';
  b.character.x = 46;
  b.social.task = { kind: 'play' };
  const before = structuredClone(w);
  const camera = { actorId: a.id, watch: true, elapsed: 25 };
  startHighlights(camera);
  const follow = createCamera();
  const project = () => projectGarden(w, gardenSceneLayout(w, { actorId: camera.actorId }), camera, follow);
  const start = project();
  chooseHighlight(camera, w);
  assert.equal(camera.actorId, b.id);
  const pan = project();
  camera.reduced = true;
  const end = project();
  assert.equal(end.distance, 7.7);
  assert.ok(start.distance < pan.distance && pan.distance < end.distance);
  assert.ok(start.yaw > pan.yaw && pan.yaw > end.yaw);
  assert.ok(start.center.x < pan.center.x && pan.center.x < end.center.x);
  stopHighlights(camera, w);
  assert.equal(camera.actorId, a.id);
  assert.deepEqual(w, before);
});
