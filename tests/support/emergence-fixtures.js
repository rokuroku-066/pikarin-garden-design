export function withoutEmergence(world) {
  const result = structuredClone(world);
  for (const key of ['hydrology', 'flowerSeeds', 'nextFlowerSeedId', 'butterflies', 'butterflyTraffic', 'foodCaches', 'fireflies', 'fireflyTraffic']) delete result[key];
  for (const tile of result.tiles ?? []) { delete tile.snow; delete tile.shallow; }
  for (const flower of result.flowers ?? []) delete flower.pollination;
  if (result.character) { delete result.character.cacheTarget; delete result.character.lastCacheTick; }
  if (result.stats) for (const key of ['windSeedsReleased', 'butterflyVisits', 'fruitStored', 'fruitRecovered', 'fruitSpoiled']) delete result.stats[key];
  return result;
}
