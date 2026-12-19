import { MAX_FLOWER_SEEDS, FLOWER_SEED_LIFETIME, FLOWER_SEED_FLIGHT } from '../simulation/dispersal.js';
import { validColor, validStrength } from '../simulation/flower-glow.js';
import { MAX_BUTTERFLIES, POLLINATION_TICKS, BUTTERFLY_MAX_STAY, BUTTERFLY_MAX_ROAM,
  BUTTERFLY_MAX_GAP, BUTTERFLY_MARGIN } from '../simulation/pollinators.js';

export function validateEmergence(world, checks) {
  const { requireThat, number, integer, array, point, heritage, isRecord } = checks;
  requireThat(isRecord(world.hydrology), '水位');
  number(world.hydrology.level, 0, 1, '池の水位');
  for (const tile of world.tiles) {
    requireThat(!Object.hasOwn(tile, 'snow'), '廃止した積雪項目');
    if (tile.flowerGlow !== undefined) {
      requireThat(tile.terrain === 'land' && !tile.stone && isRecord(tile.flowerGlow)
        && validColor(tile.flowerGlow.color) && validStrength(tile.flowerGlow.strength), '地面の花あかり');
    }
    number(tile.shallow, 0, 1, '浅瀬');
    if (tile.terrain === 'water') requireThat(tile.shallow === 0, '池と陸岸の区別');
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
  for (const actor of world.characters) {
    const seed = actor.social.seed;
    if (!seed) continue;
    requireThat(!seedIds.has(seed.id), '運搬中の花の種IDの一意性');
    seedIds.add(seed.id);
  }
  requireThat(seedIds.size <= MAX_FLOWER_SEEDS, '運搬中を含めた花の種の数');
  for (const flower of world.flowers) {
    // 既存の疎な個体表現は「未受粉」。記録された値の破損は受け入れない。
    if (flower.pollination !== undefined) number(flower.pollination, 0, 1, '花の受粉');
  }
  array(world.butterflies, MAX_BUTTERFLIES, '蝶');
  requireThat(isRecord(world.butterflyTraffic), '蝶の出入り');
  integer(world.butterflyTraffic.nextArrivalTick, '蝶の次回出現時刻', world.tick + BUTTERFLY_MAX_GAP);
  integer(world.butterflyTraffic.nextId, '次の蝶ID');
  const visitorPoint = (value, field) => {
    requireThat(isRecord(value), field);
    number(value.x, -BUTTERFLY_MARGIN, world.width - 1 + BUTTERFLY_MARGIN, `${field}.x`);
    number(value.y, -BUTTERFLY_MARGIN, world.height - 1 + BUTTERFLY_MARGIN, `${field}.y`);
  };
  const butterflyIds = new Set();
  for (const butterfly of world.butterflies) {
    visitorPoint(butterfly, '蝶の位置');
    integer(butterfly.id, '蝶ID');
    requireThat(!butterflyIds.has(butterfly.id), '蝶IDの一意性');
    butterflyIds.add(butterfly.id);
    requireThat(butterfly.id < world.butterflyTraffic.nextId, '蝶IDと次のID');
    requireThat(['wander', 'flower', 'leave'].includes(butterfly.phase), '蝶の訪問段階');
    integer(butterfly.remainingTicks, '蝶の残り滞在時間', BUTTERFLY_MAX_STAY);
    integer(butterfly.roamTicks, '蝶の徘徊時間', BUTTERFLY_MAX_ROAM);
    if (butterfly.phase === 'flower') {
      requireThat(butterfly.destination === null && butterfly.targetFlowerId !== null
        && butterfly.remainingTicks > 0 && butterfly.roamTicks === 0, '訪花の対象と期限');
    } else {
      requireThat(butterfly.targetFlowerId === null && butterfly.visitTicks === 0, '徘徊/退出の非受粉');
      visitorPoint(butterfly.destination, '蝶の移動先');
      if (butterfly.phase === 'wander') {
        floatingPoint(butterfly.destination, '蝶の徘徊先');
        requireThat(butterfly.remainingTicks > 0 && butterfly.roamTicks > 0, '蝶の徘徊期限');
      } else {
        requireThat(butterfly.remainingTicks === 0 && butterfly.roamTicks === 0, '蝶の退出期限');
        const d = butterfly.destination;
        requireThat(d.x === -BUTTERFLY_MARGIN || d.x === world.width - 1 + BUTTERFLY_MARGIN
          || d.y === -BUTTERFLY_MARGIN || d.y === world.height - 1 + BUTTERFLY_MARGIN, '蝶の退出先は外縁');
      }
    }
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
  for (const key of ['windSeedsReleased', 'butterflyVisits', 'fruitStored', 'fruitRecovered', 'fruitSpoiled']) {
    integer(world.stats[key], `統計.${key}`);
  }
}

export function validateCacheTask(world, { requireThat, integer, point }) {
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
}
