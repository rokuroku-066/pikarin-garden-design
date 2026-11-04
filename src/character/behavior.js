import { clamp, MAX_MEMORY, MAX_SEEDS } from '../core/config.js';
import { nextRandom, randomInt } from '../core/random.js';
import { recordEvent } from '../simulation/events.js';
import { daylight, dayInfo } from '../simulation/time.js';
import { distance, findPath, isWalkable, neighbors, tileAt } from '../simulation/spatial.js';
import { fadeExperiences, familiarity, rememberSuccess, rememberFailure } from './experience.js';

export function observe(world) {
  const character = world.character;
  const radius = world.config.personality === 'curious' ? 7 : 6;
  const treePositions = new Set(world.trees.map(tree => tree.y * world.width + tree.x));
  // 枯れた採集先も、近くを実際に観測してから記憶を更新する。
  for (const memory of character.memory) {
    if (distance(character, memory) <= radius
      && !treePositions.has(memory.y * world.width + memory.x)) {
      memory.fruit = 0;
      memory.lastSeen = world.tick;
    }
  }
  for (const tree of world.trees) {
    if (distance(character, tree) > radius) continue;
    let memory = character.memory.find(item => item.x === tree.x && item.y === tree.y);
    if (!memory) {
      memory = { x: tree.x, y: tree.y, lastSeen: world.tick, fruit: tree.fruit };
      character.memory.push(memory);
    }
    memory.lastSeen = world.tick;
    memory.fruit = tree.fruit;
  }
  if (character.memory.length > MAX_MEMORY) {
    character.memory.sort((a, b) => b.lastSeen - a.lastSeen);
    character.memory.length = MAX_MEMORY;
  }
}

function finish(character) {
  character.target = null;
  character.path = [];
  character.actionTicks = 0;
}

function start(world, intent, target) {
  const character = world.character;
  const path = findPath(world, character, target);
  if (path === null) return false;
  character.intent = intent;
  character.target = { x: target.x, y: target.y };
  character.path = path;
  character.actionTicks = 0;
  character.lastDecisionTick = world.tick;
  character.sunbathGain = 0;
  character.sunbathRecorded = false;
  character.action = path.length ? (intent === 'carry' ? 'carry' : 'walk')
    : intent === 'carry' ? 'eat' : intent;
  return true;
}

function eatingPlace(world) {
  const character = world.character;
  const candidates = [];
  const source = character.carryingFrom ?? character;
  const homePreference = (dayInfo(world).phase === '夜' ? 0.24 : 0)
    + (world.weather === 'rain' ? 0.16 : 0)
    + { curious: 0.015, balanced: 0.04, cautious: 0.09 }[world.config.personality];
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const center = attempt < 20 ? world.nest : source;
    const point = { x: center.x + randomInt(world, 11) - 5,
      y: center.y + randomInt(world, 11) - 5 };
    if (!isWalkable(world, point.x, point.y) || distance(point, center) < 2
      || distance(point, center) > 6 || distance(point, world.nest) < 2
      || distance(character, point) === 0) continue;
    const tile = tileAt(world, point.x, point.y);
    const room = Math.min(4, ...world.trees.map(tree => distance(point, tree)));
    const score = nextRandom(world) * 1.5 + tile.grass * 0.8 + tile.shade * 0.2
      + room * 0.18 - tile.wear * 0.8 - distance(point, character) * 0.12
      - distance(point, world.nest) * homePreference;
    candidates.push({ ...point, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const point of candidates) if (start(world, 'carry', point)) return;
  if (!start(world, 'carry', world.nest)) start(world, 'carry', character);
}

function findSun(world) {
  const character = world.character;
  const candidates = [];
  for (let dy = -6; dy <= 6; dy += 1) {
    for (let dx = -6; dx <= 6; dx += 1) {
      const point = { x: character.x + dx, y: character.y + dy };
      if (Math.abs(dx) + Math.abs(dy) > 7 || !isWalkable(world, point.x, point.y)) continue;
      const tile = tileAt(world, point.x, point.y);
      candidates.push({ ...point, score: (1 - tile.shade) * 6 - distance(character, point) * 0.2
        + tile.grass * 0.2 + familiarity(world, 'sunbathe', point) * 1.2 });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const candidate of candidates) if (start(world, 'sunbathe', candidate)) return true;
  return false;
}

function explore(world) {
  const character = world.character;
  const radius = { curious: 12, balanced: 9, cautious: 6 }[world.config.personality];
  const candidates = [];
  for (let attempt = 0; attempt < 36; attempt += 1) {
    const point = { x: character.x + randomInt(world, radius * 2 + 1) - radius,
      y: character.y + randomInt(world, radius * 2 + 1) - radius };
    if (!isWalkable(world, point.x, point.y) || distance(character, point) < 2) continue;
    const tile = tileAt(world, point.x, point.y);
    const unfamiliar = neighbors(world, point.x, point.y)
      .filter(neighbor => tileAt(world, neighbor.x, neighbor.y).visits === 0).length;
    const caution = world.config.personality === 'cautious' ? distance(point, world.nest) * 0.055 : 0;
    candidates.push({ ...point, score: 2 / (1 + tile.visits) + unfamiliar * 0.35
      + nextRandom(world) * 1.4 - distance(character, point) * 0.055 - caution });
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const point of candidates) if (start(world, 'explore', point)) return;
  start(world, 'explore', character);
}

function decide(world) {
  const character = world.character;
  observe(world);
  if (character.carrying) {
    eatingPlace(world);
    return;
  }
  const night = dayInfo(world).phase === '夜';
  if (character.energy < 25 || (night && character.energy < 88 && character.hunger < 88)) {
    if (start(world, 'sleep', world.nest)) return;
    start(world, 'sleep', character);
    return;
  }
  if (character.light < 28 && daylight(world) > 0 && findSun(world)) return;
  if (character.hunger >= 48) {
    const foodCost = point => distance(character, point)
      - (character.hunger < 80 ? familiarity(world, 'forage', point) * 3 : 0);
    const knownFood = character.memory.filter(memory => memory.fruit >= 1)
      .sort((a, b) => foodCost(a) - foodCost(b) || b.lastSeen - a.lastSeen);
    for (const food of knownFood) {
      if (start(world, 'forage', food)) return;
      food.fruit = 0;
    }
    explore(world);
    return;
  }
  if (character.light < 48 && daylight(world) > 0 && findSun(world)) return;
  if (world.weather === 'rain') {
    const shelter = world.trees.filter(tree => tree.growth >= 0.8 && tree.vitality >= 0.35
      && distance(character, tree) <= 6)
      .sort((a, b) => distance(character, a) - distance(character, b));
    for (const tree of shelter) if (start(world, 'shelter', tree)) return;
    if (start(world, 'shelter', world.nest)) return;
  }
  if (night && character.energy < 97) {
    if (start(world, 'sleep', world.nest)) return;
  }
  explore(world);
}

function move(world) {
  const character = world.character;
  if (character.moveCooldown > 0) {
    character.moveCooldown -= 1;
    return;
  }
  const next = character.path[0];
  if (!next || !isWalkable(world, next.x, next.y) || distance(character, next) !== 1) {
    finish(character);
    return;
  }
  character.path.shift();
  character.previousX = character.x;
  character.previousY = character.y;
  character.facing = next.x > character.x ? 'right' : next.x < character.x ? 'left'
    : next.y > character.y ? 'front' : 'back';
  character.x = next.x;
  character.y = next.y;
  character.moveCooldown = character.energy < 10 || character.hunger > 90 ? 5 : 2;
  const tile = tileAt(world, character.x, character.y);
  tile.visits += 1;
  tile.wear = clamp(tile.wear + 0.075);
  tile.grass = clamp(tile.grass - 0.055);
  world.stats.steps += 1;
  observe(world);
  if (!character.path.length) {
    character.action = character.intent === 'carry' ? 'eat' : character.intent;
    character.actionTicks = 0;
  }
}

function updateBody(world) {
  const character = world.character;
  const tile = tileAt(world, character.x, character.y);
  const sleeping = character.action === 'sleep';
  const sunbathing = character.action === 'sunbathe';
  const sheltering = character.action === 'shelter';
  const hungry = character.hunger > 90;
  character.hunger = clamp(character.hunger + (sleeping ? 0.009 : sunbathing || sheltering ? 0.02 : 0.035), 0, 100);
  const energyChange = sleeping ? 0.24 : sheltering ? 0.065 : sunbathing ? 0.025 : -0.03;
  character.energy = clamp(character.energy + energyChange * (hungry && energyChange > 0 ? 0.6 : 1), 0, 100);
  const sunlight = daylight(world) * (1 - tile.shade);
  const beforeLight = character.light;
  character.light = clamp(character.light + (sunbathing ? sunlight * 0.32 - 0.008
    : sleeping ? -0.005 : sunlight * 0.012 - 0.018), 0, 100);
  if (sunbathing && !character.path.length && character.target && !character.sunbathRecorded) {
    character.sunbathGain = Math.min(100, character.sunbathGain + Math.max(0, character.light - beforeLight));
    if (character.sunbathGain >= 8) {
      rememberSuccess(world, 'sunbathe', character);
      character.sunbathRecorded = true;
    }
  }
  if (sleeping) world.stats.sleptTicks += 1;
  if (sunbathing) world.stats.sunbathedTicks += 1;
  if (sheltering) world.stats.rainShelteredTicks += 1;
}

function completeMeal(world) {
  const character = world.character;
  character.carrying = null;
  character.carryingFrom = null;
  character.hunger = clamp(character.hunger - 34, 0, 100);
  character.energy = clamp(character.energy + 4, 0, 100);
  world.stats.meals += 1;
  if (world.seeds.length < MAX_SEEDS) {
    world.seeds.push({ x: character.x, y: character.y, age: 0 });
    world.stats.seedsDropped += 1;
    recordEvent(world, 'meal', `運んだ実を食べ、種が残った（${character.x + 1}, ${character.y + 1}）。`);
  } else {
    recordEvent(world, 'meal', `運んだ実を食べた（${character.x + 1}, ${character.y + 1}）。`);
  }
  finish(character);
}

export function stepCharacter(world) {
  const character = world.character;
  fadeExperiences(world);
  updateBody(world);
  character.actionTicks += 1;
  if (world.tick % 8 === 0) observe(world);
  if (character.path.length) {
    move(world);
    return;
  }
  if (character.target) {
    if (character.intent === 'forage') {
      if (character.actionTicks < 12) return;
      const tree = world.trees.find(item => item.x === character.x && item.y === character.y);
      if (tree && tree.fruit >= 1) {
        tree.fruit -= 1;
        world.stats.fruitHarvested += 1;
        character.carrying = 'fruit';
        character.carryingFrom = { x: tree.x, y: tree.y };
        rememberSuccess(world, 'forage', tree);
      } else rememberFailure(world, 'forage', character);
      observe(world);
      finish(character);
    } else if (character.intent === 'carry') {
      if (character.actionTicks < 24) return;
      if (character.carrying === 'fruit') completeMeal(world);
      else finish(character);
    } else if (character.intent === 'sleep') {
      if (character.actionTicks === 1) recordEvent(world, 'sleep', distance(character, world.nest) === 0
        ? '寝床で眠りはじめた。' : 'その場で眠りはじめた。');
      if (character.energy < 96 || (dayInfo(world).phase === '夜' && character.hunger < 90)) return;
      recordEvent(world, 'wake', '眠りから目を覚ました。');
      finish(character);
    } else if (character.intent === 'sunbathe') {
      if (daylight(world) > 0 && character.light < 88 && character.hunger < 83) return;
      finish(character);
    } else if (character.intent === 'shelter') {
      if (world.weather === 'rain' && character.hunger < 55 && character.light > 26
        && character.actionTicks < 180) return;
      finish(character);
    } else if (character.actionTicks >= 12) {
      finish(character);
    } else return;
  }
  decide(world);
}
