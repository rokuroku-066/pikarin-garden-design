import { MAX_FIREFLIES, FIREFLY_RADIUS, FIREFLY_MAX_LIFETIME, FIREFLY_MIN_LIFETIME,
  FIREFLY_MAX_ROAM, FIREFLY_MAX_GAP, FIREFLY_FADE_TICKS } from '../simulation/fireflies.js';

/** 蛍の位置と途中段階を検査する。読込時に移動や明滅を作り直さない。 */
export function validateFireflies(world, { requireThat, number, integer, array, point, isRecord }) {
  array(world.fireflies, MAX_FIREFLIES, '蛍');
  requireThat(isRecord(world.fireflyTraffic), '蛍の出現予定');
  integer(world.fireflyTraffic.nextArrivalTick, '蛍の次回出現時刻', world.tick + FIREFLY_MAX_GAP);
  integer(world.fireflyTraffic.nextId, '次の蛍ID');
  const floatingPoint = (value, field) => {
    requireThat(isRecord(value), field);
    number(value.x, 0, world.width - 1, `${field}.x`);
    number(value.y, 0, world.height - 1, `${field}.y`);
  };
  const ids = new Set();
  for (const firefly of world.fireflies) {
    floatingPoint(firefly, '蛍の位置');
    point(firefly.anchor, '蛍の発生地点');
    floatingPoint(firefly.destination, '蛍の移動先');
    for (const position of [firefly, firefly.destination]) requireThat(
      Math.hypot(position.x - firefly.anchor.x, position.y - firefly.anchor.y) <= FIREFLY_RADIUS + 1e-12,
      '蛍の飛行範囲');
    integer(firefly.id, '蛍ID');
    requireThat(!ids.has(firefly.id) && firefly.id < world.fireflyTraffic.nextId, '蛍IDの一意性と次のID');
    ids.add(firefly.id);
    integer(firefly.age, '蛍の経過時間', FIREFLY_MAX_LIFETIME + FIREFLY_FADE_TICKS);
    integer(firefly.remainingTicks, '蛍の残り寿命', FIREFLY_MAX_LIFETIME);
    integer(firefly.roamTicks, '蛍の徘徊時間', FIREFLY_MAX_ROAM);
    integer(firefly.fadeTicks, '蛍の消灯時間', FIREFLY_FADE_TICKS);
    requireThat(['glow', 'fade'].includes(firefly.phase), '蛍の段階');
    if (firefly.phase === 'glow') {
      requireThat(firefly.fadeTicks === 0 && firefly.remainingTicks > 0 && firefly.roamTicks > 0,
        '蛍の飛行中の期限');
      number(firefly.age + firefly.remainingTicks, FIREFLY_MIN_LIFETIME, FIREFLY_MAX_LIFETIME, '蛍の寿命');
    } else {
      requireThat(firefly.remainingTicks === 0 && firefly.roamTicks === 0 && firefly.fadeTicks > 0,
        '蛍の消灯中の期限');
      // 次tickで年齢上限を超える保存や、出生前に消灯した状態を受け入れない。
      number(firefly.age - (FIREFLY_FADE_TICKS - firefly.fadeTicks), 1, FIREFLY_MAX_LIFETIME,
        '蛍の消灯開始時の年齢');
    }
  }
}
