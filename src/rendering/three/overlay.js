import { drawDream, drawPairedDream } from '../dreams.js';
import { currentDream } from '../../character/personality.js';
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

// 雲の中の絵は思い出帳と共通。眠っている子の投影領域から位置だけを決める。
function dreams(ctx, world, layout, time, highlight) {
  const dream = currentDream(world);
  const box = layout.characterBounds;
  if (!dream || !box || highlight?.point) return;
  const scale = clamp(Math.round(layout.pixelHeight / 240), 2, 5);
  const limits = { left: 0, top: 0, right: layout.pixelWidth / scale, bottom: layout.pixelHeight / scale };
  ctx.save();
  ctx.scale(scale, scale);
  const figures = layout.figures.map(f => ({ ...f, bounds: {
    left: f.bounds.left / scale, top: f.bounds.top / scale, width: f.bounds.width / scale,
    height: f.bounds.height / scale,
  } }));
  const pair = layout.dreamNeighborId && drawPairedDream(ctx, world, { ...layout, figures }, time, limits);
  const b = pair || drawDream(ctx, dream, (box.left + box.width / 2) / scale, box.top / scale + 42,
    time, limits, world.personality.flowerDreamColor, world.actor?.traits, world.character.actionTicks);
  ctx.restore();
  if (b) return { left: b.left * scale, top: b.top * scale, width: b.width * scale, height: b.height * scale };
}

export function sceneOverlay(ctx, world, layout, view, time, highlight) {
  const { pixelWidth, pixelHeight } = layout;
  ctx.clearRect(0, 0, pixelWidth, pixelHeight);
  rainbow(ctx, world, pixelWidth, pixelHeight);
  layout.dreamBounds = dreams(ctx, world, layout, time, highlight);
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
