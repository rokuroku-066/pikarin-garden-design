import { MAX_FLOWER_SEEDS, FLOWER_SEED_LIFETIME, FLOWER_SEED_FLIGHT } from '../simulation/dispersal.js';
import { MAX_BUTTERFLIES, POLLINATION_TICKS } from '../simulation/pollinators.js';

/** 計算40の状態だけを検証する。旧版の補完と現行の破損修復を混同しない。 */
export function validateEmergence(world, checks) {
  const { requireThat, number, integer, array, point, heritage, isRecord } = checks;
  requireThat(isRecord(world.hydrology), '水と雪');
  number(world.hydrology.level, 0, 1, '池の水位');
  for (const tile of world.tiles) {
    number(tile.snow, 0, 1, '積雪');
    number(tile.shallow, 0, 1, '浅瀬');
    if (tile.terrain === 'water') requireThat(tile.snow === 0 && tile.shallow === 0, '池と陸岸の区別');
    if (!tile.shore) requireThat(tile.shallow === 0, '岸以外の浅瀬');
  }
  const floatingPoint = (value, field) => {
    requireThat(isRecord(value), field);
    number(value.x, 0, world.width - 1, `${field}.x`);
    number(value.y, 0, world.height - 1, `${field}.y`);
  };
  integer(world.nextFlowerSeedId, '次の飛行種ID');
  array(world.flowerSeeds, MAX_FLOWER_SEEDS, '風に運ばれる種');
  const seedIds = new Set();
  for (const seed of world.flowerSeeds) {
    floatingPoint(seed, '飛行種の位置');
    integer(seed.id, '飛行種ID');
    requireThat(seed.id < world.nextFlowerSeedId && !seedIds.has(seed.id), '飛行種IDの一意性');
    seedIds.add(seed.id);
    integer(seed.age, '飛行種の経過', FLOWER_SEED_LIFETIME - 1);
    integer(seed.flight, '飛行種の残り飛行', FLOWER_SEED_FLIGHT);
    integer(seed.kind, '飛行種の種類', 2);
    if (seed.flight === 0) point(seed, '着地した種');
    heritage(seed.heritage, '飛行種の形質');
  }
  for (const flower of world.flowers) {
    // 既存の疎な個体表現は「未受粉」。記録された値の破損は受け入れない。
    if (flower.pollination !== undefined) number(flower.pollination, 0, 1, '花の受粉');
  }
  array(world.butterflies, MAX_BUTTERFLIES, '蝶');
  const butterflyIds = new Set();
  for (const butterfly of world.butterflies) {
    floatingPoint(butterfly, '蝶の位置');
    integer(butterfly.id, '蝶ID', MAX_BUTTERFLIES - 1);
    requireThat(!butterflyIds.has(butterfly.id), '蝶IDの一意性');
    butterflyIds.add(butterfly.id);
    for (const key of ['targetFlowerId', 'lastFlowerId']) if (butterfly[key] !== null) {
      integer(butterfly[key], `蝶.${key}`);
      // 花の消失直後も保存でき、次のtickで選び直す。
      requireThat(butterfly[key] < world.nextFlowerId, `蝶.${key}の範囲`);
    }
    integer(butterfly.visitTicks, '蝶の訪花時間', POLLINATION_TICKS - 1);
    if (butterfly.targetFlowerId === null) requireThat(butterfly.visitTicks === 0, '訪花と対象');
    const target = world.flowers.find(flower => flower.id === butterfly.targetFlowerId);
    if (target && butterfly.visitTicks > 0) requireThat(butterfly.x === target.x && butterfly.y === target.y, '訪花中の実到着');
  }
  array(world.foodCaches, 2, '食料置き場');
  const cachePositions = new Set();
  for (const cache of world.foodCaches) {
    point(cache, '食料置き場の位置');
    const key = cache.y * world.width + cache.x;
    requireThat(!cachePositions.has(key), '食料置き場の一意性');
    cachePositions.add(key);
    array(cache.fruits, 3, '蓄えた実');
    requireThat(cache.fruits.length > 0, '食料置き場の実在庫');
    for (const fruit of cache.fruits) {
      requireThat(isRecord(fruit), '蓄えた実');
      number(fruit.freshness, 0, 1, '実の鮮度');
      requireThat(fruit.freshness > 0, '傷み切った実の除去');
      heritage(fruit.heritage, '蓄えた実の形質', false);
    }
  }
  const c = world.character;
  integer(c.lastCacheTick, '貯蔵の時刻', world.tick);
  if (c.cacheTarget !== null) point(c.cacheTarget, '貯蔵の行き先');
  const cacheIntents = ['stockForage', 'storeFruit', 'retrieveFruit'];
  if (cacheIntents.includes(c.action)) requireThat(c.action === c.intent, '食料作業と目的の一致');
  if (cacheIntents.includes(c.intent)) {
    requireThat(c.action === (c.path.length ? 'walk' : c.intent), '食料置き場の移動と作業');
    requireThat(c.materialKind === null && c.gatherSource === null && c.gatherTarget === null
      && c.cutTarget === null && c.lightTarget === null && c.nestTask === null
      && c.inspectKind === null && c.inspectFlowerId === null, '食料と他の作業の分離');
    requireThat(c.carrying === (c.intent === 'storeFruit' ? 'fruit' : null), '食料作業と所持品');
  }
  if (c.intent === 'stockForage') requireThat(c.cacheTarget !== null, '採集後の貯蔵先');
  else requireThat(c.cacheTarget === null, '貯蔵採集以外の行き先');
  for (const key of ['windSeedsReleased', 'butterflyVisits', 'fruitStored', 'fruitRecovered', 'fruitSpoiled']) {
    integer(world.stats[key], `統計.${key}`);
  }
}
