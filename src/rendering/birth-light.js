import { birthScene } from '../character/birth.js';

function spark(ctx, x, y, radius) {
  x = Math.round(x);
  y = Math.round(y);
  ctx.fillStyle = '#ffae36';
  ctx.fillRect(x - radius, y - 1, radius * 2 + 1, 3);
  ctx.fillRect(x - 1, y - radius, 3, radius * 2 + 1);
  ctx.fillStyle = '#fffce0';
  ctx.fillRect(x - radius, y, radius * 2 + 1, 1);
  ctx.fillRect(x, y - radius, 1, radius * 2 + 1);
}

function orb(ctx, x, y, radius) {
  for (const [r, color] of [[radius + 5, '#ffbd442c'], [radius + 2, '#ffe98078'],
    [radius, '#ffae36'], [radius - 1, '#ffe476'], [radius - 2, '#fffce0']]) {
    ctx.fillStyle = color;
    for (let i = -r; i <= r; i++) {
      const half = Math.round(Math.sqrt(r * r - i * i));
      ctx.fillRect(x - half, y + i, half * 2 + 1, 1);
    }
  }
}

// 軌道の始点はひなたぼっこと同じ両手の間。左右から少し違う弧を描く。
function gather(ctx, parents, point, progress) {
  const x = Math.round(point.x), y = Math.round(point.y) - 11;
  for (const [side, { point: hand, scale }] of parents.entries()) {
    const fromY = hand.y - Math.round(12 * scale);
    for (let i = 0; i < 5; i++) {
      const t = 2 * progress - i / 4;
      if (t <= 0 || t >= 1) continue;
      const arc = Math.sin(t * Math.PI) * (side ? 6 : 3);
      spark(ctx, hand.x + (x - hand.x) * t, fromY + (y - fromY) * t - arc, i % 2 ? 1 : 2);
    }
  }
  orb(ctx, x, y, 2 + Math.round(7 * progress));
}

function openLight(ctx, child, progress) {
  if (progress >= 1) return;
  const x = child.point.x, y = child.point.y - 20 * child.scale;
  const radius = 24 * child.scale + progress * 6;
  ctx.globalAlpha = 1 - progress;
  for (let i = 0; i < 9; i++) {
    const angle = Math.PI * (2 * i / 9 - .5 + progress / 6);
    spark(ctx, x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, i % 2 ? 1 : 2);
  }
}

// 表示上の足元を参照し、子が歩き出しても目で追う。子自身の姿勢は通常どおり。
export function birthFrame(world, { figures, birthPoint }, reduced) {
  const birth = world.population?.birth && birthScene(world, world.population.birth.parents[0]);
  if (!birth) return;
  const figure = id => figures.find(f => f.id === id);
  const parents = birth.parents.map(figure);
  const child = figure(birth.childId);
  const gathering = birth.kind === 'giveBirth';
  if (!parents.every(Boolean) || !(gathering ? birthPoint : child)) return;
  const progress = reduced ? .75 : birth.elapsed / (birth.duration - 1);
  const poses = new Map();
  for (const parent of parents) {
    let pose;
    if (gathering) {
      pose = { facing: 'front', familySunbath: { lift: Math.min(1, .2 + progress * 1.5) } };
    } else if (progress > .1 && progress < .5) {
      const lift = Math.sin(Math.PI * (progress - .1) / .4);
      pose = { facing: 'front', hands: { kind: 'cheer', lift }, emotion: 'joy' };
    } else {
      const dx = child.point.x - parent.point.x;
      const facing = dx < 0 ? 'left' : dx > 0 ? 'right' : 'front';
      pose = { facing, emotion: progress < .1 || progress > .85 ? 'gaze' : 'grin' };
    }
    poses.set(parent.id, pose);
  }
  return { poses, draw(ctx) {
    ctx.save();
    if (gathering) gather(ctx, parents, birthPoint, progress);
    else openLight(ctx, child, reduced ? .32 : 2 * progress);
    ctx.restore();
  } };
}
