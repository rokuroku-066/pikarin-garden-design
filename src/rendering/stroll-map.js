import { seasonInfo } from '../simulation/time.js';
import { coatTone } from './coat.js';
import { hash, paintPixels } from './pixels.js';

const greens = ['#bdde89', '#98cc79', '#e5c77e', '#ccddc7'];
const pin = ['  aaa  ', ' awwwa ', 'awgggwa', 'awgggwa', ' awwwa ', '  awa  ', '   a   '];
const face = ['   aaa   ', ' aayyyaa ', ' ayyyyya ', 'ayyyyyyya', 'ayayyyaya', 'aypyyypya', ' ayyyyya ', ' aayyyaa ', '   aaa   '];
const tree = ['  gg  ', ' gllg ', 'gllllg', 'glglgg', ' gggg ', '  bb  '];
const nest = [' ggggg ', 'gygygyg', 'gwwwbbg', ' bwbbb ', '  bbb  '];

// 行き先は二つ。残りの道は実際に決まっている区間だけを描く。
export function paintStrollMap(canvas, world, actor) {
  const { character: c, social: { task } } = actor;
  // 普段は一か所目を中心に固定する。水を迂回して範囲を外れたときだけ引く。
  const { x, y } = task.stops[0];
  const extent = Math.max(6, ...[c, ...c.path].map(p => Math.max(Math.abs(p.x - x), Math.abs(p.y - y))));
  const size = 30 / extent;
  if (canvas.width !== 74 || canvas.height !== 74) {
    canvas.width = 74;
    canvas.height = 74;
  }
  const ctx = canvas.getContext('2d');
  const px = i => Math.round(37 + (i - x) * size);
  const py = j => Math.round(37 + (j - y) * size);
  const grass = greens[seasonInfo(world).index];
  const rect = (color, x, y, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  rect('#f5eed4', 0, 0, 74, 74);
  for (let j = Math.max(0, Math.floor(y - 38 / size)); j < world.height && py(j - .5) < 74; j++) {
    for (let i = Math.max(0, Math.floor(x - 38 / size)); i < world.width && px(i - .5) < 74; i++) {
      const tile = world.tiles[j * world.width + i];
      const water = tile.terrain === 'water' || tile.puddle > .35 || tile.shallow > .2;
      const base = tile.stone ? '#f6e4c3' : water ? '#72c4d2' : tile.wear > .4 ? '#d9ae75'
        : tile.shade > .4 ? '#77ae72' : grass;
      rect(base, px(i - .5), py(j - .5), Math.ceil(size), Math.ceil(size));
      if (hash(i, j) % 4 === 0 && !tile.stone) {
        if (water) rect('#c6f3ea', px(i) - 1, py(j), 3, 1);
        else if (base === grass) {
          rect('#ffffff66', px(i) - 1, py(j), 2, 1);
          rect('#68925680', px(i) + 1, py(j) - 1, 1, 2);
        }
      }
    }
  }
  for (const t of world.trees) {
    if (t.growth >= .45) paintPixels(ctx, tree, { g: '#477857', l: '#8abb57', b: '#905735' }, px(t.x) - 3, py(t.y) - 4);
  }
  for (const n of world.nests) {
    paintPixels(ctx, nest, { g: '#5d8243', y: '#f1d378', w: '#fff7cc', b: '#9e6841' }, px(n.x) - 3, py(n.y) - 3);
  }
  for (const f of world.flowers) {
    if (f.phase !== 'bloom') continue;
    rect('#fff9ec', px(f.x) - 1, py(f.y) - 1, 3, 3);
    rect(f.heritage?.color ?? '#fff9ec', px(f.x) - 1, py(f.y) - 1, 2, 2);
  }
  for (const p of c.path) {
    rect('#6d6442', px(p.x) - 1, py(p.y) - 1, 3, 3);
    rect('#fff7c1', px(p.x) - 1, py(p.y) - 1, 2, 2);
  }
  task.stops.forEach((p, index) => {
    const g = index === task.index ? '#e95743' : index < task.index ? '#529c62' : '#629bc3';
    paintPixels(ctx, pin, { a: '#6a4536', w: '#fffcdf', g }, px(p.x) - 3, py(p.y) - 6);
  });
  paintPixels(ctx, face, { a: '#683b19', y: coatTone(actor.traits.hue).color, p: '#f69c6c' }, px(c.x) - 4, py(c.y) - 4);
  const target = task.stops[task.index];
  if (Math.abs(px(target.x) - px(c.x)) <= 4 && Math.abs(py(target.y) - 3 - py(c.y)) <= 4) {
    rect('#fffcdf', px(c.x) - 4, py(c.y) + 4, 9, 3);
    rect('#e95743', px(c.x) - 3, py(c.y) + 5, 7, 2);
  }
}
