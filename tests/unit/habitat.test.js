import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY as DAY } from '../../src/core/config.js';
import { ADULT_AGE, ELDER_AGE } from '../../src/simulation/actors.js';
import { breedingWindow, floorWater, foodSources, foragingGrounds, nearbyStock, nursery } from '../../src/simulation/habitat.js';
import { neighbors, tileAt } from '../../src/simulation/spatial.js';
import { createWorld } from '../../src/simulation/world.js';
import { updateGarden } from '../../src/simulation/ecology.js';

test('予約は採取先の実だけを差し引き、行き違いや競合でほかの在庫を減らさない', () => {
  const w = createWorld();
  const tree = { x: 11, y: 13, growth: 1, fruit: 2.8 };
  const cache = { x: 15, y: 11, fruits: [{}, {}] };
  const missing = { x: 14, y: 12, fruit: 4 };
  w.trees = [tree, { ...tree, x: 12, fruit: 0.9 }, { ...tree, x: 13, growth: 0.5 },
    { ...tree, x: 0, y: 0 }];
  tileAt(w, 0, 1).terrain = tileAt(w, 1, 0).terrain = 'water';
  w.foodCaches = [cache];
  Object.assign(w.character, { intent: 'forage', target: missing, memory: [missing] });
  const claim = (intent, target, carrying = null) => w.characters.push({ character: { intent, target, carrying } });
  const total = () => foodSources(w).reduce((n, s) => n + s.stock, 0);
  assert.equal(total(), 4, '古い記憶・苗・未成熟・孤島の実は数えない');
  claim('retrieveFruit', cache);
  claim('forage', tree, 'fruit');
  assert.equal(total(), 3, '運んでいる実はもう引かれている');
  claim('stockForage', tree);
  assert.equal(total(), 2, '貯蔵用の採取も先約になる');
  claim('forage', tree);
  claim('forage', tree);
  assert.equal(total(), 1);
  assert.equal(foodSources(w).find(s => s.point.x === cache.x).stock, 1);
  assert.equal(tree.fruit, 2.8);
  assert.equal(cache.fruits.length, 2);
});

test('遠い実ほど頼りにしづらく、二つの寝床で同じ実を二重に当てにしない', () => {
  const w = createWorld();
  w.trees = [{ x: 11, y: 13, growth: 1, fruit: 3 }];
  const far = { x: 35, y: 13 };
  const before = structuredClone(w);
  const sources = foodSources(w);
  const stock = nest => nearbyStock(w, nest, sources);
  const alone = stock(w.nest);
  assert.deepEqual(w, before);
  w.nests = [far];
  assert.ok(stock(far) > 0 && stock(far) < alone);
  w.nests = [w.nest, far];
  const shared = structuredClone(w);
  assert.ok(stock(far) < stock(w.nest) && stock(w.nest) < alone);
  assert.ok(stock(far) + stock(w.nest) <= 3);
  assert.deepEqual(w, shared);
});

test('敷いた枝と葉が雨水の影響を和らげる。屋根と飾りの葉は使えず、浅瀬は残る', () => {
  const w = createWorld(), nest = w.nest;
  const tile = tileAt(w, nest.x, nest.y);
  tile.puddle = 0.8;
  Object.assign(nest, { leaves: 0.5, twigs: 0 });
  assert.equal(floorWater(w, nest), 0.8);
  nest.twigs = 1;
  assert.ok(floorWater(w, nest) < 0.8);
  Object.assign(nest.furnishings, { roof: 0.375, decor: 0.125 });
  assert.equal(floorWater(w, nest), 0.8);
  nest.leaves += 1;
  tile.shallow = 0.7;
  assert.equal(floorWater(w, nest), 0.7);
  assert.equal(tile.puddle, 0.8);
});

test('成長と休養を待って二人が成体でいられる最長の期間を比べる', () => {
  const w = { tick: 5 * DAY };
  const young = { ageTicks: ADULT_AGE - DAY, restUntil: 0 };
  const adult = { ageTicks: ELDER_AGE - 3 * DAY, restUntil: w.tick - DAY };
  const retiring = { ageTicks: ELDER_AGE - DAY, restUntil: 0 };
  assert.equal(breedingWindow(w, [adult]), 0);
  assert.equal(breedingWindow(w, [young, retiring]), 0);
  assert.equal(breedingWindow(w, [retiring, young, adult]), 2 * DAY);
  adult.restUntil = w.tick + 2 * DAY;
  assert.equal(breedingWindow(w, [adult, young, retiring]), DAY);
});

test('同じ人数と実の総数でも、採食圏の外に実りが残り、減り続けていないときだけ独立前の同居ができる', () => {
  const w = createWorld();
  const { nest, characters, population } = w;
  Object.assign(nest, { leaves: 1, twigs: 1, comfort: 1 });
  while (characters.length < neighbors(w, nest.x, nest.y).length) characters.push(structuredClone(characters[0]));
  const stock = 32;
  population.samples = [{ stock }, { stock }];
  const near = { x: nest.x + 1, y: nest.y }, far = { x: 45, y: 33 };
  const support = sources => nursery(w, nest, characters, foragingGrounds(w, sources)).support;
  const scattered = [{ point: near, stock: 10 }, { point: far, stock: 22 }];
  assert.equal(support([{ point: near, stock }]), 0);
  assert.equal(support([{ point: near, stock: 16 }, { point: far, stock: 16 }]), 0,
    '独立先から通える実りが今の寝床一軒分に足りない');
  assert.ok(support(scattered) > 0);
  assert.ok(support([{ point: near, stock: 10 }, { point: far, stock: 11 },
    { point: { x: 0, y: 35 }, stock: 11 }]) > 0, '競合する群れがなければ庭全体の余りを見込める');
  population.samples[0].stock *= 2;
  assert.equal(support(scattered), 0);
  population.samples[0].stock = stock;
  w.groups[0].split = {};
  assert.equal(support(scattered), 0);
});

test('両端に離れた実を一軒分にまとめず、近くに実りが集まれば同居できる（REQ-132）', () => {
  const w = createWorld();
  w.nests.push({ id: 2, x: w.nest.x + 1, y: w.nest.y });
  w.groups.push({ id: 2, nestId: 2, split: null });
  while (w.characters.length < 8) w.characters.push(structuredClone(w.characters[0]));
  w.population.samples = [{ stock: 42 }];
  const supply = (second, third) => [
    { point: w.nest, stock: 20 },
    { point: { x: 45, y: 33 }, stock: 8 },
    { point: second, stock: 7 },
    { point: third, stock: 7 },
  ];
  const separated = supply({ x: 0, y: 35 }, { x: 45, y: 0 });
  const together = supply({ x: 43, y: 35 }, { x: 41, y: 33 });
  const before = structuredClone(separated);
  assert.equal(foragingGrounds(w, separated).expansion, 0);
  assert.ok(foragingGrounds(w, together).expansion > 0);
  const partial = supply({ x: 43, y: 35 }, { x: 45, y: 0 });
  assert.ok(foragingGrounds(w, partial).expansion > 0, '一軒の平均に届かなくても家族の食料は足りる');
  w.simulationVersion = 61;
  assert.ok(foragingGrounds(w, separated).expansion > 0, '旧版では庭全体の余りを合算する');
  assert.deepEqual(separated, before);
});

test('満員での同居は食料だけでなく世代交代の余裕に応じて変わり、空いた縁は使える', () => {
  const w = createWorld();
  w.nests.push({ ...w.nest, id: 2, x: w.nest.x + 1 });
  w.groups.push({ id: 2, nestId: 2, split: null });
  while (w.characters.length < 10) w.characters.push(structuredClone(w.characters[0]));
  w.population.samples = [{ stock: 100 }];
  const sources = [{ point: w.nest, stock: 20 }, { point: { x: 45, y: 33 }, stock: 80 }];
  const grounds = days => {
    for (const actor of w.characters) actor.lifespan = days * DAY;
    return foragingGrounds(w, sources);
  };
  assert.equal(grounds(13).expansion, 1);
  assert.ok(grounds(12).expansion > 0 && grounds(12).expansion < 1);
  const busy = grounds(11);
  assert.equal(busy.expansion, 0);
  Object.assign(w.nest, { leaves: 1, twigs: 1, comfort: 1 });
  assert.ok(nursery(w, w.nest, w.characters.slice(0, 3), busy).support > 0);
  w.simulationVersion = 63;
  assert.equal(grounds(11).expansion, 1);
});

test('縁が水浸しなら材料のある寝床の中央で子を迎え、敷面まで濡れたら見送る', () => {
  const w = createWorld(), nest = w.nest;
  const members = [w.characters[0], structuredClone(w.characters[0])];
  const grounds = foragingGrounds(w, foodSources(w));
  for (const p of [nest, ...neighbors(w, nest.x, nest.y)]) tileAt(w, p.x, p.y).puddle = 1;
  const home = () => nursery(w, nest, members, grounds);
  assert.equal(home(), null);
  nest.leaves = nest.twigs = 2;
  const before = structuredClone(w);
  assert.equal(home().spot, nest);
  assert.ok(home().support > 0);
  assert.deepEqual(w, before);
  tileAt(w, nest.x, nest.y).shallow = 1;
  assert.equal(home(), null);
});

test('成木の根元と隣の木陰で雨水が引き、苗・木陰の外・以前の計算版では変わらない', () => {
  const w = createWorld();
  const tree = w.trees[0];
  w.trees = [tree];
  const [under, open] = neighbors(w, tree.x, tree.y);
  const at = (world, point) => tileAt(world, point.x, point.y);
  for (const p of [tree, under, open]) Object.assign(at(w, p), { puddle: 0.6, shade: p === open ? 0 : 0.5 });
  const old = structuredClone(w), sapling = structuredClone(w);
  old.simulationVersion = 55;
  sapling.trees[0].growth = 0.4;
  for (const world of [w, old, sapling]) updateGarden(world);
  for (const p of [tree, under]) {
    assert.ok(at(w, p).puddle < at(old, p).puddle);
    assert.equal(at(sapling, p).puddle, at(old, p).puddle);
  }
  assert.equal(at(w, open).puddle, at(old, open).puddle);
  assert.deepEqual(w.hydrology, old.hydrology);
});
