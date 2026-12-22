import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY as DAY, ENVIRONMENT_INTERVAL } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView, stageOf } from '../../src/simulation/actors.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { LEAF_BUNDLE } from '../../src/character/plant-leaves.js';
import { watchBird } from '../../src/simulation/birds.js';
import { describeAction } from '../../src/ui/narrative.js';
import { birthChance, foodMargin, TRAITS, updatePopulation } from '../../src/simulation/population.js';
import { enqueueOperation, applyOperations } from '../../src/progression/operations.js';
import { validateWorld, saveWorld, loadWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';
import { garden53, garden55, garden59 } from '../support/previous-garden.js';

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const restored = loadWorld(storage);
  assert.equal(restored.source, 'primary', restored.error);
  assert.deepEqual(restored.world, world);
  return restored.world;
}

test('計算版53の庭は保存から再開しても初産の日まで元の乱数列を保つ', () => {
  const world = resume(stepWorld(garden53(), DAY));
  stepWorld(world, 2 * DAY);
  assert.equal(world.simulationVersion, 53);
  assert.equal(world.rngState, 1464706803);
  assert.equal(world.population.rngState, 4246276591);
});

test('計算版55の庭は保存から再開しても出生・独立・合流の順と乱数列を保つ', () => {
  const world = resume(stepWorld(garden55(), 6 * DAY));
  stepWorld(world, 2 * DAY);
  assert.equal(world.simulationVersion, 55);
  assert.deepEqual(world.characters.map(a => a.parents), [[], [], [1, 2], [3, 1], [4, 3]]);
  assert.deepEqual(world.characters.map(a => a.groupId), [1, 2, 2, 1, 1]);
  assert.deepEqual(world.nests.map(n => [n.x, n.y]), [[17, 12], [20, 4]]);
  assert.equal(world.rngState, 255173546);
  assert.equal(world.population.rngState, 2598958069);

  const reunited = stepWorld(resume(world), 4 * DAY);
  assert.deepEqual(reunited.characters.map(a => [a.id, a.groupId]), [[3, 1], [4, 1], [5, 1]]);
  assert.deepEqual(reunited.nests.map(n => n.id), [1]);
  assert.equal(reunited.rngState, 1318978218);
  assert.equal(reunited.population.rngState, 135556586);
});

test('計算版59の庭は休息中から再開しても初産まで元の行動と乱数列を保つ', () => {
  const world = resume(stepWorld(garden59(), 1800));
  assert.equal(world.character.action, 'sleep');
  stepWorld(world, 2 * DAY - world.tick);
  assert.deepEqual(world.characters.map(a => a.origin), ['founder', 'visitor', 'birth']);
  assert.equal(world.population.rngState, 4246276591);
  assert.equal(world.rngState, 1935352109);
});

test('計算版60の庭は4匹になった朝から再開しても5匹目を待つ間は独立せず元の乱数列を保つ', () => {
  const garden = createWorld();
  garden.simulationVersion = 60;
  const world = resume(stepWorld(garden, 4 * DAY));
  assert.equal(world.characters.length, 4);
  stepWorld(world, 2 * DAY);
  assert.equal(world.simulationVersion, 60);
  assert.deepEqual(world.characters.map(a => a.groupId), [1, 1, 1, 1]);
  assert.equal(world.population.nextGroupId, 2);
  assert.equal(world.groups[0].split, null);
  assert.equal(world.rngState, 2249500483);
  assert.equal(world.population.rngState, 3422617330);
});

test('計算版61で小鳥が飛来する前に再開しても、独立後まで木の分布と乱数列を保つ', () => {
  const garden = createWorld();
  garden.simulationVersion = 61;
  const w = stepWorld(resume(stepWorld(garden, 199)), 5 * DAY - 199);
  assert.equal(w.simulationVersion, 61);
  assert.equal(w.trees.length, 23);
  assert.deepEqual(w.nests.map(n => [n.x, n.y]), [[9, 15], [21, 13]]);
  assert.equal(w.rngState, 429497821);
});

function resumeSplit(w) {
  const group = w.groups[0];
  while (!group.split && w.tick < 6 * DAY) stepWorld(w);
  assert.ok(group.split);
  const { builders, x, y } = group.split;
  const carrying = () => w.characters.some(a => builders.includes(a.id)
    && a.character.intent === 'build' && a.character.target?.x === x && a.character.target.y === y);
  const deadline = group.split.started + DAY + 1;
  while (group.split && !carrying() && w.tick < deadline) stepWorld(w);
  assert.ok(carrying());
  const restored = resume(w);
  while (group.split && w.tick < deadline) stepWorld(w);
  stepWorld(restored, w.tick - restored.tick);
  assert.deepEqual(restored, w);
  assert.equal(w.characters.length, 4);
  return { builders, x, y };
}

for (const version of [63, 64]) test(`計算版${version}の標準の庭では4匹のうちに独立し、運搬途中から再開しても同じ場所に二人が住む`, () => {
  const w = createWorld();
  w.simulationVersion = version;
  stepWorld(w, 4 * DAY);
  if (version === 64) {
    // 最初の候補には運搬中に雨水が流れ込む。運び終えた小枝を残し、別の土地を探し直す。
    const failed = resumeSplit(w);
    const tile = tileAt(w, failed.x, failed.y);
    assert.equal(w.groups.length, 1);
    assert.ok(tile.puddle > .22);
    assert.ok(tile.twigs >= LEAF_BUNDLE);
  }
  const { builders, x, y } = resumeSplit(w);
  assert.equal(w.groups.length, 2);
  assert.deepEqual([w.nests[1].x, w.nests[1].y], [x, y]);
  assert.deepEqual(w.characters.filter(a => a.groupId === w.groups[1].id).map(a => a.id), builders.toSorted());
});

let firstMorning;
function pair() {
  firstMorning ??= stepWorld(createWorld(), DAY);
  assert.equal(firstMorning.characters.length, 2);
  return structuredClone(firstMorning);
}

test('最初の定住・初産は前日の保存から再現し、子どもが体力と光を両親から受け取る', () => {
  const world = stepWorld(createWorld(), DAY - 1);
  assert.equal(world.characters.length, 1);
  const resumed = resume(world);
  stepWorld(world, DAY);
  stepWorld(resumed, DAY);
  assert.deepEqual(resumed, world);
  assert.equal(world.characters.length, 2);
  const beforeBirth = resume(world);
  stepWorld(world);
  stepWorld(beforeBirth);
  assert.deepEqual(beforeBirth, world);
  const [a, b, child] = world.characters;
  assert.equal(a.origin, 'founder');
  assert.equal(b.origin, 'visitor');
  assert.equal(child.origin, 'birth');
  assert.deepEqual(child.parents.toSorted(), [a.id, b.id]);
  assert.equal(child.generation, 1);
  assert.equal(stageOf(child), 'baby');
  assert.equal(child.ageTicks, 0);
  assert.equal(child.character.actionTicks, 0);
  assert.ok(Math.abs((a.character.energy + b.character.energy + 10) / 3 - child.character.energy) < 1e-9);
  assert.ok(Math.abs((a.character.light + b.character.light) / 3 - child.character.light) < 1e-9);
  assert.ok([a, b].every(actor => actor.restUntil === world.tick + DAY * 2));
  assert.equal(birthChance(world, a, b), 0);
  for (const key of TRAITS) {
    assert.ok(child.traits[key] >= 0 && child.traits[key] <= 1);
    assert.ok(Math.abs(child.traits[key] - (a.traits[key] + b.traits[key]) / 2) <= 0.4);
  }
  assert.notDeepEqual(child.traits, a.traits);
  assert.notDeepEqual(child.traits, b.traits);
  assert.deepEqual(a.traits.appearance, { cheek: 'apricot', size: 'medium' });
  assert.deepEqual(b.traits.appearance, { cheek: 'coral', size: 'large' });
  assert.deepEqual(child.traits.appearance,
    { cheek: b.traits.appearance.cheek, size: a.traits.appearance.size });
  // 標準の庭の初産で、個体の抽選と世界の乱数列を別々に確かめる。
  assert.deepEqual(world.characters.map(actor => actor.traits.hue), [0.5, 0.31739715149160475, 0.40115297211450524]);
  assert.equal(world.population.rngState, 4246276591);
  assert.equal(world.rngState, 1470781718);
  assert.deepEqual(world.characters.map(actor => actor.lifespan), [27242, 30311, 28381]);
  assert.equal(child.treasures.items.length, 0);
  assert.deepEqual(child.character.experiences, []);
  assert.equal(child.personality.dream, null);
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('計算版63の初産では以前の庭と同じ乱数列を保つ', () => {
  const w = createWorld();
  w.simulationVersion = 63;
  for (const key of ['landscape', 'squares', 'invention', 'coevolution']) delete w[key];
  stepWorld(w, 2 * DAY);
  assert.equal(w.rngState, 4253302507);
  assert.equal(w.population.rngState, 4246276591);
});

test('同じ黄色の親からも大きめの変異で違う濃さの子が生まれ、再開後も色を保つ', () => {
  const world = stepWorld(pair(), DAY - 1);
  world.characters[1].traits.hue = world.characters[0].traits.hue;
  world.population.rngState = 2; // 初産が成立し、色合いの変異幅が大きい場合。
  const restored = resume(world);
  stepWorld(world);
  stepWorld(restored);
  const [a, b, child] = world.characters;
  assert.equal(a.traits.hue, b.traits.hue);
  assert.ok(Math.abs(child.traits.hue - a.traits.hue) > 0.1);
  assert.deepEqual(resume(restored), world);
});

test('頬と体格の記録がない庭も、先に光に還った親から孫まで同じ姿で再開する', () => {
  // 旧版の試料は花色の玉が結ばれる前の計算で三世代まで進める。
  const world = createWorld();
  world.simulationVersion = 58;
  stepWorld(world, 5 * DAY);
  assert.equal(world.characters[3].generation, 2);
  for (const actor of world.characters.slice(0, 2).reverse()) {
    actor.ageTicks = actor.lifespan - 1;
    stepWorld(world);
    assert.deepEqual(world.population.history.at(-1).traits.appearance, actor.traits.appearance);
  }
  for (const version of [51, 52]) {
    world.simulationVersion = version;
    const old = structuredClone(world);
    for (const actor of [...old.characters, ...old.population.history]) delete actor.traits.appearance;
    const storage = memoryStorage({ [SAVE_KEY]: JSON.stringify(old) });
    const restored = loadWorld(storage);
    assert.equal(restored.source, 'primary');
    assert.deepEqual(restored.world, world);
    assert.deepEqual(stepWorld(resume(restored.world), 100), stepWorld(structuredClone(world), 100));
  }
});

test('外見の一部欠落・未知の特徴・初代の変更は拒み、予備に記録された姿を保つ', () => {
  const world = pair();
  const visitor = world.characters[1];
  visitor.traits.appearance = { cheek: 'peach', size: 'small' };
  visitor.ageTicks = visitor.lifespan - 1;
  stepWorld(world);
  // 以前の記録から頭の模様だけを取り除き、存命の子と履歴のどちらも再抽選しない。
  const old = structuredClone(world);
  old.characters[0].traits.appearance.mark = 'plain';
  old.population.history[0].traits.appearance.mark = 'leaves';
  const backup = JSON.stringify(old);
  assert.deepEqual(loadWorld(memoryStorage({ [SAVE_KEY]: backup })).world, world);
  for (const corrupt of [
    (a, b) => { delete b.appearance; }, a => { delete a.appearance; },
    (a, b) => { delete b.appearance.cheek; }, (a, b) => { b.appearance = null; },
    (a, b) => { delete b.appearance.size; }, (a, b) => { b.appearance.size = 'giant'; },
    (a, b) => { b.appearance.cheek = 'blue'; }, (a, b) => { b.hue = -1; },
    a => { a.appearance.cheek = 'honey'; }, a => { a.appearance.size = 'large'; }, a => { a.hue = 0; },
  ]) {
    const broken = structuredClone(world);
    corrupt(broken.characters[0].traits, broken.population.history[0].traits);
    const storage = memoryStorage({ [SAVE_KEY]: JSON.stringify(broken), [BACKUP_KEY]: backup });
    const restored = loadWorld(storage);
    assert.equal(restored.source, 'backup', String(corrupt));
    assert.deepEqual(restored.world, world);
  }
});

test('休養・飢え・混雑・食料の減少で繁殖を抑え、血縁そのものでは制限しない', () => {
  const w = pair();
  const [a, b] = w.characters;
  const chance = birthChance(w, a, b);
  assert.ok(chance > 0);
  assert.equal(birthChance(w, a, a), 0);
  b.parents = [a.id, 999];
  assert.equal(birthChance(w, a, b), chance);
  b.parents = [];
  for (const ageTicks of [0, DAY, 10 * DAY]) {
    b.ageTicks = ageTicks;
    assert.equal(birthChance(w, a, b), 0);
  }
  b.ageTicks = DAY * 2;
  b.stress = 0.55;
  assert.ok(birthChance(w, a, b) < chance);
  b.stress = 0;
  const crowded = structuredClone(w);
  for (let id = 3; id <= 5; id++) crowded.characters.push({ ...crowded.characters[0], id });
  assert.ok(birthChance(crowded, ...crowded.characters) < chance);
  const copy = structuredClone(w.population.samples);
  w.population.samples.at(-1).stock = 1;
  assert.equal(foodMargin(w), 0);
  assert.equal(birthChance(w, a, b), 0);
  w.population.samples = copy;
  a.character.hunger = 96;
  assert.equal(birthChance(w, a, b), 0);
});

test('交流の対象は予約と再開をまたいで固定し、別の仲間の思い出や反応を変えない', () => {
  const w = pair();
  const [a, b] = w.characters;
  assert.equal(enqueueOperation(actorView(w, b), { type: 'pet' }).ok, true);
  assert.equal(w.progress.queue[0].op.actorId, b.id);
  const restored = resume(w);
  stepWorld(restored);
  assert.equal(restored.characters[1].social.response.kind, 'pet');
  assert.notEqual(restored.characters[0].social.response?.kind, 'pet');
  assert.equal(restored.characters[1].id, b.id);
  w.characters.pop();
  w.tick++;
  applyOperations(w);
  assert.equal(w.progress.lastResult.ok, false);
  assert.notEqual(a.social.response?.kind, 'pet');
});

test('小鳥を見送る子だけが立ち止まり、別の子が忙しくても見送りと字幕は途切れない', () => {
  const w = pair();
  const [a, b] = w.characters.map(actor => actorView(w, actor));
  w.bird = { phase: 'carry', x: b.character.x, y: b.character.y, watchUntil: 0 };
  const since = w.records.nextId;
  assert.equal(watchBird(b, () => false), true);
  assert.equal(watchBird(a, () => true), false);
  assert.equal(watchBird(b, () => false), true);
  assert.match(describeAction(b), /小鳥/);
  assert.doesNotMatch(describeAction(a), /小鳥/);
  assert.deepEqual(w.diary.filter(e => e.type === 'bird-watch' && e.id >= since).map(e => e.actorId), [b.actor.id]);
});

test('寿命直前と無人の庭を再開でき、環境が整えば古い記録を残して再定住する', () => {
  const w = createWorld();
  const first = w.characters[0];
  first.ageTicks = first.lifespan - 1;
  const restored = resume(w);
  stepWorld(w);
  stepWorld(restored);
  assert.deepEqual(w, restored);
  assert.equal(w.characters.length, 0);
  assert.equal(w.character, null);
  assert.equal(w.groups.length, 0);
  assert.equal(w.nests.length, 0);
  assert.equal(w.population.history[0].cause, 'age');
  assert.equal(enqueueOperation(w, { type: 'pet' }).ok, false);
  assert.equal(w.progress.queue.length, 0);
  const empty = resume(w);
  stepWorld(empty, 2 * DAY);
  assert.ok(empty.characters.length > 0);
  assert.equal(empty.characters[0].origin, 'visitor');
  assert.notEqual(empty.characters[0].id, first.id);
  assert.equal(empty.population.history.length, 1);
  assert.ok(empty.records.memories.some(e => e.type === 'death' && e.actorId === first.id));
  assert.deepEqual(validateWorld(empty), { ok: true });
});

test('無人の庭では半日の回復を待ち、朝に旅の仲間を1匹だけ迎える', () => {
  for (const delay of [0, 1]) {
    const w = createWorld();
    w.tick = DAY / 2 + delay;
    w.characters[0].ageTicks = w.characters[0].lifespan - 1;
    updatePopulation(w);
    assert.equal(w.characters.length, 0);
    for (let i = 4; i <= 6; i++) {
      w.tick = i * DAY / 6;
      updatePopulation(w);
    }
    assert.equal(w.population.samples.length, 4);
    assert.ok(w.population.samples.every(sample => sample.dry && sample.stock >= 3));
    assert.equal(w.population.arrivals, delay ? 0 : 1);
    assert.equal(w.characters.length, w.population.arrivals);
    assert.equal(w.population.births, 0);
  }
});

test('無人の庭が一面水浸しでも水はけの良い陸地から回復し、再開しても同じ場所へ定住する', () => {
  const w = createWorld({ climate: 'wet' });
  for (const t of w.tiles) if (t.terrain === 'land') t.puddle = 1;
  w.characters[0].ageTicks = w.characters[0].lifespan - 1;
  stepWorld(w);
  assert.equal(w.characters.length, 0);
  assert.equal(w.population.samples[0].dry, false);
  const control = structuredClone(w);
  control.population.samples[0].dry = true;
  stepWorld(control, ENVIRONMENT_INTERVAL);
  stepWorld(w, ENVIRONMENT_INTERVAL);
  const changed = w.tiles.filter((t, i) => t.puddle < control.tiles[i].puddle);
  assert.ok(changed.length);
  assert.ok(changed.every(t => t.terrain === 'land' && !t.shore && t.wear < 0.1 && t.puddle > 0.9));
  assert.deepEqual(w.hydrology, control.hydrology);
  assert.equal(w.rngState, control.rngState);
  const restored = resume(w);
  for (let i = 0; i < 4 && !w.characters.length; i++) {
    stepWorld(w, DAY);
    stepWorld(restored, DAY);
  }
  assert.equal(w.characters.length, 1);
  assert.equal(w.characters[0].origin, 'visitor');
  assert.ok(w.population.samples.at(-1).dry);
  assert.deepEqual(w, restored);
});

test('食料のない無人の庭にも種が届き、食料が戻るまでは旅の仲間が来ない', () => {
  const w = createWorld();
  w.trees = [];
  w.seeds = [];
  w.characters[0].ageTicks = w.characters[0].lifespan - 1;
  stepWorld(w, 2 * DAY);
  assert.equal(w.characters.length, 0);
  assert.ok(w.trees.length || w.seeds.some(seed => seed.wild));
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('長い空腹で健康を失い、食べて眠れば回復し、飢餓死では所持品を一度だけ戻す', () => {
  const w = pair();
  const actor = w.characters[1];
  const c = actor.character;
  c.hunger = 100;
  const advance = () => { w.tick += ENVIRONMENT_INTERVAL; updatePopulation(w); };
  for (let i = 0; i < 50; i++) advance();
  assert.ok(actor.health > 0 && actor.health < 100);
  c.hunger = 0;
  c.action = 'sleep';
  const health = actor.health;
  advance();
  assert.ok(actor.health > health);
  c.hunger = 100;
  c.carrying = c.materialKind = 'twig';
  const tile = w.tiles[c.y * w.width + c.x];
  tile.twigs = 0;
  for (let i = 0; i < 180; i++) advance();
  assert.equal(w.population.history.length, 1);
  assert.equal(w.population.history[0].cause, 'hunger');
  assert.equal(tile.twigs, 0.16);
});

test('通常の睡眠では過密にならず、日中の密集が続くと健康を失う', () => {
  const w = pair();
  for (let id = 3; id <= 6; id++) w.characters.push({ ...structuredClone(w.characters[0]), id });
  w.population.nextId = 7;
  for (const a of w.characters) {
    a.character.action = 'sleep';
    a.restUntil = 10 * DAY;
  }
  const span = ticks => {
    for (let i = 0; i < ticks; i += ENVIRONMENT_INTERVAL) {
      w.tick += ENVIRONMENT_INTERVAL;
      updatePopulation(w);
    }
  };
  span(DAY / 2);
  assert.ok(w.characters.every(a => a.stress === 0 && a.health === 100));
  for (const a of w.characters) a.character.action = 'explore';
  span(DAY * 3);
  assert.ok(w.population.history.some(a => a.cause === 'crowding'));
});

test('不正な親・重複ID・健康・形質・寝床の参照を拒否する', () => {
  for (const mutate of [
    a => { a.parents = [a.id, 1]; }, a => { a.id = 1; }, a => { a.traits.hue = 2; },
    a => { a.groupId = 777; }, a => { a.health = 101; }, a => { a.ageTicks = a.lifespan; },
  ]) {
    const w = pair();
    mutate(w.characters[1]);
    assert.equal(validateWorld(w).ok, false);
  }
});
