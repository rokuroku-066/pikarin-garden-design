import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { inheritAppearance } from '../../src/simulation/appearance.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { restoreWorld, validateWorld } from '../../src/persistence/storage.js';
import { inventionCaption, inventionSummary, tryInvention, updateInvention, validInvention } from '../../src/character/invention.js';
import { compose, learn, validSteps } from '../../src/character/invention-learning.js';

function garden(witness = false) {
  const world = createWorld();
  world.tick = 641;
  if (witness) {
    const actor = structuredClone(world.characters[0]);
    actor.id = world.population.nextId++;
    actor.origin = 'visitor';
    actor.traits.appearance = inheritAppearance(world.config.seed, actor.id);
    const c = actor.character;
    c.intent = c.action = 'sunbathe';
    c.target = { x: c.x, y: c.y };
    world.characters.push(actor);
    world.population.arrivals++;
  }
  updateInvention(world);
  return world;
}

function prepare(world, step, steps) {
  const row = world.invention.learners[0], c = world.character;
  row.task = { steps, step, index: 0, mode: 'invent', witnesses: [] };
  c.intent = c.action = 'invent';
  c.target = { x: c.x, y: c.y };
  row.lastTry = c.lastDecisionTick = c.lastLeisureTick = world.tick;
  return row;
}

test('小枝一束を拾い、歩いて並べる。運搬中の再開、雨の中断、不正な工程や所持品', () => {
  const w = garden(), c = w.character;
  const row = prepare(w, 'pick', ['line', 'dance']);
  const tile = tileAt(w, c.x, c.y);
  tile.twigs = .5;
  stepWorld(w, 12);
  assert.equal(row.task.step, 'carry');
  assert.equal(c.carrying, 'twig');
  assert.ok(Math.abs(tile.twigs - .34) < 1e-12);
  const result = restoreWorld(JSON.parse(JSON.stringify(w)));
  assert.equal(result.error, null);
  const stopped = structuredClone(w);
  stopped.weather = 'rain';
  stepWorld(stopped);
  assert.ok(Math.abs(tileAt(stopped, c.x, c.y).twigs - .5) < 1e-12);
  assert.equal(stopped.character.carrying, null);
  assert.equal(stopped.invention.learners[0].task, null);
  assert.equal(stopped.invention.learners[0].known.length, 0);
  assert.equal(stopped.invention.marks.length, 0);
  for (const change of [
    broken => { broken.invention.learners[0].task.step = 'dance'; },
    broken => { broken.invention.learners[0].task.steps = ['line', 'cross']; },
    broken => { broken.invention.learners[0].task.witnesses.push(1); },
    broken => { broken.character.carrying = null; },
    broken => { broken.invention.learners = []; },
  ]) {
    const broken = structuredClone(w);
    change(broken);
    assert.equal(validateWorld(broken).ok, false);
  }
  for (let i = 0; i < 90 && row.task; i++) {
    stepWorld(w);
    assert.ok(validInvention(w));
  }
  assert.equal(row.task, null);
  assert.equal(c.carrying, null);
  assert.equal(w.invention.marks.length, 1);
  assert.equal(w.invention.marks[0].shape, 'line');
  assert.deepEqual(row.known[0].steps, ['line', 'dance']);
  stepWorld(result.world, w.tick - result.world.tick);
  assert.deepEqual(w, result.world);
});

test('手順の中で補修した枝を二重に数えない。寿命で中断したときは手元の一束だけを返す', () => {
  const w = garden(), c = w.character, actor = w.characters[0];
  const row = prepare(w, 'pick', ['repair', 'sun']);
  const total = world => world.tiles.reduce((sum, tile) => sum + tile.twigs, 0);
  tileAt(w, c.x, c.y).twigs = .5;
  const before = total(w), nest = w.nest.twigs;
  stepWorld(w, 12);
  assert.equal(c.carrying, 'twig');
  assert.ok(Math.abs(before - total(w) - .16) < 1e-10);
  const interrupted = structuredClone(w);
  interrupted.characters[0].ageTicks = actor.lifespan - 1;
  stepWorld(interrupted);
  assert.equal(interrupted.invention.learners.length, 0);
  assert.ok(Math.abs(total(interrupted) - before) < 1e-10);
  for (let i = 0; i < 100 && row.task; i++) {
    stepWorld(w);
    assert.ok(validInvention(w));
  }
  assert.equal(w.stats.nestBuilds, 1);
  assert.ok(Math.abs(w.nest.twigs - nest - .16) < .001);
  assert.equal(c.carrying, null);
  assert.equal(row.known[0].wins, 1);
  assert.equal(validateWorld(w).ok, true);
});

test('合図で体内光を使い、最後まで見届けた子が手順を覚える。初めて見る動作と表示の不変', () => {
  const w = garden(true), actor = w.characters[1];
  const row = prepare(w, 'call', ['call', 'dance']);
  const before = w.character.light;
  stepWorld(w, 8);
  assert.ok(w.character.light < before - 1);
  assert.equal(w.invention.calls.length, 1);
  assert.equal(w.invention.learners[1].interest.kind, 'signal');
  assert.equal(row.task.step, 'dance');
  const snapshot = structuredClone(w);
  assert.match(inventionCaption(w, w.characters[0]), /回る/);
  assert.deepEqual(w, snapshot);
  snapshot.characters[1].character.action = snapshot.characters[1].character.intent = 'sleep';
  snapshot.characters[1].character.energy = 10;
  stepWorld(snapshot, 12);
  assert.equal(snapshot.invention.learners[1].known.length, 0);
  stepWorld(w, 12);
  const lesson = w.invention.learners[1].known[0];
  assert.equal(lesson.source, 1);
  assert.equal(lesson.wins, 0);
  assert.equal(row.known[0].wins, 1);
  assert.match(inventionSummary(w, actor), /1号/);
  assert.ok(validateWorld(w).ok);
  lesson.source = actor.id;
  assert.equal(validInvention(w), false);
});

test('自分が以前見た範囲の変化を比べ、実がなくなった木を見に行く', () => {
  const w = garden(), c = w.character, tree = w.trees[0], row = w.invention.learners[0];
  c.x = tree.x;
  c.y = tree.y;
  tree.fruit = 4;
  w.tick = 660;
  updateInvention(w);
  assert.equal(row.interest, null);
  tree.fruit = 0;
  w.tick += 60;
  updateInvention(w);
  assert.equal(row.interest.kind, 'fruit');
  assert.equal(row.interest.id, tree.id);
  const view = actorView(w, w.characters[0]);
  assert.equal(tryInvention(view, (world, intent, target) => {
    assert.equal(intent, 'invent');
    assert.equal(target.x, tree.x);
    assert.equal(target.y, tree.y);
    return true;
  }), true);
  assert.match(inventionCaption(w, w.characters[0]), /実がなくなった木/);
});

test('覚えた手順の改良、組み合わせ、反復、失伝。旧版では記憶を追加しない', () => {
  const w = garden(), row = w.invention.learners[0];
  for (const steps of [['dance', 'walk'], ['sun', 'glow']]) {
    learn(row, { steps, mode: 'invent' }, w.tick);
  }
  const results = new Set();
  for (let rngState = 1; rngState <= 120; rngState++) {
    const method = compose(row, [], ['walk', 'dance', 'sun', 'glow', 'line', 'repair'], { rngState });
    results.add(method.mode);
    assert.equal(validSteps(method.steps), true);
    if (method.mode === 'blend') {
      assert.ok(method.steps.some(step => ['dance', 'walk'].includes(step)));
      assert.ok(method.steps.some(step => ['sun', 'glow'].includes(step)));
    }
  }
  assert.deepEqual([...results].sort(), ['blend', 'change', 'invent', 'repeat']);
  w.tick += 4 * TICKS_PER_DAY;
  updateInvention(w);
  assert.equal(row.known.length, 0);
  w.simulationVersion = 63;
  delete w.invention;
  updateInvention(w);
  assert.equal(w.invention, undefined);
  assert.equal(validInvention(w), true);
});
