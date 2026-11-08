import { initializeHydrology } from '../../src/simulation/hydrology.js';
import { initializeDispersal } from '../../src/simulation/dispersal.js';
import { initializeButterflyTraffic } from '../../src/simulation/pollinators.js';
import { initializeFoodCaches } from '../../src/character/food-cache.js';
import { initializeFireflies } from '../../src/simulation/fireflies.js';

/** 旧1〜39の比較から今回の追加フィールドだけを除く。既存の全状態は残す。 */
export function withoutEmergence(world) {
  const result = structuredClone(world);
  for (const key of ['hydrology', 'flowerSeeds', 'nextFlowerSeedId', 'butterflies', 'butterflyTraffic', 'foodCaches', 'fireflies', 'fireflyTraffic']) delete result[key];
  for (const tile of result.tiles ?? []) { delete tile.snow; delete tile.shallow; }
  for (const flower of result.flowers ?? []) delete flower.pollination;
  if (result.character) { delete result.character.cacheTarget; delete result.character.lastCacheTick; }
  if (result.stats) for (const key of ['windSeedsReleased', 'butterflyVisits', 'fruitStored', 'fruitRecovered', 'fruitSpoiled']) delete result.stats[key];
  return result;
}

/** 旧1〜39の期待世界へ現行の新状態を補い、廃止した雪は残さない。 */
export function withNeutralEmergence(world) {
  const result = structuredClone(world);
  initializeHydrology(result);
  initializeDispersal(result, { overwrite: true });
  result.stats.butterflyVisits = 0;
  initializeButterflyTraffic(result);
  initializeFoodCaches(result);
  initializeFireflies(result, { overwrite: true });
  for (const tile of result.tiles) delete tile.snow;
  return result;
}
