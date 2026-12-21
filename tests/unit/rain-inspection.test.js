import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import { memoryStorage } from '../support/memory-storage.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { saveWorld, loadWorld, validateWorld } from '../../src/persistence/storage.js';
import { describeAction } from '../../src/ui/narrative.js';

function sheltered() {
  const world = createWorld({ seed: '雨宿りの近くの花', season: 'spring' });
  world.tick = 600; world.weather = 'rain';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    shade: 0.6, puddle: 0.2, moisture: 0.8, grass: 0.5, visits: 0, wear: 0, footprints: 0 });
  world.trees = [{ id: 0, x: 10, y: 10, growth: 1, vitality: 1, exhaustion: 0, fruit: 3, shape: 1 }];
  world.nextTreeId = 1; world.bushes = []; world.flowers = [{ lightReserve: 0, id: 0, x: 13, y: 10,
    kind: 0, phase: 'bloom', progress: 0.4, vitality: 1, reserve: 0.65 }];
  world.nextFlowerId = 1;
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10, facing: 'front',
    action: 'shelter', intent: 'shelter', target: { x: 10, y: 10 }, path: [], actionTicks: 79,
    lastLeisureTick: 0, lastDecisionTick: 521, moveCooldown: 0, hunger: 15, energy: 90, light: 90,
    wetness: 0.1, carrying: null, carryingFrom: null, materialKind: null, inspectKind: null,
    memory: [], experiences: [] });
  initializeFixtureBranches(world);
  return world;
}
function advance(world, count = 1) {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
}
function restored(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const result = loadWorld(storage); assert.ok(result.world, result.error); return result.world;
}

test('雨宿りの休息後、近い花へ実際に歩き観察し、足跡を残して雨宿りへ戻る', () => {
  const w = sheltered(), before = structuredClone(w.stats);
  advance(w); assert.equal(w.character.intent, 'inspect');
  assert.equal(w.character.inspectKind, 'flower');
  assert.ok(w.character.path.length >= 1 && w.character.path.length <= 4);
  assert.equal(w.character.action, 'walk');
  const target = { ...w.character.target }, wetness = w.character.wetness;
  for (let i = 0; i < 100 && w.character.intent === 'inspect'; i++) advance(w);
  assert.equal(w.stats.inspections, before.inspections + 1);
  assert.ok(w.stats.steps > before.steps);
  assert.ok(tileAt(w, target.x, target.y).footprints > 0);
  assert.ok(w.character.wetness > wetness, '観察中も通常どおり濡れる');
  assert.equal(w.character.intent, 'shelter');
  for (let i = 0; i < 20 && w.character.path.length; i++) advance(w);
  assert.equal(w.character.action, 'shelter');
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('雨の観察は休息時点・間隔・身体余裕・実対象・足場が揃う時だけ始まる', () => {
  const cases = [
    ['休息前', w => w.character.actionTicks = 78],
    ['間隔不足', w => w.character.lastLeisureTick = w.tick - 118],
    ['空腹', w => w.character.hunger = 40], ['疲れ', w => w.character.energy = 74],
    ['光不足', w => w.character.light = 49], ['濡れ', w => w.character.wetness = 0.651],
    ['夜', w => w.tick = 1800], ['対象なし', w => w.flowers = []],
    ['日陰なし', w => w.tiles.forEach(t => t.shade = 0.19)],
    ['深い目的地', w => w.tiles.forEach(t => t.puddle = 0.8)],
    ['対象は遠い', w => w.flowers[0].x = 19],
  ];
  for (const [label, change] of cases) {
    const w = sheltered(); change(w);
    if (label === '深い目的地') tileAt(w, 10, 10).puddle = 0.2;
    advance(w); assert.notEqual(w.character.intent, 'inspect', label);
  }
  for (const elapsed of [79, 159]) {
    const w = sheltered(); w.character.actionTicks = elapsed; advance(w);
    assert.equal(w.character.intent, 'inspect', `休息${elapsed + 1}`);
  }
});

test('近く見える花も水を大回りする経路・途中の日陰不足では雨中に選ばない', () => {
  for (const cause of ['water', 'uncovered']) {
    const w = sheltered();
    for (let y = 6; y <= 14; y++) {
      const tile = tileAt(w, 11, y);
      if (cause === 'water') tile.terrain = 'water'; else tile.shade = 0.1;
    }
    advance(w);
    assert.notEqual(w.character.inspectKind, 'flower', cause);
    if (cause === 'water' && w.character.intent === 'inspect') {
      assert.equal(w.character.inspectKind, 'water', '手前の水辺は短い観察先として有効');
      assert.ok(w.character.path.length <= 4);
      assert.ok(w.character.target.x < 11, '水越しの花へは回り込まない');
    } else assert.equal(w.character.intent, 'shelter', cause);
  }
});

test('最短の道が木陰を外れても、4歩で届く木陰の迂回を見つけてそのまま歩く', () => {
  const w = sheltered();
  w.flowers[0].x = 15;
  for (const tile of w.tiles) tile.shade = 0;
  for (const [x, y] of [[10, 10], [10, 9], [11, 9], [12, 9], [12, 10]]) tileAt(w, x, y).shade = 0.6;
  advance(w); assert.equal(w.character.intent, 'inspect');
  assert.deepEqual(w.character.target, { x: 12, y: 10 });
  assert.deepEqual(w.character.path, [{ x: 10, y: 9 }, { x: 11, y: 9 }, { x: 12, y: 9 }, { x: 12, y: 10 }]);
  const visited = [];
  while (w.character.path.length) {
    advance(w);
    assert.ok(tileAt(w, w.character.x, w.character.y).shade >= 0.2);
    visited.push([w.character.x, w.character.y]);
  }
  assert.ok(visited.some(([x, y]) => x === 11 && y === 9));
  assert.equal(w.character.action, 'inspect');
});

test('雨の観察途中も身体・濡れ・日陰・対象の変化で中断する', () => {
  for (const [label, change] of [
    ['空腹', w => w.character.hunger = 48], ['疲れ', w => w.character.energy = 24],
    ['光不足', w => w.character.light = 47], ['濡れ', w => w.character.wetness = 0.851],
    ['夜', w => w.tick = 1800], ['対象消失', w => w.flowers = []],
    ['足元の日陰消失', w => tileAt(w, w.character.x, w.character.y).shade = 0],
    ['先の日陰消失', w => tileAt(w, w.character.target.x, w.character.target.y).shade = 0],
  ]) {
    const w = sheltered(); advance(w); assert.equal(w.character.intent, 'inspect');
    change(w); advance(w); assert.notEqual(w.character.intent, 'inspect', label);
    assert.equal(w.stats.inspections, 0, label);
  }
});

test('一様に濡れた木陰では近い茂みも眺め、茂みが休眠したら中断する', () => {
  const w = sheltered(); w.flowers = [];
  for (const tile of w.tiles) tile.puddle = 0.8;
  w.bushes = [{ id: 0, x: 13, y: 12, shape: 1, kind: 0, growth: 0.8,
    vitality: 0.9, reserve: 0.8, phase: 'bloom', progress: 0.3 }];
  w.nextBushId = Math.max(1, w.nextBushId);
  advance(w); assert.equal(w.character.intent, 'inspect');
  assert.equal(w.character.inspectKind, 'bush');
  assert.ok(w.character.path.length >= 1 && w.character.path.length <= 4);
  w.bushes[0].phase = 'dormant'; advance(w);
  assert.equal(w.character.intent, 'shelter');
  assert.equal(w.stats.inspections, 0);
});

test('雨の開始だけでは短く安全な既存観察を打ち切らず、材料運搬は従来どおり中断する', () => {
  const w = sheltered(); advance(w);
  w.weather = 'sunny'; advance(w); w.weather = 'rain'; advance(w);
  assert.equal(w.character.intent, 'inspect');
  const material = sheltered(); Object.assign(material.character, { intent: 'build', action: 'walk',
    carrying: 'leaf', materialKind: 'leaf', carryingFrom: { x: 10, y: 10 },
    target: { ...material.nest }, path: [{ x: 11, y: 10 }] });
  advance(material); assert.equal(material.character.carrying, null);
  assert.equal(material.character.intent, 'shelter');
});

test('休息の境界・雨中の移動・到着後の観察を保存再開しても同じ続きを進む', () => {
  for (const steps of [0, 1, 4, 14]) {
    const w = sheltered(); advance(w, steps); const copy = restored(w);
    advance(w, 150); advance(copy, 150); assert.deepEqual(copy, w, `開始から${steps}tick`);
  }
});

function withPuddle() {
  const w = sheltered();
  w.flowers = [];
  tileAt(w, 12, 11).puddle = 0.8;
  return w;
}

test('木陰から手前の水たまりを眺め、完了後は同じ寄り道をすぐに繰り返さない', () => {
  const w = withPuddle(), actor = actorView(w, w.characters[0]);
  const rng = w.rngState;
  advance(actor);
  assert.deepEqual(w.character.path, [{ x: 11, y: 10 }, { x: 12, y: 10 }]);
  assert.equal(w.character.inspectKind, 'puddle');
  assert.equal(describeAction(w), '水たまりのそばへ寄り道');
  assert.equal(w.rngState, rng);
  const copy = restored(w);
  assert.equal(validateWorld({ ...w, simulationVersion: 59 }).ok, false);
  advance(actor, 4);
  assert.equal(w.stats.steps, 2);
  assert.equal(w.character.action, 'inspect');
  assert.equal(describeAction(w), '水たまりを眺めています');
  advance(actor, 19);
  assert.equal(w.character.facing, 'front');
  assert.equal(w.stats.inspections, 0);
  assert.deepEqual(w.friends.recent, []);
  const last = restored(w);
  advance(actor);
  assert.equal(w.stats.inspections, 1);
  assert.deepEqual(w.friends.recent[0].history, [{ kind: 'puddle', tick: w.tick }]);
  assert.equal(w.character.intent, 'shelter');
  assert.equal(validateWorld({ ...w, simulationVersion: 59 }).ok, false);
  advance(actorView(copy, copy.characters[0]), 24);
  advance(actorView(last, last.characters[0]));
  assert.deepEqual(copy, w);
  assert.deepEqual(last, w);
  advance(actor, 180);
  assert.equal(w.stats.inspections, 1);
  assert.equal(w.character.action, 'shelter');
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('旧版や雪の日、石の下や浅いくぼみ、木陰から見えない水たまりへは出発しない', () => {
  for (const change of [
    w => w.simulationVersion = 59, w => w.config.season = 'winter',
    w => tileAt(w, 12, 11).stone = true, w => tileAt(w, 12, 11).puddle = 0.23,
    w => tileAt(w, 12, 10).shade = 0,
    w => { tileAt(w, 12, 10).puddle = 0.6; tileAt(w, 12, 9).shade = 0; },
  ]) {
    const w = withPuddle();
    change(w);
    const rng = w.rngState;
    advance(w);
    assert.equal(w.character.action, 'shelter');
    assert.equal(w.rngState, rng);
  }
});

test('水たまりが消えたり経路が水浸しになったら、近くの別の水たまりにすり替えず中断する', () => {
  for (const [steps, change] of [
    [1, w => tileAt(w, 11, 10).puddle = 0.9],
    [2, w => tileAt(w, 12, 10).shade = 0],
    [3, w => w.character.wetness = 0.9],
    [5, w => w.character.hunger = 48],
    [24, w => tileAt(w, 12, 11).puddle = 0],
  ]) {
    const w = withPuddle(), actor = actorView(w, w.characters[0]);
    advance(actor, steps);
    assert.equal(w.character.inspectKind, 'puddle');
    tileAt(w, 13, 10).puddle = 0.9;
    change(w);
    advance(actor);
    assert.notEqual(w.character.intent, 'inspect');
    assert.equal(w.stats.inspections, 0);
    assert.deepEqual(w.friends.recent, []);
  }
});
