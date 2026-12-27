import { drawDream } from '../dreams.js';

export function sceneOverlay(ctx, world, layout, view, time, highlight) {
  const { pixelWidth, pixelHeight } = layout;
  ctx.clearRect(0, 0, pixelWidth, pixelHeight);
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
