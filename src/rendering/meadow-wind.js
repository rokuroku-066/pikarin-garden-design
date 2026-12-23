import { gardenWind } from '../simulation/dispersal.js';

// 小さな変位だけをゆっくり渡す。根元と個体の形は動かさない。
export function breeze(visualTime, offset, rainy = false) {
  return Math.round(Math.sin(visualTime / (rainy ? 1600 : 2400) + offset) * 0.8);
}

/** 風上から届く二つのうねり。風向に沿って庭の座標を移し、隣の草へ同じ波を渡す。 */
export function meadowWind(world, time) {
  if (!time) return null;
  const wind = gardenWind(world);
  const { dx, dy } = wind;
  const travel = time * wind.strength / 100;
  function gust(x, y) {
    const along = x * dx + y * dy - travel;
    const across = y * dx - x * dy;
    const wave = Math.cos(along / 3 + Math.sin(across / 4))
      + Math.sin(along / Math.SQRT2 + across / 3) / 2;
    // 波の谷では静かにする。木立の裏へも同じ時刻に届き、風だけが弱まる。
    return wave > 0 ? wave * wind.at(x, y).strength : 0;
  }
  return { dx, dy, gust };
}
