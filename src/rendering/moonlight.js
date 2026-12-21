import { TICKS_PER_DAY } from '../core/config.js';
import { tileAt } from '../simulation/spatial.js';

const names = ['新月', '細い月', '三日月', '上弦の月', 'ふくらむ月', '満月',
  '満月を過ぎた月', '欠けゆく月', '下弦の月', '明け方の月', '細い月'];

// 一日の起点は朝6時。午前零時で満ち欠けを切り替えない。
export function moonPhase(tick) {
  const day = Math.floor(tick / TICKS_PER_DAY);
  const phase = (day + 3) % names.length;
  const curve = Math.cos(Math.PI * (phase <= 5 ? phase / 5 : (names.length - phase) / 6));
  return { day, phase, name: names[phase], waxing: phase <= 5,
    fraction: (1 - curve) / 2 };
}

// 球を一行ずつ輪切りにして、時刻欄と池で明るい側の幅をそろえる。
function slice(moon, radius, y) {
  const half = Math.floor(Math.sqrt(radius ** 2 - y ** 2));
  const width = 2 * half + 1;
  const lit = Math.round(width * moon.fraction);
  return { half, width, lit, start: moon.waxing ? half + 1 - lit : -half };
}

export function paintMoon(canvas, moon) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 15, 15);
  for (let y = -7; y <= 7; y++) {
    const { half, width } = slice(moon, 7.25, y);
    ctx.fillStyle = '#434370';
    ctx.fillRect(7 - half, y + 7, width, 1);
    if (Math.abs(y) === 7 || !moon.fraction) continue;
    ctx.fillStyle = y > 3 ? '#ffc966' : '#ffef9c';
    const { start, lit } = slice(moon, 6.25, y);
    ctx.fillRect(7 + start, y + 7, lit, 1);
  }
}

// 自動観察中だけ、水面にかかる枝葉のマスクに月の周囲と光の尾を加える。
export function moonWindow(world, moon, tile) {
  if (moon?.x == null) return;
  const x = Math.round((moon.x + .5) * tile), y = Math.round((moon.y + .5) * tile);
  const bounds = { left: x - 2 * tile, top: y - 2 * tile, right: x + 2 * tile, bottom: y + 3 * tile };
  const draw = ctx => {
    ctx.save();
    const glow = ctx.createRadialGradient(x, y, tile, x, y, tile * 2);
    glow.addColorStop(0, 'rgba(0,0,0,.94)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    for (let j = Math.floor(bounds.top / tile); j * tile < bounds.bottom; j++) {
      for (let i = Math.floor(bounds.left / tile); i * tile < bounds.right; i++) {
        if (tileAt(world, i, j)?.terrain === 'water') ctx.fillRect(i * tile, j * tile, tile, tile);
      }
    }
    ctx.restore();
  };
  return { kind: 'moon', y: -Infinity, index: -1, bounds, draw };
}

// 外縁では水面を複製しない。周囲に余白のある一つの池を選ぶ。
export function moonPool(world) {
  let pool;
  const water = (x, y) => tileAt(world, x, y)?.terrain === 'water';
  for (let i = 0; i < world.tiles.length; i++) {
    if (world.tiles[i].terrain !== 'water') continue;
    const x = i % world.width, y = Math.floor(i / world.width);
    let space = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) if (water(x + dx, y + dy)) space++;
    }
    if (space < 20) continue;
    // 木の揺れや視点で反射が飛ばないよう、根の位置から水面の開けた方を探す。
    let score = space;
    for (const tree of world.trees ?? []) {
      if (tree.y < y || tree.y > y + 8) continue;
      score -= Math.max(0, 5 - Math.abs(tree.x - x)) * 3;
    }
    if (!pool || score > pool.score) pool = { x, y, score };
    if (score === 25) break;
  }
  return pool;
}

export function moonlight(world) {
  const tick = world.tick % TICKS_PER_DAY;
  if (world.weather !== 'sunny' || tick < 1400) return null;
  const moon = moonPhase(world.tick);
  const progress = (tick - 1400) / 1000;
  const strength = Math.min(1, progress * 6, (1 - progress) * 6);
  const pool = moon.fraction && moonPool(world);
  const x = pool ? pool.x + (progress - .5) * 1.5 : null;
  return { ...moon, strength, x, y: pool ? pool.y + .5 - Math.sin(progress * Math.PI) : null };
}

export function drawMoonWater(ctx, light, px, py, tile, h, time) {
  const { strength, fraction } = light;
  if (!strength) return;
  // 星の光は新月ほど明るく残る。
  if (h % 4 === 0) {
    const x = px + 2 + (h >>> 10) % (tile - 4), y = py + 2 + (h >>> 6) % (tile - 4);
    const glow = (.7 + .3 * Math.sin(time / 920 + h)) * strength * (1 - fraction * .6);
    ctx.fillStyle = `rgba(255,255,213,${glow})`;
    ctx.fillRect(x - 1, y, 3, 1);
    ctx.fillRect(x, y - 1, 1, 3);
  }
  if (light.x === null) return;
  const cx = Math.round((light.x + .5) * tile), cy = Math.round((light.y + .5) * tile);
  const radius = tile - 1;
  if (Math.abs(px - cx) > tile * 2 || py > cy + tile * 3 || py + tile < cy - radius) return;
  for (let row = py; row < py + tile; row++) {
    const y = row - cy;
    if (y < -radius || y > tile * 3) continue;
    const wave = Math.sin(time / 1060 + y * .8);
    const shift = Math.round(wave * (1 + Math.abs(y) * .08));
    const strip = (x, length, alpha) => {
      const left = Math.max(px, cx + shift + x), right = Math.min(px + tile, cx + shift + x + length);
      if (left >= right) return;
      ctx.fillStyle = `rgba(255,243,173,${alpha * strength})`;
      ctx.fillRect(left, row, right - left, 1);
    };
    if (y <= radius) {
      const { start, lit } = slice(light, radius, y);
      if (lit) strip(start, lit, y % 4 === 2 ? .6 : .96);
    } else if (y % 3 === 0) {
      const half = Math.round((.65 + wave * .3) * tile * Math.sqrt(fraction));
      strip(-half, half * 2, (1 - y / (tile * 3)) * .8);
    }
  }
}
