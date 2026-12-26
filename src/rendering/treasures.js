import { mixColor } from '../core/color.js';
import { heart, oval } from './illustration.js';

export function drawBead(ctx, color, x, y, radius) {
  const glass = ctx.createRadialGradient(x - radius * .36, y - radius * .54, 0, x, y, radius);
  glass.addColorStop(0, '#fffce7');
  glass.addColorStop(.5, color);
  glass.addColorStop(1, mixColor(color, '#763345', .51));
  oval(ctx, glass, x, y, radius);
}

export function drawTreasure(ctx, item, x, y, beads = item.beads) {
  if (item.kind === 'stone') {
    oval(ctx, '#497387', x, y, 4.8, 3.74, -.23);
    oval(ctx, '#85cfd5', x, y - .8, 4.24, 2.8, -.23);
    oval(ctx, '#e3ffff', x - 1, y - 1.8, 2.12, .62, -.43);
  } else if (item.kind === 'leaf') {
    oval(ctx, '#4b7737', x, y, 3.11, 5.58, .8);
    oval(ctx, '#b0d64e', x - .51, y - .5, 2.51, 5.25, .8);
    oval(ctx, '#497332', x - 1, y + 1, .44, 5, .8);
  } else {
    heart(ctx, x, y, item.color ?? '#ffb0c7');
    oval(ctx, '#fff5e6', x - 1.91, y - 1.84, 1.09, .52, -.62);
  }
  if (!beads?.length) return;
  oval(ctx, '#946038', x, y + 3, 4, .62);
  for (const [i, bead] of beads.entries()) {
    drawBead(ctx, bead.color, x + (i - (beads.length - 1) / 2) * 3, y + 3, 1.45);
  }
}

// 同じ家の子たちが持ち帰った順に種類ごとの台を決め、最近眺めた品を手前に置く。
export function shelfContents(world) {
  const owner = world.actor ?? world.characters[0];
  const pieces = [];
  for (const actor of world.characters) {
    if (actor.groupId !== owner.groupId) continue;
    for (const item of actor.treasures.items) {
      pieces.push({ item, id: actor.id, held: actor.treasures.viewing?.kind === item.kind });
    }
  }
  pieces.sort((a, b) => a.item.tick - b.item.tick || a.id - b.id);
  const shelves = new Map();
  for (const piece of pieces) {
    const { kind } = piece.item;
    if (!shelves.has(kind)) shelves.set(kind, []);
    if (!piece.held) shelves.get(kind).push(piece);
  }
  const recent = ({ item }) => item.viewedAt ?? item.tick;
  return Array.from(shelves.values(), stack => stack.sort((a, b) => recent(b) - recent(a) || a.id - b.id)
    .slice(0, 3).map(piece => piece.item));
}
