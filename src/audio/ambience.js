import { clamp } from '../core/config.js';
import { isWarming } from '../simulation/campfire.js';
import { windAt } from '../simulation/dispersal.js';
import { isSnowing } from '../simulation/seasons.js';
import { tileAt } from '../simulation/spatial.js';
import { dayInfo, daylight } from '../simulation/time.js';

// 一番近い音源を基準にする。池の広さや木の本数だけでは音を大きくしない。
function proximity(point, source, radius) {
  return clamp(1 - Math.hypot(point.x - source.x, point.y - source.y) / radius);
}

function waterside(world, point, radius = 5) {
  let near = 0;
  for (let y = Math.ceil(point.y - radius); y <= point.y + radius; y++) {
    for (let x = Math.ceil(point.x - radius); x <= point.x + radius; x++) {
      const tile = tileAt(world, x, y);
      if (!tile) continue;
      const depth = tile.terrain === 'water' ? 1 : tile.shallow;
      if (depth > 0) near = Math.max(near, depth * proximity(point, { x, y }, radius));
    }
  }
  return near;
}

// world は見守っている子のビュー。風景に寄ったら直前の子の行動を引き継がない。
export function ambienceLevels(world, focus, volume = 1) {
  const character = focus ? null : world.character;
  const point = focus ?? character;
  const snow = isSnowing(world);
  const rain = world.weather === 'rain' && !snow;
  const light = dayInfo(world).phase === '夜' ? 0 : daylight(world);
  const wind = point ? windAt(world, point).strength : 0;
  let trees = 0;
  if (point) for (const tree of world.trees) {
    trees = Math.max(trees, proximity(point, tree, 5) * clamp(tree.growth));
  }
  const bird = point && world.bird ? proximity(point, world.bird, 7) : 0;
  const warming = character && isWarming(world, character);
  const fire = point && world.campfire ? proximity(point, world.campfire, 6) : 0;
  const levels = {
    leaves: (.27 + .48 * wind + .32 * trees) * (snow ? .45 : rain ? .36 : light ? 1 : .72),
    birds: light && world.weather !== 'rain' ? .28 + .15 * light + .24 * bird : 0,
    rain: rain ? (character?.action === 'shelter' ? .42 : .72) : 0,
    water: point ? .76 * waterside(world, point) : 0,
    fire: warming ? .78 : .68 * fire,
  };
  // 音が重なる場面は全体を絞り、眠っている間はさらに抑える。
  const limit = Math.min(1, .85 / Math.hypot(...Object.values(levels)));
  const scale = clamp(volume) * limit * (character?.action === 'sleep' ? .5 : 1);
  for (const name in levels) levels[name] *= scale;
  return levels;
}
