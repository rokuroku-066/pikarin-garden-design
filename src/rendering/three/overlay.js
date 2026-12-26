import { drawDream } from '../dreams.js';
import { RAINBOW_TICKS } from '../../simulation/seasons.js';
import { clamp } from '../../core/config.js';

function rainbow(ctx, world, w, h) {
  if (world.seasons.rainbow == null) return;
  const age = world.tick - world.seasons.rainbow;
  const alpha = clamp(Math.min(age / 12, (RAINBOW_TICKS - age) / 45));
  const radius = w * .44;
  const band = h * .072;
  const gradient = ctx.createRadialGradient(w / 2, radius + .07 * h, radius - band,
    w / 2, radius + .07 * h, radius);
  ['transparent', '#c1a1ff', '#95c4ff', '#98ebac', '#fff49a', '#ffb187', '#ff9389', 'transparent']
    .forEach((color, i) => gradient.addColorStop(i / 7, color));
  ctx.save();
  ctx.globalAlpha = alpha * .47;
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, radius + .07 * h);
  ctx.restore();
}

export function sceneOverlay(ctx, world, layout, view, time, highlight) {
  const { pixelWidth, pixelHeight } = layout;
  ctx.clearRect(0, 0, pixelWidth, pixelHeight);
  rainbow(ctx, world, pixelWidth, pixelHeight);
  layout.dreamBounds = highlight?.point ? undefined : drawDream(ctx, world, layout, time);
  if (!view.selection || document.body.classList.contains('ui-hidden')) return;
  const { points } = layout.tileBox(view.selection);
  ctx.save();
  ctx.beginPath();
  for (const p of points) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  ctx.shadowColor = '#24361b';
  ctx.shadowBlur = 5;
  ctx.strokeStyle = '#fff5bf';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();
}
