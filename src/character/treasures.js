import { flowerColorName } from '../core/color.js';
import { recordEventAt } from '../simulation/events.js';
import { validColor } from '../simulation/flower-glow.js';
import { distance, isWalkable } from '../simulation/spatial.js';
import { daylight } from '../simulation/time.js';

export const TREASURE_NAMES = Object.freeze({ stone: '小石', leaf: '葉っぱ', petal: '花びら' });
const KINDS = Object.keys(TREASURE_NAMES);
const VIEW_TICKS = 12;
const VIEW_INTERVAL = 600;
const MAX_BEADS = 3;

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

// 同じ品に同じ訪問から二粒は結ばない。最初の一粒だけは取り替えずに残す。
function tieBead(world, item) {
  const visit = world.personality.flowerVisits?.at(-1);
  if (!visit || visit.lastTick <= (item.viewedAt ?? item.tick)) return;
  const { id, x, y, color, lastTick } = visit;
  const beads = item.beads ??= [];
  if (beads.length === MAX_BEADS) beads.splice(1, 1);
  beads.push({ id, x, y, color, seenTick: lastTick, tiedTick: world.tick });
}

export function newTreasureBead(actor) {
  const t = actor.treasures;
  if (!t?.viewing) return null;
  const item = t.items.find(item => item.kind === t.viewing.kind);
  const bead = item?.beads?.at(-1);
  return bead && bead.tiedTick === item.viewedAt ? bead : null;
}

const beadName = bead => (flowerColorName(bead.color) ?? '花色') + 'の玉';

export function treasureCaption(world) {
  const name = TREASURE_NAMES[world.treasures.viewing.kind];
  const bead = newTreasureBead(world);
  return bead ? name + 'に' + beadName(bead) + 'を結んだよ' : '宝物の' + name + 'を眺めています';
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
    if (world.simulationVersion >= 59) tieBead(world, item);
    item.viewedAt = tick;
    t.viewing = { kind: item.kind, until: tick + VIEW_TICKS };
    const bead = newTreasureBead(world);
    const text = bead ? '眺めてきた花と同じ' + beadName(bead) + 'を、' + TREASURE_NAMES[item.kind] + 'に結んだよ。'
      : TREASURE_NAMES[item.kind] + 'を手に取って、じっと眺めている。';
    recordEventAt(world, 'treasure-view', text, nest);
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

function validBeads(world, item) {
  const { beads, viewedAt } = item;
  if (beads === undefined) return true;
  if (world.simulationVersion < 59 || viewedAt === undefined
    || !Array.isArray(beads) || !beads.length || beads.length > MAX_BEADS) return false;
  let after = item.tick;
  for (const bead of beads) {
    if (!Number.isSafeInteger(bead?.id) || bead.id < 0 || bead.id >= world.nextFlowerId
      || !Number.isInteger(bead.x) || !Number.isInteger(bead.y) || !isWalkable(world, bead.x, bead.y)
      || !validColor(bead.color) || !Number.isSafeInteger(bead.seenTick) || !Number.isSafeInteger(bead.tiedTick)
      || bead.seenTick <= after || bead.tiedTick <= bead.seenTick || bead.tiedTick > viewedAt) return false;
    const plant = world.flowers.find(f => f.id === bead.id);
    if (plant && (distance(plant, bead) || plant.heritage?.color !== bead.color)) return false;
    after = bead.tiedTick;
  }
  return true;
}

function validViewingHistory(world, items) {
  if (!items.some(item => item.beads)) return true;
  const { bornTick } = world.actor ?? world.characters[0];
  const times = [];
  for (const item of items) {
    if (item.tick < bornTick) return false;
    if (item.viewedAt === undefined) continue;
    times.push(item.viewedAt);
    // 最後に眺めたときに結んだ玉だけが、同じ観賞を指す。
    for (const bead of item.beads ?? []) {
      if (bead.tiedTick !== item.viewedAt) times.push(bead.tiedTick);
    }
  }
  times.sort((a, b) => a - b);
  return times.every((tick, i) => !i || tick - times[i - 1] >= VIEW_INTERVAL);
}

export function validTreasures(world) {
  const t = world.treasures;
  if (!Array.isArray(t?.items) || t.items.length > KINDS.length) return false;
  const seen = new Set();
  const items = t.carrying === null ? t.items : [...t.items, t.carrying];
  for (const item of items) {
    if (!KINDS.includes(item?.kind) || seen.has(item.kind)
      || !Number.isInteger(item.x) || !Number.isInteger(item.y) || !isWalkable(world, item.x, item.y)
      || !Number.isSafeInteger(item.tick) || item.tick < 0 || item.tick > world.tick
      || (item.kind === 'petal' ? !validColor(item.color) : item.color !== undefined)
      || !validBeads(world, item)
      || (item.viewedAt !== undefined && (item === t.carrying || !Number.isSafeInteger(item.viewedAt)
        || item.viewedAt < item.tick || item.viewedAt > world.tick))) return false;
    seen.add(item.kind);
  }
  if (!validViewingHistory(world, items)) return false;
  if (t.viewing === null) return true;
  const item = t.items.find(entry => entry.kind === t.viewing?.kind);
  return t.carrying === null && !!item && Number.isSafeInteger(t.viewing.until)
    && t.viewing.until > world.tick && t.viewing.until === item.viewedAt + VIEW_TICKS
    && canView(world);
}
