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

export function paintMoon(canvas, moon) {
  canvas.width = canvas.height = 54;
  const ctx = canvas.getContext('2d');
  ctx.translate(27, 27);
  ctx.scale(moon.waxing ? 1 : -1, 1);
  ctx.fillStyle = '#434370';
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fill();
  if (!moon.fraction) return;
  const terminator = 23 * (1 - 2 * moon.fraction);
  ctx.fillStyle = '#ffef9c';
  ctx.beginPath();
  ctx.arc(0, 0, 23, -Math.PI / 2, Math.PI / 2);
  ctx.ellipse(0, 0, Math.abs(terminator), 23, 0, Math.PI / 2, -Math.PI / 2, terminator > 0);
  ctx.fill();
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

export function moonlight(world, visibility = Number(world.weather === 'sunny')) {
  const tick = world.tick % TICKS_PER_DAY;
  if (!visibility || tick < 1400) return null;
  const moon = moonPhase(world.tick);
  const progress = (tick - 1400) / 1000;
  const strength = visibility * Math.min(1, progress * 6, (1 - progress) * 6);
  const pool = moon.fraction && moonPool(world);
  const x = pool ? pool.x + (progress - .5) * 1.5 : null;
  return { ...moon, strength, x, y: pool ? pool.y + .5 - Math.sin(progress * Math.PI) : null };
}
