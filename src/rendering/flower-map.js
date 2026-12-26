import { onFlowerMap } from '../records/flower-map.js';
import { floret, oval } from './illustration.js';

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
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const radius = i % 2 ? 2 : 6;
    ctx.lineTo(x + radius * Math.cos(i * Math.PI / 4), y + radius * Math.sin(i * Math.PI / 4));
  }
  ctx.closePath();
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function marker(ctx, plant, tile, linked) {
  const x = (plant.x + 0.5) * tile, y = (plant.y + 0.5) * tile;
  const radius = tile / 2 - 1;
  if (plant.phase === 'bloom') {
    oval(ctx, ink, x, y, radius);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(radius / 3.8, radius / 3.8);
    floret(ctx, 0, 0, plant.heritage.color);
    ctx.restore();
  } else {
    oval(ctx, ink, x, y, 3.3);
    oval(ctx, '#bfe3a1', x, y, 2.2);
  }
  if (linked) {
    ctx.beginPath();
    ctx.arc(x, y, radius + .5, 0, Math.PI * 2);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 1.5;
    ctx.stroke();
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
    ctx.beginPath();
    ctx.moveTo(x - dx * 5, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y - dy * 5);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = paper;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}
