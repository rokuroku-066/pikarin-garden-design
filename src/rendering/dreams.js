import { currentDream } from '../character/personality.js';
import { clamp } from '../core/config.js';
import { mixColor } from '../core/color.js';
import { dreamBeat, dreamPlacement } from './dream-pair.js';
import { dreamCloud } from './dream-cloud.js';
import { dreamShower, dreamSubject } from './dream-subjects.js';
import { heart, oval, sparkle } from './illustration.js';
import { drawPortrait, pikarinScale } from './pikarin.js';

function vignette(ctx, beat) {
  const { rise, phase, page, traits, ageTicks } = beat;
  const size = pikarinScale(ageTicks, traits.appearance.size);
  const bob = rise * 2 - 1;
  const sway = Math.cos(phase);
  function pose(x, foot, scale, angle, options) {
    ctx.save();
    ctx.translate(x, foot);
    ctx.rotate(angle);
    drawPortrait(ctx, traits, 0, 0, scale * size, options);
    ctx.restore();
  }

  switch (page) {
    case 'lift':
      pose(0, 42, .49, 0, { lookUp: true, reach: 1 });
      dreamSubject(ctx, beat, 1.5 * sway, 14.5 - bob + 4 * (1 - size), .85, sway * .14);
      break;
    case 'ride': {
      const y = 34 - bob;
      const seat = beat.kind === 'butterfly' ? 4 : 6;
      dreamSubject(ctx, beat, 0, y, 1.52, .08 * sway);
      pose(0, y - seat, .46, .08 * sway, { reach: .78 });
      break;
    }
    case 'shower':
      dreamShower(ctx, beat);
      pose(-7, 39, .55, -.06, { lookUp: true, reach: .5 });
      dreamSubject(ctx, beat, 11, 21 - bob * 2, .96, .18 * sway);
      break;
    case 'follow': {
      const step = Math.sin(phase * 2);
      for (let i = 0; i < 3; i++) oval(ctx, '#ffefc5', -15 - i * 2, 36 - i * 2, 1.9, .55, -.25);
      pose(-12 + sway, 39 - Math.abs(step) * 2, .54, .34 + .06 * step, { facing: 'right' });
      dreamSubject(ctx, beat, 4 + 9 * size + sway, 27 - 5 * size - bob * 3, .95, .22);
      break;
    }
    case 'stars':
      for (const [x, y, r] of [[-20, 26, 3], [-2, 38, 3.6], [7, 13, 3], [17, 31, 2.6]]) {
        sparkle(ctx, x, y, r + .55 * Math.sin(phase + x));
      }
      pose(-5, 35 - bob * 2, .55, -.21, { reach: .7 });
      dreamSubject(ctx, beat, 8 + size * 3, 23 + bob * 2, .87, sway * .2);
      break;
    case 'hug':
      pose(0, 39, .68, .08 * sway, {
        embrace: (ctx, x, y) => dreamSubject(ctx, beat, x, y, 1.38),
      });
      break;
    case 'hush':
      ctx.beginPath();
      ctx.arc(-10, 15, 4.3, -.5, 4.25);
      ctx.bezierCurveTo(-13, 16.5, -8, 18, -6.2, 12.9);
      ctx.fillStyle = '#ffefad';
      ctx.fill();
      oval(ctx, '#fff6ec', 0, 39, 17, 3.4);
      pose(-5, 39 - bob * .45, .68, .09, { habit: 'pillow' });
      dreamSubject(ctx, beat, 2 + size * 9, 33, .88, -.21);
      break;
    default:
      pose(-8, 39, .6, 0, { facing: 'right' });
      dreamSubject(ctx, beat, 3 + 8 * size, 35 - 11 * size - 2 * bob, 1.12, .12 * sway);
  }
}

// 画面上の位置から吹き出しの空きを探す。二人分が入らなければ追従中の子だけを描く。
export function drawDream(ctx, world, layout, time) {
  if (!currentDream(world) || !layout.characterBounds) return;
  const scale = clamp(layout.pixelHeight / 330, 1.2, 3.5);
  const limits = { left: 2, top: 2, right: layout.pixelWidth / scale - 2, bottom: layout.pixelHeight / scale - 2 };
  const figures = layout.figures.map(({ id, focused, pose, bounds: b }) => ({ id, focused, pose,
    bounds: { left: b.left / scale, top: b.top / scale, width: b.width / scale, height: b.height / scale } }));
  const cloud = dreamPlacement(figures, layout.dreamNeighborId, limits) ??
    dreamPlacement(figures, null, limits);
  if (!cloud) return;
  const { x, y, width, height, ids } = cloud;
  const beats = ids.map(id => dreamBeat(world.characters.find(actor => actor.id === id), world.tick, time));
  ctx.save();
  ctx.scale(scale, scale);
  dreamCloud(ctx, cloud, () => {
    beats.forEach((beat, i) => {
      ctx.save();
      // 雲の両肩が低くなる分、二人の絵を内側に寄せる。
      const scale = ids.length === 2 ? .94 : 1;
      const offset = ids.length === 2 ? (i ? 26 : -26) : 0;
      ctx.translate(width / 2 + offset, height * (1 - scale) / 2);
      ctx.scale(i ? -scale : scale, scale);
      vignette(ctx, beat);
      ctx.restore();
    });
    if (beats.length === 2) {
      ctx.globalAlpha = clamp((Math.min(beats[0].rise, beats[1].rise) - .5) * 4, 0, 1);
      heart(ctx, width / 2, 15, mixColor(beats[0].color, beats[1].color, .5));
    }
  });
  ctx.restore();
  return { left: x * scale, top: y * scale, width: width * scale, height: height * scale };
}
