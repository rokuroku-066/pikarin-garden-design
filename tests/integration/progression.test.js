import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { enqueueOperation, previewOperation, propagation, formatLight } from '../../src/progression/garden.js';
import { grantAbsence, micro, multiplier } from '../../src/progression/economy.js';
import { DAYS_PER_SEASON, FLOWER_LIGHT_CAPACITY, SEASONS, TICKS_PER_DAY } from '../../src/core/config.js';
import { recordFact } from '../../src/simulation/events.js';
import { applyOperations } from '../../src/progression/operations.js';
import { preserveSeed } from '../../src/progression/lineage.js';
import { settleEvents } from '../../src/records/journal.js';
import { tileAt, neighbors } from '../../src/simulation/spatial.js';
import { updateFlowers } from '../../src/simulation/ecology.js';
import { updateBushes } from '../../src/simulation/bushes.js';
import { updateEnvironment } from '../../src/simulation/environment.js';
import { releaseFlowerSeeds } from '../../src/simulation/dispersal.js';
import { saveWorld, loadWorld, validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function confirm(world, op) {
  const result = enqueueOperation(world, op);
  assert(result.ok, op.type + ' ' + result.reason);
  stepWorld(world);
  assert(world.progress.lastResult.ok, world.progress.lastResult.reason);
}

function resume(world) {
  const storage = memoryStorage();
  const save = saveWorld(world, storage);
  assert(save.ok, save.error);
  return loadWorld(storage).world;
}

test('初回は四季で即発芽。種まき予約、芽、開花後の保存再開と刻み分割が一致する', () => {
  for (const season of SEASONS) {
    const world = createWorld({ season, seed: '最初の種' });
    const p = world.progress, spot = p.firstSite;
    assert.equal(p.balance, '20000000');
    assert.equal(p.seeds.length, 3);
    assert.equal(p.families[p.seeds[0].heritage.family].name, '早咲きの小花');
    const op = { type: 'sow', id: p.seeds[0].id, ...spot };
    const before = structuredClone(world);
    assert(previewOperation(world, op).ok);
    assert.deepEqual(world, before);
    assert(enqueueOperation(world, op).ok);
    const saved = resume(world);
    stepWorld(world);
    stepWorld(saved);
    assert.equal(p.tutorial, 'light');
    assert.equal(p.seeds.length, 2);
    for (const garden of [world, saved]) confirm(garden, { type: 'light', ...spot });
    const sprout = world.flowers.find(item => item.firstGift);
    assert.equal(sprout.phase, 'sprout');
    assert.equal(p.today['光を注ぐ'], '-2000000');
    const middle = resume(world);
    stepWorld(world, 240);
    for (let i = 0; i < 240; i++) stepWorld(saved);
    stepWorld(middle, 240);
    assert.equal(sprout.phase, 'bloom');
    assert.equal(p.tutorial, 'done');
    assert(BigInt(p.today['初めての開花']) >= micro(3));
    assert.equal(world.records.photos.filter(photo => photo.type === 'first-garden-flower').length, 1);
    assert.deepEqual(world, saved);
    assert.deepEqual(resume(world), middle);
  }
});

test('重複予約は再検証され、同じ刻みの報酬を先に消費できない', () => {
  const world = createWorld(), p = world.progress;
  const pos = p.firstSite, tile = tileAt(world, pos.x, pos.y);
  tile.moisture = 0.5;
  p.balance = String(micro(2));
  recordFact(world, 'growth', { treeId: world.trees[0].id });
  const op = { type: 'water', ...pos };
  assert(enqueueOperation(world, op).ok);
  assert(enqueueOperation(world, op).ok);
  stepWorld(world);
  assert(!p.lastResult.ok);
  assert.equal(tile.moisture, 0.7);
  assert.equal(p.today['水を与える'], '-2000000');
  assert.equal(p.balance, '8005000');
  const restored = resume(world);
  stepWorld(restored);
  assert.equal(restored.progress.balance, '8010000');
  assert(!previewOperation(world, { type: 'water', x: -1, y: 0 }).ok);
});

test('見守りは優先度、予算、手動操作の順序を守り、設定し直しても支出を保持する', () => {
  const w = createWorld(), p = w.progress;
  const point = p.firstSite, adjacent = neighbors(w, point.x, point.y)[0];
  p.balance = String(micro(200));
  p.successes.water = 3;
  p.successes.soil = 3;
  confirm(w, { type: 'buy', key: 'watch' });
  confirm(w, { type: 'buy', key: 'watch' });
  const rule = { type: 'water', ...point, threshold: 1, priority: 3, radius: 0, budget: 2, reserve: 10 };
  confirm(w, { type: 'rule', slot: 1, rule });
  confirm(w, { type: 'rule', slot: 0, rule: { ...rule, priority: 1, type: 'soil', budget: 5 } });
  w.tick = 399;
  for (const pos of [point, adjacent]) Object.assign(tileAt(w, pos.x, pos.y), { moisture: 0.1, fertility: 0.2 });
  stepWorld(w);
  assert.deepEqual(p.slotSpent, [0, 2, 0]);
  confirm(w, { type: 'rule', slot: 1, rule });
  assert.equal(p.rules[1].spent, 2);
  w.tick = 1099;
  confirm(w, { type: 'water', ...point });
  assert.equal(p.today['水を与える'], '-4000000');
  assert.deepEqual(p.slotSpent, [0, 2, 0]);
  assert.equal(p.successes.water, 4);
  assert.deepEqual(resume(w).progress, p);
});

test('輪状の花の共鳴は各株1回、供給量以内。手入れの下見は乱数も消費しない', () => {
  const world = createWorld();
  const { x, y } = world.nest;
  world.flowers = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([dx, dy], i) => ({
    ...world.flowers[i], x: x + dx, y: y + dy, lightReserve: 0.15,
  }));
  world.progress.powers.resonance = true;
  const before = structuredClone(world);
  const visits = propagation(world, world.flowers[0]);
  assert.equal(new Set(visits.map(v => v.id)).size, 4);
  assert.equal(visits.length, 4);
  assert(visits.reduce((sum, v) => sum + v.amount, 0) <= FLOWER_LIGHT_CAPACITY);
  assert.deepEqual(world, before);
  confirm(world, { type: 'light', id: world.flowers[0].id });
  assert(world.flowers.every(flower => flower.lightReserve === FLOWER_LIGHT_CAPACITY));
  assert(!previewOperation(world, { type: 'light', id: world.flowers[0].id }).ok);
});

test('一括注光で共鳴して満杯になる隣の株を予告・費用・残高判定から除く', () => {
  const w = createWorld();
  const { x, y } = w.nest;
  w.flowers = w.flowers.slice(0, 2).map((flower, i) => ({
    ...flower, x: x + i, y, lightReserve: FLOWER_LIGHT_CAPACITY * 0.75,
  }));
  const p = w.progress;
  p.powers.resonance = p.powers.spread = true;
  p.balance = String(micro(2));
  const op = { type: 'light', x, y, area: true };
  const before = structuredClone(w);
  const preview = previewOperation(w, op);
  assert.deepEqual(w, before);
  assert.equal(preview.cost, 2);
  assert.equal(preview.receivers.length, 2);
  assert.equal(preview.targets.length, 1);
  confirm(w, op);
  assert.equal(p.lastResult.cost, preview.cost);
  assert.equal(p.today['光を注ぐ'], '-2000000');
  assert(w.flowers.every(f => f.lightReserve === FLOWER_LIGHT_CAPACITY));
});

test('人工授粉は両親を残し、開花回数と種を確認してから選択した1株のみ継承する', () => {
  const world = createWorld(), p = world.progress;
  const [mother, father] = world.flowers.filter(f => f.phase === 'bloom');
  const family = p.families[mother.heritage.family];
  p.unlocked.cross = true;
  p.powers.inherit = true;
  confirm(world, { type: 'pollinate', id: mother.id, fatherId: father.id });
  mother.phase = 'seed';
  releaseFlowerSeeds(world, mother);
  assert(world.flowerSeeds.every(seed => seed.heritage.family === mother.heritage.family));
  assert.deepEqual(world.flowerSeeds[0].parents, [mother.id, father.id]);
  const op = { type: 'inherit', id: mother.id, trait: 'color' };
  assert(!previewOperation(world, op).ok);
  family.blooms = 5;
  confirm(world, { type: 'protect', id: mother.id, kind: 'flower' });
  assert(!previewOperation(world, op).ok);
  confirm(world, { type: 'protect', id: mother.id, kind: 'flower' });
  const others = world.flowers.filter(flower => flower !== mother);
  const beforeNest = structuredClone(world.nest);
  confirm(world, op);
  assert.equal(family.blooms, 0);
  assert.equal(p.cycles, '1');
  assert.equal(family.fixed, mother.heritage.color);
  assert(p.seeds.some(seed => seed.representative));
  assert(p.seeds.some(seed => seed.commemorative && seed.heritage.color === family.fixed));
  assert.deepEqual(world.flowers, others);
  assert.deepEqual(world.nest, beforeNest);
  assert.deepEqual(resume(world), world);
});

test('同じ系統で100回の継承と再開を重ねても、代表種・他株・道・寝床・経験を保つ', () => {
  let w = createWorld();
  const [parent, ...others] = w.flowers;
  const family = parent.heritage.family;
  for (const flower of others.slice(0, 4)) flower.heritage = { ...parent.heritage };
  w.progress.powers.inherit = true;
  preserveSeed(w, parent);
  const fixed = garden => structuredClone([garden.nest, garden.social, garden.tiles,
    garden.flowers.filter(f => others.some(o => o.id === f.id)).map(f => [f.id, f.heritage])]);
  const before = fixed(w);
  let subject = parent;
  for (let i = 1; i <= 100; i++) {
    w.tick++;
    // 成長だけを省略し、同じ株の再開花・確定操作・記念種は製品の経路で処理する。
    for (const f of [subject, ...others.slice(0, 4), subject]) recordFact(w, 'bloom', { flowerId: f.id });
    settleEvents(w);
    const group = w.progress.families[family];
    assert.equal(group.blooms, 5);
    const trait = i % 2 ? 'color' : 'height';
    assert(enqueueOperation(w, { type: 'inherit', id: subject.id, trait }).ok);
    w.tick++;
    applyOperations(w);
    settleEvents(w);
    assert(w.progress.lastResult.ok);
    assert.equal(group.blooms, 0);
    assert.equal(group.cycles, String(i));
    assert.equal(group.history.length, i);
    const seed = w.progress.seeds.at(-1);
    assert(seed.commemorative);
    assert.equal(seed.heritage.generation, i);
    assert.equal(seed.heritage[trait], subject.heritage[trait]);
    assert(!w.flowers.some(f => f.id === subject.id));
    if (i < 100) {
      w.progress.seeds.pop();
      subject = { ...parent, id: w.nextFlowerId++, heritage: seed.heritage, parents: seed.parents, bloomed: false };
      w.flowers.push(subject);
    }
    if (!(i % 25)) w = resume(w);
  }
  assert.deepEqual(fixed(w), before);
  assert.equal(w.progress.seeds.filter(item => item.representative).length, 1);
  assert.equal(multiplier(w.progress.cycles), micro(11));
});

test('季節の光は区画ごとに集約し、一枚の記録へ写して翌季には累計だけを残す', () => {
  const w = createWorld();
  const { x, y } = w.progress.firstSite;
  w.progress.balance = String(micro(500));
  const op = { type: 'season', x, y, count: 2 };
  confirm(w, op);
  confirm(w, op);
  assert(!previewOperation(w, op).ok);
  assert.equal(w.progress.seasonal.length, 1);
  const areas = structuredClone(w.progress.seasonal);
  w.tick = DAYS_PER_SEASON * TICKS_PER_DAY;
  settleEvents(w);
  assert.equal(w.progress.seasonalTotal, '4');
  assert.deepEqual(w.progress.seasonal, []);
  const restored = resume(w);
  const photo = restored.records.photos.at(-1);
  assert.equal(photo.type, 'season');
  assert.deepEqual(photo.areas, areas);
  photo.areas[0].color = 'invalid';
  assert(!validateWorld(restored).ok);
});

test('世代と光の演算は安全整数を超えても正確、受粉は株ごと日1回、不在報酬は等倍', () => {
  const world = createWorld(), p = world.progress;
  assert.equal(multiplier('0'), micro(1));
  assert.equal(multiplier('4'), micro(3));
  assert.equal(multiplier('2'), 2414214n);
  assert.equal(multiplier('100'), micro(11));
  assert.equal(multiplier('1000000000000000000000000000000000000'), micro(1000000000000000001n));
  p.cycles = '100';
  const flowerId = world.flowers.find(f => f.phase === 'bloom').id;
  for (let i = 0; i < 3; i++) recordFact(world, 'pollination', { flowerId });
  stepWorld(world);
  assert.equal(p.today['蝶の受粉'], '11000000');
  grantAbsence(world, 32);
  assert.equal(p.today['不在中'], '32000000');
  p.balance = '9007199254740993123456';
  assert.equal(formatLight(p.balance, true), '9007199254740993.123456');
  assert.deepEqual(resume(world).progress, p);
});

test('保護した株は枯れず、同じID・形質で休眠から回復できる', () => {
  const w = createWorld();
  const f = w.flowers[0], heritage = structuredClone(f.heritage);
  confirm(w, { type: 'protect', id: f.id, kind: 'flower' });
  f.reserve = 0;
  const tile = tileAt(w, f.x, f.y);
  tile.moisture = 0;
  updateFlowers(w, 1);
  assert.equal(f.phase, 'dormant');
  const restored = resume(w);
  const plant = restored.flowers.find(item => item.id === f.id);
  Object.assign(tileAt(restored, plant.x, plant.y), { moisture: [0.34, 0.52, 0.68][plant.kind], fertility: 1, shade: 0, wear: 0 });
  for (let i = 0; i < 300 && plant.phase === 'dormant'; i++) updateFlowers(restored, 1);
  assert.equal(plant.phase, 'sprout');
  assert.deepEqual(plant.heritage, heritage);
});

test('果樹と茂みも保護した株だけが休眠し、保存後の環境改善で同じ株が芽吹く', () => {
  const w = createWorld();
  const tree = w.trees[0], bush = w.bushes[0];
  confirm(w, { type: 'protect', kind: 'tree', id: tree.id });
  confirm(w, { type: 'protect', kind: 'bush', id: bush.id });
  assert(!w.flowers.some(flower => flower.protected));
  Object.assign(tree, { vitality: 0.001, exhaustion: 1 });
  bush.reserve = 0;
  tileAt(w, bush.x, bush.y).moisture = 0;
  w.tick = 600;
  updateEnvironment(w);
  assert.equal(tree.dormant, true);
  assert.equal(bush.phase, 'dormant');
  const garden = resume(w);
  const savedTree = garden.trees.find(plant => plant.id === tree.id);
  const savedBush = garden.bushes.find(plant => plant.id === bush.id);
  for (let i = 0; i < 60 && savedTree.dormant; i++) {
    Object.assign(tileAt(garden, tree.x, tree.y), { moisture: 0.58, fertility: 1 });
    updateEnvironment(garden);
  }
  assert.equal(savedTree.dormant, false);
  assert.deepEqual(savedTree.heritage, tree.heritage);
  Object.assign(tileAt(garden, bush.x, bush.y), {
    moisture: [0.34, 0.52, 0.68][bush.kind], fertility: 1, shade: 0, wear: 0, puddle: 0,
  });
  for (let i = 0; i < 2500 && savedBush.phase === 'dormant'; i++) updateBushes(garden, 1);
  assert.equal(savedBush.phase, 'sprout');
  assert.deepEqual(savedBush.heritage, bush.heritage);
});

test('食料源が完全に途絶えた庭では野生の種が届き、再び食事をする', () => {
  const w = createWorld({ seed: '野生の種' });
  w.trees = [];
  w.character.memory = [];
  w.character.hunger = 90;
  stepWorld(w, 400);
  assert(w.seeds.some(seed => seed.wild));
  for (let day = 0; day < 30 && !w.stats.meals; day++) stepWorld(w, TICKS_PER_DAY);
  assert(w.stats.meals > 0);
  assert(validateWorld(w).ok);
});

test('残高・予約・形質・写真・自動手入れの破損を検出する', () => {
  const w = createWorld();
  enqueueOperation(w, { type: 'water', ...w.progress.firstSite });
  for (const change of [
    world => { world.progress.balance = '-5'; },
    world => { world.progress.queue[0].op.x = 900; },
    world => { world.progress.seeds[0].heritage.retention = 1.5; },
    world => { world.records.photos.push({ id: -1 }); },
    world => { world.progress.rules[0] = { radius: -1 }; },
  ]) {
    const broken = structuredClone(w);
    change(broken);
    assert.equal(validateWorld(broken).ok, false);
  }
});
