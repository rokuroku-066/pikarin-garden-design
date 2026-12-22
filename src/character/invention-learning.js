import { nextRandom, randomInt } from '../core/random.js';
import { NEARBY_RADIUS } from '../simulation/actors.js';
import { distance } from '../simulation/spatial.js';

export const usesTwig = step => ['line', 'cross', 'repair'].includes(step);
const same = (a, b) => a.length === b.length && a.every((step, i) => step === b[i]);
const known = (row, steps) => row.known.find(item => same(item.steps, steps));
const vocabulary = ['walk', 'dance', 'sun', 'glow', 'call', 'line', 'cross', 'repair'];
export const validSteps = steps => Array.isArray(steps) && steps.length >= 2 && steps.length <= 4
  && steps.every(step => vocabulary.includes(step)) && new Set(steps).size === steps.length
  && steps.filter(usesTwig).length <= 1;

// 一度に覚えておけるのは、今いちばん確かめたい変化だけ。
export function notice(world, actor, row, kind, id, place, strength) {
  const score = strength - distance(actor.character, place) / 6;
  const old = row.interest;
  if (old && score < old.score - (world.tick - old.tick) / 100) return;
  row.interest = { kind, id, x: place.x, y: place.y, tick: world.tick, score };
}

// 見渡した範囲が重なる場所だけを比較する。初めて来た場所で咲いている花は「変化」には含めない。
export function compareScene(world, actor, row) {
  const c = actor.character, old = row.scene;
  const visible = p => distance(c, p) <= NEARBY_RADIUS;
  const fruit = [];
  for (const tree of world.trees) {
    if (!visible(tree)) continue;
    const count = Math.floor(tree.fruit);
    if (count) fruit.push({ id: tree.id, count });
    else {
      const before = old?.fruit.find(item => item.id === tree.id);
      if (before) notice(world, actor, row, 'fruit', tree.id, tree, before.count + 1);
    }
  }
  const flowers = world.flowers.filter(f => f.phase === 'bloom' && visible(f));
  if (old) {
    const fresh = flowers.filter(f => distance(old, f) <= NEARBY_RADIUS && !old.bloom.includes(f.id));
    for (const f of fresh) notice(world, actor, row, 'flower', f.id, f, 1 + Math.min(4, fresh.length));
  }
  row.scene = { x: c.x, y: c.y, tick: world.tick, fruit, bloom: flowers.map(f => f.id) };
}

export function observeMethod(world, observer, row, maker, task) {
  if (!known(row, task.steps)) {
    notice(world, observer, row, 'gesture', maker.id, maker.character, 3);
  }
}

// 練習済みの手順をもう一度見ても、本人の成功回数やお手本は書き換えない。
export function learn(row, task, tick, teacher = null) {
  const previous = known(row, task.steps);
  if (previous && teacher) return false;
  if (previous) row.known.splice(row.known.indexOf(previous), 1);
  if (row.known.length === 4) {
    const weakest = row.known.reduce((a, b) => a.wins <= b.wins ? a : b);
    row.known.splice(row.known.indexOf(weakest), 1);
  }
  row.known.push({ steps: [...task.steps], tick, learned: previous?.learned ?? tick, source: teacher ?? previous?.source ?? null,
    mode: teacher ? 'imitate' : task.mode, wins: teacher ? 0 : (previous?.wins ?? 0) + 1 });
  return true;
}

export function discourage(row, task) {
  const previous = known(row, task.steps);
  if (!previous) return;
  // 失敗で過去の成功回数は消さない。次に試すときの重みだけを変える。
  previous.misses = (previous.misses ?? 0) + 1;
}

function pickWeighted(state, choices, weight) {
  let score = nextRandom(state) * choices.reduce((sum, item) => sum + weight(item), 0);
  return choices.find(item => (score -= weight(item)) < 0) ?? choices.at(-1);
}

// 使える動作から組み立て、道具の重複や元の手順と同じ組み合わせは退ける。
export function compose(row, peers, available, state) {
  const possible = steps => validSteps(steps) && steps.every(step => available.includes(step));
  const fresh = steps => possible(steps) && !known(row, steps);
  const methods = row.known.filter(item => possible(item.steps));
  const preference = item => (item.wins ? 1 + Math.min(3, item.wins) : 4) / (1 + (item.misses ?? 0));
  const base = methods.length ? pickWeighted(state, methods, preference) : null;
  const chance = nextRandom(state);
  if (base && chance < .32) {
    for (const other of methods) {
      if (base === other) continue;
      const head = base.steps.slice(0, 1 + randomInt(state, base.steps.length - 1));
      const tail = other.steps.slice(1 + randomInt(state, other.steps.length - 1));
      const steps = [...head, ...tail];
      if (fresh(steps)) return { steps, mode: 'blend' };
    }
  }
  if (base && chance < .52) {
    const steps = [...base.steps];
    const i = randomInt(state, steps.length);
    const alternatives = available.filter(step => !steps.includes(step));
    if (alternatives.length && nextRandom(state) < .7) steps[i] = alternatives[randomInt(state, alternatives.length)];
    else steps.push(...steps.splice(i, 1));
    if (fresh(steps)) return { steps, mode: 'change' };
  }
  if (base && chance < (row.pioneer ? .64 : .83)) {
    return { steps: [...base.steps], mode: base.wins ? 'repeat' : 'imitate' };
  }
  const uncommon = step => 1 / (1 + peers.filter(item => item.steps.includes(step)).length);
  const length = 2 + randomInt(state, 3), steps = [];
  while (steps.length < length) {
    const choices = available.filter(step => !steps.includes(step) && (!usesTwig(step) || !steps.some(usesTwig)));
    if (!choices.length) break;
    steps.push(row.pioneer ? pickWeighted(state, choices, uncommon) : choices[randomInt(state, choices.length)]);
  }
  const previous = known(row, steps);
  return { steps, mode: previous ? previous.wins ? 'repeat' : 'imitate' : 'invent' };
}
