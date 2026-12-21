import { drawHeart } from './expressions.js';
import { paintMemoryGround } from './memory-landscape.js';
import { drawPikarin, pikarinScale } from './pikarin.js';
import { paintPixels } from './pixels.js';
import { favoriteFlower } from '../character/flower-memory.js';

export const friendshipColors = (actor, pair) => [actor, pair.actor]
  .map(person => favoriteFlower(person)?.color ?? '#fffdf5');

const bloom = [
  '  lr  ',
  ' lhwrr',
  'llyyrr',
  'llyyrr',
  ' llrr ',
  '  ss  ',
];

// 中央から左右に一輪ずつ。色は挿絵を見ている時点でのふたりのお気に入り。
function garland(ctx, flowers, colors) {
  for (let i = 0; i < 15; i++) {
    const n = Math.ceil(i / 2);
    const x = 56 + (i % 2 ? -7 : 7) * n;
    const y = 57 - Math.floor(n * n / 12);
    ctx.fillStyle = '#487450';
    ctx.fillRect(x - 4, y + 2, 8, 2);
    ctx.fillRect(x - 4, y, 2, 2);
    ctx.fillStyle = '#8ebf53';
    ctx.fillRect(x - 3, y + 1, 2, 2);
    if (i < flowers) {
      const side = i % 2 ? 0 : 1;
      paintPixels(ctx, bloom, { l: colors[i ? side : 0], r: colors[i ? side : 1],
        s: '#a15a3c', h: '#fffef1', w: '#fff3ad', y: '#ed9439' }, x - 3, y - 3);
    }
  }
}

export function paintFriendship(canvas, actor, pair, when, flowers, colors) {
  canvas.width = 112;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const shade = paintMemoryGround(ctx, 0, when, canvas.width, canvas.height);
  for (const [i, person] of [actor, pair.actor].entries()) {
    const { hue, appearance } = person.traits;
    const age = person.origin === 'birth' ? pair.seen - person.bornTick : undefined;
    const scale = pikarinScale(age, appearance.size);
    const x = i ? 79 : 33;
    const half = Math.round(15 * scale);
    ctx.fillStyle = shade;
    ctx.fillRect(x - half, 50, half * 2, 3);
    ctx.save();
    ctx.translate(x, 51);
    ctx.scale(scale, scale);
    drawPikarin(ctx, 0, 0, { hue, appearance, facing: i ? 'left' : 'right' });
    ctx.restore();
  }
  ctx.fillStyle = '#fffcec';
  for (const [x, y] of [[8, 10], [101, 15], [48, 7], [65, 11]]) {
    ctx.fillRect(x - 1, y, 3, 1);
    ctx.fillRect(x, y - 1, 1, 3);
  }
  if (pair.mutual) drawHeart(ctx, 56, 18);
  garland(ctx, flowers, colors);
}
