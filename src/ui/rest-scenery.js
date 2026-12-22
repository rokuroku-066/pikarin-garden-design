import { flowerColorName, petalColor } from '../core/color.js';
import { cloverExclusions } from '../rendering/path-clover.js';
import { moonPool } from '../rendering/moonlight.js';
import { visiblePlume } from '../rendering/plumes.js';
import { GLOWING } from '../simulation/living-light.js';
import { ripePlume } from '../simulation/plumes.js';
import { isSnowing } from '../simulation/seasons.js';
import { distance } from '../simulation/spatial.js';
import { daylight } from '../simulation/time.js';
import { inTheOpen } from './night-watch.js';

// 二方向以上へ草が続く場所を中心にする。紹介中は同じ中心だけを確かめる。
function grassScenery(world, kind, current, consider) {
  const { width, tiles } = world;
  const reserved = kind === 'plumes' && cloverExclusions(world);
  function mark(i) {
    const cell = tiles[i];
    if (!cell) return;
    if (!reserved) return cell.lightGrass?.strength >= GLOWING && 'glow';
    if (visiblePlume(cell, i, reserved) && ripePlume(cell.plume)) return cell.plume.kind;
  }
  const point = i => ({ x: i % width, y: Math.floor(i / width) });
  const start = current ? current.point.y * width + current.point.x : 0;
  const end = current ? start + 1 : tiles.length;
  for (let i = start; i < end; i++) {
    const color = mark(i);
    if (!color) continue;
    const x = i % width;
    const links = [i - width, i + width, x ? i - 1 : -1, x + 1 < width ? i + 1 : -1];
    const count = links.filter(j => mark(j) === color && inTheOpen(world, point(j))).length;
    if (count < 2) continue;
    const caption = color === 'glow' ? '夜道の草に、花の色が連なっています'
      : (color === 'gold' ? '金' : '銀') + 'の穂が、ひとところに集まっています';
    consider(point(i), caption, count);
  }
}

// 全員が休んでいる間だけ短く寄る。最近の種類・場所はこのカメラだけが覚える。
export function restScenery(world, tour, shot) {
  if (shot.score || shot.story) {
    tour.quiet = null;
    return;
  }
  const quiet = tour.quiet ??= { since: world.tick, visited: [] };
  const current = tour.shot?.key === 'scenery' && tour.shot;
  if (current) {
    quiet.since = world.tick;
    if (world.tick - tour.since >= 32) return;
  } else if (world.tick - quiet.since < 160) return;
  const actor = world.characters.find(a => a.id === shot.key);
  const recent = tour.recentScenery ??= [];
  const snow = isSnowing(world);
  const rain = world.weather === 'rain' && !snow;
  const order = ['nightPath', 'plumes', 'flower'];
  if (rain) order.unshift('pond');
  else order.push('pond');
  order.push('tree');
  const last = kind => recent.findLastIndex(item => item.kind === kind);
  for (const kind of current ? [current.kind] : order.sort((a, b) => last(a) - last(b))) {
    let best, score = -Infinity;
    function consider(point, caption, size = 1) {
      if (current && distance(point, current.point)) return;
      if (!current && (distance(point, actor.character) < 8 || quiet.visited.some(v => distance(v, point) < 6))) return;
      if (!inTheOpen(world, point, kind === 'tree')) return;
      // 草のつながりは最大四方向。最近の場所から離れた候補を先にする。
      const priority = size - (recent.some(item => distance(item.point, point) < 6) ? 5 : 0);
      if (priority <= score) return;
      score = priority;
      best = { key: 'scenery', kind, score: 0, point: { x: point.x, y: point.y }, caption };
    }
    if (kind === 'pond') {
      const pool = current ? current.point : moonPool(world);
      if (pool) consider(pool, rain ? '雨粒が池に小さな輪を描いています'
        : snow ? '池の上にも雪がひらひら' : '池の水面がゆらゆら');
    } else if (kind === 'flower') {
      for (const flower of world.flowers) if (flower.phase === 'bloom') {
        const color = flowerColorName(petalColor(flower));
        consider(flower, (color ? color + 'の花' : '小さな花') + 'が咲いています');
      }
    } else if (kind === 'tree') {
      for (const tree of world.trees) if (tree.growth >= .8 && tree.fruit >= 1) {
        consider(tree, '枝の先に、木の実がなっています');
      }
    } else if (kind === 'plumes' || !daylight(world)) {
      grassScenery(world, kind, current, consider);
    }
    if (!best) continue;
    if (!current) {
      quiet.visited.push(best.point);
      recent.push({ kind, point: best.point });
      if (recent.length > 4) recent.shift();
    }
    return best;
  }
  quiet.since = world.tick;
}
