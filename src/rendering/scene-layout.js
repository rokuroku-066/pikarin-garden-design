import { PIKARIN_SIZE, PIKARIN_ANCHOR, pikarinScale } from './pikarin.js';
import { SEATED_DROP } from './seated-pose.js';
import { isWarming } from '../simulation/campfire.js';
import { gardenViewport, panHighlight } from './viewport.js';
import { friendScene } from '../simulation/friends.js';
import { sharedFlowers } from '../character/shelter-pose.js';
import { greetings } from '../character/greeting.js';
import { familySunbaths } from '../character/family-sunbath.js';
import { parentApproach } from '../character/parent-approach.js';
import { dreamNeighbor } from '../character/dreams.js';
import { actorView } from '../simulation/actors.js';
import { distance } from '../simulation/spatial.js';
import { TICK_MS } from '../core/config.js';
import { DREAM_HEIGHT, DREAM_WIDTH, dreamPlacement } from './dream-pair.js';
import { placeHumming } from './humming.js';

export const WORLD_MARGIN = Object.freeze({ left: 24, right: 24, top: 44, bottom: 6 });

const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const CAMERA_SPEED = 0.08;
const STOP_RADIUS = 27;

// 道具や寝床に届く範囲を守る。通常の立ち位置では地図の外にはみ出す分を内側に回す。
function horizontalRange(x, action, width) {
  if (action === 'chop') return { min: x, max: x };
  if (action === 'gather' || action === 'shareLight' || action === 'lightFire' || action === 'warmByFire') {
    return { min: x - 4, max: x + 4 };
  }
  if (['sleep', 'build', 'nestWork'].includes(action)) {
    return { min: Math.max(0, x - STOP_RADIUS), max: Math.min(width, x + STOP_RADIUS) };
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
function horizontalGap(a, b, pairsOfFriends) {
  const dy = (a.point.y - 20 * a.scale) - (b.point.y - 20 * b.scale);
  // 横顔は口が輪郭まで来る。向き合う二人には本体の幅を確保する。
  const facing = pairsOfFriends?.get(a.id)?.partnerId === b.id
    || (a.intent === 'shelter' && b.intent === 'shelter');
  const distance = (facing ? PIKARIN_SIZE / 2 : 16) * (a.scale + b.scale);
  return Math.sqrt(Math.max(0, distance ** 2 - dy ** 2));
}

// 初めて表示する子同士だけで空間を分け合う。
function spreadFigures(figures, pairsOfFriends) {
  const row = figures.slice().sort((a, b) => a.point.x - b.point.x || a.id - b.id);
  const pairs = [];
  for (let i = 0; i < row.length; i++) {
    for (let j = i + 1; j < row.length; j++) {
      const a = row[i], b = row[j];
      const gap = horizontalGap(a, b, pairsOfFriends);
      if (gap && b.range.min - a.range.max < gap) pairs.push({ i, j, gap, ratio: 1 });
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
  // 横によけた分だけ前進が遅れる。進行方向は表示上の足元、横方向は元の道を基準にする。
  const alongX = f => f.point.x + (f.axis === 'y' ? previous?.get(f.id)?.shift ?? 0 : 0);
  const alongY = f => f.point.y + (f.axis === 'x' ? previous?.get(f.id)?.shiftY ?? 0 : 0);
  // 歩く二人のよける側を先に決める。間に立ち止まった子がいても同じ側へ集めない。
  const ordered = walking.concat(standing);
  for (let i = 0; i < walking.length; i++) for (let j = i + 1; j < ordered.length; j++) {
    const a = ordered[i], b = ordered[j];
    const dx = alongX(b) - alongX(a);
    const dy = alongY(b) - alongY(a) - 20 * (b.scale - a.scale);
    const distance = 16 * (a.scale + b.scale);
    // 同じ方向に並んでいる間は、それぞれの歩幅と並びを保つ。
    if (b.pose?.moving && a.pose.facing === b.pose.facing) {
      if (Math.hypot(dx, dy) < distance) a.parallel = b.parallel = true;
      continue;
    }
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
    // 同じ線上で向かい合うときは互いに右へ。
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
    // 相手から離れ始めた後に新たな回り道を作らない。
    const ahead = along * (a.axis === 'x' ? -nx : ny) * (['front', 'right'].includes(a.pose.facing) ? 1 : -1);
    if (da > Math.abs(a.detour) && (ahead >= 0 || lastA?.detour)) a.detour = signA * da;
    if (db > Math.abs(b.detour) && (ahead >= 0 || lastB?.detour)) b.detour = signB * db;
  }
}

// 先にいた子を動かさず、目的地に近い空きに入る。並びきらなければ一番広い隙間を使う。
function openPlace(slot, occupied, memories, approach) {
  const { point, range } = slot;
  const neighbors = [];
  for (const other of occupied) {
    const gap = horizontalGap(slot, other, memories);
    if (gap && other.point.x + gap > range.min && other.point.x - gap < range.max) {
      neighbors.push({ x: other.point.x, gap });
    }
  }
  if (!neighbors.length) return clamp(point.x, range.min, range.max);
  let best = point.x, space = -1;
  for (let x = Math.ceil(range.min); x <= range.max; x++) {
    let room = 1;
    for (const other of neighbors) room = Math.min(room, Math.abs(x - other.x) / other.gap);
    const closer = Math.abs(x - point.x) - Math.abs(best - point.x);
    const sameSide = Math.abs(x - approach) < Math.abs(best - approach);
    if (room > space || room === space && (closer < 0 || closer === 0 && sameSide)) {
      best = x;
      space = room;
    }
  }
  return best;
}

// 近くで止まる子は目的地での空きを先に取る。通過用の弧を描いてから戻ると、
// 最後に曲がった一歩で進行方向と逆に動いてしまう。
function planStops(figures, memories, last, tile, width, dt) {
  const occupied = [];
  const arriving = [];
  for (const f of figures) {
    const from = last?.get(f.id);
    if (f.pose?.moving) {
      if (f.steps * tile <= PIKARIN_SIZE + tile) arriving.push(f);
    } else if (from?.landing != null && !distance(from.position, f.position)) {
      // 回り道の残りを歩く間も、先に決めた立ち位置を取り直さない。
      f.point.x = clamp(f.point.x + from.landing, f.range.min, f.range.max);
      occupied.push(f);
    } else if (from && !from.pose?.moving && !distance(from.position, f.position)) {
      // 本人が作業を始めるときだけ、残りの歩幅では手元が届かない分を先に寄せる。
      const x = f.point.x + from.shift;
      const step = tile * dt / (3 * TICK_MS);
      const room = f.steps * tile / 2;
      const target = clamp(x, f.range.min - room, f.range.max + room);
      f.point.x = clamp(target, x - step, x + step);
      occupied.push(f);
    } else if (last) arriving.push(f);
    else occupied.push(f);
  }
  if (!last) spreadFigures(occupied, memories);
  // 同着なら先に外側の子を置き、内側の子がその間を使えるようにする。
  const offset = f => Math.abs(last?.get(f.id)?.shift ?? 0);
  arriving.sort((a, b) => a.steps - b.steps || offset(b) - offset(a) || a.id - b.id);
  for (const f of arriving) {
    const x = (f.goal.x + 0.5) * tile;
    const from = last?.get(f.id);
    const range = horizontalRange(x, f.intent, width);
    // 反対側に広い空きがあっても、残りの歩幅で届かない場所へ向かわせない。
    if (from && (f.pose?.moving || from.pose?.moving)) {
      const reach = (f.steps + distance(f.position, from.position)) * tile;
      // 雨宿りで二人が向き合う余地は、休憩に入る前から確保する。
      const pair = f.intent === 'shelter' && figures.filter(other =>
        other.intent === 'shelter' && distance(f.goal, other.goal) <= 1).length === 2;
      const radius = pair ? PIKARIN_SIZE : STOP_RADIUS;
      range.min = Math.max(range.min, x - radius);
      range.max = Math.min(range.max, x + radius);
      const center = clamp(x + from.shift, range.min, range.max);
      range.min = Math.max(range.min, Math.floor(center - reach));
      range.max = Math.min(range.max, Math.ceil(center + reach));
      // 横道で回り道をしたときは、進行方向にある本来の到着点まで歩ける。
      if (from.pose?.facing === 'left') range.min = Math.min(range.min, x);
      if (from.pose?.facing === 'right') range.max = Math.max(range.max, x);
    }
    const slot = { id: f.id, scale: f.scale, intent: f.intent, point: { x, y: (f.goal.y + 0.8) * tile }, range };
    slot.point.x = openPlace(slot, occupied, memories, from?.point.x ?? f.point.x);
    occupied.push(slot);
    // 曲がる前の横ずれで作業場所を通り越す場合は、最後の一歩を待たずに寄せる。
    const dy = slot.point.y - f.point.y;
    const aheadX = from && (f.goal.x - f.position.x) * from.shift > 0
      && (x + from.shift < range.min || x + from.shift > range.max);
    const aheadY = from && dy * from.shiftY > 0 && Math.abs(from.shiftY) >= Math.abs(dy) / 2;
    const approaching = from?.arrival != null && !distance(from.goal, f.goal);
    if (!f.pose?.moving) f.point.x = slot.point.x;
    else if (slot.point.x !== x || f.steps <= 1 || aheadX || aheadY || approaching) {
      f.axis = null;
      f.arrival = slot.point.x - x;
    }
  }
}

// 回り道で作業位置まで届かなかった分は、同じ歩調で歩き切ってから静止する。
function finishWalk(f, from, dx, dy, step) {
  // 空きに合わせて最後だけ逆行しない。道具が届く範囲は守る。
  const nearest = from.shift - dx / 2;
  if (dx * (f.shift - nearest) < 0) f.shift = clamp(nearest, f.range.min - f.point.x, f.range.max - f.point.x);
  const x = dx + f.shift - from.shift, y = dy - from.shiftY;
  const length = Math.hypot(x, y);
  if (length <= step + 1e-8) return;
  f.landing = f.shift;
  f.pose = { ...f.position, moving: true, facing: from.pose?.facing };
  f.shift = from.shift - dx + x * step / length;
  f.shiftY = from.shiftY - dy + y * step / length;
}

function walkShift(f, from, tile, dt) {
  // 一歩の補間が途切れても、経路が残っていれば横によけた高さを保つ。
  if (!from || !(f.pose?.moving || from.pose?.moving || from.shiftY)) return;
  if (!f.pose?.moving && !Number.isFinite(dt)) return;
  const dx = (f.position.x - from.position.x) * tile;
  const dy = (f.position.y - from.position.y) * tile;
  const stride = Math.hypot(dx, dy);
  // 補間が終わるコマは端数になるので、直前までの歩調を使う。
  f.pace = from.pace ?? tile / (3 * TICK_MS);
  if (f.pose?.moving && stride && dt > 0 && Number.isFinite(dt)) f.pace = stride / dt;
  if (!f.pose?.moving && (!f.steps || from.landing != null)) {
    return finishWalk(f, from, dx, dy, f.pace * dt);
  }
  if (!stride || !dt) {
    f.shift = from.shift - dx;
    f.shiftY = from.shiftY - dy;
    return;
  }
  const ux = dx / stride, uy = dy / stride;
  const x = (f.arrival ?? f.shift) - from.shift, y = f.shiftY - from.shiftY;
  let forward, side;
  if (f.axis) {
    // 通過中は横移動を前進より大きくせず、二つを合わせて一歩分にする。
    const limit = stride * Math.SQRT1_2;
    side = f.parallel && !f.detour ? 0 : clamp(ux * y - uy * x, -limit, limit);
    forward = Math.sqrt(stride ** 2 - side ** 2);
  } else {
    // 立ち止まる場所へ残りの歩数で寄せる。届かないときも歩幅は伸ばさない。
    const fraction = stride / (f.steps * tile + stride);
    forward = stride + (ux * x + uy * y) * fraction;
    if (forward <= 0) forward = stride / 2;
    side = (ux * y - uy * x) * fraction;
    const limit = Math.min(1, stride / Math.hypot(forward, side));
    forward *= limit;
    side *= limit;
  }
  f.shift = from.shift + ux * (forward - stride) - uy * side;
  f.shiftY = from.shiftY + uy * (forward - stride) + ux * side;
}

// 親の立ち位置は動かさず、寝床の少し手前で光と生まれた子の足元をそろえる。
function birthPlace(scene, figures, birth) {
  const { tile, worldWidth, worldHeight } = scene;
  const [a, b] = birth.parents.map(id => figures.find(f => f.id === id).point);
  const x = (birth.spot.x + .5) * tile, y = (birth.spot.y + .8) * tile;
  const middle = clamp((a.x + b.x) / 2, x - STOP_RADIUS, x + STOP_RADIUS);
  const front = clamp(Math.max(a.y, b.y) + 22, y, y + 32);
  let px = clamp(Math.round(middle), 0, worldWidth);
  const py = Math.min(Math.round(front), worldHeight);
  if (py - Math.max(a.y, b.y) < 18) {
    // 下端で手前に回れないときは、仲間と同じ方法で横の空きを探す。
    const slot = { point: { x, y: py }, scale: pikarinScale(0), range: horizontalRange(x, 'newborn', worldWidth) };
    px = openPlace(slot, figures, null, px);
  }
  return { x: px, y: py, shift: px - x, shiftY: py - y };
}

// 平面では背中の高さが火までの距離を超える。立体の座標や歩行の補正量は変えない。
function makeRoomForFire(figure, fire, goal, from, scene, dt) {
  const { point, scale, steps } = figure;
  const { tile, worldWidth, worldHeight } = scene;
  let x = 0, y = 0;
  if (fire && goal) {
    const near = clamp(1 - steps / 2, 0, 1);
    const south = goal.y > fire.y;
    const side = Math.sign(goal.x - fire.x);
    const room = worldHeight - (fire.y + 2.8) * tile;
    const inward = fire.x < scene.width / 2 ? 1 : -1;
    // 下端では手前の子とその隣の子を、同じだけ内側へずらす。
    if (south) y = near * Math.min(room, Math.max(0, (PIKARIN_SIZE - SEATED_DROP) * scale + 4 - 2.3 * tile));
    if (room >= 0 && room < tile && (south || side === inward)) x = near * inward * 2 * tile;
    x += near * side * 6;
  }
  const ease = (value, start = 0) => from ? clamp(value, start - dt * CAMERA_SPEED, start + dt * CAMERA_SPEED) : value;
  figure.fireX = ease(x, from?.fireX);
  figure.fireY = ease(y, from?.fireY);
  point.x = Math.round(clamp(point.x + figure.fireX, 0, worldWidth));
  figure.depth = Math.min(scene.height, figure.depth + figure.fireY / tile);
  point.y = Math.round(figure.depth * tile);
}

/** 描画と同じ寸法・丸めで、現在のposeから配置用の形だけを求める。 */
export function gardenSceneLayout(world, { pose = null, poses, actorId, previous, elapsed } = {}) {
  const width = clamp(Math.floor(finite(world?.width, 32)), 1, 256);
  const height = clamp(Math.floor(finite(world?.height, 24)), 1, 256);
  const tile = 12;
  const viewWidth = 32 * tile, viewHeight = 24 * tile;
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
    const character = actor.character;
    const { x, y } = actors.length === 1 ? c : character;
    const position = frame ?? { x, y };
    const scale = pikarinScale(actor.ageTicks, actor.traits?.appearance?.size);
    const point = { x: (position.x + 0.5) * tile, y: (position.y + 0.8) * tile };
    const intent = character.path?.length ? character.intent : character.action;
    const range = horizontalRange(point.x, intent, worldWidth);
    const remaining = frame?.moving ? distance(frame, character) : 0;
    const steps = remaining > 1 || (frame?.moving && !character.path) ? Infinity
      : remaining + (character.path?.length ?? 0);
    const axis = frame?.moving && steps > 1 ? (frame.facing === 'front' || frame.facing === 'back' ? 'x' : 'y') : null;
    const goal = frame?.moving ? character.path?.at(-1) ?? { x, y } : position;
    return { id: actor.id, focused, pose: frame, position, scale, point, range, axis, steps, goal, intent, detour: 0 };
  });
  const memories = world.weather === 'rain' && figures.length > 1 ? sharedFlowers(world) : null;
  const last = previous?.figures && new Map(previous.figures.map(f => [f.id, f]));
  const dt = elapsed >= 0 ? elapsed * (world.config?.speed ?? 1) : Infinity;
  const birth = world.population?.birth;
  const child = birth?.childId && figures.find(f => f.id === birth.childId);
  const others = child ? figures.filter(f => f !== child) : figures;
  planStops(others, memories, last, tile, worldWidth, dt);
  if (birth) {
    scene.birthPoint = birthPlace(scene, others, birth);
    if (child) {
      // 歩き出した子は実際の移動に合わせて光の位置から離れる。
      const weight = clamp((4 - distance(child.position, birth.spot)) / 3, 0, 1);
      child.point.x += scene.birthPoint.shift * weight;
      child.shiftY = scene.birthPoint.shiftY * weight;
      child.newborn = true;
      child.axis = null;
    }
  }
  const walking = figures.filter(f => f.axis);
  if (walking.length) passFigures(walking, figures.filter(f => !f.axis), worldWidth, worldHeight, last);
  for (const [index, figure] of figures.entries()) {
    const { point, scale, position } = figure;
    const character = actors[index].character;
    const from = last?.get(figure.id);
    const x = (position.x + 0.5) * tile, y = point.y;
    figure.shift = figure.axis === 'x' ? figure.detour : point.x - x;
    figure.shiftY = figure.axis === 'y' ? figure.detour : figure.shiftY ?? 0;
    point.x = x;
    if (from?.newborn && !figure.pose?.moving && !distance(from.position, position)) {
      // 見守りの終了だけでは足元を動かさない。次に歩き出すときに通常の補間へ戻す。
      figure.newborn = true;
      figure.shiftY = from.shiftY;
    } else if (figure !== child) walkShift(figure, from, tile, dt);
    figure.shift = clamp(figure.shift, -x, worldWidth - x);
    if (figure.shiftY) {
      // 上端を歩く大柄な子が、すれ違いで頭を余白の外に出さないようにする。
      const top = Math.max(0, Math.ceil((PIKARIN_ANCHOR.y + 1) * scale - offsetY));
      figure.shiftY = clamp(figure.shiftY, top - y, worldHeight - y);
    }
    figure.depth = position.y + 0.8 + figure.shiftY / tile;
    point.x = Math.round(x + figure.shift);
    point.y = Math.round(y + figure.shiftY);
    const fire = figure.intent === 'warmByFire' ? world.campfire : figure.intent === 'lightFire' ? character.fireTarget : null;
    if (fire || from?.fireX || from?.fireY) {
      makeRoomForFire(figure, fire, character.target, from, scene, dt);
    }
    const drop = !figure.pose?.moving && isWarming(world, character) ? SEATED_DROP : 0;
    if (drop) figure.seated = true;
    figure.bounds = { left: point.x + offsetX - PIKARIN_ANCHOR.x * scale,
      top: point.y + offsetY - (PIKARIN_ANCHOR.y + 1 - drop) * scale,
      width: PIKARIN_SIZE * scale, height: (PIKARIN_SIZE + 2 - drop) * scale };
    if (figure.focused) {
      scene.characterPoint = point;
      scene.characterBounds = figure.bounds;
    }
  }
  const waves = figures.length > 1 && greetings(world);
  const sunbaths = figures.length > 1 && familySunbaths(world);
  if (figures.length > 1) for (const [i, figure] of figures.entries()) {
    const wave = waves.get(figure.id);
    const meeting = wave ?? sunbaths.get(figure.id);
    if (!meeting) {
      const approach = parentApproach(world, actors[i], figure.pose);
      if (approach) figure.approach = approach;
      continue;
    }
    if (figure.pose?.moving) continue;
    const other = figures.find(f => f.id === meeting.partnerId);
    if (other.pose?.moving) continue;
    if (wave) figure.wave = { ...wave, right: other.point.x > figure.point.x };
    else figure.familySunbath = meeting;
  }
  if (figures.length > 1) placeHumming(world, figures, memories);
  const focus = figures.find(f => f.focused);
  const flower = memories?.get(selected.id);
  const neighbor = figures.length > 1 && selected.character.action === 'sleep'
    ? dreamNeighbor(actorView(world, selected)) : null;
  const meeting = focus.wave ?? focus.familySunbath ?? focus.approach ?? friendScene(world, focus.id);
  const partnerId = neighbor?.id ?? flower?.partnerId ?? meeting?.partnerId;
  const partner = partnerId != null && figures.find(f => f.id === partnerId);
  let pairCenter;
  if (partner && !partner.pose?.moving && !focus.pose?.moving) {
    if (neighbor) {
      scene.dreamNeighborId = neighbor.id;
      scene.pairWidth = Math.max(DREAM_WIDTH + PIKARIN_SIZE / 2, Math.abs(partner.point.x - focus.point.x)
        + Math.max(partner.bounds.width, focus.bounds.width)) + 2;
    }
    if (flower) scene.sharedFlower = flower;
  }
  if (partner && (focus.familySunbath || focus.approach)) {
    // 両端を二人の実寸で囲む。近づく間は見切れる分だけ寄せ、到着してから倍率を合わせる。
    const a = focus.bounds, b = partner.bounds;
    const left = Math.min(a.left, b.left), right = Math.max(a.left + a.width, b.left + b.width);
    if (focus.familySunbath || focus.approach.lift) scene.pairWidth = right - left + 2;
    pairCenter = (left + right) / 2 - offsetX;
  }
  // すれ違いの歩幅とは独立に、二人の中間に寄り、休憩後は元の追従に戻る。
  const together = partner && (scene.sharedFlower || scene.dreamNeighborId || meeting);
  if (together || previous?.partnerShift || previous?.dreamLift) {
    const slide = dt * CAMERA_SPEED;
    const goal = together ? (pairCenter ?? (partner.point.x + focus.point.x) / 2) - focus.point.x : 0;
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
  const height = Math.max(1, viewportHeight);
  const target = camera.center ? {
    left: layout.offsetX + (camera.center.x + 0.5) * layout.tile,
    top: layout.offsetY + (camera.center.y + 0.5) * layout.tile,
    width: 0, height: 0,
  } : layout.characterBounds;
  const lift = !camera.center && layout.dreamLift;
  const placement = gardenViewport(layout.pixelWidth, layout.pixelHeight, width, height,
    lift && target ? { ...target, top: target.top - lift } : target,
    { width: camera.watch ? layout.pixelWidth : layout.viewWidth,
      height: camera.watch ? layout.pixelHeight : layout.viewHeight, pairWidth: !camera.center && layout.pairWidth,
      pairHeight: 2 * (PIKARIN_SIZE + DREAM_HEIGHT) },
    camera.center ? 0 : layout.partnerShift);
  if (camera.overview) {
    const space = Math.max(1, height - 200);
    const bounds = camera.mapBounds;
    // 群れは上端の子の頭にも印が付く。花の地図だけ樹冠用余白を案内に使える。
    const margin = camera.layer === 'groups' ? 0 : layout.offsetY;
    let fit = Math.min((width - 12) / layout.pixelWidth, space / layout.pixelHeight);
    let top = 0;
    if (bounds) {
      // 左右の案内の間とその下のうち、庭を広く置ける方を使う。
      const fitHeight = y => (bounds.bottom - y) / (layout.pixelHeight - margin);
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
      ? clamp(centered, top - margin * scale, bounds.bottom - placement.height) : centered);
  }
  if (camera.tour) panHighlight(camera.tour, placement, camera.elapsed ?? 0, camera.reduced);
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
