import { distance } from './spatial.js';

// 独立なら元の家にも住人が残り、移転ならその家だけが空く。
export function competingHomes(world, vacated = null) {
  const homes = world.nests.filter(home => home !== vacated);
  for (const group of world.groups) if (group.split) homes.push(group.split);
  return homes;
}

// 各家からの通いやすさは、採取の一手と移動の歩数の合計に反比例する。
// 競合する家の分を先に集計し、候補地が増やせる取り分だけを比べる。
export function foragingGain(competitors, food) {
  const sources = food.map(point => ({
    point, access: competitors.reduce((sum, home) => sum + 1 / (1 + distance(home, point)), 0),
  }));
  return site => {
    let gain = 0;
    for (const { point, access } of sources) {
      const pressure = access * (1 + distance(site, point));
      if (pressure < 1) gain += point.fruit * (1 - pressure) / (1 + pressure);
    }
    return gain;
  };
}
