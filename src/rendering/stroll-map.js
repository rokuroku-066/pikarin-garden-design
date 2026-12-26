import { seasonInfo } from '../simulation/time.js';
import { coatTone } from './coat.js';
import { illustrationContext, oval } from './illustration.js';

const greens = ['#bdde89', '#98cc79', '#e5c77e', '#ccddc7'];

function pin(ctx, color, x, y) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x - 10, y - 8.6, x + 10, y - 8.6, x, y);
  ctx.fillStyle = '#fffcdf';
  ctx.fill();
  ctx.strokeStyle = '#6a4536';
  ctx.lineWidth = 1;
  ctx.stroke();
  oval(ctx, color, x, y - 4.1, 1.87);
}

// 行き先は二つ。残りの道は実際に決まっている区間だけを描く。
export function paintStrollMap(canvas, world, actor) {
  const { character: c, social: { task } } = actor;
  // 普段は一か所目を中心に固定する。水を迂回して範囲を外れたときだけ引く。
  const { x, y } = task.stops[0];
  const extent = Math.max(6, ...[c, ...c.path].map(p => Math.max(Math.abs(p.x - x), Math.abs(p.y - y))));
  const size = 30 / extent;
  const ctx = illustrationContext(canvas, 74, 74);
  const px = i => 37 + (i - x) * size;
  const py = j => 37 + (j - y) * size;
  ctx.fillStyle = '#f5eed4';
  ctx.fillRect(0, 0, 74, 74);
  ctx.save();
  ctx.beginPath();
  ctx.rect(px(-.5), py(-.5), size * world.width, size * world.height);
  ctx.clip();
  ctx.fillStyle = greens[seasonInfo(world).index];
  ctx.fillRect(0, 0, 74, 74);
  for (let j = Math.max(0, Math.floor(y - 38 / size)); j < world.height && py(j - .5) < 74; j++) {
    for (let i = Math.max(0, Math.floor(x - 38 / size)); i < world.width && px(i - .5) < 74; i++) {
      const tile = world.tiles[j * world.width + i];
      const water = tile.terrain === 'water' || tile.puddle > .35 || tile.shallow > .2;
      if (water) oval(ctx, '#72c4d2', px(i), py(j), size * .74);
      else if (tile.wear > .4) oval(ctx, '#d9ae75', px(i), py(j), size * .61);
      else if (tile.shade > .4) oval(ctx, '#77ae72', px(i), py(j), size * .74);
    }
  }
  ctx.restore();
  for (const t of world.trees) {
    if (t.growth < .45) continue;
    oval(ctx, '#477857', px(t.x), py(t.y), 2.82, 3.42);
    oval(ctx, '#8abb57', px(t.x), py(t.y) - 1, 2.36, 2.42);
  }
  for (const n of world.nests) {
    oval(ctx, '#9e6841', px(n.x), py(n.y), 3.95, 2.69);
    oval(ctx, '#fff7cc', px(n.x), py(n.y) - .43, 2.92, 1.53);
  }
  for (const f of world.flowers) {
    if (f.phase !== 'bloom') continue;
    oval(ctx, '#fff9ec', px(f.x), py(f.y), 1.73);
    oval(ctx, f.heritage.color, px(f.x), py(f.y), 1.16);
  }
  for (const p of c.path) {
    oval(ctx, '#6d6442', px(p.x), py(p.y), 1.63);
    oval(ctx, '#fff7c1', px(p.x), py(p.y), 1.17);
  }
  task.stops.forEach((p, index) => {
    const color = index === task.index ? '#e95743' : index < task.index ? '#529c62' : '#629bc3';
    pin(ctx, color, px(p.x), py(p.y));
  });
  const cx = px(c.x), cy = py(c.y);
  oval(ctx, '#683b19', cx, cy, 5.25);
  oval(ctx, coatTone(actor.traits.hue).color, cx, cy, 4.31);
  for (const side of [-1, 1]) {
    oval(ctx, '#432819', cx + side * 1.73, cy - .63, .65, .85);
    oval(ctx, '#f69c6c', cx + side * 2.75, cy + .73, .9, .71);
  }
  const target = task.stops[task.index];
  if (Math.abs(px(target.x) - cx) <= 4 && Math.abs(py(target.y) - 3 - cy) <= 4) {
    oval(ctx, '#fffcdf', cx, cy + 5, 4.68, 1.84);
    oval(ctx, '#e95743', cx, cy + 5, 3.95, 1.21);
  }
}
