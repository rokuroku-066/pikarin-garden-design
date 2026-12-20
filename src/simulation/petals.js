import { tileAt } from './spatial.js';

// 両端の時期は咲きかけ・散り際の形を優先。時刻の影響は盛りの花だけに出す。
export function petalOpening(world, flower, light) {
  const period = flower.heritage?.bloomTime;
  if (flower.phase !== 'bloom' || flower.progress < 0.2 || flower.progress >= 0.75
    || (period !== 'day' && period !== 'night')) return 1;
  const sun = light * (1 - (tileAt(world, flower.x, flower.y)?.shade ?? 0));
  return period === 'night' ? 1 - sun : sun;
}
