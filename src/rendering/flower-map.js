import { onFlowerMap } from '../records/flower-map.js';
import { petalColor } from '../core/color.js';

const ink = '#26352d', gold = '#ffdd65', paper = '#fffce1';

// 一本の点線は記録のある両端だけを結ぶ。歩いた道を補わない。
function endpoints(ctx, from, to, tile) {
  const x = (from.x + 0.5) * tile, y = (from.y + 0.5) * tile;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo((to.x + 0.5) * tile, (to.y + 0.5) * tile);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([2, 2]);
  ctx.strokeStyle = paper;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function star(ctx, from, tile, occupied) {
  // 旅のあとで出発点にも株が育ったら、花の中心を避けて星を添える。
  const inset = occupied ? 0 : tile / 2;
  const x = from.x * tile + inset, y = from.y * tile + inset;
  ctx.fillStyle = ink;
  ctx.fillRect(x - 1, y - 5, 3, 11);
  ctx.fillRect(x - 5, y - 1, 11, 3);
  ctx.fillStyle = paper;
  ctx.fillRect(x, y - 4, 1, 9);
  ctx.fillRect(x - 4, y, 9, 1);
  ctx.fillRect(x - 1, y - 1, 3, 3);
}

function marker(ctx, plant, tile, linked) {
  const x = (plant.x + 0.5) * tile, y = (plant.y + 0.5) * tile;
  const radius = tile / 2 - 1;
  if (plant.phase === 'bloom') {
    const petal = (color, r) => {
      ctx.fillStyle = color;
      const cut = tile <= 8 ? 1 : 2;
      ctx.fillRect(x - r + cut, y - r, 2 * (r - cut) + 1, 2 * r + 1);
      ctx.fillRect(x - r, y - r + cut, 2 * r + 1, 2 * (r - cut) + 1);
      if (tile > 8) {
        ctx.fillRect(x - r + 1, y + r - 2, 2 * r - 1, 2);
        ctx.fillStyle = ink;
        ctx.fillRect(x, y + r - 1, 1, 2);
      }
    };
    petal(ink, radius);
    petal(petalColor(plant), radius - 1);
    ctx.fillStyle = '#84442b';
    ctx.fillRect(x - 1, y, 3, tile <= 8 ? 1 : 2);
    ctx.fillStyle = gold;
    ctx.fillRect(x, y, 1, 1);
    ctx.fillStyle = paper;
    ctx.fillRect(x - 1, y - radius + 1, 2, 1);
  } else {
    ctx.fillStyle = ink;
    ctx.fillRect(x - 2, y - 2, 5, 5);
    ctx.fillStyle = '#bfe3a1';
    ctx.fillRect(x - 1, y - 1, 3, 3);
    ctx.fillStyle = ink;
    ctx.fillRect(x, y, 1, 1);
  }
  if (linked) {
    ctx.fillStyle = gold;
    for (const side of [-1, 1]) {
      ctx.fillRect(x + side * radius, y - 2, 1, 5);
      ctx.fillRect(x - 2, y + side * radius, 5, 1);
    }
  }
}

export function drawFlowerMap(ctx, world, tile, id) {
  const plant = world.flowers.find(item => item.id === id && onFlowerMap(item));
  const journey = plant?.journey;
  if (journey) endpoints(ctx, journey.from, plant, tile);
  for (const item of world.flowers) {
    if (onFlowerMap(item)) marker(ctx, item, tile, journey && item.journey?.actorId === journey.actorId);
  }
  if (journey) {
    const occupied = world.flowers.some(item => onFlowerMap(item) && item.x === journey.from.x && item.y === journey.from.y);
    star(ctx, journey.from, tile, occupied);
  }
  if (!plant) return;
  // 四隅だけを囲み、花色と隣の株を残す。
  const edge = tile / 2 + 2;
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
    const x = (plant.x + 0.5) * tile + edge * dx, y = (plant.y + 0.5) * tile + edge * dy;
    ctx.fillStyle = ink;
    ctx.fillRect(x - dx, y - dy, -dx * 4, -dy * 2);
    ctx.fillRect(x - dx, y - dy, -dx * 2, -dy * 4);
    ctx.fillStyle = paper;
    ctx.fillRect(x, y, -dx * 5, -dy * 2);
    ctx.fillRect(x, y, -dx * 2, -dy * 5);
  }
}
