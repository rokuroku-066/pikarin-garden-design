import { floret, heart, illustrationContext, oval } from './illustration.js';
import { paintMemoryGround } from './memory-landscape.js';
import { drawPortrait, portraitScale } from './pikarin.js';
import { favoriteFlower } from '../character/flower-memory.js';

export const friendshipColors = (actor, pair) => [actor, pair.actor]
  .map(person => favoriteFlower(person)?.color ?? '#fffdf5');

// 中央の一輪はふたりの花色を半分ずつ使う。次の一輪からは左右交互。
function garland(ctx, flowers, colors) {
  const first = ctx.createLinearGradient(52, 0, 60, 0);
  first.addColorStop(.5, colors[0]);
  first.addColorStop(.5, colors[1]);
  ctx.beginPath();
  ctx.moveTo(5, 54);
  ctx.quadraticCurveTo(56, 64, 107, 54);
  ctx.strokeStyle = '#487450';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  for (let i = 0; i < 15; i++) {
    const n = Math.ceil(i / 2);
    const x = 56 + (i % 2 ? -7 : 7) * n;
    const y = 57 - n * n / 10;
    oval(ctx, '#487450', x - 2.8, y + 1.3, 2.4, 1.23, .65);
    if (i < flowers) floret(ctx, x, y, i === 0 ? first : colors[i % 2 ? 0 : 1]);
  }
}

export function paintFriendship(canvas, actor, pair, when, flowers, colors) {
  const ctx = illustrationContext(canvas, 112, 64);
  const shade = paintMemoryGround(ctx, 0, when, 112, 64);
  for (const [i, person] of [actor, pair.actor].entries()) {
    const scale = portraitScale(person, pair.seen);
    const x = i ? 79 : 33;
    oval(ctx, shade, x, 51, 15 * scale, 2);
    drawPortrait(ctx, person.traits, x, 51, scale, { facing: i ? 'left' : 'right' });
  }
  if (pair.mutual) heart(ctx, 56, 18);
  garland(ctx, flowers, colors);
}
