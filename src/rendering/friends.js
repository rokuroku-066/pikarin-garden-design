import { friendScene } from '../simulation/friends.js';
import { drawHeart } from './expressions.js';
import { drawHumming } from './humming.js';

const colors = ['#ffae68', '#ff8db7', '#92f3df', '#ffe572'];

function shine(ctx, x, y, color, radius) {
  ctx.fillStyle = color;
  ctx.fillRect(x - radius, y, radius * 2 + 1, 1);
  ctx.fillRect(x, y - radius, 1, radius * 2 + 1);
  ctx.fillStyle = '#ffffee';
  ctx.fillRect(x, y, 1, 1);
}

// 光を放つ順はシミュレーションが決める。体の周りの輪はピクセル単位で外へ広がる。
function halo(ctx, x, y, size, progress, color) {
  const radius = size + Math.round(progress * 8);
  ctx.globalAlpha = 0.18 * (1 - progress);
  ctx.fillStyle = color;
  for (let i = -radius; i <= radius; i++) {
    const dx = Math.floor(Math.sqrt(radius * radius - i * i));
    ctx.fillRect(x - dx, y + i, dx * 2 + 1, 1);
  }
  ctx.globalAlpha = Math.min(1, (1 - progress) * 2);
  for (let i = 0; i < 14; i++) {
    const angle = Math.PI * (2 * i / 14 + progress / 5);
    shine(ctx, x + Math.round(Math.cos(angle) * radius), y + Math.round(Math.sin(angle) * radius),
      color, i % 2 ? 0 : 2);
  }
  ctx.globalAlpha = 1;
}

function lantern(ctx, x, y, color, progress, side) {
  const dx = Math.round(Math.sin(progress * Math.PI) * 12 * side);
  const dy = Math.round(progress * 56);
  for (let i = 0; i < 5; i++) {
    const tail = progress - (i + 1) / 16;
    if (tail < 0) break;
    ctx.globalAlpha = 1 - i / 5;
    shine(ctx, x + Math.round(Math.sin(tail * Math.PI) * 12 * side),
      y - Math.round(tail * 56), color, i % 2);
  }
  ctx.globalAlpha = Math.min(1, (1 - progress) * 6);
  ctx.fillStyle = color;
  for (const [offset, width] of [[-5, 5], [-4, 7], [-3, 9], [0, 11]]) {
    ctx.fillRect(x + dx - (width >> 1), y - dy + offset, width, 1 - offset * 2);
  }
  ctx.fillStyle = '#fffbe2';
  ctx.fillRect(x + dx - 2, y - dy - 3, 5, 7);
  ctx.fillRect(x + dx - 3, y - dy - 2, 7, 5);
  ctx.globalAlpha = 1;
}

function tagFlag(ctx, x, y, chaser) {
  ctx.fillStyle = chaser ? '#a94540' : '#1f7494';
  ctx.fillRect(x - 5, y - 2, 11, 3);
  ctx.fillRect(x - 3, y + 1, 7, 2);
  ctx.fillRect(x - 1, y + 3, 3, 2);
  ctx.fillStyle = chaser ? '#ff8352' : '#66e7f7';
  ctx.fillRect(x - 4, y - 2, 9, 2);
  ctx.fillRect(x - 2, y, 5, 2);
  ctx.fillStyle = '#fffde4';
  ctx.fillRect(x - 1, y - 2, 3, 1);
}

export function drawFriends(ctx, world, figures, time) {
  drawHumming(ctx, figures, time);
  if (!world.friends || (!world.friends.game && !world.friends.wave.length)) return;
  for (const figure of figures) {
    const event = friendScene(world, figure.id);
    if (!event || event.rest) continue;
    const { left, top, width, height } = figure.bounds;
    const x = Math.round(left + width / 2), y = Math.round(top + height / 2);
    const bob = time ? Math.round(Math.sin(time / 160)) : 0;
    const head = Math.round(top) - 7 + bob;
    const clear = !figures.some(f => f !== figure && f.bounds.left < x + 5 && f.bounds.left + f.bounds.width > x - 5
      && f.bounds.top < head + 4 && f.bounds.top + f.bounds.height > head - 4);
    ctx.save();
    if (event.kind === 'wave') {
      const light = world.characters.find(a => a.id === figure.id).character.light;
      halo(ctx, x, y, Math.round(width / 2 + light / 18), time ? event.elapsed / event.length : 0.3, '#ffe879');
    } else if (event.kind === 'festival') {
      const game = world.friends.game;
      const i = game.ids.indexOf(figure.id), color = colors[i];
      if (event.joy) {
        const t = time ? (world.tick - game.since) / 42 : 0.4;
        halo(ctx, x, y, Math.round(width / 2), t, color);
        lantern(ctx, x, head, color, t, i % 2 ? 1 : -1);
      } else if (clear) shine(ctx, x, head, color, 3);
    } else if (clear && event.kind === 'tag') tagFlag(ctx, x, head, event.chaser);
    else if (clear && event.kind === 'reunion') drawHeart(ctx, x, head);
    ctx.restore();
  }
}
