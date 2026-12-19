import { MAX_FLOWER_SEEDS, FLOWER_SEED_LIFETIME, FLOWER_SEED_FLIGHT } from '../simulation/dispersal.js';
import { validColor } from '../simulation/flower-glow.js';

const samePoint = (a, b) => a.x === b.x && a.y === b.y;

export function validateFlowerSeeds(world, checks, floatingPoint) {
  const { requireThat, integer, array, point, heritage, isRecord } = checks;
  const actors = new Map([...world.characters, ...world.population.history].map(a => [a.id, a]));
  const seedIds = new Set();
  integer(world.nextFlowerSeedId, '次の飛行種ID');
  function claimSeedId(id) {
    integer(id, '飛行種ID', world.nextFlowerSeedId - 1);
    requireThat(!seedIds.has(id), '花の種IDの一意性');
    seedIds.add(id);
  }

  // 毛についている間は種の座標が出発点を表す。落ちた先では位置を更新し、別の場所への旅だけを残す。
  function journey(record, location, carrier) {
    requireThat(isRecord(record), '種の旅');
    const actor = actors.get(record.actorId);
    requireThat(actor && (!carrier || actor === carrier), '種を運んだ個体');
    const end = actor.deathTick ?? world.tick;
    integer(record.tick, '種がついた時刻', end);
    requireThat(record.tick > 0 && record.tick >= actor.bornTick, '種を運んだ時の生存');
    point(record.from, '種がついた場所');
    if (carrier) {
      requireThat(record.landedTick === undefined && samePoint(record.from, location), '毛についている種の出発点');
    } else {
      integer(record.landedTick, '種が落ちた時刻', end);
      requireThat(record.landedTick >= record.tick && !samePoint(record.from, location), '種の旅の時間と場所');
    }
  }

  function windSeed(seed, carrier) {
    floatingPoint(seed, '飛行種の位置');
    claimSeedId(seed.id);
    integer(seed.age, '飛行種の経過', FLOWER_SEED_LIFETIME - 1);
    integer(seed.flight, '飛行種の残り飛行', FLOWER_SEED_FLIGHT);
    integer(seed.kind, '飛行種の種類', 2);
    if (seed.flight === 0) point(seed, '着地した種');
    heritage(seed.heritage, '飛行種の形質');
    if (carrier || seed.journey !== undefined) {
      requireThat(seed.flight === 0 && !seed.plantedBy && !seed.firstGift && !seed.playerCare, '旅をする野生の種');
      journey(seed.journey, seed, carrier);
    }
    if (carrier) {
      requireThat(!world.characters.some(a => a.social.task?.seedId === seed.id), '拾いに行く種と毛についた種の区別');
      requireThat(Array.isArray(world.progress?.queue) && !world.progress.queue.some(item =>
        item?.op?.type === 'collect' && item.op.kind !== 'tree' && item.op.id === seed.id), '採取する種と毛についた種の区別');
    }
  }

  array(world.flowerSeeds, MAX_FLOWER_SEEDS, '風に運ばれる種');
  for (const seed of world.flowerSeeds) windSeed(seed);
  for (const actor of world.characters) {
    if (actor.travellingSeed !== undefined) windSeed(actor.travellingSeed, actor);
    if (actor.social.seed) {
      requireThat(actor.social.seed.journey === undefined, '手で拾った種の旅の終了');
      claimSeedId(actor.social.seed.id);
    }
  }
  requireThat(seedIds.size <= MAX_FLOWER_SEEDS, '運搬中を含めた花の種の数');
  requireThat(world.population.history.every(a => a.travellingSeed === undefined), '死亡時の種の返却');
  requireThat(Array.isArray(world.progress?.seeds) && world.progress.seeds.every(seed => seed?.journey === undefined),
    '種箱に入れた種の旅の終了');

  // 発芽した種のIDも重複できないが、種の在庫には含めない。
  for (const flower of world.flowers) {
    if (flower.originSeedId !== undefined) claimSeedId(flower.originSeedId);
    if (flower.journey === undefined) continue;
    requireThat(flower.originSeedId !== undefined && flower.plantedBy === 'wild' && !flower.firstGift, '旅の種から育った株');
    journey(flower.journey, flower);
  }

  // 開花は死後でもよい。株が残っている場合だけ、保存した旅と当時の色を照合する。
  const remembered = new Set();
  for (const actor of actors.values()) {
    const bloom = actor.seedBloom;
    if (bloom === undefined) continue;
    point(bloom, '旅の種の開花地点');
    journey(bloom, bloom);
    integer(bloom.flowerId, '旅の種の花ID', world.nextFlowerId - 1);
    integer(bloom.bloomTick, '旅の種の開花時刻', world.tick);
    requireThat(bloom.actorId === actor.id && !remembered.has(bloom.flowerId), '旅の種を運んだ本人の記録');
    remembered.add(bloom.flowerId);
    requireThat(bloom.bloomTick > bloom.landedTick && validColor(bloom.color), '旅の種が咲いた時刻と色');
    const flower = world.flowers.find(f => f.id === bloom.flowerId);
    if (flower) {
      const trip = flower.journey;
      requireThat(flower.bloomed && samePoint(flower, bloom) && flower.heritage?.color === bloom.color
        && trip?.actorId === actor.id && trip.tick === bloom.tick && trip.landedTick === bloom.landedTick
        && samePoint(trip.from, bloom.from), '旅の種の開花記録と株の一致');
    }
  }
}
