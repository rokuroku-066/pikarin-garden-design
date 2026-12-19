import { EXPRESSIONS, drawExpressionLight, drawFace } from './expressions.js';
import { drawFlowerLight } from './flower-glow.js';
import { TICKS_PER_DAY } from '../core/config.js';

export function pikarinScale(ageTicks = 2 * TICKS_PER_DAY) {
  return Math.min(1, 0.55 + ageTicks / (2 * TICKS_PER_DAY) * 0.45);
}

// 指定された基本三面原稿の実測範囲。画像幅の等分ではなく、不透明な輪郭から測定。
export const PIKARIN_SIZE = 44;
export const PIKARIN_ANCHOR = Object.freeze({ x: 22, y: 42 });
export const PIKARIN_SOURCE_URL = new URL('../../assets/pikarin/pikarin_base_views.png', import.meta.url).href;
export const PIKARIN_VIEWS = Object.freeze({
  front: Object.freeze({ x: 80, y: 85, width: 570, height: 563 }),
  right: Object.freeze({ x: 830, y: 85, width: 500, height: 563 }),
  back: Object.freeze({ x: 1521, y: 85, width: 569, height: 563 }),
});

const BODY_HEIGHT = 40;
const OUTLINE = '#592503';
const RAKE_BOB = Object.freeze([0, 1, 2, 2, 1, 0]);
const HEAP_BOB = Object.freeze([0, 1, 2, 1]);
const HEAP_LEAN = Object.freeze([0, 1, 1, 0]);
const HEAP_BUNDLE_Y = Object.freeze([28, 31, 34, 37]);
const BUILD_BOB = Object.freeze([0, 1, 2, 2, 1, 0]);
const BUILD_LEAN = Object.freeze([0, 1, 2, 2, 1, 0]);
const BUILD_BUNDLE_Y = Object.freeze([28, 30, 33, 35, 37, 39]);
const NEST_SWEEP = Object.freeze([0, -1, -2, 2, 1, 0]);
const CHOP_BOB = Object.freeze([0, 0, 1, 1, 0, 0]);
const CHOP_HEAD = Object.freeze([[25, 23], [25, 20], [33, 25], [40, 31], [38, 31], [29, 26]]);
const sprites = new Map();
let loading;

// 輪郭・顔を保ち、淡い黄だけを蜂蜜色からレモン色まで9段階で差し替える。
function coat(key, hue = 0.5) {
  const source = sprites.get(key);
  const step = Math.round(hue * 8) - 4;
  if (!step || !source) return source;
  const variant = key + ':' + step;
  if (sprites.has(variant)) return sprites.get(variant);
  const sprite = makeCanvas(PIKARIN_SIZE, PIKARIN_SIZE);
  const ink = sprite.getContext('2d');
  ink.drawImage(source, 0, 0);
  const image = ink.getImageData(0, 0, sprite.width, sprite.height);
  const pixels = image.data;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] < 210 || pixels[i + 1] < 202 || pixels[i + 2] > 220) continue;
    pixels[i] -= Math.max(0, step * 3);
    pixels[i + 1] += step * 5;
    pixels[i + 2] += step * 6;
  }
  ink.putImageData(image, 0, 0);
  sprites.set(variant, sprite);
  return sprite;
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// 元の目だけを周囲の本体色で置換する。頬・輪郭・腕には重ね描きしない。
function replaceEyes(canvas, facing, closed) {
  const ctx = canvas.getContext('2d');
  const positions = facing === 'front' ? [133, 345] : [330];
  for (const x of positions) {
    ctx.drawImage(canvas, x - 1, 142, 92, 1, x - 1, 148, 92, 95);
    if (!closed) continue;
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(x + 3, 192, 17, 11);
    ctx.fillRect(x + 19, 202, 52, 11);
    ctx.fillRect(x + 70, 192, 17, 11);
  }
}

function replaceMouth(canvas, facing, closed) {
  const ctx = canvas.getContext('2d');
  if (facing === 'front') {
    // 口の左の本体を同じ高さから採り、目や頬を消さない。
    ctx.drawImage(canvas, 232, 197, 1, 114, 238, 197, 94, 114);
    if (!closed) return;
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(252, 235, 18, 12);
    ctx.fillRect(270, 246, 28, 12);
    ctx.fillRect(298, 235, 18, 12);
    return;
  }
  // 横顔の口は外周につながるため、実際の右端に輪郭を残して内側だけを閉じる。
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const original = new Uint8ClampedArray(image.data);
  for (let y = 210; y < 330; y++) {
    let edge = canvas.width - 1;
    while (edge >= 0 && original[(y * canvas.width + edge) * 4 + 3] < 128) edge--;
    for (let x = 425; x <= edge; x++) {
      const p = (y * canvas.width + x) * 4;
      if (original[p + 3] < 128) continue;
      const body = (y * canvas.width + 422) * 4;
      const outline = x > edge - 13;
      image.data[p] = outline ? 89 : original[body];
      image.data[p + 1] = outline ? 37 : original[body + 1];
      image.data[p + 2] = outline ? 3 : original[body + 2];
    }
  }
  ctx.putImageData(image, 0, 0);
  if (!closed) return;
  ctx.fillStyle = OUTLINE;
  ctx.fillRect(452, 270, 29, 12);
}

function cacheSprite(source, facing, expression) {
  const bounds = PIKARIN_VIEWS[facing];
  const original = makeCanvas(bounds.width, bounds.height);
  original.getContext('2d').drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height,
    0, 0, bounds.width, bounds.height);
  if (facing !== 'back') {
    const blank = expression === 'blank';
    if (blank || expression === 'blink' || expression === 'sleep') replaceEyes(original, facing, !blank);
    if (blank || expression === 'sleep' || expression === 'chew') replaceMouth(original, facing, !blank);
  }
  const frame = makeCanvas(PIKARIN_SIZE, PIKARIN_SIZE);
  const ctx = frame.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const width = Math.round(bounds.width * BODY_HEIGHT / bounds.height);
  const left = Math.floor((PIKARIN_SIZE - width) / 2);
  ctx.drawImage(original, 0, 0, bounds.width, bounds.height, left, 2, width, BODY_HEIGHT);
  // 輪郭の半透明画素を論理ピクセル単位で確定し、背景色のにじみを防ぐ。
  const pixels = ctx.getImageData(0, 0, PIKARIN_SIZE, PIKARIN_SIZE);
  for (let p = 3; p < pixels.data.length; p += 4) pixels.data[p] = pixels.data[p] < 128 ? 0 : 255;
  ctx.putImageData(pixels, 0, 0);
  if (expression === 'blank') {
    const normal = sprites.get(`${facing}:normal`);
    for (const name of EXPRESSIONS) {
      const sprite = makeCanvas(PIKARIN_SIZE, PIKARIN_SIZE);
      const ink = sprite.getContext('2d');
      ink.drawImage(frame, 0, 0);
      drawFace(ink, normal, facing, name);
      sprites.set(`${facing}:${name}`, sprite);
    }
  } else sprites.set(`${facing}:${expression}`, frame);
}

/** 原稿を一度だけ読み、描画専用の小さなキャッシュを作る。保存データには入れない。 */
export function loadPikarinSprites() {
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const source = new Image();
    source.onload = () => {
      try {
        if (source.naturalWidth !== 2172 || source.naturalHeight !== 724) {
          throw new Error('ぴかりんの素材画像の寸法が変更されています。');
        }
        cacheSprite(source, 'back', 'normal');
        for (const facing of ['front', 'right']) {
          for (const expression of ['normal', 'blink', 'sleep', 'chew', 'blank']) cacheSprite(source, facing, expression);
        }
        resolve();
      } catch (error) { reject(error); }
    };
    source.onerror = () => reject(new Error('ぴかりんの素材画像を読み込めませんでした。'));
    source.src = PIKARIN_SOURCE_URL;
  });
  return loading;
}

// 斧は作業中だけの道具。本体に含まれる手足は分離せず、整数ドットで手元へ重ねる。
function drawLegacyAxe(ctx, ox, oy, facing, stage) {
  const [headX, headY] = CHOP_HEAD[stage];
  const pixel = (x, y, width = 1, height = 1) => ctx.fillRect(
    ox + (facing === 'left' ? PIKARIN_SIZE - x - width : x), oy + y, width, height);
  const gripX = 18, gripY = 31;
  const length = Math.max(Math.abs(headX - gripX), Math.abs(headY - gripY));
  ctx.fillStyle = '#74543b';
  for (let i = 0; i <= length; i++) {
    pixel(Math.round(gripX + (headX - gripX) * i / length), Math.round(gripY + (headY - gripY) * i / length), 2, 2);
  }
  ctx.fillStyle = '#c49b62';
  for (let i = 0; i < length; i++) {
    pixel(Math.round(gripX + (headX - gripX) * i / length), Math.round(gripY + (headY - gripY) * i / length));
  }
  ctx.fillStyle = '#4f5951'; pixel(headX - 1, headY - 2, 4, 5);
  ctx.fillStyle = '#a9b9ae'; pixel(headX, headY - 1, 3, 3);
  ctx.fillStyle = '#e4e8d8'; pixel(headX + 2, headY - 1, 1, 3);
}

// 原稿の短い手の手元を支点に、同じ長さの柄を回す。表示用距離は世界へ保存しない。
function drawAxe(ctx, ox, oy, facing, stage, targetReach) {
  if (!Number.isFinite(targetReach) || targetReach < 20) {
    drawLegacyAxe(ctx, ox, oy, facing, stage);
    return;
  }
  const reach = Math.round(targetReach);
  const impactAngle = Math.atan2(6, reach);
  const angle = [-65 * Math.PI / 180, -88 * Math.PI / 180, -16 * Math.PI / 180,
    impactAngle, impactAngle + 2 * Math.PI / 180, -8 * Math.PI / 180][stage];
  const ux = Math.cos(angle), uy = Math.sin(angle);
  const gripX = 18, gripY = 31;
  const handleLength = Math.hypot(reach, 6);
  const headX = gripX + Math.round(ux * handleLength), headY = gripY + Math.round(uy * handleLength);
  const pixel = (x, y, width = 1, height = 1) => ctx.fillRect(
    ox + (facing === 'left' ? PIKARIN_SIZE - x - width : x), oy + y, width, height);
  const steps = Math.max(Math.abs(headX - gripX), Math.abs(headY - gripY));
  ctx.fillStyle = '#74543b';
  for (let i = 0; i <= steps; i++) {
    pixel(Math.round(gripX + (headX - gripX) * i / steps), Math.round(gripY + (headY - gripY) * i / steps), 2, 2);
  }
  ctx.fillStyle = '#c49b62';
  for (let i = 0; i < steps; i++) {
    pixel(Math.round(gripX + (headX - gripX) * i / steps), Math.round(gripY + (headY - gripY) * i / steps));
  }
  // 柄とともに刃も回す。逆変換した小さな格子を塗り、Canvasの回転・補間を使わない。
  for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
    const u = x * ux + y * uy, v = -x * uy + y * ux;
    if (u < -1.5 || u > 2.5 || Math.abs(v) > (u > 0.5 ? 2.5 : 1.5)) continue;
    ctx.fillStyle = u > 1.5 ? '#e4e8d8' : u > -0.5 && Math.abs(v) < 1.5 ? '#a9b9ae' : '#4f5951';
    pixel(headX + x, headY + y);
  }
}

// 保存した開始tickから一度だけ動かす。枕は寝床の左、実は既存の手元が基準。
function habitPose({ habit, habitTicks: tick, doubleHabit }, facing) {
  if (!habit || !Number.isInteger(tick) || tick < 0 || tick >= (habit === 'hop' ? 4 : 8)) return null;
  if (habit === 'hop') return { bob: (doubleHabit ? [-3, -6, -4, 0] : [-1, -3, -2, 0])[tick] };
  const depth = (doubleHabit ? [0, 3, 2, 0, 0, 3, 2, 0] : [0, 1, 2, 3, 3, 2, 1, 0])[tick];
  if (habit === 'fruit') return { bob: 0, lift: depth, face: 'gaze' };
  if (habit === 'pillow') return { bob: depth, lean: -depth, pat: depth === 3 };
  if (habit === 'bow') return {
    bob: depth, lean: (facing === 'left' ? -1 : facing === 'right' ? 1 : 0) * depth,
    face: depth >= 2 ? 'sleep' : 'normal',
  };
  return null;
}

// 姿勢と同じ山で光る。光の量や道具の位置は変えない。
function habitSpark(ctx, gesture, { habit, habitLight, doubleHabit }) {
  if (!(habitLight > 0)) return;
  const strength = habit === 'hop' ? -gesture.bob / (doubleHabit ? 6 : 3)
    : (gesture.lift ?? gesture.bob) / 3;
  if (!strength) return;
  ctx.save();
  ctx.globalAlpha *= Math.sqrt(habitLight / 100) * strength;
  for (const side of [-1, 1]) {
    const x = 22 + side * 20;
    const y = (habit === 'hop' ? 40 : habit === 'pillow' ? 33 : 27) - Math.round(strength * 4) + side;
    ctx.fillStyle = '#e59338';
    ctx.fillRect(x - 2, y - 1, 5, 3);
    ctx.fillRect(x - 1, y - 2, 3, 5);
    ctx.fillStyle = '#fff5a5';
    ctx.fillRect(x - 2, y, 5, 1);
    ctx.fillRect(x, y - 3, 1, 7);
    ctx.fillStyle = '#fffef4';
    ctx.fillRect(x - 1, y, 3, 1);
    ctx.fillRect(x, y - 1, 1, 3);
  }
  ctx.restore();
}

function emotionBob(emotion, time) {
  switch (emotion) {
    case 'shy': return Math.round(1 + Math.sin(time / 240));
    case 'joy': return [0, -1, -2, -1][Math.floor(time / 180) % 4];
    case 'sad': case 'sleepy': return 1;
    case 'proud': case 'surprise': return -1;
    default: return 0;
  }
}

// 茶色の粒は毛の輪郭に留め、綿毛の先だけが歩調に合わせて揺れる。
function drawTravellingSeed(ctx, time) {
  const x = Math.floor(time / 220) % 2 ? 5 : 6;
  ctx.save();
  ctx.translate(2, -3);
  ctx.fillStyle = '#664636';
  ctx.fillRect(7, 11, 4, 3);
  ctx.fillRect(8, 10, 2, 5);
  ctx.fillStyle = '#e0a54f';
  ctx.fillRect(8, 11, 2, 2);
  ctx.fillStyle = '#937441';
  ctx.fillRect(x, 8, 2, 2);
  ctx.fillRect(7, 10, 1, 1);
  ctx.fillStyle = '#f5dba5';
  ctx.fillRect(x - 3, 7, 7, 2);
  ctx.fillStyle = '#fffce3';
  ctx.fillRect(x - 4, 5, 2, 3);
  ctx.fillRect(x - 1, 4, 2, 4);
  ctx.fillRect(x + 2, 5, 2, 3);
  ctx.fillRect(x - 1, 8, 3, 1);
  ctx.restore();
}

/** x,yは足元。向きに専用の輪郭を使い、全方向の足元・縮尺をそろえる。 */
export function drawPikarin(ctx, x, y, options = {}) {
  if (!ctx) return;
  const requestedAction = String(options.action ?? 'idle');
  const moving = options.moving ?? ['walk', 'carry'].includes(requestedAction);
  const action = moving && ['rake', 'heap', 'gather', 'build', 'chop', 'nestWork', 'stockForage', 'storeFruit', 'retrieveFruit'].includes(requestedAction)
    ? (options.carrying ? 'carry' : 'walk') : requestedAction;
  const time = Number.isFinite(options.visualTime) ? options.visualTime : 0;
  const sleeping = action === 'sleep';
  const patting = sleeping && options.habit === 'pillow' && !moving;
  const facing = !patting && ['back', 'left', 'right'].includes(options.facing) ? options.facing : 'front';
  const sunlight = !moving && action === 'sunbathe' ? options.sunbath : null;
  const receiving = sunlight && Math.floor(time / 1100) % 6 < 2;
  const stroked = options.interaction === 'pet';
  const piling = action === 'rake' || action === 'heap';
  const material = ['leaf', 'twig'].includes(options.carrying) ? options.carrying : null;
  const collecting = action === 'rake' || action === 'gather'
    || (!moving && ['pick', 'plant', 'pack', 'return'].includes(options.socialTask));
  const picking = !moving && action === 'gather' && options.gatheringPlant === true;
  // 移転先を手ぶらで整える姿勢もbuildを共用する。実材料の組み込みだけを24tickへ合わせる。
  const building = action === 'build' && material !== null;
  const tending = action === 'nestWork';
  const caching = action === 'storeFruit' || action === 'retrieveFruit' || action === 'stockForage';
  const sweeping = tending && ['align', 'decor', 'reclaim', 'mat'].includes(options.nestTask);
  const chopping = action === 'chop' && ['left', 'right'].includes(facing);
  const progressing = collecting || action === 'heap' || building || chopping || tending || caching;
  const gesture = progressing || (moving && options.habit !== 'hop') ? null : habitPose(options, facing);
  const emotion = sleeping || progressing || action === 'eat' || action === 'shake' ? null : options.emotion;
  const expression = sleeping ? 'sleep' : gesture?.face ?? emotion ?? (
    stroked || receiving || action === 'shake' || time % 4700 > 4520 ? 'blink'
      : action === 'eat' && Math.floor(time / 300) % 2 === 0 ? 'chew' : 'normal');
  const frame = coat(facing === 'back' ? 'back:normal'
    : `${facing === 'left' ? 'right' : facing}:${expression}`, options.hue);
  if (!frame) return;
  // 作業の進み方は保存済みtickだけから導き、描画時刻では繰り返さない。
  const actionTicks = Number.isInteger(options.actionTicks) && options.actionTicks >= 0 ? options.actionTicks : 0;
  const workStage = chopping ? Math.floor(actionTicks % 12 / 2) : collecting || caching ? Math.min(5, Math.floor(actionTicks / 2))
    : building || tending ? Math.min(5, Math.floor(actionTicks / 4))
    : Math.min(3, Math.floor(actionTicks / 5));
  // 植物の採葉では地面へかがまず、既存の全身を対象へ寄せて少し持ち上げる。
  const workBob = picking ? [0, -1, -2, -2, -1, 0][workStage]
    : chopping ? CHOP_BOB[workStage] : collecting || caching ? RAKE_BOB[workStage] : building || tending ? BUILD_BOB[workStage] : HEAP_BOB[workStage];
  const workLean = picking ? [0, 1, 2, 2, 1, 0][workStage]
    : chopping || collecting || caching ? workBob : building || tending ? BUILD_LEAN[workStage] : HEAP_LEAN[workStage];
  const working = action === 'gather' || action === 'build' || piling;
  const inspecting = action === 'inspect';
  const hop = !sleeping && !moving && !progressing && emotion !== 'shy'
    && ['pet', 'call', 'gift', 'sprout'].includes(options.interaction);
  const bob = gesture ? gesture.bob : moving ? (Math.floor(time / 220) % 2 === 0 ? -1 : 0)
    : hop ? -Math.round(4 * Math.sin(Math.PI * Math.min(4, options.responseTicks ?? 0) / 4))
    : sleeping && time % 3600 > 2200 ? 1
    : progressing ? workBob
    : emotion ? emotionBob(emotion, time)
    : working ? [0, 1, 2, 1][Math.floor(time / 240) % 4]
    : inspecting ? (Math.floor(time / 900) % 2 ? 2 : 1) : receiving ? -1 : 0;
  const lean = action === 'shake' ? Math.round(Math.sin(time / 65))
    : sweeping ? NEST_SWEEP[workStage] * (facing === 'left' ? -1 : 1)
    : progressing ? (facing === 'left' ? -1 : facing === 'right' ? 1 : 0) * workLean
    : inspecting && options.inspectKind !== 'nest' ? Math.round(Math.sin(time / 1200)) : 0;
  const ox = Math.round(x) - PIKARIN_ANCHOR.x + (gesture?.lean ?? lean);
  const oy = Math.round(y) - PIKARIN_ANCHOR.y + bob;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(ox + (facing === 'left' ? PIKARIN_SIZE : 0), oy);
  if (facing === 'left') ctx.scale(-1, 1);
  ctx.drawImage(frame, 0, 0);
  if (gesture) habitSpark(ctx, gesture, options);
  if (options.travellingSeed) drawTravellingSeed(ctx, time);
  if (emotion) drawExpressionLight(ctx, emotion, time);
  if (options.flowerGlow && !sleeping && !progressing && action !== 'eat') {
    drawFlowerLight(ctx, options.flowerColor, options.flowerGlow, time, options.reunion);
  }
  if (gesture?.pat) {
    ctx.fillStyle = '#fffab4';
    ctx.fillRect(-2, 29, 2, 1);
    ctx.fillRect(-1, 32, 2, 1);
    ctx.fillRect(2, 34, 1, 2);
  }
  ctx.restore();

  if (chopping) drawAxe(ctx, ox, oy, facing, workStage, options.cutReach);

  // 曇雨の光は水平に寄せ、最後は芯だけにする。雨の落下と暖色の縁で見分ける。
  if (sunlight && sunlight.weather !== 'sunny') {
    const weak = sunlight.strength < 0.25;
    for (let i = 0; i < 2; i++) {
      const phase = Math.floor((time + i * 1400) / 700) % 4;
      const px = ox + (i ? 41 - phase : 2 + phase), py = oy + 5 + i * 2;
      if (phase < 3) {
        ctx.fillStyle = weak ? '#ae8748' : '#c89c50';
        ctx.fillRect(px - 1, py, 3, 1);
        ctx.fillRect(px, py - 1, 1, 3);
      }
      ctx.fillStyle = weak ? '#f2df92' : '#fff0b0';
      ctx.fillRect(px, py, 1, 1);
    }
  }

  // 呼吸のしるし。既存の全身を上下させ、独立した手足や別の顔を追加しない。
  if (sleeping) {
    const phase = Math.floor(time / (stroked ? 450 : 900)) % 4;
    ctx.fillStyle = '#e4e8cb';
    const sx = Math.min(ctx.canvas.width - 7, Math.max(2, ox + 35));
    const sy = Math.max(3, oy + 5 - phase * 2);
    ctx.fillRect(sx, sy, 3, 1);
    ctx.fillRect(sx + 1, sy + 1, 1, 1);
    ctx.fillRect(sx, sy + 2, 3, 1);
  }

  if (options.seed || options.decoration) {
    const fx = ox + (facing === 'left' ? 5 : facing === 'front' ? 22 : 36);
    const fy = oy + 29 + (options.socialTask === 'plant' && !moving ? Math.min(actionTicks, 9) : 0);
    if (options.seed) {
      ctx.fillStyle = '#89683e';
      ctx.fillRect(fx - 2, fy - 1, 5, 4);
      ctx.fillStyle = '#f4d497';
      ctx.fillRect(fx - 1, fy - 1, 3, 2);
    } else {
      ctx.fillStyle = '#58813a';
      ctx.fillRect(fx, fy - 1, 1, 5);
      ctx.fillStyle = options.decoration.color;
      ctx.fillRect(fx - 3, fy - 4, 7, 3);
      ctx.fillRect(fx - 1, fy - 6, 3, 7);
      ctx.fillStyle = '#fff3a8';
      ctx.fillRect(fx, fy - 3, 2, 2);
    }
  }
  if (['play', 'invite'].includes(options.socialTask) || options.interaction === 'invite') {
    const phase = time / 550;
    const px = Math.round(ox + 22 + Math.sin(phase) * 22);
    const py = Math.round(oy + 38 - Math.abs(Math.cos(phase)) * 6);
    ctx.fillStyle = '#dfa949';
    ctx.fillRect(px - 3, py - 1, 7, 3);
    ctx.fillRect(px - 1, py - 3, 3, 7);
    ctx.fillStyle = '#fff298';
    ctx.fillRect(px - 2, py - 2, 5, 5);
    ctx.fillStyle = '#fffdeb';
    ctx.fillRect(px - 1, py - 1, 3, 3);
  }
  if (options.carrying === 'fruit' && facing !== 'back') {
    const fx = ox + (facing === 'left' ? 5 : facing === 'right' ? 34 : 20);
    const fy = oy + 28 + (action === 'storeFruit' ? Math.min(8, actionTicks) : 0) - (gesture?.lift ?? 0);
    ctx.fillStyle = '#934c35'; ctx.fillRect(fx, fy, 5, 5);
    ctx.fillStyle = '#e99a65'; ctx.fillRect(fx + 1, fy, 3, 3);
    ctx.fillStyle = '#46683e'; ctx.fillRect(fx + 2, fy - 2, 3, 2);
  }

  // 手足は本体のまま。採集・組み込みは全身の小さな上下動と実際の材料で表す。
  if (material === 'leaf' || material === 'twig') {
    const fx = ox + (facing === 'left' ? 4 : facing === 'right' || facing === 'back' ? 34 : 20);
    const fy = oy + (action === 'heap' ? HEAP_BUNDLE_Y[workStage]
      : building ? BUILD_BUNDLE_Y[workStage] : action === 'gather' || action === 'rake' ? 31 : 28);
    if (material === 'leaf') {
      // 重なった葉の面を分け、軸の下端は従来のfy+4にそろえる。
      ctx.fillStyle = '#66834d';
      ctx.fillRect(fx - 1, fy + 1, 8, 2); ctx.fillRect(fx, fy + 3, 6, 1);
      ctx.fillRect(fx + 4, fy, 2, 1);
      ctx.fillStyle = '#a8b76b';
      ctx.fillRect(fx + 1, fy - 1, 3, 1); ctx.fillRect(fx, fy, 4, 2);
      ctx.fillRect(fx + 4, fy + 1, 2, 2); ctx.fillRect(fx + 3, fy + 2, 2, 2);
      ctx.fillStyle = '#d0ca87';
      ctx.fillRect(fx + 1, fy, 2, 1); ctx.fillRect(fx + 4, fy + 2, 1, 1);
      ctx.fillStyle = '#776a43'; ctx.fillRect(fx + 1, fy + 3, 1, 2);
    } else {
      // 高さの違う短い軸を束ねる。下端は従来のfy+2を越えない。
      ctx.fillStyle = '#785b3f';
      ctx.fillRect(fx - 2, fy + 1, 10, 1); ctx.fillRect(fx - 1, fy + 2, 8, 1);
      ctx.fillRect(fx, fy - 1, 6, 1); ctx.fillRect(fx + 4, fy, 3, 1);
      ctx.fillRect(fx + 2, fy - 2, 1, 2); ctx.fillRect(fx + 6, fy - 2, 1, 2);
      ctx.fillStyle = '#b89762';
      ctx.fillRect(fx - 1, fy + 1, 6, 1); ctx.fillRect(fx + 1, fy - 1, 3, 1);
      ctx.fillRect(fx + 5, fy, 2, 1);
    }
  }

  if (action === 'shake' && Number.isFinite(options.wetness) && options.wetness > 0) {
    const phase = (time % 720) / 720;
    for (let i = 0; i < 4; i += 1) {
      const side = i % 2 ? -1 : 1;
      const dx = Math.round(x) + side * (19 + Math.floor(phase * 7));
      const dy = Math.round(y) - 13 - Math.floor(i / 2) * 13 - Math.round(Math.sin(phase * Math.PI) * 4);
      const sx = Math.max(0, Math.min(ctx.canvas.width - 2, dx));
      const sy = Math.max(0, Math.min(ctx.canvas.height - 2, dy));
      ctx.fillStyle = i % 2 ? '#c7e0de' : '#91bcc2';
      ctx.fillRect(sx, sy, 1, 2);
    }
  }
}
