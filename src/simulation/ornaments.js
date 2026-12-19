import { homes, residents } from './actors.js';
import { TICKS_PER_DAY } from '../core/config.js';
import { LEAF_BUNDLE } from '../character/leaf-piles.js';
import { harvestPlantLeaves, plantLeafStock } from '../character/plant-leaves.js';
import { recordEvent } from './events.js';
import { materialProfile } from './heritage.js';
import { distance, isWalkable, neighbors, ornamentAt, tileAt, tileIndex } from './spatial.js';

export const ORNAMENTS = { pinwheel: '風車', mobile: '葉のモビール' };
const position = ({ x, y }) => ({ x, y });
const onLand = (world, p) => Number.isInteger(p?.x) && Number.isInteger(p.y) && isWalkable(world, p.x, p.y);
const closest = point => (a, b) => distance(a, point) - distance(b, point) || a.y - b.y || a.x - b.x;

export function validOrnaments(world) {
  const sites = new Set();
  const trait = value => Number.isFinite(value) && value >= 0 && value <= 1;
  if (!Array.isArray(world.ornaments) || world.ornaments.length > world.tiles.length) return false;
  for (const item of world.ornaments) {
    if (!onLand(world, item) || tileAt(world, item.x, item.y).stone
      || typeof item.kind !== 'string' || !Object.hasOwn(ORNAMENTS, item.kind)
      || !trait(item.leafWidth) || !trait(item.branchSpread)
      || (item.extraLeaf !== null && (!trait(item.extraLeaf) || item.lastVisit === null))
      || (item.lastVisit !== null && (!Number.isSafeInteger(item.lastVisit)
        || item.lastVisit < 0 || item.lastVisit > world.tick))) return false;
    const index = tileIndex(world, item.x, item.y);
    if (sites.has(index)) return false;
    sites.add(index);
  }
  if (!sites.size) return true;
  const occupied = [...homes(world), ...world.abandonedNests, ...world.trees, ...world.bushes, ...world.flowers, ...world.foodCaches];
  return !occupied.some(point => sites.has(tileIndex(world, point.x, point.y)));
}

function freeSite(world, point) {
  if (!onLand(world, point) || tileAt(world, point.x, point.y).stone) return false;
  const here = item => distance(item, point) === 0;
  return !homes(world).some(here) && ![world.trees, world.flowers, world.bushes, world.ornaments, world.abandonedNests,
    world.seeds, world.foodCaches, world.deadwood].some(items => items.some(here))
    && !world.flowerSeeds.some(seed => !seed.flight && here(seed));
}

function twigAvailable(world, point) {
  return onLand(world, point) && tileAt(world, point.x, point.y).twigs >= LEAF_BUNDLE
    && !residents(world).some(({ character: c }) => c.intent === 'gather'
      && c.materialKind === 'twig' && c.target && !distance(c.target, point));
}

function closestTwig(world, site) {
  let choice = null;
  for (let i = 0; i < world.tiles.length; i++) {
    if (world.tiles[i].twigs < LEAF_BUNDLE) continue;
    const point = { x: i % world.width, y: Math.floor(i / world.width) };
    if (twigAvailable(world, point) && (!choice || distance(site, point) < distance(site, choice))) choice = point;
  }
  return choice;
}

function leafAvailable(world, leaf) {
  if (!onLand(world, leaf) || !plantLeafStock(world, leaf.source, leaf)) return false;
  return !residents(world).some(({ character: c }) => (c.gatherTarget && !distance(c.gatherTarget, leaf))
    || (c.cutTarget && !distance(c.cutTarget, leaf)));
}

function closestLeaf(world, site, standing = null) {
  const choices = [];
  for (const [source, plants] of [['tree', world.trees], ['bush', world.bushes]]) {
    for (const plant of plants) {
      if (standing && distance(plant, standing) !== 1) continue;
      const leaf = { source, id: plant.id, ...position(plant) };
      if (leafAvailable(world, leaf) && neighbors(world, leaf.x, leaf.y).length) choices.push(leaf);
    }
  }
  return choices.sort(closest(site))[0];
}

// 予告した採取元を予約に含める。足りなくなった場合は別の株から補わない。
export function makeOrnament(world, op, apply) {
  if (!freeSite(world, op)) return { ok: false, reason: '種や草木のない空き地を選んでください' };
  const site = position(op);
  const twig = op.materials ? op.materials.twig : closestTwig(world, site);
  if (!twigAvailable(world, twig)) return { ok: false, reason: '拾える小枝が一束必要です' };
  const leaf = op.materials ? op.materials.leaf : closestLeaf(world, site);
  if (!leafAvailable(world, leaf)) return { ok: false, reason: '木や茂みの葉が育つのを待ってください' };
  const standing = neighbors(world, leaf.x, leaf.y)[0];
  if (!standing) return { ok: false, reason: '葉を採れる足場がありません' };
  const name = ORNAMENTS[op.type];
  if (apply) {
    const harvest = harvestPlantLeaves(world, leaf.source, leaf, standing);
    const tile = tileAt(world, twig.x, twig.y);
    tile.twigs -= LEAF_BUNDLE;
    world.ornaments.push({ ...site, kind: op.type, leafWidth: harvest.traits.leafWidth,
      branchSpread: materialProfile(tile).branchSpread, extraLeaf: null, lastVisit: null });
    recordEvent(world, 'ornament', '小枝と葉で' + name + 'を作った。', site);
  }
  return { ok: true, targets: [site], materials: { twig, leaf }, text: name + 'を飾りました' };
}

// 手前に立つと飾りが隠れるため、左右か奥の足場から見る。
export function ornamentViewingSpots({ x, y }) {
  return [{ x: x - 2, y }, { x: x + 2, y }, { x, y: y - 2 }];
}

export function ornamentPlan(world, passing = false) {
  const c = world.character;
  const nearby = world.ornaments?.filter(item => distance(item, c) <= 6
    && (item.lastVisit === null || world.tick - item.lastVisit >= TICKS_PER_DAY / 4));
  if (!nearby?.length) return null;
  for (const item of nearby.sort(closest(c))) {
    const spots = ornamentViewingSpots(item)
      .filter(spot => onLand(world, spot) && (!passing || !distance(c, spot)))
      .sort(closest(c));
    if (!spots.length) continue;
    const target = item.extraLeaf === null && spots.find(spot => closestLeaf(world, item, spot));
    return { kind: 'ornament', site: position(item), target: target || spots[0] };
  }
  return null;
}

export function enjoyOrnament(world, task) {
  const item = ornamentAt(world, task.site);
  if (!item || distance(world.character, task.target)
    || !ornamentViewingSpots(item).some(point => distance(point, task.target) === 0)) return false;
  item.lastVisit = world.tick;
  const name = ORNAMENTS[item.kind];
  const leaf = item.extraLeaf === null && closestLeaf(world, item, world.character);
  if (leaf) {
    const harvest = harvestPlantLeaves(world, leaf.source, leaf, world.character);
    item.extraLeaf = harvest.traits.leafWidth;
    recordEvent(world, 'ornament-leaf', name + 'に、そばで摘んだ葉っぱを飾ったよ。', position(item));
  } else {
    recordEvent(world, 'ornament-visit', name + 'が風に揺れるのを眺めた。', position(item));
  }
  return true;
}
