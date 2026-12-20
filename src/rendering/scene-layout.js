import { PIKARIN_SIZE, PIKARIN_ANCHOR, pikarinScale } from './pikarin.js';
import { gardenViewport } from './viewport.js';
import { sharedFlowers } from '../character/shelter-pose.js';
import { dreamNeighbor } from '../character/dreams.js';
import { actorView } from '../simulation/actors.js';
import { distance } from '../simulation/spatial.js';
import { TICK_MS } from '../core/config.js';
import { DREAM_HEIGHT, DREAM_WIDTH, dreamPlacement } from './dream-pair.js';

export const WORLD_MARGIN = Object.freeze({ left: 24, right: 24, top: 44, bottom: 6 });

const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const CAMERA_SPEED = 0.08;
const STEP_MS = 3 * TICK_MS;

// 道具を使う子より周囲の子を動かす。通常の立ち位置では地図の外にはみ出す分を内側に回す。
function horizontalRange(x, action, width) {
  if (action === 'chop') return { min: x, max: x };
  if (action === 'gather' || action === 'shareLight') return { min: x - 4, max: x + 4 };
  if (['sleep', 'build', 'nestWork'].includes(action)) {
    return { min: Math.max(0, x - 27), max: Math.min(width, x + 27) };
  }
  const span = Math.min(90, width);
  const min = clamp(x - span / 2, 0, width - span);
  return { min, max: min + span };
}

// 左端の候補ごとに、重なりが連なる区間の必要幅を求める。
// 右端の子の可動範囲までに収まらない区間だけ、各組の間隔を同じ比率で詰める。
function fitGaps(row, pairs, reversed) {
  for (let start = 0; start < row.length - 1; start++) {
    const span = row.map(() => -Infinity);
    span[start] = 0;
    for (const { i, j, gap } of pairs) span[j] = Math.max(span[j], span[i] + gap);
    const ratio = span.map((length, end) => length > 0
      ? Math.min(1, (row[end].range.max - row[start].range.min) / length) : 1);
    for (const pair of reversed) {
      const { i, j } = pair;
      if (span[i] < 0) continue;
      pair.ratio = Math.min(pair.ratio, ratio[j]);
      ratio[i] = Math.min(ratio[i], ratio[j]);
    }
  }
}

// 丸い体の中心を基準に、顔が隠れない程度まで横に寄り合えるようにする。
// 歩き終えた場所で仲間を横切らないよう、手元の届く範囲で今の並びを保つ。
function spreadFigures(figures, pairsOfFriends, last) {
  const order = f => clamp(last?.get(f.id)?.point.x ?? f.point.x, f.range.min, f.range.max);
  const row = figures.slice().sort((a, b) => order(a) - order(b) || a.id - b.id);
  const pairs = [];
  for (let i = 0; i < row.length; i++) {
    for (let j = i + 1; j < row.length; j++) {
      const a = row[i], b = row[j];
      const dy = (a.point.y - 20 * a.scale) - (b.point.y - 20 * b.scale);
      // 横顔は口が輪郭まで来る。向き合う二人には本体の幅を確保する。
      const facing = pairsOfFriends?.get(a.id)?.partnerId === b.id;
      const distance = (facing ? PIKARIN_SIZE / 2 : 16) * (a.scale + b.scale);
      if (Math.abs(dy) >= distance || b.range.min - a.range.max >= distance) continue;
      pairs.push({ i, j, gap: Math.sqrt(distance ** 2 - dy ** 2), ratio: 1 });
    }
  }
  if (!pairs.length) return;
  const reversed = pairs.slice().reverse();
  fitGaps(row, pairs, reversed);
  // 左右それぞれから詰め、端にはみ出す分を反対側へ戻す。両案の中点なら間隔を保ちつつ偏らない。
  const right = row.map(f => f.point.x), left = right.slice();
  function pushRight(xs) {
    for (let i = 0; i < xs.length; i++) xs[i] = Math.max(row[i].range.min, xs[i]);
    for (const { i, j, gap, ratio } of pairs) xs[j] = Math.max(xs[j], xs[i] + gap * ratio);
  }
  function pushLeft(xs) {
    for (let i = 0; i < xs.length; i++) xs[i] = Math.min(row[i].range.max, xs[i]);
    for (const { i, j, gap, ratio } of reversed) xs[i] = Math.min(xs[i], xs[j] - gap * ratio);
  }
  pushRight(right);
  pushLeft(right);
  pushLeft(left);
  pushRight(left);
  row.forEach((figure, i) => { figure.point.x = (left[i] + right[i]) / 2; });
}

function passFigures(walking, standing, width, height, previous) {
  const edge = { x: width, y: height };
  const room = (f, sign) => !f.axis ? 0 : sign < 0 ? f.point[f.axis] : edge[f.axis] - f.point[f.axis];
  // 歩く二人のよける側を先に決める。間に立ち止まった子がいても同じ側へ集めない。
  const ordered = walking.concat(standing);
  for (let i = 0; i < walking.length; i++) for (let j = i + 1; j < ordered.length; j++) {
    const a = ordered[i], b = ordered[j];
    const dx = b.point.x - a.point.x;
    const dy = b.point.y - a.point.y - 20 * (b.scale - a.scale);
    const distance = 16 * (a.scale + b.scale);
    // 直交する道では相対的な進路の法線を使う。二人が交点を過ぎてもよける側は変えない。
    const crossing = b.axis && a.axis !== b.axis;
    const nx = crossing ? Math.SQRT1_2 : Number(a.axis === 'x');
    const ny = crossing ? Math.SQRT1_2 * (['right', 'front'].includes(a.pose.facing)
      === ['right', 'front'].includes(b.pose.facing) ? 1 : -1) : Number(a.axis === 'y');
    const along = dx * ny - dy * nx;
    const across = dx * nx + dy * ny;
    // 接近と離脱の端で横速度もゼロになる弧。真横で体の間隔が最大になる。
    const weight = Math.max(0, 1 - (along / (distance * 1.55)) ** 2) ** 2;
    if (!weight || Math.abs(across) >= distance) continue;
    // 曲がった直後、前の補正だけで並びが逆に見えるときは近い側を通る。
    // 体半分より離れているか、同じ線上を歩くときは前の並びを保つ。
    const lastA = previous?.get(a.id), lastB = previous?.get(b.id);
    const last = lastA && lastB ? (lastB.point.x - lastA.point.x) * nx
      + (lastB.point.y - lastA.point.y - 20 * (b.scale - a.scale)) * ny : 0;
    const keepSide = Math.abs(last) > distance / 2 || (Math.abs(across) < 1 && Math.abs(last) > 1);
    const order = keepSide ? last : across;
    // 同じ線上で向かい合うときは互いに右へ。並走時は個体番号で決める。
    const tie = crossing || a.pose.facing === b.pose?.facing ? Math.sign(b.id - a.id)
      : ['right', 'back'].includes(a.pose.facing) ? -1 : 1;
    let side = Math.abs(order) > 1e-6 ? Math.sign(order) : tie;
    if (!b.axis && a.detour) side = -Math.sign(a.detour);
    // 端の狭い隙間へ押し込まず、進路の内側を通る。すでに間隔があれば外側を保つ。
    if (!crossing && room(a, -side) + room(b, side) + side * across < distance * 0.6) side *= -1;
    const signA = -side * (a.axis === 'y' ? Math.sign(ny) : 1);
    const signB = side * (b.axis === 'y' ? Math.sign(ny) : 1);
    const lateral = side * across;
    const gap = (lateral < 0 ? (distance - lateral) * weight : distance * weight - lateral)
      * (crossing ? Math.SQRT2 : 1);
    if (gap <= 0) continue;
    const da = Math.min(room(a, signA), Math.max(gap / 2, gap - room(b, signB)));
    const db = Math.min(room(b, signB), Math.max(gap / 2, gap - room(a, signA)));
    if (da > Math.abs(a.detour)) a.detour = signA * da;
    if (db > Math.abs(b.detour)) b.detour = signB * db;
  }
}

// 曲がり角や三人以上のすれ違いで同じ側によけた場合、体の中心を結ぶ向きに
// 歩行中の子だけを離す。補間中に相手を突き抜けず、接したまま脇へ回り込める。
function separateWalkers(figures) {
  for (let i = 0; i < figures.length; i++) for (let j = i + 1; j < figures.length; j++) {
    const a = figures[i], b = figures[j];
    if (!a.walking && !b.walking) continue;
    const dx = b.point.x + b.shift - a.point.x - a.shift;
    const dy = b.point.y + b.shiftY - a.point.y - a.shiftY - 20 * (b.scale - a.scale);
    const length = Math.hypot(dx, dy);
    const gap = 12 * (a.scale + b.scale) - length;
    if (gap <= 0) continue;
    const amount = gap / (a.walking && b.walking ? 2 : 1);
    const sx = length ? dx / length * amount : amount;
    const sy = length ? dy / length * amount : 0;
    if (a.walking) {
      a.shift -= sx;
      a.shiftY -= sy;
    }
    if (b.walking) {
      b.shift += sx;
      b.shiftY += sy;
    }
  }
}

// 曲がり角で補正の向きが変わっても、縦横合わせて普段の歩幅の2倍までに収める。
function easeShift(figure, from, dt, tile) {
  if (!from || !Number.isFinite(dt)) return;
  const dx = figure.shift - from.shift, dy = figure.shiftY - from.shiftY;
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const ratio = Math.min(1, dt * tile * 2 / STEP_MS / length);
  figure.shift = from.shift + dx * ratio;
  figure.shiftY = from.shiftY + dy * ratio;
  if (figure.walking && from.pose) {
    // よけた分を戻すときも、そのコマで歩いた距離を打ち消して後退しない。
    const stepX = (figure.pose.x - from.pose.x) * tile;
    const stepY = (figure.pose.y - from.pose.y) * tile;
    if (stepX * (stepX + dx * ratio) < 0) figure.shift = from.shift - stepX;
    if (stepY * (stepY + dy * ratio) < 0) figure.shiftY = from.shiftY - stepY;
  }
  // 疲れて歩みが遅いときも、実際に進んだ割合に合わせて作業に必要な分だけ戻す。
  if (figure.working && from.workSteps > figure.workSteps && dt > 0) {
    const fraction = 1 - figure.workSteps / from.workSteps;
    if (fraction <= ratio) return;
    const at = from.shift + figure.point.x;
    const { min, max } = figure.range;
    figure.shift = clamp(figure.shift, from.shift + (min - at) * fraction, from.shift + (max - at) * fraction);
    figure.shiftY = from.shiftY * (1 - fraction);
  }
}

/** 描画と同じ寸法・丸めで、現在のposeから配置用の形だけを求める。 */
export function gardenSceneLayout(world, { compact = false, pose = null, poses, actorId, previous, elapsed } = {}) {
  const width = clamp(Math.floor(finite(world?.width, 32)), 1, 256);
  const height = clamp(Math.floor(finite(world?.height, 24)), 1, 256);
  const tile = compact ? 8 : 12;
  const viewWidth = compact ? 256 : 384;
  const viewHeight = compact ? 192 : 288;
  const worldWidth = width * tile, worldHeight = height * tile;
  const offsetX = WORLD_MARGIN.left, offsetY = WORLD_MARGIN.top;
  const pixelWidth = worldWidth + offsetX + WORLD_MARGIN.right;
  const pixelHeight = worldHeight + offsetY + WORLD_MARGIN.bottom;
  const worldBounds = { left: offsetX, top: offsetY, width: worldWidth, height: worldHeight };
  const scene = { width, height, tile, viewWidth, viewHeight, worldWidth, worldHeight,
    offsetX, offsetY, pixelWidth, pixelHeight, worldBounds, characterPoint: null, characterBounds: null };
  const c = world?.character;
  if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) return scene;
  const actors = world.characters ?? [{ character: c }];
  const selected = actors.find(a => a.id === actorId) ?? actors[0];
  const figures = actors.map(actor => {
    const focused = actor === selected;
    const frame = poses?.get(actor.id) ?? (focused ? pose : null);
    const position = frame ?? (actors.length === 1 ? c : actor.character);
    const scale = pikarinScale(actor.ageTicks);
    const point = { x: (position.x + 0.5) * tile, y: (position.y + 0.8) * tile };
    const range = horizontalRange(point.x, actor.character.action, worldWidth);
    // 経路を使い切り、表示位置も到着マスまでの一歩に入ったら、隣に並び始める。
    const remaining = frame?.moving ? distance(frame, actor.character) : 0;
    const working = remaining <= 1
      && ['chop', 'gather', 'shareLight', 'sleep', 'build', 'nestWork'].includes(actor.character.action);
    const walking = frame?.moving && !working;
    const passing = walking && (remaining > 1 || actor.character.path?.length !== 0);
    const axis = passing ? (frame.facing === 'front' || frame.facing === 'back' ? 'x' : 'y') : null;
    return { id: actor.id, focused, pose: frame, position, scale, point, range, axis,
      walking, working, workSteps: working ? remaining : 0, detour: 0 };
  });
  const memories = world.weather === 'rain' && figures.length > 1 ? sharedFlowers(world) : null;
  const last = previous?.figures && new Map(previous.figures.map(f => [f.id, f]));
  if (figures.length > 1) {
    const standing = figures.filter(f => !f.axis);
    spreadFigures(standing, memories, last);
    if (standing.length < figures.length) {
      passFigures(figures.filter(f => f.axis), standing, worldWidth, worldHeight, last);
    }
  }
  const dt = elapsed >= 0 ? elapsed * (world.config?.speed ?? 1) : Infinity;
  for (const figure of figures) {
    const { point, position } = figure;
    // 歩行とは別に、向きの変更や立ち止まりで生じる補正の差だけを補間する。
    const x = (position.x + 0.5) * tile;
    figure.shift = figure.axis === 'x' ? figure.detour : point.x - x;
    figure.shiftY = figure.axis === 'y' ? figure.detour : 0;
    point.x = x;
    easeShift(figure, last?.get(figure.id), dt, tile);
  }
  if (figures.length > 1 && figures.some(f => f.walking)) {
    separateWalkers(figures);
    if (figures.length > 2) separateWalkers(figures);
  }
  for (const figure of figures) {
    const { point, scale, position } = figure;
    const { x, y } = point;
    if (figure.walking) {
      figure.shift = clamp(figure.shift, -PIKARIN_SIZE, PIKARIN_SIZE);
      figure.shiftY = clamp(figure.shiftY, -PIKARIN_SIZE, PIKARIN_SIZE);
      easeShift(figure, last?.get(figure.id), dt, tile);
    }
    figure.shift = clamp(figure.shift, -x, worldWidth - x);
    if (figure.shiftY) figure.shiftY = clamp(figure.shiftY, -y, worldHeight - y);
    figure.depth = position.y + 0.8 + figure.shiftY / tile;
    point.x = Math.round(x + figure.shift);
    point.y = Math.round(y + figure.shiftY);
    figure.bounds = { left: point.x + offsetX - PIKARIN_ANCHOR.x * scale,
      top: point.y + offsetY - (PIKARIN_ANCHOR.y + 1) * scale,
      width: PIKARIN_SIZE * scale, height: (PIKARIN_SIZE + 2) * scale };
    if (figure.focused) {
      scene.characterPoint = point;
      scene.characterBounds = figure.bounds;
    }
  }
  const flower = memories?.get(selected.id);
  const neighbor = figures.length > 1 && selected.character.action === 'sleep'
    ? dreamNeighbor(actorView(world, selected)) : null;
  const partnerId = neighbor?.id ?? flower?.partnerId;
  const partner = partnerId != null && figures.find(f => f.id === partnerId);
  const focus = figures.find(f => f.focused);
  if (partner && !partner.pose?.moving && !focus.pose?.moving) {
    if (neighbor) {
      scene.dreamNeighborId = neighbor.id;
      scene.pairWidth = Math.max(DREAM_WIDTH + PIKARIN_SIZE / 2, Math.abs(partner.point.x - focus.point.x)
        + Math.max(partner.bounds.width, focus.bounds.width)) + 2;
    }
    if (flower) scene.sharedFlower = flower;
  }
  // すれ違いの歩幅とは独立に、二人の中間に寄り、休憩後は元の追従に戻る。
  if (scene.sharedFlower || scene.dreamNeighborId || previous?.partnerShift || previous?.dreamLift) {
    const slide = dt * CAMERA_SPEED;
    const goal = scene.sharedFlower || scene.dreamNeighborId ? (partner.point.x - focus.point.x) / 2 : 0;
    const following = previous?.figures?.some(f => f.focused && f.id === selected.id);
    const ease = (target, last = 0) => following && elapsed >= 0 ? clamp(target, last - slide, last + slide) : target;
    scene.partnerShift = ease(goal, previous?.partnerShift);
    if (scene.dreamNeighborId || previous?.dreamLift) {
      const cloud = scene.dreamNeighborId && dreamPlacement(figures, scene.dreamNeighborId,
        { left: 0, top: 0, right: pixelWidth, bottom: pixelHeight });
      const lift = cloud && cloud.y < focus.bounds.top ? DREAM_HEIGHT / 2 : -DREAM_HEIGHT / 2;
      scene.dreamLift = ease(cloud ? lift : 0, previous?.dreamLift);
    }
  }
  if (world.characters) scene.figures = figures.sort((a, b) => a.depth - b.depth
    || Number(a.focused) - Number(b.focused) || a.id - b.id);
  return scene;
}

/** CSS配置を同じframeのCanvas座標へ戻す。端の部分画素は丸めない。 */
export function gardenSceneViewport(layout, viewportWidth, viewportHeight, camera = {}) {
  if (!Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight)
    || viewportWidth <= 0 || viewportHeight <= 0) return null;
  const width = Math.max(1, viewportWidth - (camera.right ?? 0));
  const height = Math.max(1, viewportHeight - (camera.bottom ?? 0));
  const target = camera.center ? {
    left: layout.offsetX + (camera.center.x + 0.5) * layout.tile,
    top: layout.offsetY + (camera.center.y + 0.5) * layout.tile,
    width: 0, height: 0,
  } : layout.characterBounds;
  const lift = !camera.center && layout.dreamLift;
  const placement = gardenViewport(layout.pixelWidth, layout.pixelHeight, width, height,
    lift && target ? { ...target, top: target.top - lift } : target,
    { width: layout.viewWidth, height: layout.viewHeight, pairWidth: !camera.center && layout.pairWidth,
      pairHeight: 2 * (PIKARIN_SIZE + DREAM_HEIGHT) },
    camera.center ? 0 : layout.partnerShift);
  if (camera.overview) {
    const space = Math.max(1, height - 200);
    const bounds = camera.mapBounds;
    let fit = Math.min((width - 12) / layout.pixelWidth, space / layout.pixelHeight);
    let top = 0;
    if (bounds) {
      // 左右の案内の間とその下のうち、庭を広く置ける方を使う。樹冠用余白は重ねてもよい。
      const fitHeight = y => (bounds.bottom - y) / (layout.pixelHeight - layout.offsetY);
      const between = Math.min(bounds.gap / layout.pixelWidth, fitHeight(bounds.top));
      const below = fitHeight(bounds.below);
      top = between >= below ? bounds.top : bounds.below;
      fit = Math.min(fit, Math.max(between, below));
    }
    const scale = Math.max(0.1, fit);
    placement.width = layout.pixelWidth * scale;
    placement.height = layout.pixelHeight * scale;
    placement.left = Math.round((width - placement.width) / 2);
    const centered = (height - placement.height) / 2;
    placement.top = Math.round(bounds
      ? clamp(centered, top - layout.offsetY * scale, bounds.bottom - placement.height) : centered);
  }
  const scale = placement.width / layout.pixelWidth;
  const visibleBounds = {
    left: clamp(-placement.left / scale, 0, layout.pixelWidth),
    top: clamp(-placement.top / scale, 0, layout.pixelHeight),
    right: clamp((viewportWidth - placement.left) / scale, 0, layout.pixelWidth),
    bottom: clamp((viewportHeight - placement.top) / scale, 0, layout.pixelHeight),
  };
  return { placement, visibleBounds };
}

/** CSSの実寸から描画中の庭へ戻す。地図外の余白は最寄りのマスへ丸めない。 */
export function gardenPoint(layout, rect, clientX, clientY) {
  const px = (clientX - rect.left) * layout.pixelWidth / rect.width;
  const py = (clientY - rect.top) * layout.pixelHeight / rect.height;
  const x = Math.floor((px - layout.offsetX) / layout.tile);
  const y = Math.floor((py - layout.offsetY) / layout.tile);
  const contains = bounds => bounds && px >= bounds.left && px < bounds.left + bounds.width
    && py >= bounds.top && py < bounds.top + bounds.height;
  const hits = layout.figures?.filter(figure => contains(figure.bounds)).reverse();
  const actor = hits ? hits.length > 0 : contains(layout.characterBounds);
  const tile = x >= 0 && x < layout.width && y >= 0 && y < layout.height ? { x, y } : null;
  return { px: px - layout.offsetX, py: py - layout.offsetY, tile, actor,
    ...(hits?.length ? { actorIds: hits.map(figure => figure.id) } : {}) };
}
