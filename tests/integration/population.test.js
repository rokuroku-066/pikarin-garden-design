import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY as DAY, ENVIRONMENT_INTERVAL } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView, stageOf } from '../../src/simulation/actors.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { LEAF_BUNDLE } from '../../src/character/plant-leaves.js';
import { BIRTH_TICKS, WATCH_TICKS, birthScene, birthOpportunity } from '../../src/character/birth.js';
import { beginBirthAction } from '../../src/character/behavior.js';
import { watchBird } from '../../src/simulation/birds.js';
import { describeAction } from '../../src/ui/narrative.js';
import { birthChance, foodMargin, TRAITS, updatePopulation } from '../../src/simulation/population.js';
import { enqueueOperation, applyOperations } from '../../src/progression/operations.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const restored = loadWorld(storage);
  assert.equal(restored.source, 'primary', restored.error);
  assert.deepEqual(restored.world, world);
  return restored.world;
}

function resumeSplit(w, flood = false) {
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
  while (group.split && w.tick < deadline) {
    // 経路が変わっても小枝が先に届くよう、浸水の試験中は葉を運ぶ子を待たせる。
    if (flood) for (const garden of [w, restored]) {
      if (garden.groups[0].split.twig) tileAt(garden, x, y).puddle = .5;
      else garden.characters.find(a => a.id === builders[0]).character.moveCooldown = 1;
    }
    stepWorld(w);
    stepWorld(restored);
  }
  assert.deepEqual(restored, w);
  assert.equal(w.characters.length, 4);
  return { builders, x, y };
}

test('標準の庭では4匹のうちに独立し、運搬途中から再開しても同じ場所に二人が住む', () => {
  const w = createWorld();
  stepWorld(w, 4 * DAY);
  // 最初の候補には運搬中に雨水が流れ込む。運び終えた小枝を残し、別の土地を探し直す。
  const failed = resumeSplit(w, true);
  const tile = tileAt(w, failed.x, failed.y);
  assert.equal(w.groups.length, 1);
  assert.ok(tile.puddle > .22);
  assert.ok(tile.twigs >= LEAF_BUNDLE);
  let site;
  while (w.groups.length === 1 && w.tick < 6 * DAY) site = resumeSplit(w);
  assert.equal(w.groups.length, 2);
  const { builders, x, y } = site;
  assert.deepEqual([w.nests[1].x, w.nests[1].y], [x, y]);
  assert.deepEqual(w.characters.filter(a => a.groupId === w.groups[1].id).map(a => a.id), builders.toSorted());
});

let firstMorning;
// 標準の庭の初産は定住翌日の6時12分。
const firstBirthDelay = DAY + 20;
function pair() {
  firstMorning ??= stepWorld(createWorld(), DAY);
  assert.equal(firstMorning.characters.length, 2);
  return structuredClone(firstMorning);
}

test('最初の定住・初産は前日の保存から再現し、子どもが体力と光を両親から受け取る', () => {
  const world = stepWorld(createWorld(), DAY - 1);
  assert.equal(world.characters.length, 1);
  const resumed = resume(world);
  stepWorld(world, firstBirthDelay);
  stepWorld(resumed, firstBirthDelay);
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
  assert.equal(world.rngState, 3423568331);
  assert.deepEqual(world.characters.map(actor => actor.lifespan), [27242, 30311, 28381]);
  assert.equal(child.treasures.items.length, 0);
  assert.deepEqual(child.character.experiences, []);
  assert.equal(child.personality.dream, null);
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('朝に子を迎えて見守った後は二度寝せず、途中で再開しても誕生と起床は一度だけ記録する', () => {
  const world = stepWorld(pair(), firstBirthDelay - BIRTH_TICKS - 1);
  const straight = structuredClone(world);
  const until = BIRTH_TICKS + WATCH_TICKS + 1;
  const [a, b] = world.characters;
  const events = () => world.diary.filter(e => e.type === 'birth');
  assert.ok(!world.population.birth);
  assert.ok([a, b].every(p => p.character.action === 'sleep'));
  const since = world.tick;
  const sleepEvents = () => world.diary.filter(e => e.tick > since && ['sleep', 'dream', 'wake'].includes(e.type));
  stepWorld(world);
  const before = world.population.rngState;
  assert.deepEqual(world.population.birth.parents, [a.id, b.id]);
  const points = world.characters.map(({ character: c }) => [c.x, c.y]);
  stepWorld(world, BIRTH_TICKS - 1);
  assert.equal(world.characters.length, 2);
  assert.equal(world.population.births, 0);
  assert.equal(events().length, 0);
  assert.deepEqual(sleepEvents(), []);
  assert.equal(world.population.rngState, before);
  assert.ok(world.characters.every(p => p.character.action === 'giveBirth' && !p.restUntil
    && birthScene(world, p.id).elapsed === BIRTH_TICKS - 1));
  const gathering = resume(world);
  stepWorld(world);
  const child = world.characters[2];
  assert.equal(birthScene(world, child.id).kind, 'newborn');
  assert.equal(events().length, 1);
  assert.equal(events()[0].tick, child.bornTick);
  assert.deepEqual(sleepEvents().map(e => [e.type, e.actorId, e.tick]),
    [a, b].map(p => ['wake', p.id, child.bornTick]));
  assert.deepEqual([child.character.x, child.character.y], [events()[0].x, events()[0].y]);
  const after = world.population.rngState;
  stepWorld(world, WATCH_TICKS - 1);
  assert.equal(world.population.rngState, after);
  for (const [i, parent] of [a, b].entries()) {
    assert.equal(parent.character.action, 'watchNewborn');
    assert.equal(birthScene(world, parent.id).childId, child.id);
    assert.deepEqual([parent.character.x, parent.character.y], points[i]);
  }
  const watching = resume(world);
  stepWorld(world);
  assert.equal(birthScene(world, a.id), null);
  assert.ok([a, b].every(p => p.character.action !== 'sleep' && p.character.intent !== 'sleep'));
  assert.equal(events().length, 1);
  assert.equal(world.population.births, 1);
  assert.deepEqual(validateWorld(world), { ok: true });
  assert.deepEqual(stepWorld(straight, until), world);
  assert.deepEqual(stepWorld(gathering, WATCH_TICKS + 1), world);
  assert.deepEqual(stepWorld(watching), world);
  // 以前は入眠を記録せずに眠りに戻っていたため、行動そのものも追う。
  for (let i = 0; i < 100; i++) {
    stepWorld(world);
    assert.ok([a, b].every(p => p.character.intent !== 'sleep'));
  }
  assert.equal(sleepEvents().length, 2);
});

test('片方の親だけが眠っていた場合は、その親だけに起床を記録する', () => {
  const w = stepWorld(pair(), firstBirthDelay - BIRTH_TICKS - 1);
  const [awake, asleep] = w.characters;
  const slept = asleep.character.actionTicks;
  Object.assign(awake.character, { action: 'explore', intent: 'explore', actionTicks: 0 });
  stepWorld(w);
  assert.deepEqual(w.population.birth.sleepTicks, [null, slept + 1]);
  stepWorld(w, BIRTH_TICKS);
  assert.equal(w.population.births, 1);
  assert.deepEqual(w.diary.filter(e => e.type === 'wake' && e.tick === w.tick).map(e => e.actorId), [asleep.id]);
});

test('朝に休養中だった親も昼に子を迎えられ、食料調査の合間の誕生を再開できる', () => {
  const w = pair();
  const due = 2 * DAY + 620; // 12時12分
  const before = w.population.rngState;
  for (const { character: c } of w.characters) {
    Object.assign(c, { action: 'sunbathe', intent: 'sunbathe', target: { x: c.x, y: c.y }, path: [], actionTicks: 1 });
  }
  w.characters[0].restUntil = due;
  // 場所と体調を同じにして、前の機会と休養が明ける機会を比べる。
  w.tick = due - DAY / 24 - BIRTH_TICKS;
  updatePopulation(w);
  assert.ok(!w.population.birth);
  assert.equal(w.population.rngState, before);
  w.tick = due - BIRTH_TICKS;
  updatePopulation(w);
  assert.deepEqual(w.population.birth.sleepTicks, [null, null]);
  const restored = resume(w);
  stepWorld(w, BIRTH_TICKS);
  assert.deepEqual(stepWorld(restored, BIRTH_TICKS), w);
  assert.equal(w.characters[2].bornTick, due);
  assert.equal(w.population.lastAddition, due);
  assert.ok(!w.diary.some(e => e.type === 'wake' && e.tick === due));
  assert.deepEqual(stepWorld(resume(w), WATCH_TICKS), stepWorld(w, WATCH_TICKS));
});

test('誕生の機会はたねと日付で変わり、夜間は光を集めない', () => {
  const w = pair();
  function times(world, day) {
    return Array.from({ length: DAY }, (_, offset) => offset)
      .filter(offset => birthOpportunity(world, day * DAY + offset));
  }
  const schedule = times(w, 2);
  assert.notDeepEqual(schedule, times(w, 3));
  assert.notDeepEqual(schedule, times({ config: { seed: 'ほかの庭' } }, 2));
  assert.ok(schedule.some(t => t > 11 * DAY / 24));
  assert.ok(schedule.every(t => t >= BIRTH_TICKS && t + WATCH_TICKS < 14 * DAY / 24));
  assert.deepEqual(times(resume(w), 2), schedule);
});

test('以前の庭で朝6時の誕生に向けて光を集めていた親も保存時の予定どおり子を迎える', () => {
  const w = stepWorld(pair(), DAY - BIRTH_TICKS);
  w.population.birth = { started: w.tick, parents: [1, 2], childId: null,
    spot: { x: w.nest.x, y: w.nest.y - 1 }, sleepTicks: w.characters.map(a => a.character.actionTicks) };
  for (const parent of w.characters) beginBirthAction(actorView(w, parent), 'giveBirth');
  const restored = stepWorld(resume(w), BIRTH_TICKS);
  assert.equal(restored.characters[2].bornTick, 2 * DAY);
  assert.deepEqual(stepWorld(resume(restored), WATCH_TICKS), stepWorld(w, BIRTH_TICKS + WATCH_TICKS));
});

test('出産の中断では分配も記録もせず、誕生後に親子が欠けたら見守りだけを終える', () => {
  const w = stepWorld(pair(), firstBirthDelay - 1);
  const rngState = w.population.rngState;
  const [a, b] = w.characters;
  const watching = stepWorld(structuredClone(w));
  a.character.light = 10;
  const energy = b.character.energy, light = b.character.light;
  stepWorld(w);
  assert.equal(w.population.birth, undefined);
  assert.equal(w.population.rngState, rngState);
  assert.equal(w.characters.length, 2);
  assert.equal(w.population.births, 0);
  assert.equal(a.restUntil + b.restUntil, 0);
  assert.ok(b.character.energy >= energy && b.character.light >= light - .01);
  assert.ok([a, b].every(p => p.character.action === 'sleep'));
  assert.ok(!w.diary.some(e => e.tick === w.tick && e.type === 'wake'));
  assert.ok(!w.diary.some(e => e.type === 'birth'));
  assert.deepEqual(validateWorld(w), { ok: true });
  const child = watching.characters.at(-1);
  child.ageTicks = child.lifespan - 1;
  stepWorld(watching);
  assert.equal(watching.population.birth, undefined);
  assert.equal(watching.population.births, 1);
  assert.ok(watching.characters.every(p => p.restUntil > watching.tick));
  assert.ok(watching.characters.every(p => p.character.action !== 'sleep' && p.character.intent !== 'sleep'));
  assert.deepEqual(validateWorld(watching), { ok: true });
});

test('光を集めていた場所に水がたまると、別の場所に産み直さずに出産を中断する', () => {
  const w = stepWorld(pair(), firstBirthDelay - 1);
  const { spot } = w.population.birth;
  tileAt(w, spot.x, spot.y).puddle = 1;
  const before = w.population.rngState;
  stepWorld(w);
  assert.equal(w.population.birth, undefined);
  assert.equal(w.population.births, 0);
  assert.equal(w.population.rngState, before);
  assert.ok(w.characters.every(a => !a.restUntil));
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('見守り中に仲間が寝床を移したら見守りだけを終え、親子を保存できる', () => {
  const w = stepWorld(pair(), firstBirthDelay);
  const { childId } = w.population.birth;
  w.nest.x += 3;
  stepWorld(w);
  assert.equal(w.population.birth, undefined);
  assert.equal(w.population.births, 1);
  assert.equal(w.characters.at(-1).id, childId);
  assert.deepEqual(stepWorld(resume(w)), stepWorld(w));
});

test('出産・見守りの親、時刻、場所、行動、子の番号が矛盾した保存を拒む', () => {
  const w = stepWorld(pair(), firstBirthDelay - 2);
  const reject = mutate => {
    const broken = structuredClone(w);
    mutate(broken.population.birth, broken);
    assert.equal(validateWorld(broken).ok, false, String(mutate));
  };
  reject(b => b.parents[1] = b.parents[0]);
  reject(b => b.started--);
  reject(b => b.spot.x = 0);
  reject(b => b.childId = 3);
  reject((b, w) => w.character.actionTicks++);
  reject((b, w) => { delete w.population.birth; });
  stepWorld(w, 2);
  reject(b => b.parents.reverse());
  reject(b => b.childId = 1);
  reject(b => b.childId = null);
  reject((b, w) => w.characters.at(-1).bornTick--);
  assert.deepEqual(validateWorld(w), { ok: true });
});

test('同じ黄色の親からも大きめの変異で違う濃さの子が生まれ、再開後も色を保つ', () => {
  const world = stepWorld(pair(), firstBirthDelay - BIRTH_TICKS - 1);
  world.characters[1].traits.hue = world.characters[0].traits.hue;
  world.population.rngState = 77; // 初産が成立し、色合いの変異幅が大きい場合。
  const restored = resume(world);
  stepWorld(world, BIRTH_TICKS + 1);
  stepWorld(restored, BIRTH_TICKS + 1);
  const [a, b, child] = world.characters;
  assert.equal(a.traits.hue, b.traits.hue);
  assert.ok(Math.abs(child.traits.hue - a.traits.hue) > 0.1);
  assert.deepEqual(resume(restored), world);
});

test('先に光に還った親から孫まで、頬と体格の記録を保ったまま再開する', () => {
  const world = createWorld();
  stepWorld(world, 5 * DAY);
  assert.equal(world.characters[3].generation, 2);
  for (const actor of world.characters.slice(0, 2).reverse()) {
    actor.ageTicks = actor.lifespan - 1;
    stepWorld(world);
    assert.deepEqual(world.population.history.at(-1).traits.appearance, actor.traits.appearance);
  }
  assert.deepEqual(stepWorld(resume(world), 100), stepWorld(world, 100));
});

test('外見の欠落・未知の特徴・初代の変更は拒み、予備に記録された姿を保つ', () => {
  const world = pair();
  const visitor = world.characters[1];
  visitor.traits.appearance = { cheek: 'peach', size: 'small' };
  visitor.ageTicks = visitor.lifespan - 1;
  stepWorld(world);
  const backup = JSON.stringify(world);
  assert.deepEqual(loadWorld(memoryStorage({ primary: backup })).world, world);
  for (const corrupt of [
    (a, b) => { delete a.appearance; delete b.appearance; }, (a, b) => { b.appearance.mark = 'leaves'; },
    (a, b) => { delete b.appearance; }, a => { delete a.appearance; },
    (a, b) => { delete b.appearance.cheek; }, (a, b) => { b.appearance = null; },
    (a, b) => { delete b.appearance.size; }, (a, b) => { b.appearance.size = 'giant'; },
    (a, b) => { b.appearance.cheek = 'blue'; }, (a, b) => { b.hue = -1; },
    a => { a.appearance.cheek = 'honey'; }, a => { a.appearance.size = 'large'; }, a => { a.hue = 0; },
  ]) {
    const broken = structuredClone(world);
    corrupt(broken.characters[0].traits, broken.population.history[0].traits);
    const storage = memoryStorage({ primary: JSON.stringify(broken), backup });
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
