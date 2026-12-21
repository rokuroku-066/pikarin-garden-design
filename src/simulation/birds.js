import { MAX_SEEDS, MAX_TREES, TICKS_PER_DAY } from '../core/config.js';
import { hashString } from '../core/random.js';
import { canPlant } from '../progression/lineage.js';
import { bushCrowdsPoint } from './bushes.js';
import { recordEventAt } from './events.js';
import { inheritHeritage } from './heritage.js';
import { distance, tileAt } from './spatial.js';
import { daylight } from './time.js';
import { prepareTreeSpace, seedHasTreeSpace } from './tree-spacing.js';

const PERCH_TICKS = 32;
const WATCH_TICKS = 12;
const SPEED = 0.16;
const OPEN_SPACE = 10;
export const birdExitX = (world, x) => x < world.width / 2 ? -3 : world.width + 2;

function hasFruit(tree) {
  return tree && !tree.dormant && tree.growth >= 0.8 && tree.fruit >= 2
    && tree.branches?.some(branch => branch.parent === -1 && branch.length >= 0.7);
}

function arrive(world) {
  // 朝に一度、近くで実が余っている木を探す。採った後も最低一つは木に残す。
  if (world.tick % TICKS_PER_DAY !== 200 || world.weather === 'rain' || daylight(world) <= 0) return;
  const c = world.character ?? world.nest;
  const tree = world.trees.filter(hasFruit).sort((a, b) => distance(c, a) - distance(c, b) || a.id - b.id)[0];
  if (!tree) return;
  world.bird = {
    phase: 'arrive', treeId: tree.id, x: birdExitX(world, tree.x), y: tree.y,
    target: { x: tree.x, y: tree.y }, rest: 0, heritage: null, watchUntil: 0,
  };
}

function leave(world, bird) {
  bird.phase = 'leave';
  bird.target = { x: birdExitX(world, bird.x), y: bird.y };
  bird.rest = 0;
  bird.watchUntil = 0;
  delete bird.watcherId;
}

function fly(bird) {
  const dx = bird.target.x - bird.x, dy = bird.target.y - bird.y;
  const range = Math.hypot(dx, dy);
  if (range <= SPEED) {
    Object.assign(bird, bird.target);
    return true;
  }
  bird.x += SPEED * dx / range;
  bird.y += SPEED * dy / range;
  return false;
}

function suitable(world, point, space) {
  const tile = tileAt(world, point.x, point.y);
  return tile?.moisture >= 0.24 && tile.moisture <= 0.88 && tile.fertility > 0.24 && tile.shade < 0.7
    && !tile.stone
    && canPlant(world, point, 'tree') && !bushCrowdsPoint(world, point) && seedHasTreeSpace(point, tile, space)
    && !world.flowerSeeds.some(seed => !seed.flight && !distance(seed, point));
}

function seedSite(world, tree) {
  if (world.seeds.length >= MAX_SEEDS || world.trees.length >= MAX_TREES) return null;
  const space = prepareTreeSpace(world.trees);
  const sites = [];
  const local = world.simulationVersion < 62;
  let bestRoom = 0;
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      const point = { x, y };
      if (local && distance(tree, point) > 10) continue;
      if (!suitable(world, point, space)) continue;
      // 木立から十分離れたら同点にし、庭の隅だけに種が集まるのを避ける。
      const room = local ? 0 : space.reduce((gap, other) => Math.min(gap, distance(point, other)), OPEN_SPACE);
      if (room > bestRoom) {
        bestRoom = room;
        sites.length = 0;
      }
      if (room === bestRoom) sites.push(point);
    }
  }
  if (!sites.length) return null;
  const choice = hashString(`${world.config.seed}:bird:${tree.id}:${world.tick}`);
  return sites[choice % sites.length];
}

export function updateBird(world) {
  const bird = world.bird;
  if (!bird) return arrive(world);
  if (bird.phase === 'leave') {
    if (fly(bird)) world.bird = null;
    return;
  }
  if (bird.phase === 'carry') {
    if (!fly(bird)) return;
    // 飛行中の種まきや新しい芽を上書きしない。着地できなければ実を持って帰る。
    if (world.seeds.length < MAX_SEEDS && suitable(world, bird.target, prepareTreeSpace(world.trees))) {
      world.seeds.push({ ...bird.target, age: 0, parents: [bird.treeId], heritage: bird.heritage });
      bird.heritage = null;
      recordEventAt(world, 'bird-seed', '小鳥が運んだ木の実から、種がひとつ落ちた。', bird, bird);
    }
    return leave(world, bird);
  }
  const tree = world.trees.find(item => item.id === bird.treeId);
  if (!hasFruit(tree) || world.weather === 'rain' || daylight(world) <= 0) return leave(world, bird);
  if (bird.phase === 'arrive') {
    if (fly(bird)) {
      bird.phase = 'perch';
      bird.rest = PERCH_TICKS;
      recordEventAt(world, 'bird-perch', '小鳥が木の枝で羽を休めた。', tree, bird);
    }
    return;
  }
  bird.rest -= 1;
  if (bird.rest > 0) return;
  const site = seedSite(world, tree);
  if (!site) return leave(world, bird);
  tree.fruit -= 1;
  bird.heritage = inheritHeritage(world, tree);
  bird.target = site;
  bird.phase = 'carry';
}

export function watchingBird(world) {
  const bird = world.bird;
  return bird?.phase === 'carry' && bird.watchUntil > world.tick
    && (bird.watcherId == null || bird.watcherId === (world.actor ?? world.characters?.[0])?.id);
}

// 探索と散歩の途中だけ足を止める。目的地と経路はそのまま、見送りの後に続きを歩く。
export function watchBird(world, needsCare) {
  const bird = world.bird, c = world.character;
  if (bird?.phase !== 'carry') return false;
  const watcherId = world.actor?.id ?? world.characters?.[0]?.id;
  if (bird.watcherId !== undefined && bird.watcherId !== watcherId) return false;
  const free = c.intent === 'explore' || world.social?.task?.kind === 'stroll';
  if (!free || c.carrying || world.social?.response || needsCare(world) || distance(c, bird) > 5) {
    if (bird.watchUntil > world.tick) bird.watchUntil = world.tick;
    return false;
  }
  if (!bird.watchUntil) {
    if (watcherId !== undefined) bird.watcherId = watcherId;
    bird.watchUntil = world.tick + WATCH_TICKS;
    recordEventAt(world, 'bird-watch', '木の実をくわえた小鳥を見送った。', c, bird);
  }
  if (world.tick >= bird.watchUntil) return false;
  c.facing = Math.abs(bird.x - c.x) < 0.5 ? 'back' : bird.x > c.x ? 'right' : 'left';
  return true;
}

export function validBird(world, validHeritage) {
  const b = world.bird;
  if (b === null) return true;
  if (b?.watcherId !== undefined && (b.phase !== 'carry' || !Number.isSafeInteger(b.watcherId)
    || b.watcherId < 1 || b.watcherId >= world.population.nextId)) return false;
  if (!b || !Number.isSafeInteger(b.treeId) || b.treeId < 0 || b.treeId >= world.nextTreeId
    || !Number.isFinite(b.x) || b.x < -3 || b.x > world.width + 2
    || !Number.isFinite(b.y) || b.y < 0 || b.y >= world.height
    || !Number.isSafeInteger(b.watchUntil) || b.watchUntil < 0 || b.watchUntil > world.tick + WATCH_TICKS
    || !Number.isInteger(b.rest) || !b.target || !Number.isInteger(b.target.x)) return false;
  if (b.phase !== 'carry' && b.watchUntil !== 0) return false;
  if (b.phase !== 'perch' && b.rest !== 0) return false;
  if (b.heritage !== null && !validHeritage(b.heritage, false)) return false;
  if (b.phase === 'leave') return b.target.y === b.y && b.target.x === birdExitX(world, b.x);
  if (!Number.isInteger(b.target.y) || tileAt(world, b.target.x, b.target.y)?.terrain !== 'land') return false;
  if (b.phase === 'carry') return b.heritage !== null;
  if (b.heritage !== null || b.y !== b.target.y) return false;
  // 到着後に木が伐られた場合は次の更新で飛び去る。
  const tree = world.trees.find(item => item.id === b.treeId);
  if (tree && distance(tree, b.target)) return false;
  return b.phase === 'arrive' || (b.phase === 'perch' && b.rest > 0 && b.rest <= PERCH_TICKS && b.x === b.target.x);
}
