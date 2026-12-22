import { clamp, MAX_SEEDS } from '../core/config.js';
import { daylight, dayInfo } from '../simulation/time.js';
import { distance, findPath, fixtureAt, tileAt } from '../simulation/spatial.js';
import { inheritHeritage, neutralHeritage } from '../simulation/heritage.js';
import { recordEventAt } from '../simulation/events.js';
import { distanceToHome, isClaimed } from '../simulation/actors.js';
import { nearbyBuilding, stockCost, useBuilding } from '../simulation/gatherings.js';

export const MAX_FOOD_CACHES = 2;
export const CACHE_FRUIT_CAPACITY = 3;
export const CACHE_WORK_TICKS = 12;
export const CACHE_INTERVAL = 360;

export function initializeFoodCaches(world) {
  world.foodCaches = [];
  world.character.cacheTarget = null;
  world.character.lastCacheTick = world.tick;
  for (const key of ['fruitStored', 'fruitRecovered', 'fruitSpoiled']) world.stats[key] = 0;
}

export function foodCacheAt(world, point) {
  return world.foodCaches?.find(cache => cache.x === point?.x && cache.y === point?.y) ?? null;
}

/** 置き場所は寝床そのものや植物の根元を避け、乾いた露出地を使う。 */
export function canStoreFruitAt(world, point) {
  if (!point) return false;
  const tile = tileAt(world, point.x, point.y);
  if (tile?.terrain !== 'land' || tile.puddle > 0.18 || (tile.shallow ?? 0) > 0.08
    || tile.moisture > 0.78 || distanceToHome(world, point) < 2 || fixtureAt(world, point)) return false;
  if (world.trees.some(tree => distance(tree, point) < 2)
    || world.bushes.some(bush => distance(bush, point) < 2)
    || world.flowers.some(flower => distance(flower, point) === 0)) return false;
  const cache = foodCacheAt(world, point);
  return cache ? cache.fruits.length < CACHE_FRUIT_CAPACITY : world.foodCaches.length < MAX_FOOD_CACHES;
}

export function canStockFood(world) {
  const c = world.character;
  return c.hunger < 28 && c.energy >= 70 && c.light >= 65
    && daylight(world) > 0 && dayInfo(world).phase !== '夜' && world.weather !== 'rain';
}

/** 実を採ってから置くまでの往復負担を含め、今見えている実の木だけを候補にする。 */
export function foodStockPlan(world) {
  const c = world.character;
  if (!canStockFood(world) || c.carrying !== null || world.tick - c.lastCacheTick < CACHE_INTERVAL) return null;
  const places = [];
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    const point = { x: world.nest.x + dx, y: world.nest.y + dy };
    if (Math.abs(dx) + Math.abs(dy) > 5 || distance(c, point) > 8 || !canStoreFruitAt(world, point)) continue;
    const tile = tileAt(world, point.x, point.y), existing = foodCacheAt(world, point);
    places.push({ ...point, score: (existing ? -4 : 0) + tile.moisture * 2 + tile.puddle * 4
      + tile.wear * 0.6 + distance(world.nest, point) * 0.15 + stockCost(world, point) });
  }
  places.sort((a, b) => a.score - b.score || a.y - b.y || a.x - b.x);
  const trees = world.trees.filter(tree => tree.fruit >= 2 && distance(c, tree) <= 6)
    .sort((a, b) => distance(c, a) - distance(c, b) || a.id - b.id);
  for (const tree of trees) {
    if (isClaimed(world, 'forage', tree) || isClaimed(world, 'stockForage', tree)) continue;
    const path = findPath(world, c, tree);
    if (!path || path.length > 10) continue;
    for (const target of places.slice(0, 12)) {
      if (isClaimed(world, 'stockForage', target) || isClaimed(world, 'storeFruit', target)) continue;
      const delivery = findPath(world, tree, target);
      if (!delivery || delivery.length > 12) continue;
      const ticks = (path.length + delivery.length) * 3 + CACHE_WORK_TICKS * 2;
      if (c.hunger + ticks * 0.035 >= 44 || c.energy - ticks * 0.03 < 55
        || c.light - ticks * 0.018 < 48) continue;
      return { tree, target: { x: target.x, y: target.y }, path };
    }
  }
  return null;
}

/** 回収は現在見える範囲で判断し、保存した実を遠方から瞬間的に取得しない。 */
export function foodRetrievalPlan(world) {
  if (world.character.carrying !== null) return null;
  const c = world.character;
  const caches = world.foodCaches.filter(cache => cache.fruits.length > 0 && distance(c, cache) <= 8)
    .sort((a, b) => distance(c, a) - distance(c, b) || a.y - b.y || a.x - b.x);
  for (const cache of caches) {
    if (isClaimed(world, 'retrieveFruit', cache)) continue;
    const path = findPath(world, c, cache);
    if (path && path.length <= 16) return { target: { x: cache.x, y: cache.y }, path };
  }
  return null;
}

/** 完了時に限り、手元の一実を地上の有限在庫へ移す。 */
export function storeCarriedFruit(world) {
  const c = world.character;
  if (c.carrying !== 'fruit' || !canStoreFruitAt(world, c)) return false;
  let cache = foodCacheAt(world, c);
  if (!cache) {
    cache = { x: c.x, y: c.y, fruits: [] };
    world.foodCaches.push(cache);
  }
  cache.fruits.push({ freshness: 1, heritage: structuredClone(c.fruitHeritage ?? neutralHeritage()) });
  c.carrying = null;
  c.carryingFrom = null;
  c.fruitHeritage = null;
  world.stats.fruitStored += 1;
  useBuilding(world, nearbyBuilding(world, cache), 'store');
  recordEventAt(world, 'food-store', `実を一つ置き、食料を蓄えた（${c.x + 1}, ${c.y + 1}）。`, cache);
  return true;
}

export function retrieveCachedFruit(world) {
  const c = world.character, cache = foodCacheAt(world, c);
  if (c.carrying !== null || !cache?.fruits.length) return false;
  // 傷み始めた実から使う。同率なら実際に置いた順を保つ。
  let index = 0;
  for (let i = 1; i < cache.fruits.length; i++) if (cache.fruits[i].freshness < cache.fruits[index].freshness) index = i;
  const [fruit] = cache.fruits.splice(index, 1);
  c.carrying = 'fruit';
  c.carryingFrom = { x: cache.x, y: cache.y };
  c.fruitHeritage = structuredClone(fruit.heritage);
  if (!cache.fruits.length) world.foodCaches = world.foodCaches.filter(item => item !== cache);
  world.stats.fruitRecovered += 1;
  recordEventAt(world, 'food-retrieve', `蓄えた実を一つ取り出した（${c.x + 1}, ${c.y + 1}）。`, cache);
  return true;
}

/** 環境更新ごとに呼ぶ。腐った一実から最大一粒だけを残し、在庫を二重使用しない。 */
export function updateFoodCaches(world) {
  const remaining = [];
  for (const cache of world.foodCaches) {
    const tile = tileAt(world, cache.x, cache.y), fruits = [];
    const exposure = nearbyBuilding(world, cache)?.usage?.kind === 'store' ? 0.55 : 1;
    for (const fruit of cache.fruits) {
      fruit.freshness = clamp(fruit.freshness - exposure * (0.00065 + tile.moisture * 0.0006
        + tile.puddle * 0.0015 + (tile.shallow ?? 0) * 0.002));
      if (fruit.freshness > 0) { fruits.push(fruit); continue; }
      tile.fertility = clamp(tile.fertility + 0.015);
      if (world.seeds.length < MAX_SEEDS && tile.terrain === 'land') {
        world.seeds.push({ x: cache.x, y: cache.y, age: 0, heritage: inheritHeritage(world, fruit.heritage) });
        world.stats.seedsDropped += 1;
      }
      world.stats.fruitSpoiled += 1;
      recordEventAt(world, 'food-spoil', `置いていた実が傷み、土へ還った（${cache.x + 1}, ${cache.y + 1}）。`, cache);
    }
    cache.fruits = fruits;
    if (fruits.length) remaining.push(cache);
  }
  world.foodCaches = remaining;
}
