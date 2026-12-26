import { hashString } from '../core/random.js';
import { isSnowing } from '../simulation/seasons.js';
import { outingScene } from '../simulation/outings.js';
import { paintPixels } from './pixels.js';

const colors = {
  '#': '#493531', w: '#fffbe6', e: '#251d24', b: '#ffa267', p: '#f97f67',
  g: '#70c458', l: '#beeb79', d: '#2c714e', y: '#ffe69d', o: '#db7442',
  r: '#974934', a: '#79b5cd', s: '#43748a', f: '#f6b14b',
};
const rim = Object.fromEntries(Object.keys(colors).map(key => [key, '#fff0ad']));
const visitors = {
  frog: [
    '   ###  ###   ',
    '  #lwg##lwg#  ',
    '  #wegllweg#  ',
    ' #lggggggggg# ',
    ' #gp#gggg#pg# ',
    '  #gg####gg#  ',
    ' ##dgyyyygd## ',
    '#lgdgwwwwgdgl#',
    '#ggdgwwwwgdgg#',
    ' ##dlgyygld## ',
    ' #g##g##g##g# ',
  ],
  snail: [
    '             e  e ',
    '    ####     s  s ',
    '   #yyff#    s  s ',
    '  #yfrrrf#  #aaaa#',
    ' #yfrfforf# #wewe#',
    ' #ffrforrf# #appb#',
    ' #ofrrroff##aaww# ',
    '  #offffff#aaww#  ',
    ' ##rrrooorraww#   ',
    '#aaawwwwwwwww#    ',
    ' ############     ',
  ],
  squirrel: [
    '  #####           ',
    ' #fbybo#    #  #  ',
    '#fbboooo#  #b##b# ',
    '#boorrro#  #p#op# ',
    '#oo#  #r# #obbbbo#',
    '#bo#  ##  #obbbbe#',
    '#bo#      #obbpby#',
    '#obo#    #robbyyye',
    ' #obo####obb#yyy# ',
    ' #oobbboobbo##r#  ',
    '  #roooobowyobb#  ',
    '   ##rooobwyr##   ',
    '     #robbyy#     ',
    '     #rr##ro#     ',
    '     ###  ###     ',
  ],
};
const leaf = ['       ddd', '     dllyd', '   dlllygd', '  dllygggd', ' dggygggd ', ' dgyggdd  ', ' drydd    ', 'rd        '];
const dot = (ctx, color, x, y, w = 1, h = 1) => {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
};

export function addVisitors(objects, world, tile, time, companion) {
  const g = world.outings.guest;
  if (!g) return;
  const sprite = visitors[g.kind];
  const progress = time ? Math.min(1, (world.tick - g.moved) / (g.kind === 'snail' ? 40 : 5)) : 1;
  const x = g.from.x + (g.x - g.from.x) * progress;
  const y = g.from.y + (g.y - g.from.y) * progress;
  const jump = g.kind === 'snail' ? 0 : Math.round(Math.sin(progress * Math.PI) * (g.kind === 'frog' ? 9 : 4));
  let cx = Math.round((x + .5) * tile), foot = Math.round((y + .8) * tile);
  const radius = sprite[0].length / 2;
  let mirror = g.x < g.from.x;
  if (companion) {
    // にらめっこで顔の中央に乗らないように、足元の横に並べる。地図端なら広い側へ。
    const { point, scale } = companion;
    const gap = Math.ceil(19 * scale + radius);
    if (Math.abs(cx - point.x) < gap && foot - jump < point.y + sprite.length
      && foot - jump > point.y - 40 * scale) {
      let side = cx < point.x ? -1 : 1;
      const target = point.x + side * gap;
      if (target < radius || target > world.width * tile - radius) side *= -1;
      cx = Math.round(point.x + side * gap);
      foot = Math.round(point.y);
      mirror = side > 0;
    }
  }
  const bob = time && !jump && Math.floor(time / 450) % 2;
  const left = cx - radius, top = foot - sprite.length - jump - bob;
  function drawGuest(ctx) {
    paintPixels(ctx, sprite, colors, left, top, mirror);
    if (g.kind === 'squirrel' && world.landscape.carry) {
      paintPixels(ctx, ['   gg ', '  d   ', ' #### ', '#wffo#', '#foor#', ' #### '],
        colors, cx + (mirror ? -9 : 3), foot - 8 - jump - bob, mirror);
    }
  }
  objects.push({ kind: 'guest', y: y + .8, index: -2, draw(ctx) {
    dot(ctx, '#29473138', cx - 7, foot - 1, 14, 2);
    drawGuest(ctx);
  }, reveal(ctx) {
    // 注目中だけ枝葉の手前にも縁を付けて描く。影は奥行き順の一枚だけ。
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      paintPixels(ctx, sprite, rim, left + dx, top + dy, mirror);
    }
    drawGuest(ctx);
  } });
  return objects.at(-1);
}

export function nestDecoration(world, actor) {
  if (actor?.social?.packed) return null;
  const gift = actor?.social?.decoration;
  if (!gift) return null;
  return world.outings.trips.some(t => t.id === actor.id && t.decorationId === gift.id) ? null : gift;
}

// 相合い傘はすれ違いを補正した後の頭の高さと横幅で組を決める。
export function leafUmbrellas(world, figures) {
  const result = new Map();
  if (world.weather !== 'rain' || isSnowing(world)) return result;
  const walkers = figures.filter(f => {
    if (f.id === world.population?.birth?.childId) return false;
    const actor = world.characters.find(a => a.id === f.id);
    return actor && (actor.character.path.length || f.pose?.moving) && !actor.character.carrying
      && !actor.treasures?.carrying && !actor.social?.packed && !actor.social?.seed && !actor.social?.fruit;
  }).sort((a, b) => a.id - b.id);
  const top = f => f.point.y - f.scale * 40;
  while (walkers.length) {
    const a = walkers.shift();
    const i = walkers.findIndex(b => Math.abs(a.point.x - b.point.x) <= 52
      && Math.abs(top(a) - top(b)) < 12 && Math.abs(a.point.y - b.point.y) < 16);
    const b = i < 0 ? a : walkers.splice(i, 1)[0];
    const shift = (b.point.x - a.point.x) / 2;
    const umbrella = { shift: shift / a.scale, rise: Math.min(0, top(b) - top(a)) / a.scale,
      radius: Math.ceil((Math.abs(shift) + Math.max(a.scale, b.scale) * 27) / a.scale) };
    // 足元が同じ高さでも、持ち主より先に描いた子だけを対象にする。
    for (const other of figures) {
      if (other === a) break;
      if (other === b) continue;
      const x = (other.point.x - a.point.x) / a.scale;
      const y = (other.point.y - 25 * other.scale - a.point.y) / a.scale;
      const radius = 22 * other.scale / a.scale;
      if (Math.abs(x - umbrella.shift) <= umbrella.radius + radius && y + radius >= umbrella.rise - 61
        && y - radius <= -12) {
        umbrella.faces ??= [];
        umbrella.faces.push({ x, y, radius });
      }
    }
    result.set(a.id, umbrella);
  }
  return result;
}

export function drawUmbrella(ctx, x, y, umbrella, time) {
  const { faces } = umbrella;
  if (!faces) return paintUmbrella(ctx, x, y, umbrella, time, dot);
  const alpha = ctx.globalAlpha;
  // 葉と柄のうち顔に重なるドットだけを薄くし、通り過ぎるにつれて元の濃さに戻す。
  paintUmbrella(ctx, x, y, umbrella, time, (ink, color, left, top, width = 1, height = 1) => {
    const dx = Math.round(left) - x;
    const dy = Math.round(top) - y;
    if (!faces.some(f => Math.abs(dx - f.x) < f.radius && dy < f.y + f.radius && dy + height > f.y - f.radius)) {
      ink.globalAlpha = alpha;
      return dot(ink, color, left, top, width, height);
    }
    for (let j = 0; j < height; j++) {
      let distance = 1;
      for (const face of faces) {
        distance = Math.min(distance, Math.sqrt((dx - face.x) ** 2 + (dy + j - face.y) ** 2) / face.radius);
      }
      ink.globalAlpha = alpha * Math.max(.035, Math.min(1, (distance - .7) / .3));
      dot(ink, color, left, top + j, width);
    }
  });
  ctx.globalAlpha = alpha;
}

function paintUmbrella(ctx, x, y, { shift, rise, radius }, time, dot) {
  const cx = x + shift, cy = y - 47 + rise + Math.round(Math.sin(time / 340));
  const hand = x + (shift < 0 ? -18 : 18);
  for (let j = 0; j < y - 12 - cy; j++) {
    const stem = hand + (cx - hand) * Math.max(0, 1 - j / 8);
    dot(ctx, '#28553b', stem - 1, cy + j, 3);
    dot(ctx, '#aaca50', stem, cy + j);
  }
  // 葉を左右に広げ、傘の縁を波打たせる。太い主脈から細い葉脈が分かれる。
  for (let dx = -radius; dx <= radius; dx++) {
    const t = Math.abs(dx) / radius;
    const high = Math.round(13 * Math.sqrt(1 - t * t));
    const low = Math.round(3 * (1 - t) + 2 * Math.sin(t * 18));
    const h = Math.max(1, high + low);
    dot(ctx, '#29583c', cx + dx, cy - high, 1, h + 2);
    if (h < 3) continue;
    dot(ctx, dx < 0 ? '#7cbd43' : '#59a748', cx + dx, cy - high + 1, 1, h - 1);
    dot(ctx, '#d5ed78', cx + dx, cy - high + 1);
    dot(ctx, '#387e4b', cx + dx, cy + low);
    for (let branch = 0; branch < 3; branch++) {
      const vein = Math.round(2 + 4 * branch - 11 * t);
      if (vein > 0 && vein < high) dot(ctx, '#a5d74e', cx + dx, cy - vein);
    }
  }
  dot(ctx, '#e3ee85', cx, cy - 12, 2, 15);
  for (const side of [-1, 1]) {
    const drop = time ? (Math.floor(time / 100) + side * 5 + 10) % 17 : 0;
    if (drop < 10) dot(ctx, '#e4fbff', cx + side * (radius - 2), cy + 1 + drop, 2, 2);
  }
}

const idle = ['yawn', 'stretch', 'scratch', 'peek', 'sway', 'sky'];
export function characterScene(world, figure, company, options) {
  if (company || options.habit || options.interaction || options.hands
    || figure.approach || figure.wave || figure.parentFacing || world.treasures?.viewing || world.treasures?.carrying) return;
  const special = outingScene(world, figure.id);
  if (special) return special;
  if (figure.humming) return { kind: 'hum', age: figure.humming.age };
  const c = world.character;
  if (c.action !== 'explore' || !c.target || c.carrying || c.path.length || options.moving
    || c.actionTicks < 3 || !options.visualTime || world.social?.task) return;
  const h = hashString(world.config.seed + ':' + figure.id + ':' + c.lastDecisionTick);
  if (h % 4 === 0) return;
  return { kind: idle[(h >>> 3) % idle.length], age: c.actionTicks - 3 };
}

export function drawOuting(ctx, x, y, base, scene, draw) {
  if (!scene) return draw(ctx, x, y, base);
  const { kind, age, arrived } = scene;
  const options = { ...base };
  const lift = base.visualTime ? Math.sin(Math.min(1, (age + 1) / 10) * Math.PI) : 0;
  let angle = 0, height = 1;
  if (idle.includes(kind)) {
    options.facing = 'front';
    if (kind === 'yawn') {
      options.hands = { lift };
      options.emotion = 'sleepy';
      height += lift * .08;
    } else if (kind === 'stretch') {
      options.hands = { kind: 'cheer', lift };
      height += lift * .12;
    } else if (kind === 'scratch') {
      options.wave = { lift: age % 2 ? .45 : .95, right: true };
      angle = .11 * lift;
    } else if (kind === 'peek') {
      height -= lift * .16;
      options.emotion = 'gaze';
    } else if (kind === 'sway') {
      angle = Math.sin(age * .8) * .16;
      options.emotion = 'joy';
    } else {
      options.facing = 'right';
      angle = -.21 * lift;
      options.emotion = 'surprise';
    }
  } else if (kind === 'hum') {
    if (base.action === 'explore' && !base.moving) options.facing = 'front';
    options.emotion = 'hum';
  } else if (kind === 'roll') {
    options.carrying = null;
    options.emotion = 'surprise';
  } else if (kind === 'slip' || kind === 'snag') {
    options.emotion = age >= 5 ? 'shy' : 'surprise';
    if (age >= 5) options.facing = 'front';
    angle = (kind === 'snag' ? -.26 : .74) * lift * (base.facing === 'left' ? -1 : 1);
    height -= lift * (kind === 'snag' ? .05 : .36);
  } else if (arrived != null && !base.moving) {
    options.emotion = scene.caught || scene.again ? 'joy' : 'gaze';
    if (scene.facing) options.facing = scene.facing;
    if (scene.caught) {
      options.facing = 'front';
      options.hands = { kind: 'treasure', lift: 2 };
    }
  } else if (kind !== 'wind') options.emotion = 'surprise';
  ctx.save();
  if (angle || height !== 1) {
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(1, height);
    ctx.translate(-x, -y);
  }
  const held = draw(ctx, x, y, options);
  ctx.restore();
  if (kind === 'roll') {
    const u = base.visualTime ? Math.min(1, (age + 1) / 5) : .8;
    const side = scene.to.x === scene.from.x ? (base.facing === 'left' ? -1 : 1) : Math.sign(scene.to.x - scene.from.x);
    const px = Math.round(x + side * (14 + 12 * u)), py = Math.round(y - 14 + 12 * u - 3 * Math.abs(Math.sin(2 * Math.PI * u)));
    paintPixels(ctx, ['    gg ', '   d   ', '  ###  ', ' #wfo# ', ' #foor ', ' #oor# ', '  ###  '], colors, px - 3, py - 5);
  }
  if (kind === 'wind') {
    const dx = Math.sign(scene.to.x - scene.from.x), dy = Math.sign(scene.to.y - scene.from.y);
    const catching = arrived != null && scene.caught && !base.moving;
    const reach = arrived != null && !scene.caught ? 26 + options.actionTicks * 2 : 31;
    const px = Math.round(x + (catching ? 0 : dx * reach + dy * 10));
    const py = Math.round(y + (catching ? -13 : dy > 0 ? reach - 22
      : -36 + dy * reach * .48 + 5 * Math.sin(base.visualTime / 190)));
    if (!catching) {
      // 巻き上がる風の筋で、手に持った葉と追いかける葉を区別する。
      for (let i = 0; i < 3; i++) {
        const offset = 9 + i * 4 + Math.floor(base.visualTime / 100) % 4;
        dot(ctx, '#fff8cd', px - dx * offset + dy * (i - 1) * 5, py - dy * offset + dx * (i - 1) * 5,
          dx ? 4 : 1, dy ? 4 : 1);
      }
    }
    if (scene.color) {
      dot(ctx, scene.color, px - 4, py - 2, 9, 5);
      dot(ctx, scene.color, px - 2, py - 4, 5, 9);
      dot(ctx, '#fffbe2', px - 1, py - 1, 3, 3);
      dot(ctx, '#f6a543', px, py);
    } else paintPixels(ctx, leaf, colors, px - 5, py - 4, dx < 0);
  }
  return held;
}
