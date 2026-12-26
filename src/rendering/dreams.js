import { currentDream } from '../character/personality.js';
import { clamp } from '../core/config.js';
import { mixColor } from '../core/color.js';
import { dreamBeat, dreamPlacement } from './dream-pair.js';
import { floret, heart, oval, sparkle } from './illustration.js';
import { drawPortrait, pikarinScale } from './pikarin.js';

function subject(ctx, { kind, color, phase }, x, y) {
  if (kind === 'flower') {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1.55, 1.55);
    floret(ctx, 0, 0, color);
    ctx.restore();
  } else if (kind === 'butterfly') {
    const wing = 2.5 + .7 * Math.cos(phase * 3);
    for (const side of [-1, 1]) {
      oval(ctx, color, x + side * wing, y - 2, wing, 3.8, side * .55);
      oval(ctx, '#f39caa', x + side * 2, y + 2, 2, 2.6);
    }
    oval(ctx, '#714856', x, y, .85, 3.5);
  } else {
    oval(ctx, color, x, y, 5);
    oval(ctx, '#fff7db', x - 1.6, y - 1.7, 1.45);
    if (kind === 'fruit') oval(ctx, '#67934d', x + 2, y - 5, 3, 1.3, -.5);
    else sparkle(ctx, x + 4, y - 3);
  }
}

function vignette(ctx, beat, x, facing) {
  const { rise, phase, page, traits, ageTicks } = beat;
  const dir = facing === 'left' ? -1 : 1;
  const scale = .47 * pikarinScale(ageTicks, traits.appearance?.size);
  const lift = page === 'lift' || page === 'ride' ? 7 : 3;
  const foot = 37 - rise * lift;
  const hug = page === 'hug', sleeping = page === 'hush';
  const drift = page === 'follow' ? 3 * Math.sin(phase) : 0;
  if (page === 'stars' || page === 'shower') {
    for (let i = -1; i <= 1; i++) {
      const y = 10 + 3 * Math.sin(phase + i * 2);
      if (page === 'stars') sparkle(ctx, x + i * 10, y, 3);
      else oval(ctx, beat.color, x + i * 10, y, 1.4, 2.2, i);
    }
  }
  drawPortrait(ctx, traits, x - dir * (hug || page === 'ride' ? 0 : 5) + drift, foot, scale,
    { facing: hug ? null : facing, holding: hug, habit: sleeping ? 'pillow' : null });
  const offset = hug ? 0 : page === 'ride' ? 1 : 9;
  const y = hug ? foot - 5 : page === 'ride' ? foot + 2 : 23 - rise * 5;
  subject(ctx, beat, x + dir * offset + drift, y);
}

// 画面上の位置から吹き出しの空きを探す。二人分が入らなければ追従中の子だけを描く。
export function drawDream(ctx, world, layout, time) {
  if (!currentDream(world) || !layout.characterBounds) return;
  const scale = clamp(layout.pixelHeight / 420, 1.2, 3);
  const limits = { left: 2, top: 2, right: layout.pixelWidth / scale - 2, bottom: layout.pixelHeight / scale - 2 };
  const figures = layout.figures.map(({ id, focused, pose, bounds: b }) => ({ id, focused, pose,
    bounds: { left: b.left / scale, top: b.top / scale, width: b.width / scale, height: b.height / scale } }));
  const cloud = dreamPlacement(figures, layout.dreamNeighborId, limits) ??
    dreamPlacement(figures, null, limits);
  if (!cloud) return;
  const { x, y, width, height, ids, dots } = cloud;
  ctx.save();
  ctx.scale(scale, scale);
  for (const [a, b, large] of dots) oval(ctx, '#fffdf4', a, b, large ? 2.3 : 1.45);
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.roundRect(0, 4, width, height - 6, 18);
  ctx.fillStyle = '#fffdf5';
  ctx.fill();
  oval(ctx, '#fffdf5', width * .46, 12, 15, 12);
  const sky = ctx.createLinearGradient(0, 6, 0, height - 4);
  sky.addColorStop(0, '#a3b5e9');
  sky.addColorStop(1, '#ffe5df');
  ctx.fillStyle = sky;
  ctx.beginPath();
  ctx.roundRect(3, 7, width - 6, height - 12, 16);
  ctx.fill();
  const beats = ids.map(id => dreamBeat(world.characters.find(actor => actor.id === id), world.tick, time));
  beats.forEach((beat, i) => vignette(ctx, beat, width * (i + .5) / ids.length, i ? 'left' : 'right'));
  if (beats.length === 2 && beats.every(beat => beat.rise > .6)) {
    heart(ctx, width / 2, 16, mixColor(beats[0].color, beats[1].color, .5));
  }
  ctx.restore();
  return { left: x * scale, top: y * scale, width: width * scale, height: height * scale };
}
