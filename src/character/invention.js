import { hashString, nextRandom } from '../core/random.js';
import { MAX_FRUIT, TICKS_PER_DAY, NEST_MATERIAL_CAPACITY } from '../core/config.js';
import { actorView, isClaimed, NEARBY_RADIUS, stageOf } from '../simulation/actors.js';
import { recordEventAt } from '../simulation/events.js';
import { materialProfile } from '../simulation/heritage.js';
import { baseNestMaterials } from '../simulation/nest-furnishing.js';
import { updateNestComfort } from '../simulation/homes.js';
import { flowerPreference } from '../simulation/coevolution.js';
import { daylight, dayInfo } from '../simulation/time.js';
import { distance, findPath, isWalkable, tileAt } from '../simulation/spatial.js';
import { LEAF_BUNDLE as BUNDLE } from './plant-leaves.js';
import { sunbathGain } from './sunlight.js';
import { plantingPlan } from './social-plans.js';
import { isNestBuildingPoint, nestBuildingPlan } from './nest-work.js';
import { SHARE_LIGHT_TICKS, lightSharingPlans, canContinueLightSharing, completeLightSharing } from './flower-light.js';
import { rememberFlower, flowerViewingPoints } from './flower-memory.js';
import { compareScene, compose, discourage, learn, notice, observeMethod, usesTwig, validSteps } from './invention-learning.js';

const MARK_LIMIT = 16;
const CALL_LENGTH = 60;
const RETENTION = TICKS_PER_DAY * 4;
const enabled = world => world.simulationVersion >= 64;
const pioneer = (world, actor) => hashString(world.config.seed + ':pioneer:' + actor.id) % 9 === 0;
const learner = (world, actor) => actor && enabled(world) && world.invention?.learners.find(row => row.id === actor.id);
const labels = {
  walk: '道を探す', dance: '回る', sun: '日を浴びる', call: '光で呼ぶ', glow: '花に光を分ける',
  pick: '小枝を拾う', carry: '小枝を運ぶ', line: '小枝を並べる', cross: '小枝を組む', repair: '寝床を直す',
};
const interests = { fruit: '実がなくなった木', flower: '新しく咲いた花', signal: '光で呼んだ仲間', gesture: '仲間の見慣れない動き' };
const modes = { invent: '思いついた', repeat: '覚えた', imitate: 'まねした', change: '工夫した', blend: '組み合わせた' };
const describe = steps => steps.map(key => labels[key]).join(' → ');
const work = { watch: 12, walk: 6, dance: 12, sun: 24, call: 8, glow: SHARE_LIGHT_TICKS, pick: 12, carry: 1,
  line: 12, cross: 12, repair: 24 };
const point = p => ({ x: p.x, y: p.y });
const alive = (world, id) => world.characters.find(a => a.id === id);
const spareTwigs = world => distance(world.character, world.nest) <= 6 && baseNestMaterials(world.nest).twigs >= 4 * BUNDLE;
const audience = world => world.characters.filter(other => other !== world.actor
  && other.character.action !== 'sleep' && distance(world.character, other.character) <= NEARBY_RADIUS);
const safe = world => world.weather !== 'rain' && dayInfo(world).phase !== '夜' && daylight(world) > 0
  && world.character.hunger < 48 && world.character.energy >= 40 && world.character.light >= 48
  && !world.social.task && !world.social.response && world.social.invitationUntil <= world.tick
  && !world.group?.split?.builders.includes(world.actor.id);

export function initializeInvention(world) {
  if (enabled(world)) world.invention = { learners: [], marks: [], calls: [] };
}

export function inventionPlaceScore(world, p, tile) {
  const row = learner(world, world.actor);
  if (!row) return 0;
  const quiet = row.pioneer ? 1.5 / (1 + tile.visits) : 0;
  const marker = world.invention.marks.some(m => distance(m, p) <= 1 && distance(world.character, m) <= 6);
  return quiet + (marker && !row.pioneer ? 1.8 : 0);
}

function localSites(world, pick = false, place = false) {
  const c = world.character, options = [];
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const d = Math.abs(dx) + Math.abs(dy);
    if (d > 4 || (!pick && d < 2)) continue;
    const p = { x: c.x + dx, y: c.y + dy };
    const tile = tileAt(world, p.x, p.y);
    if (tile?.terrain !== 'land' || tile.puddle > .25) continue;
    if (pick) {
      if (tile.twigs < BUNDLE || isClaimed(world, 'gather', p) || isClaimed(world, 'invent', p)) continue;
      options.push({ ...p, score: -d });
      continue;
    }
    if (place && (tile.twigs > 1 - BUNDLE || distance(p, world.nest) < 2
      || world.invention.marks.some(m => !distance(m, p)))) continue;
    const score = inventionPlaceScore(world, p, tile) + (place ? tile.wear : tile.grass) - d * .08;
    options.push({ ...p, score });
  }
  return options.sort((a, b) => b.score - a.score);
}

function subject(world, watch) {
  if (watch.kind === 'fruit') return world.trees.find(t => t.id === watch.id && t.fruit < 1);
  if (watch.kind === 'flower') return world.flowers.find(f => f.id === watch.id && f.phase === 'bloom');
  const other = alive(world, watch.id)?.character;
  return other && other.action !== 'sleep' && distance(other, watch) <= NEARBY_RADIUS ? other : null;
}

function approach(world, start, sites) {
  for (const site of sites) {
    const path = findPath(world, world.character, site);
    if (path && path.length <= 8 && start(world, 'invent', site, path)) return true;
  }
  return false;
}

function beginStep(world, start, task) {
  const { step, steps, index, watch } = task;
  const c = world.character;
  if (watch) {
    const target = subject(world, watch);
    if (!target) return false;
    const sites = watch.kind === 'flower' ? flowerViewingPoints(target) : [watch];
    return approach(world, start, sites);
  }
  if (step === 'glow') {
    const flowers = world.flowers.filter(f => distance(c, f) <= 5)
      .sort((a, b) => flowerPreference(world, b) - flowerPreference(world, a));
    for (const flower of flowers) {
      const site = lightSharingPlans(world, flower)[0];
      if (!site || !start(world, 'shareLight', site, site.path)) continue;
      c.lightTarget = { ...point(flower), id: flower.id };
      return true;
    }
    return false;
  }
  if (step === 'sun') {
    const sites = [point(c), ...localSites(world)].filter(p => sunbathGain(world, p) > 0)
      .sort((a, b) => sunbathGain(world, b) - sunbathGain(world, a));
    return sites.some(site => start(world, 'sunbathe', site));
  }
  if (step === 'carry' && steps[index] === 'repair') {
    const plan = nestBuildingPlan(world);
    return !!plan && plan.path.length <= 12 && start(world, 'invent', plan.target, plan.path);
  }
  if (['pick', 'walk', 'carry'].includes(step)) {
    if (approach(world, start, localSites(world, step === 'pick', step === 'carry'))) return true;
    if (step !== 'pick' || steps[index] === 'repair' || !spareTwigs(world)) return false;
    task.fromNest = true;
    return approach(world, start, [world.nest]);
  }
  return start(world, 'invent', c);
}

export function tryInvention(world, start) {
  const row = learner(world, world.actor), c = world.character;
  if (!row || row.task || c.carrying || world.treasures.viewing || !safe(world)
    || c.hunger >= 40 || c.energy < 55 || c.light < 55 || world.actor.stress >= .4) return false;
  if (world.flowerSeeds.length && plantingPlan(world)) return false;
  const state = { rngState: hashString(world.config.seed + ':trial:' + row.id + ':' + world.tick) };
  const interest = row.interest;
  let task;
  if (interest && world.tick - row.lastStudy >= 100 && nextRandom(state) < interest.score * .22) {
    row.interest = null;
    row.lastStudy = world.tick;
    task = { watch: interest, step: 'watch' };
  } else {
    if (world.tick - row.lastTry < (row.pioneer ? 410 : 620) || world.tick - c.lastLeisureTick < 120
      || nextRandom(state) > (row.pioneer ? .7 : .38)) return false;
    const others = audience(world);
    const choices = ['walk', 'dance'];
    if (c.light < 96) choices.push('sun');
    if (others.length) choices.push('call');
    if (world.flowers.some(f => lightSharingPlans(world, f).length)) choices.push('glow');
    const ground = stageOf(world.actor) === 'adult' && localSites(world, true).length;
    if (ground || (stageOf(world.actor) === 'adult' && spareTwigs(world))) {
      choices.push('line', 'cross');
      if (ground && distance(c, world.nest) <= 6 && world.nest.twigs <= NEST_MATERIAL_CAPACITY - BUNDLE) choices.push('repair');
    }
    const nearby = others.flatMap(actor => learner(world, actor)?.known ?? []);
    const method = compose(row, nearby, choices, state);
    row.lastTry = world.tick;
    task = { ...method, step: usesTwig(method.steps[0]) ? 'pick' : method.steps[0], index: 0, witnesses: [] };
  }
  if (!beginStep(world, start, task)) return false;
  row.task = task;
  c.lastLeisureTick = world.tick;
  return true;
}

function completeStep(world, task, { returnMaterial, repairHome }) {
  const { tick, character: c, invention } = world;
  const tile = tileAt(world, c.x, c.y);
  switch (task.step) {
    case 'watch': {
      const target = subject(world, task.watch);
      if (!target || distance(c, target) > NEARBY_RADIUS) return false;
      if (task.watch.kind === 'flower') rememberFlower(world, target);
      world.stats.inspections++;
      recordEventAt(world, 'investigate', interests[task.watch.kind] + 'を近くで確かめた。', target);
      break;
    }
    case 'pick': {
      if (c.carrying || (task.fromNest ? distance(c, world.nest) || !spareTwigs(world) : tile.twigs < BUNDLE)) return false;
      const source = task.fromNest ? world.nest : tile;
      c.materialKind = c.carrying = 'twig';
      c.carryingFrom = point(c);
      c.carriedTraits = materialProfile(source);
      source.twigs -= BUNDLE;
      if (task.fromNest) {
        updateNestComfort(world);
        delete task.fromNest;
      } else world.stats.materialsGathered++;
      break;
    }
    case 'line':
    case 'cross':
      if (c.carrying !== 'twig' || tile.twigs > 1 - BUNDLE || invention.marks.some(m => !distance(m, c))) return false;
      returnMaterial(world);
      invention.marks.push({ ...point(c), id: world.actor.id, tick, shape: task.step });
      if (invention.marks.length > MARK_LIMIT) invention.marks.shift();
      recordEventAt(world, 'twig-mark', '小枝を' + (task.step === 'line' ? '並べて' : '交差させて') + '道の目印を作った。', c);
      break;
    case 'repair':
      return repairHome(world);
    case 'glow':
      return !!completeLightSharing(world);
    case 'sun':
      return c.sunbathGain > 0;
    case 'call': {
      const others = audience(world);
      if (!others.length) return false;
      c.light--;
      invention.calls.push({ ...point(c), id: world.actor.id, tick });
      for (const observer of others) {
        const row = learner(world, observer);
        if (row) notice(world, observer, row, 'signal', world.actor.id, c, 5);
      }
      break;
    }
  }
  return true;
}

function advance(world, task, start) {
  if (task.step === 'pick') task.step = 'carry';
  else if (task.step === 'carry') task.step = task.steps[task.index];
  else {
    const step = task.steps[++task.index];
    task.step = usesTwig(step) ? 'pick' : step;
  }
  return beginStep(world, start, task);
}

// 各工程が実際に終わった時点で、起きて近くにいた子を絞り込む。
function witness(world, task) {
  const others = audience(world);
  if (!task.index && task.step !== 'carry' && !usesTwig(task.step)) {
    task.witnesses = others.map(a => a.id);
    for (const other of others) {
      const row = learner(world, other);
      if (row) observeMethod(world, other, row, world.actor, task);
    }
  } else task.witnesses = task.witnesses.filter(id => others.some(a => a.id === id));
}

// true は移動・作業中、false は中断、null は全工程の成功。
function perform(world, task, helpers) {
  const c = world.character, { step } = task;
  if (!safe(world) || !c.target || (step === 'watch' && !subject(world, task.watch))
    || (step === 'glow' && !canContinueLightSharing(world))
    || (step === 'repair' && !isNestBuildingPoint(world, c))) return false;
  if (c.path.length) {
    helpers.move(world);
    return !!c.target;
  }
  if (distance(c, c.target)) return false;
  if (step === 'dance') c.facing = ['left', 'back', 'right', 'front'][Math.floor((c.actionTicks - 1) / 3)];
  if (step === 'glow') c.facing = c.lightTarget.x > c.x ? 'right' : 'left';
  if (c.actionTicks < work[step]) return true;
  if (!completeStep(world, task, helpers)) return false;
  if (!task.watch) {
    witness(world, task);
    if (step !== task.steps[task.index] || task.index < task.steps.length - 1) return advance(world, task, helpers.start);
    const row = learner(world, world.actor);
    learn(row, task, world.tick);
    row.demonstration = { steps: task.steps, witnesses: task.witnesses };
    recordEventAt(world, 'invention', modes[task.mode] + '手順で「' + describe(task.steps) + '」ができた。', c);
  }
  return null;
}

export function stepInvention(world, helpers) {
  const row = learner(world, world.actor), task = row?.task;
  if (!task) return false;
  const pending = perform(world, task, helpers);
  if (pending) return true;
  if (pending === false) {
    helpers.returnMaterial(world);
    if (!task.watch) discourage(row, task);
  }
  row.task = null;
  helpers.finish(world.character);
  world.character.intent = 'explore';
  world.character.action = 'rest';
  return true;
}

export function inventionCaption(world, actor) {
  const row = learner(world, actor);
  if (!row) return '';
  const { task } = row;
  if (task?.watch) return interests[task.watch.kind] + 'が気になるよ';
  if (task) return modes[task.mode] + '手順で' + labels[task.step] + 'よ（'
    + (task.index + 1) + '/' + task.steps.length + '）';
  const last = row.known.at(-1);
  return last && world.tick - last.tick < 24
    ? last.wins ? '最後までできたよ！' : last.source + '号の手順を見て覚えたよ' : '';
}

export function inventionSummary(world, actor) {
  const row = learner(world, actor);
  if (!row) return '';
  const last = row.known.at(-1);
  const trait = row.pioneer ? 'みんなと違うことを試すのが好き。' : '';
  if (!last) return trait;
  const method = '「' + describe(last.steps) + '」';
  if (!last.wins) return trait + last.source + '号を見て' + method + 'を覚えた。';
  const how = last.source ? last.source + '号をまねて' : modes[last.mode] + '手順';
  return trait + how + method + 'に' + last.wins + '回成功。';
}

export function updateInvention(world) {
  if (!enabled(world)) return;
  const { invention, tick, characters } = world;
  const lives = item => characters.some(actor => actor.id === item.id);
  if (invention.learners.length > characters.length || world.population.history.at(-1)?.deathTick === tick) {
    invention.learners = invention.learners.filter(lives);
  }
  if (invention.marks.length) invention.marks = invention.marks.filter(mark =>
    tick - mark.tick < RETENTION && tileAt(world, mark.x, mark.y).twigs >= .08);
  if (invention.calls.length) invention.calls = invention.calls.filter(call => tick - call.tick < CALL_LENGTH && lives(call));
  for (const actor of characters) {
    if (!learner(world, actor)) invention.learners.push({ id: actor.id, pioneer: pioneer(world, actor),
      lastTry: actor.bornTick, lastStudy: actor.bornTick, scene: null, interest: null, task: null, known: [] });
  }
  for (const row of invention.learners) {
    const actor = alive(world, row.id);
    if (row.known.length && tick - row.known[0].tick >= RETENTION) {
      row.known = row.known.filter(method => tick - method.tick < RETENTION);
    }
    if (row.task?.witnesses && world.population.history.at(-1)?.deathTick === tick) {
      row.task.witnesses = row.task.witnesses.filter(id => alive(world, id));
    }
    if (row.interest && tick - row.interest.tick >= (row.interest.kind === 'signal' ? CALL_LENGTH : 240)) {
      row.interest = null;
    }
    if (tick % 60 === 0 && actor.character.action !== 'sleep') compareScene(world, actor, row);
    if (!row.demonstration) continue;
    for (const id of row.demonstration.witnesses) {
      const other = alive(world, id);
      if (!other || !learn(learner(world, other), row.demonstration, tick, row.id)) continue;
      recordEventAt(actorView(world, other), 'learn-method', row.id + '号を見て「'
        + describe(row.demonstration.steps) + '」の手順を覚えた。', other.character);
    }
    delete row.demonstration;
  }
}

function validTask(row, c, watch, person) {
  const task = row.task;
  if (task === null) return c.intent !== 'invent' && c.action !== 'invent';
  if (!task || !Object.hasOwn(work, task.step) || !c.target
    || c.intent !== (task.step === 'glow' ? 'shareLight' : task.step === 'sun' ? 'sunbathe' : 'invent')
    || c.action !== (c.path.length ? 'walk' : c.intent)
    || (!c.path.length && c.actionTicks >= work[task.step])
    || distance(c.target, c.path.at(-1) ?? c) || c.inspectKind !== null || c.gatherSource !== null) return false;
  const carrying = task.step === 'carry' || usesTwig(task.step);
  if (carrying ? c.carrying !== 'twig' || !c.carryingFrom || !c.carriedTraits || c.materialKind !== 'twig'
    : c.carrying || c.carryingFrom || c.carriedTraits || c.materialKind) return false;
  if (task.step === 'watch') {
    if (!watch(task.watch) || task.watch.tick > row.lastStudy || row.lastStudy !== c.lastDecisionTick
      || task.steps || task.witnesses || task.fromNest) return false;
    const sites = task.watch.kind === 'flower' ? flowerViewingPoints(task.watch) : [task.watch];
    return sites.some(p => !distance(p, c.target));
  }
  if (task.watch || !validSteps(task.steps) || !Object.hasOwn(modes, task.mode)
    || !Number.isInteger(task.index) || task.index < 0 || task.index >= task.steps.length
    || row.lastTry > c.lastDecisionTick || !Array.isArray(task.witnesses)
    || new Set(task.witnesses).size !== task.witnesses.length
    || !task.witnesses.every(id => id !== row.id && person(id))) return false;
  const step = task.steps[task.index];
  if (task.fromNest !== undefined && (task.fromNest !== true || task.step !== 'pick' || step === 'repair')) return false;
  if (!task.index && !carrying && task.witnesses.length) return false;
  if (c.path.length && (usesTwig(task.step) || task.step === 'dance' || task.step === 'call')) return false;
  return task.step === step || (usesTwig(step) && ['pick', 'carry'].includes(task.step));
}

export function validInvention(world) {
  if (!enabled(world)) return true;
  const data = world.invention;
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const past = tick => count(tick) && tick <= world.tick;
  const person = (id, tick) => {
    const model = alive(world, id) ?? world.population.history.find(a => a.id === id);
    return model && tick >= model.bornTick && tick <= (model.deathTick ?? world.tick);
  };
  const place = p => Number.isInteger(p?.x) && Number.isInteger(p.y) && isWalkable(world, p.x, p.y);
  const distinct = (items, key) => Array.isArray(items) && new Set(items.map(item => item?.[key])).size === items.length;
  const tree = id => count(id) && id < world.nextTreeId;
  const flower = id => count(id) && id < world.nextFlowerId;
  if (!data || !distinct(data.learners, 'id') || !distinct(data.calls, 'id')
    || !Array.isArray(data.marks) || data.marks.length > MARK_LIMIT) return false;
  if (!data.marks.every((p, i) => place(p) && person(p.id, p.tick) && past(p.tick) && world.tick - p.tick < RETENTION
    && tileAt(world, p.x, p.y).twigs >= .08
    && ['line', 'cross'].includes(p.shape) && data.marks.every((q, j) => i === j || (q && distance(p, q))))) return false;
  if (!data.calls.every(p => place(p) && past(p.tick) && world.tick - p.tick < CALL_LENGTH
    && alive(world, p.id)?.bornTick <= p.tick)) return false;
  if (world.characters.some(a => (a.character.intent === 'invent' || a.character.action === 'invent')
    && !data.learners.some(row => row?.id === a.id))) return false;
  return data.learners.every(row => {
    const actor = alive(world, row?.id);
    if (!actor || row.pioneer !== pioneer(world, actor) || row.demonstration !== undefined) return false;
    const lived = tick => past(tick) && tick >= actor.bornTick;
    const watch = item => place(item) && lived(item.tick) && Object.hasOwn(interests, item.kind)
      && Number.isFinite(item.score) && item.score > 0 && item.score <= 5
      && (item.kind === 'fruit' ? tree(item.id) : item.kind === 'flower' ? flower(item.id)
        : item.id !== row.id && person(item.id, item.tick));
    const scene = row.scene;
    if (scene !== null && (!place(scene) || !lived(scene.tick) || !distinct(scene.fruit, 'id')
      || !scene.fruit.every(item => tree(item?.id) && count(item.count) && item.count >= 1 && item.count <= MAX_FRUIT)
      || !Array.isArray(scene.bloom) || !scene.bloom.every(flower) || new Set(scene.bloom).size !== scene.bloom.length)) return false;
    if (!Array.isArray(row.known) || row.known.length > 4 || !row.known.every((method, i) =>
      validSteps(method?.steps) && Object.hasOwn(modes, method.mode) && lived(method.learned) && lived(method.tick)
      && method.tick >= method.learned && world.tick - method.tick < RETENTION && (!i || row.known[i - 1].tick <= method.tick)
      && count(method.wins) && count(method.misses ?? 0)
      && (method.source === null ? method.wins > 0 : method.source !== row.id && person(method.source, method.learned)))
      || new Set(row.known.map(m => m.steps.join())).size !== row.known.length) return false;
    return lived(row.lastTry) && lived(row.lastStudy) && (row.interest === null || watch(row.interest))
      && validTask(row, actor.character, watch, id => alive(world, id));
  });
}
