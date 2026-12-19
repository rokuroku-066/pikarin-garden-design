import { recordEventAt } from '../simulation/events.js';
import { distance, isWalkable } from '../simulation/spatial.js';
import { daylight } from '../simulation/time.js';

export const TREASURE_NAMES = Object.freeze({ stone: '小石', leaf: '葉っぱ', petal: '花びら' });
const KINDS = Object.keys(TREASURE_NAMES);
const VIEW_TICKS = 12;
const VIEW_INTERVAL = 600;

export function initializeTreasures(world) {
  world.treasures = { items: [], carrying: null, viewing: null };
}

function freeHands(world) {
  const { character: c, social } = world;
  return !c.carrying && !social.fruit && !social.seed && !social.packed
    && (!social.task || social.task.kind === 'stroll')
    && ['explore', 'rest', 'shelter', 'sunbathe', 'inspect', 'walk', 'social'].includes(c.action);
}

function hasLeisure(world) {
  const c = world.character;
  return c.hunger < 43 && c.energy >= 40 && freeHands(world);
}

function canView(world) {
  return distance(world.character, world.nest) <= 1 && hasLeisure(world)
    && ['explore', 'rest', 'shelter', 'sunbathe', 'social'].includes(world.character.action);
}

// 拾い物は作業用の所持品とは別にしまっておける。手仕事中には取り出さない。
export function heldTreasure(world) {
  const t = world.treasures;
  if (!t || !freeHands(world)) return null;
  if (t.viewing) return t.items.find(item => item.kind === t.viewing.kind);
  return t.carrying;
}

function findTreasure(world) {
  const { character: c, treasures: t, tick } = world;
  const missing = kind => !t.items.some(item => item.kind === kind);
  const nearby = plant => !plant.dormant && distance(c, plant) <= 1;
  if (missing('petal')) {
    const flower = world.flowers.find(f => f.phase === 'bloom' && nearby(f));
    if (flower) return { kind: 'petal', x: flower.x, y: flower.y, tick, color: flower.heritage?.color ?? '#ffb6d8' };
  }
  if (missing('leaf')) {
    const leafy = plant => nearby(plant) && plant.phase !== 'dormant' && plant.growth >= 0.45 && plant.vitality > 0;
    const plant = world.trees.find(leafy) ?? world.bushes.find(leafy);
    if (plant) return { kind: 'leaf', x: plant.x, y: plant.y, tick };
  }
  if (missing('stone')) return { kind: 'stone', x: c.x, y: c.y, tick };
  return null;
}

// 帰路や作業は変えず、もともと寝床の縁まで戻ってきた時に並べる。
export function updateTreasures(world) {
  const { character: c, nest, treasures: t, tick } = world;
  if (t.carrying) {
    if (distance(c, nest) <= 1) {
      const item = t.carrying;
      t.items.push(item);
      t.carrying = null;
      recordEventAt(world, 'treasure-home', TREASURE_NAMES[item.kind] + 'を寝床のそばに飾ったよ。', nest);
    }
    return;
  }
  if (t.viewing) {
    if (!canView(world) || tick >= t.viewing.until) t.viewing = null;
    return;
  }
  if (t.items.length && canView(world)) {
    if (t.items.some(item => item.viewedAt !== undefined && tick - item.viewedAt < VIEW_INTERVAL)) return;
    const item = t.items.reduce((a, b) => (a.viewedAt ?? -1) <= (b.viewedAt ?? -1) ? a : b);
    item.viewedAt = tick;
    t.viewing = { kind: item.kind, until: tick + VIEW_TICKS };
    recordEventAt(world, 'treasure-view', TREASURE_NAMES[item.kind] + 'を手に取って、じっと眺めている。', nest);
    return;
  }
  if (t.items.length === KINDS.length || distance(c, nest) <= 1 || !hasLeisure(world) || c.light < 48 || world.weather === 'rain'
    || !['explore', 'inspect', 'social'].includes(c.action) || !daylight(world)) return;
  const item = findTreasure(world);
  if (item) {
    t.carrying = item;
    recordEventAt(world, 'treasure-found', TREASURE_NAMES[item.kind] + 'を拾ったよ。大切に持って帰ろう。', item);
  }
}

export function validTreasures(world) {
  const t = world.treasures;
  if (!Array.isArray(t?.items) || t.items.length > KINDS.length) return false;
  const seen = new Set();
  for (const item of t.carrying === null ? t.items : [...t.items, t.carrying]) {
    if (!KINDS.includes(item?.kind) || seen.has(item.kind)
      || !Number.isInteger(item.x) || !Number.isInteger(item.y) || !isWalkable(world, item.x, item.y)
      || !Number.isSafeInteger(item.tick) || item.tick < 0 || item.tick > world.tick
      || (item.kind === 'petal' ? typeof item.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(item.color)
        : item.color !== undefined)
      || (item.viewedAt !== undefined && (item === t.carrying || !Number.isSafeInteger(item.viewedAt)
        || item.viewedAt < item.tick || item.viewedAt > world.tick))) return false;
    seen.add(item.kind);
  }
  if (t.viewing === null) return true;
  const item = t.items.find(entry => entry.kind === t.viewing?.kind);
  return t.carrying === null && !!item && Number.isSafeInteger(t.viewing.until)
    && t.viewing.until > world.tick && t.viewing.until === item.viewedAt + VIEW_TICKS
    && canView(world);
}
