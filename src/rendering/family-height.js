import { heart, illustrationContext, oval } from './illustration.js';
import { paintMemoryGround } from './memory-landscape.js';
import { BODY_HEIGHT, drawPortrait, pikarinScale, portraitScale } from './pikarin.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';

// 親は誕生時の姿のまま。子の大きさだけを変え、比較にも表示上の背丈を使う。
export function familyFigures(child, parents, age) {
  return [parents[0], child, parents[1]].map((actor, i) => {
    const scale = actor === child ? pikarinScale(age, actor.traits.appearance.size) : portraitScale(actor, child.bornTick);
    return { actor, scale, height: Math.round(BODY_HEIGHT * scale),
      x: 24 + 48 * i, facing: ['right', 'front', 'left'][i] };
  });
}

export function paintFamilyHeight(canvas, config, figures) {
  const ctx = illustrationContext(canvas, 144, 59);
  const child = figures[1];
  const then = { config, tick: child.actor.bornTick };
  const when = { phase: dayInfo(then).phase, index: seasonInfo(then).index };
  const shade = paintMemoryGround(ctx, 0, when, 144, 59);
  const foot = 53;
  const top = foot - child.height;
  ctx.save();
  ctx.strokeStyle = '#fffbea';
  ctx.setLineDash([2, 2]);
  ctx.beginPath();
  ctx.moveTo(2, top);
  ctx.lineTo(142, top);
  ctx.stroke();
  ctx.restore();
  heart(ctx, child.x, top - 4);
  for (const { actor, scale, x, facing } of figures) {
    oval(ctx, shade, x, foot - 1, 15 * scale, 2.2);
    drawPortrait(ctx, actor.traits, x, foot, scale, { facing });
  }
}
