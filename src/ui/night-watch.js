import { dayInfo } from '../simulation/time.js';
import { FIREFLY_FADE_TICKS, FIREFLY_RADIUS } from '../simulation/fireflies.js';
import { reflectedPetals } from '../rendering/fireflies.js';

const duration = 36, interval = 200;

// 木々の奥や寝ている子の真後ろは避け、開けた場所にいる一匹を探す。
function inTheOpen(world, fly) {
  const covers = (p, width, height) => p.y >= fly.y - .1 && p.y - fly.y <= height
    && Math.abs(p.x - fly.x) <= width;
  return !world.trees.some(t => covers(t, 3 * t.growth, 7 * t.growth))
    && !world.bushes.some(b => covers(b, 2, 3))
    && !world.characters.some(a => covers(a.character, 3, 5))
    && !world.settlements?.some(s => covers(s, 2, 5));
}

function scene(world, fly) {
  const other = world.fireflies.some(f => f !== fly && f.phase === 'glow' && f.age >= FIREFLY_FADE_TICKS
    && Math.hypot(f.x - fly.x, f.y - fly.y) < FIREFLY_RADIUS * 2);
  const reflected = reflectedPetals(world, fly);
  return { key: 'firefly', fireflyId: fly.id, point: { x: fly.x, y: fly.y }, score: 2,
    caption: reflected ? '蛍の羽に、足もとの花あかりが映っています'
      : other ? '近くの蛍と、光で呼び交わしています' : '夜の庭を、蛍の光がゆらゆら' };
}

// 候補を作っただけでは巡回済みにしない。カメラが採用した一匹を次の更新で覚える。
export function nightHighlight(world, tour) {
  const { tick, fireflies } = world;
  const active = tour.shot?.key === 'firefly';
  if (active) {
    tour.lastFirefly = tour.since;
    (tour.seenFireflies ??= new Set()).add(tour.shot.fireflyId);
  }
  if (!fireflies?.length || world.weather === 'rain' || dayInfo(world).phase !== '夜') return null;
  if (active) {
    if (tick - tour.since >= duration) return null;
    const fly = fireflies.find(f => f.id === tour.shot.fireflyId && f.phase === 'glow');
    return fly ? scene(world, fly) : null;
  }
  if (tick - (tour.lastFirefly ?? -Infinity) < interval + duration) return null;
  // すでに去った蛍の番号は持ち越さない。
  for (const id of tour.seenFireflies ?? []) {
    if (!fireflies.some(f => f.id === id)) tour.seenFireflies.delete(id);
  }
  const candidates = fireflies.filter(f => f.phase === 'glow' && f.age >= FIREFLY_FADE_TICKS
    && f.remainingTicks >= duration && !tour.seenFireflies?.has(f.id) && inTheOpen(world, f));
  const fly = candidates.find(f => reflectedPetals(world, f))
    ?? candidates.find(f => candidates.some(g => g !== f && Math.hypot(g.x - f.x, g.y - f.y) < FIREFLY_RADIUS * 2))
    ?? candidates[0];
  return fly ? scene(world, fly) : null;
}
