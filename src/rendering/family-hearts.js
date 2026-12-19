import { drawHeart } from './expressions.js';

// 重なりをほどいた後の頭の位置を使う。どちらか一方だけが見えるときは出さない。
export function drawFamilyHearts(ctx, pair, figures, bounds, time) {
  const positions = [];
  for (const actor of [pair.parent, pair.child]) {
    const figure = figures.find(f => f.id === actor.id);
    if (!figure) return;
    const b = figure.bounds;
    const x = Math.round(b.left + b.width / 2);
    const y = Math.floor(b.top) - 8;
    if (bounds && (x - 3 < bounds.left || x + 3 >= bounds.right || y - 4 < bounds.top
      || b.top + b.height / 2 >= bounds.bottom)) return;
    if (figures.some(({ bounds: box }) => x + 4 > box.left && x - 3 < box.left + box.width
      && y + 5 > box.top && y - 4 < box.top + box.height)) return;
    positions.push({ x, y });
  }
  const [a, b] = positions;
  if (Math.abs(a.x - b.x) < 8 && Math.abs(a.y - b.y) < 8) return;
  const bob = Math.round(Math.sin(time / 310));
  ctx.save();
  for (const { x, y } of positions) drawHeart(ctx, x, y + bob);
  ctx.restore();
}
