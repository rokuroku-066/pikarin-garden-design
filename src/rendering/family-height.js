import { drawHeart } from './expressions.js';
import { paintMemoryGround } from './memory-landscape.js';
import { BODY_HEIGHT, drawPikarin, pikarinScale } from './pikarin.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';

// 親は誕生時の姿のまま。子の大きさだけを変え、比較にも表示上の背丈を使う。
export function familyFigures(child, parents, age) {
  return [parents[0], child, parents[1]].map((actor, i) => {
    const then = actor.origin === 'birth' ? child.bornTick - actor.bornTick : undefined;
    const scale = pikarinScale(actor === child ? age : then, actor.traits.appearance.size);
    return { actor, scale, height: Math.round(BODY_HEIGHT * scale),
      x: 24 + 48 * i, facing: ['right', 'front', 'left'][i] };
  });
}

export function paintFamilyHeight(canvas, config, figures) {
  const ctx = canvas.getContext('2d');
  const child = figures[1];
  const then = { config, tick: child.actor.bornTick };
  const when = { phase: dayInfo(then).phase, index: seasonInfo(then).index };
  const shade = paintMemoryGround(ctx, 0, when, canvas.width, canvas.height);
  ctx.fillStyle = shade;
  for (const [x, y] of [[5, 50], [34, 57], [46, 53], [93, 50], [102, 56], [136, 54]]) {
    ctx.fillRect(x, y, 4, 1);
    ctx.fillRect(x + 1, y - 2, 1, 2);
  }
  const foot = canvas.height - 6;
  const top = foot - child.height;
  ctx.fillStyle = '#fffbea';
  for (let x = 2; x < canvas.width; x += 4) ctx.fillRect(x, top - 1, 2, 1);
  drawHeart(ctx, child.x, top - 4);
  for (const { actor, scale, x, facing } of figures) {
    const { hue, appearance } = actor.traits;
    const half = Math.round(15 * scale);
    ctx.fillStyle = shade;
    ctx.fillRect(x - half, foot - 2, 2 * half, 3);
    ctx.save();
    ctx.translate(x, foot);
    ctx.scale(scale, scale);
    drawPikarin(ctx, 0, 0, { facing, hue, appearance });
    ctx.restore();
  }
}
