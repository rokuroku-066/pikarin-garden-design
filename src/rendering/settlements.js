import { groupMarks } from './group-map.js';
import { paintPixels } from './pixels.js';
import { drawFoodCache } from './emergence.js';
import { homeLights, drawHomeLights } from './home-lights.js';
import { CHEEK_COLORS } from './coat.js';
import { tileAt } from '../simulation/spatial.js';
import { nextAddition, renovationMaker } from '../simulation/settlements.js';

const ink = '#583e33', wood = '#a96741', grain = '#dd9757', light = '#ffda85';
const rose = '#e67483', gold = '#f9b14b';
const flower = ['  ##  ', ' #pp# ', '#pwwp#', '#pggp#', ' #pp# ', '  ##  '];
const leaf = ['   ###', ' ##ll#', '#lgdg#', '#gdg# ', '#dd#  ', '###   '];

const crests = [
  ['   #   ', '  #c#  ', ' #cwc# ', '#cwtwc#', ' #cwc# ', '  #t#  ', '   #   '],
  [' ##### ', '#wwcct#', '#tcwct#', '#tccwt#', '#ttttt#', '#tc#ct#', ' ## ## '],
  [' ## ## ', '#cw#wc#', '#wcwcw#', ' #ctc# ', ' #ttt# ', '  #t#  ', '   #   '],
];

// 現在の三箇所に残った作り手の頬の色と世代を、寝床と建物の双方で使う。
function decorations(world, site) {
  const result = [];
  for (const { slot, id } of site.renovations ?? []) {
    const actor = renovationMaker(world, id);
    const pattern = actor.generation % crests.length;
    const c = CHEEK_COLORS[actor.traits.appearance.cheek] ?? '#ffbd91';
    const t = ['#289e9d', '#9a66b0', '#cc4c64'][pattern];
    result[slot] = { pattern, colors: { '#': ink, c, t, w: '#fff8dc' } };
  }
  return result;
}

// 完成した建物と同じ意匠を寝床の両端にも置く。中央の敷面と宝物台は空けておく。
function drawBorder(ctx, site, x, y, flag, [porch, shade, crest]) {
  for (const side of [-1, 1]) {
    const box = (color, dx, dy, width, height) => {
      ctx.fillStyle = color;
      ctx.fillRect(x + (side < 0 ? -dx - width : dx), y + dy, width, height);
    };
    if (site.kind === 'arch') {
      const green = { '#': '#365043', d: '#478055', g: '#8cba53', l: '#cdf275' };
      for (let i = 0; i < 3; i++) {
        const center = x + side * (19 + i * 2);
        const top = y - 22 + 6 * i;
        paintPixels(ctx, leaf, green, center - 6, top + 4, true);
        paintPixels(ctx, leaf, green, center, top + 4);
        paintPixels(ctx, flower, { '#': '#9c4f52', p: [rose, flag, '#fff2d0'][i], w: '#fff8dc', g: gold },
          center - 3, top);
      }
    } else if (site.kind === 'lodge') {
      for (let i = 0; i < 3; i++) {
        const left = 14 + i * 5, height = 19 - i * 3;
        box(ink, left + 1, -height - 1, 3, 2);
        box(ink, left, -height, 5, height + 1);
        box(grain, left + 1, -height + 1, 3, height - 2);
        box(light, left + 1, -height, 1, height - 1);
      }
      box(ink, 13, -10, 17, 5);
      box(wood, 14, -9, 15, 3);
      box(flag, 24, -9, 3, 3);
    } else {
      for (const left of [13, 24]) {
        box(ink, left, -18, 4, 18);
        box(grain, left + 1, -17, 2, 16);
        box('#e5efcf', left, -9, 4, 2);
      }
      for (let i = 0; i < 5; i++) {
        const height = Math.abs(2 - i);
        box('#315962', 15 + 2 * i, -12 - height, 2, 3);
        box('#80d7cf', 15 + 2 * i, -12 - height, 2, 1);
      }
      box('#315962', 15, -17, 9, 6);
      box(flag, 15, -16, 8, 3);
    }
    if (porch) {
      box(ink, 14, -4, 16, 5);
      box(porch.colors.t, 15, -3, 14, 3);
      for (let i = 0; i < 3; i++) box(porch.colors.c, 16 + i * 5, -3, 2, 3);
    }
    if (shade) {
      const bough = { '#': '#365043', d: shade.colors.t, g: '#8cba53', l: shade.colors.c };
      for (let i = 0; i < 3; i++) {
        paintPixels(ctx, leaf, bough, x + side * (16 + i * 5) - 3, y - 24 + i * 2, side > 0);
      }
    }
    if (crest) paintPixels(ctx, crests[crest.pattern], crest.colors, x + side * 22 - 3, y - 13);
  }
}

// 正面の木口・編み目と日なた側の縁が共通。届けられた束の太さを柱と葉に残す。
function drawBuilding(ctx, site, x, y, flag, time, [porch, shade, crest]) {
  const stage = site.parts.length;
  const post = site.materialTraits.branchSpread > 0.52 ? 5 : 4;
  const broad = site.materialTraits.leafWidth > 0.5;
  const bough = { '#': '#365043', d: '#478055', g: broad ? '#75b75b' : '#94b742', l: '#dcf076' };
  function box(color, dx, dy, width, height) {
    ctx.fillStyle = color;
    ctx.fillRect(x + dx, y + dy, width, height);
  }
  const bloom = (dx, dy, color) => paintPixels(ctx, flower, {
    '#': '#9c4f52', p: color, w: '#fff8dc', g: '#ffbc36',
  }, x + dx, y + dy);
  function log(dx, dy, width) {
    box(ink, dx, dy, width, 5);
    box(wood, dx + 1, dy + 1, width - 2, 3);
    box(grain, dx + 1, dy + 1, width - 2, 2);
    box(light, dx + 2, dy + 1, 4, 1);
    box(wood, dx + width - 7, dy + 2, 3, 1);
    for (const end of [dx + 1, dx + width - 3]) box(light, end, dy + 1, 1, 3);
  }
  function pole(dx, top, bottom) {
    box(ink, dx, top, post, bottom - top);
    box(wood, dx + 1, top + 1, post - 2, bottom - top - 2);
    box(grain, dx + 1, top + 1, 1, bottom - top - 2);
    box(light, dx, bottom - 4, post, 1);
    box(grain, dx, bottom - 3, post, 1);
  }
  function frond(dx, dy, flip) {
    paintPixels(ctx, leaf, bough, x + dx, y + dy, flip);
  }
  function pennant(dx, dy) {
    const lift = time ? Math.round(Math.sin(time / 360 + site.x)) : 0;
    box(ink, dx, dy, 2, 11);
    box(light, dx, dy, 1, 11);
    for (let i = 0; i < 9; i++) {
      const tier = Math.floor(i / 3), top = dy + tier + (i > 4 ? lift : 0);
      box(ink, dx + 2 + i, top, 1, 7 - tier * 2);
      box(flag, dx + 2 + i, top + 1, 1, 5 - tier * 2);
    }
  }
  if (!stage) {
    // 最初の小枝が届くまでは土の目印だけにする。
    for (const left of [-9, 7]) {
      box(wood, left, -2, 5, 2);
      box(grain, left + 1, -1, 3, 1);
    }
    return;
  }
  box('rgba(53,57,35,0.26)', -15, -1, 30, 4);
  box('rgba(53,57,35,0.18)', -12, 3, 24, 1);
  const tower = site.kind === 'lookout', arch = site.kind === 'arch';
  const top = stage < 3 ? -11 : tower ? -30 : -23;
  for (const left of [-13, 13 - post]) {
    pole(left, top, 1);
    if (stage >= 2) {
      frond(left - 3, -6, true);
      frond(left + 2, -5, false);
      if (arch) bloom(left - 1, -9, left < 0 ? rose : flag);
    }
  }
  if (!arch) log(-15, -5, 30);
  if (stage < 3) return;
  if (tower) {
    // 高床の展望台と手すり。階段は水面側の色の板でつなぐ。
    for (let i = 0; i < 5; i++) {
      box('#315962', -6 + i, -19 + 4 * i, 11, 3);
      box('#80caaf', -5 + i, -19 + 4 * i, 9, 1);
    }
    for (const left of [-16, -6, 4, 14]) pole(left, -31, -20);
    log(-18, -23, 36);
    log(-18, -33, 36);
    if (stage === 4) {
      pennant(2, -43);
      box('#256267', -11, -31, 21, 8);
      for (let i = 0; i < 10; i++) {
        const dy = -29 + [1, 0, 0, 1, 2][i % 5];
        box('#87dfe1', -10 + i * 2, dy, 2, 3);
        box('#efffeb', -10 + i * 2, dy, 2, 1);
      }
    }
  } else if (arch) {
    for (let i = 0; i < 5; i++) log(-15 + i * 6, -29 + Math.abs(2 - i) * 2, 7);
    if (stage === 4) {
      for (let i = 0; i < 9; i++) {
        const dx = -16 + i * 3, dy = -33 + Math.abs(4 - i);
        frond(dx, dy, i < 4);
        if (i % 2 === 0) bloom(dx, dy + 3, [rose, '#ffbdbe', flag, '#faf8ee', rose][i / 2]);
      }
      for (const [i, side] of [-14, 9].entries()) {
        frond(side - 1, -21, !!i);
        frond(side + 2, -15, !i);
        bloom(side, -19, i ? gold : '#fff4d2');
        bloom(side - 1, -13, i ? rose : flag);
      }
    }
  } else {
    for (let dy = -23; dy < -5; dy += 4) log(-14, dy, 28);
    box(ink, -10, -16, 10, 14);
    box(ink, -8, -18, 6, 3);
    box('#422d35', -9, -15, 8, 12);
    box(ink, 2, -17, 9, 9);
    box(light, 3, -16, 7, 7);
    box(wood, 6, -16, 1, 7);
    box(wood, 3, -13, 7, 1);
    if (stage === 4) {
      pennant(-1, -43);
      for (let i = 0; i <= 5; i++) {
        const width = 4 + i * 3;
        box(bough['#'], -width, -35 + i * 2, width * 2, 6);
        box(bough.d, 1 - width, -34 + i * 2, width * 2 - 2, 4);
        box(bough.g, 1 - width, -34 + i * 2, width + 3, 3);
      }
      for (let i = -17; i < 16; i += 5) frond(i, -24, i < 0);
      bloom(-10, -30, gold);
      bloom(-4, -32, flag);
    }
  }
  if (porch) {
    for (const dx of [-22, 18]) {
      box(ink, dx, -7, 4, 11);
      box(grain, dx + 1, -6, 2, 9);
    }
    log(-24, -4, 48);
    log(-15, 0, 30);
    box(porch.colors.t, -12, -3, 24, 7);
    for (let i = 0; i < 8; i++) {
      const top = [-2, -1, 0][(i + porch.pattern) % 3];
      box(porch.colors.c, -12 + i * 3, top, 3, 3);
      box(porch.colors.w, -12 + i * 3, top, 3, 1);
    }
  }
  if (shade) {
    const bough = { '#': '#365043', d: shade.colors.t, g: '#8cba53', l: '#dcf076' };
    for (let i = -4; i <= 4; i++) {
      const dx = 4 * i, top = -24 + Math.abs(i);
      paintPixels(ctx, leaf, bough, x + dx - 3, y + top, i > 0);
      box(ink, dx - 2, top + 4, 5, 3);
      box(i % 2 ? shade.colors.c : shade.colors.t, dx - 1, top + 4, 3, 2);
    }
  }
  if (crest) {
    for (const side of [-1, 1]) {
      const sway = time ? Math.round(Math.sin(time / 480 + site.x + side)) : 0;
      box(ink, side * 17, -14, 1, 4);
      paintPixels(ctx, crests[crest.pattern], crest.colors, x + side * 17 + sway - 3, y - 11);
    }
  }
  const usage = site.usage;
  if (usage?.kind) {
    if (usage.kind === 'shelter') {
      for (let i = -4; i <= 4; i++) {
        const dx = i * 3, dy = -13 + Math.abs(i);
        box(ink, dx - 2, dy, 5, 4);
        box(i % 2 ? '#52aab2' : '#90ebd1', dx - 1, dy, 3, 3);
      }
    } else if (usage.kind === 'store') {
      box(ink, -8, -10, 16, 9);
      for (let i = 0; i < 3; i++) box(i % 2 ? grain : wood, -7, -9 + 2 * i, 14, 2);
      box(gold, -1, -8, 3, 4);
    } else {
      for (const dx of [-9, 4]) {
        box(ink, dx, -12, 6, 7);
        box(gold, dx + 1, -11, 4, 5);
        box('#fffdcc', dx + 2, -10, 2, 3);
      }
    }
    // 古い用途は梁の左端に色糸で残す。
    const colors = { shelter: '#90ebd1', store: '#ffa367', meeting: '#fff698' };
    for (const [i, item] of usage.history.slice(0, -1).entries()) box(colors[item.kind], -13 + i * 3, -17, 2, 4);
  }
}

// まだない部材は描かず、その取り付け位置に一対の光を置く。
function workLight(ctx, site, x, y, time, slot) {
  const roof = site.kind === 'arch' ? -31 : -36;
  const frame = site.kind === 'lookout' ? -30 : -23;
  const [dx, dy] = slot == null
    ? [[10, -4], [15, -7], [14, frame], [11, roof]][Math.min(site.parts.length, 3)]
    : [[21, -3], [15, -21], [18, -9]][slot];
  for (const side of [-1, 1]) {
    const pulse = time ? Math.sin(time / 240 + side) : 0;
    const px = x + side * dx, py = y + dy - Math.round(2 * pulse);
    const r = pulse < -.5 ? 2 : 3;
    ctx.fillStyle = '#ffad32';
    ctx.fillRect(px - 1, py - r, 3, 2 * r + 1);
    ctx.fillRect(px - r, py - 1, 2 * r + 1, 3);
    ctx.fillStyle = '#fffbd3';
    ctx.fillRect(px - r, py, 2 * r + 1, 1);
    ctx.fillRect(px, py - r, 1, 2 * r + 1);
    ctx.fillRect(px + 4 * side, py - 4, 1, 1);
  }
}

export function paintSettlement(canvas, world, site, detail) {
  if (canvas.width !== 56 || canvas.height !== 52) {
    canvas.width = 56;
    canvas.height = 52;
  } else canvas.getContext('2d').clearRect(0, 0, 56, 52);
  const ctx = canvas.getContext('2d');
  const flag = groupMarks(world.groups).get(site.groupId)?.color ?? '#fff3a6';
  drawBuilding(ctx, site, 28, 45, flag, detail?.time ?? 0, decorations(world, site));
  if (detail) workLight(ctx, site, 28, 45, detail.time, detail.slot);
}

// 水位によって桟橋が向きを変えないよう岸の地形を使う。陸地の端まで板を渡す。
function bridgeSpan(world, site) {
  const onShore = tileAt(world, site.x, site.y)?.shore;
  let best = null;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    for (let steps = 1; steps <= 4; steps++) {
      const ground = tileAt(world, site.x + dx * steps, site.y + dy * steps);
      if (ground?.terrain !== 'land') break;
      // 展望台そのものが岸なら、寝床に近い陸側から浅瀬へ上がる橋にする。
      const towardHome = dx * (site.home.x - site.x) + dy * (site.home.y - site.y) > 0;
      if ((ground.shore || (onShore && towardHome && steps <= 3)) && (!best || steps > best.steps)) {
        best = { dx, dy, steps };
      }
    }
  }
  return best;
}

function drawBridge(ctx, x, y, tile, { dx, dy, steps }, finished) {
  const length = steps * tile + 2;
  const count = Math.ceil(length / 4);
  // 横向きは中央の板を持ち上げ、縦向きは板の両端に手すりを並べる。
  function paint(color, from, to, across, width, rise = 0) {
    ctx.fillStyle = color;
    if (dx) ctx.fillRect(x + (dx > 0 ? from : -to), y + across - rise, to - from, width);
    else ctx.fillRect(x + across, y + (dy > 0 ? from : -to) - rise, width, to - from);
  }
  paint('rgba(52,66,54,.35)', 0, length, -4, 10);
  for (let i = 0; i < count; i++) {
    const start = Math.round(i * length / count), end = Math.round((i + 1) * length / count);
    const arch = dx ? Math.round(4 * Math.sin((i + 0.5) * Math.PI / count)) : 0;
    paint(ink, start, end, -5, 11, arch);
    paint(i % 2 ? wood : grain, start, end - 1, -4, 8, arch);
    paint(light, start, end - 1, -4, 2, arch);
    if (!finished) continue;
    if (dx) {
      paint('#2d665c', start, end, -11, 2, arch);
      paint('#aad9b2', start, end, -11, 1, arch);
      if (i % 3 === 0 || i + 1 === count) {
        paint(ink, start, start + 3, -12, 10, arch);
        paint(grain, start + 1, start + 2, -11, 8, arch);
        paint(light, start, start + 3, -12, 1, arch);
      }
    } else {
      for (const side of [-6, 5]) {
        paint('#2d665c', start, end, side, 2, 2);
        if (i % 3 === 0 || i + 1 === count) {
          paint(ink, start, end, side - 1, 4, 2);
          paint(light, start, end - 1, side, 2, 3);
        }
      }
    }
  }
}

// 重なる子の後ろへ置き、歩く子と運搬物の輪郭を残す。
export function addSettlements(objects, world, tile, time, figures, darkness = 0) {
  const depthAt = (x, y, depth, halfWidth, height) => {
    for (const figure of figures) {
      if (Math.abs(figure.point.x - x) <= halfWidth + 22 * figure.scale && figure.point.y >= y - height) {
        depth = Math.min(depth, figure.depth);
      }
    }
    return depth;
  };
  for (const item of world.foodCaches ?? []) {
    const x = Math.round((item.x + 0.5) * tile), y = Math.round((item.y + 0.5) * tile);
    objects.push({ kind: 'cache', item, y: depthAt(x, y, item.y + 0.5, 12, 20), index: -4,
      draw: context => drawFoodCache(context, item, tile) });
  }
  for (const nest of world.nests) {
    const lamps = homeLights(world, nest);
    if (!lamps.length) continue;
    const x = Math.round((nest.x + .5) * tile), y = Math.round((nest.y + .7) * tile);
    const behind = y + 26 >= world.height * tile;
    objects.push({ kind: 'homeLights', index: -3, y: depthAt(x, y, nest.y + .7, 30, behind ? 47 : 0),
      bounds: { left: x - 30, right: x + 30, top: y + (behind ? -47 : 3), bottom: y + (behind ? 0 : 26) },
      draw: ctx => drawHomeLights(ctx, x, y, lamps, darkness, behind) });
  }
  if (!world.settlements.length) return;
  const marks = groupMarks(world.groups);
  for (const site of world.settlements) {
    const x = Math.round((site.x + 0.5) * tile), y = Math.round((site.y + 0.7) * tile);
    const flag = marks.get(site.groupId)?.color ?? '#fff3a6';
    const trim = decorations(world, site);
    const span = site.kind === 'lookout' && site.parts.length >= 3 && bridgeSpan(world, site);
    if (span) {
      const length = span.steps * tile;
      const depth = depthAt(x + length * span.dx / 2, y, site.y + 0.7, length / 2 + 8, length + 16);
      objects.push({ kind: 'bridge', y: depth, index: -5,
        draw: context => drawBridge(context, x, y, tile, span, site.parts.length === 4) });
    }
    const width = trim.length || site.renovator ? 24 : 19;
    objects.push({ kind: 'settlement', item: site, y: depthAt(x, y, site.y + 0.7, width, 44), index: -3,
      bounds: { left: x - 25, right: x + 26, top: y - 43, bottom: y + 5 },
      draw(context) {
        drawBuilding(context, site, x, y, flag, time, trim);
        if (site.builder || site.renovator) {
          workLight(context, site, x, y, time, site.renovator ? nextAddition(site) : null);
        }
      } });
    if (site.parts.length === 4) {
      const hx = Math.max(7, Math.min(world.width * tile - 7, Math.round((site.home.x + 0.5) * tile)));
      const hy = Math.round((site.home.y + 0.7) * tile);
      objects.push({ kind: 'border', y: depthAt(hx, hy, site.home.y - 1.3, 30, trim[1] ? 24 : 22), index: -3,
        draw: context => drawBorder(context, site, hx, hy, flag, trim) });
    }
  }
}
