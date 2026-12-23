import test from 'node:test';
import { actorView, bindPrimary } from '../../src/simulation/actors.js';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { rememberFlower } from '../../src/character/flower-memory.js';
import { heldTreasure, newTreasureBead, treasureCaption, updateTreasures, validTreasures } from '../../src/character/treasures.js';
import { drawHeldTreasure, drawTreasure, drawTreasureShelf, shelfContents, treasureHands } from '../../src/rendering/treasures.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';
import { storyGarden } from '../support/story-garden.js';

function garden() {
  const world = createWorld();
  world.tick = 500;
  Object.assign(world.character, { x: 10, y: 13, previousX: 10, previousY: 13 });
  world.flowers = [];
  world.bushes = [];
  world.trees = [world.trees[0]];
  return world;
}

function visit(world, x, y) {
  Object.assign(world.character, { x, y });
  world.tick++;
  updateTreasures(world);
}

function collected() {
  const w = createWorld();
  w.treasures.items.push({ kind: 'stone', x: 12, y: 14, tick: 10 });
  return w;
}

function admire(w, flower, tick) {
  w.tick = tick;
  if (flower) rememberFlower(w, flower);
  w.tick++;
  updateTreasures(w);
  return newTreasureBead(w.characters[0]);
}

test('宝物を眺めるたびに花色を結び、最初の一粒と新しい二粒を残す（REQ-121）', () => {
  const w = collected();
  const blooms = w.flowers.filter(f => f.phase === 'bloom');
  const item = w.treasures.items[0];
  const old = structuredClone(w.character), rng = w.rngState;
  const colors = [];
  for (const [index, flower] of [blooms[0], blooms[1], blooms[2], blooms[0]].entries()) {
    const bead = admire(w, flower, 100 + index * 600);
    assert.equal(bead.id, flower.id);
    assert.equal(bead.color, flower.heritage.color);
    assert.equal(bead.seenTick, w.tick - 1);
    assert.equal(bead.tiedTick, w.tick);
    colors.push(bead);
    assert.match(treasureCaption(w), /小石に.+の玉を結んだよ/);
    assert.match(w.diary.at(-1).text, /の玉を、小石に結んだよ/);
    assert.deepEqual(validateWorld(w), { ok: true });
    w.tick += 12;
    updateTreasures(w);
    assert.equal(newTreasureBead(w), null);
  }
  assert.deepEqual(item.beads, [colors[0], colors[2], colors[3]]);
  assert.equal(admire(w, null, 2500), null, '同じ訪問から二度結ばない');
  assert.equal(treasureCaption(w), '宝物の小石を眺めています');
  assert.equal(item.tick, 10);
  assert.deepEqual(item.beads, [colors[0], colors[2], colors[3]]);
  assert.deepEqual(w.character, old);
  assert.equal(w.rngState, rng);
});

test('拾う前の記憶では玉を結ばない。結んでから中断しても再開できる', () => {
  const w = collected();
  const flower = w.flowers.find(f => f.phase === 'bloom');
  w.tick = 5;
  rememberFlower(w, flower);
  assert.equal(admire(w, null, 100), null);
  w.tick += 12;
  updateTreasures(w);
  const bead = admire(w, flower, 700);
  assert.ok(bead);
  assert.deepEqual(validateWorld(w), { ok: true });
  const restored = bindPrimary(JSON.parse(JSON.stringify(w)));
  for (const copy of [w, restored]) {
    copy.character.hunger = 60;
    updateTreasures(copy);
    assert.equal(newTreasureBead(copy), null);
    assert.deepEqual(copy.treasures.items[0].beads, [bead]);
    stepWorld(copy, 60);
  }
  assert.deepEqual(restored, w);
});

test('寝床のそばで花を調べた同じtickに玉を結んでも保存・再開できる（REQ-121）', () => {
  const world = createWorld({
    seed: '庭の定点調査-538417', terrain: 'waterside', climate: 'wet', personality: 'cautious',
  });
  stepWorld(world, 346);
  const bead = newTreasureBead(world.characters[0]);
  assert.equal(bead.seenTick, world.tick);
  assert.equal(bead.tiedTick, world.tick);
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const resumed = loadWorld(storage).world;
  assert.deepEqual(resumed, world);
  stepWorld(world, 60);
  stepWorld(resumed, 60);
  assert.deepEqual(resumed, world);
});

test('不明な株、場所、色、時刻、個数の矛盾する玉を保存時に拒否する', () => {
  const w = collected();
  const bead = admire(w, w.flowers.find(f => f.phase === 'bloom'), 100);
  const item = w.treasures.items[0];
  w.tick++;
  for (const invalid of [null, [], [null], [bead, bead], Array(4).fill(bead),
    ...[{ id: w.nextFlowerId }, { x: -1 }, { y: bead.y + 1 }, { color: '#ffee00' }, { color: 'pink' },
      { seenTick: item.tick }, { seenTick: bead.tiedTick + 1 }, { tiedTick: item.viewedAt + 1 }]
      .map(change => [{ ...bead, ...change }])]) {
    item.beads = invalid;
    assert.equal(validateWorld(w).ok, false);
  }
  item.beads = [bead];
  w.flowers = w.flowers.filter(f => f.id !== bead.id);
  assert.ok(validTreasures(w), '過去に訪ねた株がなくなっても色を保つ');
  w.treasures.carrying = w.treasures.items.pop();
  w.treasures.viewing = null;
  delete item.viewedAt;
  assert.equal(validTreasures(w), false);
});

test('玉を結んだ子本人の誕生から、違う品も含めて観賞の間隔を確かめる', () => {
  const { world, child } = storyGarden();
  const { bornTick } = child;
  const { id, x, y, heritage } = world.flowers.find(f => f.phase === 'bloom');
  const bead = { id, x, y, color: heritage.color, seenTick: bornTick + 100, tiedTick: bornTick + 120 };
  const stone = { kind: 'stone', x, y, tick: bornTick + 10, viewedAt: bead.tiedTick + 1200, beads: [bead] };
  const leaf = { kind: 'leaf', x, y, tick: bornTick + 20, viewedAt: bead.tiedTick + 600 };
  const t = child.treasures;
  t.items = [stone, leaf];
  assert.deepEqual(validateWorld(world), { ok: true });
  stone.tick = bornTick - 1;
  assert.equal(validateWorld(world).ok, false);
  stone.tick = bornTick + 10;
  t.carrying = { kind: 'petal', x, y, tick: bornTick - 1, color: heritage.color };
  assert.equal(validateWorld(world).ok, false);
  t.carrying = null;
  for (const gap of [0, 599, 601]) {
    leaf.viewedAt = bead.tiedTick + gap;
    assert.equal(validateWorld(world).ok, false, '別の品の観賞まで ' + gap + ' tick');
  }
  t.items.pop();
  stone.viewedAt = bead.tiedTick + 1;
  assert.equal(validateWorld(world).ok, false, '同じ品を1 tick後に再び眺める');
  stone.viewedAt = bead.tiedTick;
  assert.deepEqual(validateWorld(world), { ok: true }, '玉を結んだ時が最後の観賞');
});

test('一粒から三粒まですべての玉を手元と台の9×9 px内で描き分ける', () => {
  const beads = [];
  for (const color of ['#ffd28a', '#bbff99', '#aaffcc']) {
    beads.push({ color });
    const drawn = new Map();
    const ctx = { fillRect(x, y) {
      assert.ok(x >= 0 && x < 9 && y >= 0 && y < 9);
      drawn.set(x + 9 * y, this.fillStyle);
    } };
    drawTreasure(ctx, { kind: 'stone', beads }, 4, 4);
    for (const bead of beads) assert.ok([...drawn.values()].includes(bead.color));
  }
});

test('探索中に見つけた宝物は、運搬途中に再開しても同じ時刻に寝床へ届く（REQ-52）', () => {
  const world = createWorld();
  for (let i = 0; i < 200 && !world.treasures.carrying; i++) stepWorld(world);
  const item = world.treasures.carrying;
  assert.ok(item);
  assert.equal(world.treasures.items.length, 0);
  assert.deepEqual(validateWorld(world), { ok: true });
  const resumed = bindPrimary(JSON.parse(JSON.stringify(world)));
  while (world.tick < TICKS_PER_DAY && !world.treasures.items.length) stepWorld(world);
  stepWorld(resumed, world.tick - resumed.tick);
  assert.deepEqual(resumed, world);
  assert.deepEqual(world.treasures.items[0], item);
  assert.equal(world.diary.filter(e => e.type === 'treasure-home').length, 1);
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('開花中の花びら、葉っぱ、小石を各1個拾い、採取元や作業・経路・乱数を変えない', () => {
  const w = garden(), t = w.treasures;
  w.flowers.push({ x: 10, y: 12, phase: 'bloom', heritage: { color: '#ff9588' } });
  const before = structuredClone(w);
  updateTreasures(w);
  assert.deepEqual(t.carrying, { kind: 'petal', x: 10, y: 12, tick: 500, color: '#ff9588' });
  for (const field of ['character', 'social', 'tiles', 'flowers', 'trees', 'stats', 'progress', 'rngState']) {
    assert.deepEqual(w[field], before[field], field);
  }
  w.flowers[0].phase = 'seed';
  w.character.carrying = 'fruit';
  visit(w, 11, 13);
  assert.equal(heldTreasure(w), null);
  assert.equal(t.carrying.kind, 'petal');
  w.character.carrying = null;
  assert.equal(heldTreasure(w), t.carrying);
  visit(w, w.nest.x + 1, w.nest.y);
  assert.equal(t.carrying, null);
  for (let i = 0; i < 3; i++) {
    visit(w, 10, 13);
    visit(w, w.nest.x, w.nest.y);
  }
  assert.deepEqual(t.items.map(item => item.kind), ['petal', 'leaf', 'stone']);
  assert.equal(t.items[0].color, '#ff9588');
  assert.equal(w.diary.filter(e => e.type === 'treasure-found').length, 3);
  assert.deepEqual(w.trees, before.trees);
  assert.equal(w.rngState, before.rngState);
});

test('空腹・疲労や手仕事を優先し、若い苗とつぼみからは拾わない', () => {
  const w = garden();
  w.trees[0].growth = 0.3;
  w.flowers.push({ x: 10, y: 12, phase: 'bud' });
  for (const state of [{ hunger: 70 }, { energy: 20 }, { light: 20 }, { action: 'sleep' },
    { action: 'gather' }, { carrying: 'twig' }]) {
    const original = { ...w.character };
    Object.assign(w.character, state);
    updateTreasures(w);
    assert.equal(w.treasures.carrying, null);
    Object.assign(w.character, original);
  }
  w.weather = 'rain';
  updateTreasures(w);
  assert.equal(w.treasures.carrying, null);
  w.weather = 'sunny';
  updateTreasures(w);
  assert.equal(w.treasures.carrying.kind, 'stone');
});

test('観賞は保存後も続き、空腹で中断しても宝物を失わず、引っ越した先でまた眺める', () => {
  const w = garden();
  updateTreasures(w);
  visit(w, w.nest.x, w.nest.y);
  visit(w, w.nest.x, w.nest.y);
  const t = w.treasures;
  assert.equal(t.viewing.kind, 'leaf');
  assert.equal(heldTreasure(w), t.items[0]);
  assert.ok(validTreasures(w));
  const resumed = bindPrimary(JSON.parse(JSON.stringify(w)));
  for (const copy of [w, resumed]) {
    copy.tick += 2;
    updateTreasures(copy);
    assert.ok(copy.treasures.viewing);
    copy.character.hunger = 60;
    updateTreasures(copy);
    assert.equal(copy.treasures.viewing, null);
    copy.character.hunger = 20;
    visit(copy, copy.nest.x, copy.nest.y);
    assert.equal(copy.treasures.viewing, null);
    copy.nest.x += 2;
    copy.tick += 600;
    visit(copy, copy.nest.x, copy.nest.y);
    assert.equal(copy.treasures.viewing.kind, 'leaf');
    copy.tick = copy.treasures.viewing.until;
    updateTreasures(copy);
    assert.equal(copy.treasures.viewing, null);
  }
  assert.deepEqual(w, resumed);
  assert.equal(t.items[0].x, 11);
  assert.equal(w.diary.filter(e => e.type === 'treasure-view').length, 2);
});

test('重複・座標外・未来の発見・不正な色・存在しない観賞対象を保存から除外する', () => {
  const w = createWorld();
  const item = { kind: 'petal', x: 11, y: 13, tick: 0, color: '#ff9588' };
  const valid = { items: [item], carrying: null, viewing: null };
  w.treasures = valid;
  assert.ok(validTreasures(w));
  for (const invalid of [
    { items: [item, item] }, { carrying: item }, { viewing: { kind: 'stone', until: 12 } },
    { viewing: { kind: 'petal', until: 1 } }, { items: null },
    ...[{ x: -1 }, { tick: 1 }, { color: 'red' }, { kind: 'leaf' }, { kind: 'stone' }, { kind: 'fruit' }, { viewedAt: 1 }]
      .map(change => ({ items: [{ ...item, ...change }] })),
  ]) {
    w.treasures = { ...valid, ...invalid };
    assert.equal(validTreasures(w), false);
    assert.equal(validateWorld(w).ok, false);
  }
});

test('手がふさがった状態の観賞を拒否し、花びら以外の色を外部の値で上書きしない', () => {
  const w = createWorld();
  w.treasures.items.push({ kind: 'stone', x: 11, y: 13, tick: 0 });
  updateTreasures(w);
  assert.ok(w.treasures.viewing);
  assert.ok(validTreasures(w));
  w.character.carrying = 'fruit';
  assert.equal(validTreasures(w), false);
  w.character.carrying = null;
  w.social.seed = {};
  assert.equal(validTreasures(w), false);
  const color = '#abcdef';
  const ctx = { fillRect() { assert.notEqual(this.fillStyle, color); } };
  for (const kind of ['leaf', 'stone']) drawTreasure(ctx, { kind, color }, 4, 4);
});

test('見守る子が手ぶらでも同居する仲間の宝物が並び、独立と合流に合わせて移る', () => {
  const w = garden(), first = w.characters[0];
  const second = structuredClone(first);
  second.id = w.population.nextId++;
  w.characters.push(second);
  const stone = { kind: 'stone', tick: 10 }, leaf = { kind: 'leaf', tick: 12 };
  second.treasures.items.push(stone, leaf);
  first.treasures.carrying = { kind: 'petal', tick: 20, color: '#ff9588' };
  assert.deepEqual(shelfContents(w), [[stone], [leaf]]);
  second.groupId++;
  assert.deepEqual(shelfContents(w), []);
  assert.deepEqual(shelfContents(actorView(w, second)), [[stone], [leaf]]);
  second.groupId = first.groupId;
  second.treasures.viewing = { kind: 'stone' };
  assert.deepEqual(shelfContents(w), [[], [leaf]]);
});

test('宝物は最近触れた三つを手前へ。同時なら番号で決め、手に取ると奥が見える', () => {
  const w = garden();
  const items = ['#ff9588', '#9ddfff', '#ffb661', '#c6a1ff'].map((color, i) => {
    const actor = i ? structuredClone(w.characters[0]) : w.characters[0];
    if (i) { actor.id = w.population.nextId++; w.characters.push(actor); }
    const item = { kind: 'petal', tick: 10 + i, color };
    actor.treasures.items = [item];
    return item;
  });
  const [a, b, c, d] = items;
  assert.deepEqual(shelfContents(w), [[d, c, b]]);
  a.viewedAt = b.viewedAt = 100;
  assert.deepEqual(shelfContents(w), [[a, b, d]]);
  w.treasures.viewing = { kind: 'petal' };
  const before = structuredClone(w);
  for (const actor of w.characters) assert.deepEqual(shelfContents(actorView(w, actor)), [[b, d, c]]);
  assert.deepEqual(w, before);
});

test('眺めている品と両手は一緒に下がり、応答やほかのしぐさには手を空ける', () => {
  const w = createWorld();
  w.treasures.items.push({ kind: 'stone', x: 11, y: 13, tick: 0 });
  assert.equal(treasureHands(w), null);
  updateTreasures(w);
  const top = () => {
    let y = Infinity;
    // 左でまたたく光を避け、品の真ん中の列だけを比べる。
    drawHeldTreasure({ fillRect(x, py) { if (x === 22) y = Math.min(y, py); } }, w, 22, 42, 'front');
    return y;
  };
  w.tick = w.treasures.viewing.until - 4;
  const y = top();
  const { lift } = treasureHands(w);
  w.tick += 3;
  assert.equal(lift - treasureHands(w).lift, 2);
  assert.equal(top() - y, 2);
  w.social.response = { kind: 'pet' };
  assert.equal(treasureHands(w), null);
  w.social.response = null;
  w.personality.gesture = { kind: 'bow' };
  assert.equal(treasureHands(w), null);
});

test('地図の四隅で台と手元が切れず、観賞中は台に同じ品を描かない', () => {
  const w = createWorld(), color = '#c6a1ff';
  w.treasures.items = ['stone', 'leaf', 'petal'].map(kind => ({ kind, x: 11, y: 13, tick: 0 }));
  w.treasures.items[2].color = color;
  w.treasures.viewing = { kind: 'petal', until: 12 };
  const marks = [];
  const ctx = { fillRect(x, y, width, height) { marks.push({ x, y, width, height, color: this.fillStyle }); } };
  const tile = 12;
  for (const x of [0, w.width - 1]) for (const y of [0, w.height - 1]) {
    Object.assign(w.nest, { x, y });
    const before = structuredClone(w);
    marks.length = 0;
    drawTreasureShelf(ctx, w, tile);
    assert.ok(marks.length && !marks.some(dot => dot.color === color));
    for (const facing of ['left', 'right', 'front', 'back']) {
      drawHeldTreasure(ctx, w, (x + 0.5) * tile, (y + 0.8) * tile, facing);
    }
    assert.ok(marks.some(dot => dot.color === color));
    assert.ok(marks.every(dot => dot.x >= -24 && dot.y >= -44
      && dot.x + dot.width <= w.width * tile + 24 && dot.y + dot.height <= w.height * tile + 6));
    for (const item of w.treasures.items) drawTreasure(ctx, item, 4, 4);
    assert.deepEqual(w, before);
  }
});
