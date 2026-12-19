import { leafCluster } from './foliage.js';

// 低い枝では、広い葉の上面と先の尖った小葉を重ねる。
export const drawBushLeaves = leafCluster([
  '       333 33    ',
  '    3334432332   ',
  '   344333232222  ',
  ' 32233232223322  ',
  ' 343322232233121 ',
  '3322322222122221 ',
  '22232233221223221',
  '12223223222122211',
  ' 2132222122211110',
  ' 122212211121110 ',
  ' 01112211112100  ',
  ' 0011110111100   ',
  '   0000 0000     ',
]);

const clamp = value => Math.max(0, Math.min(1, value));
const unit = (value, fallback = 0) => clamp(Number.isFinite(value) ? value : fallback);

/** 株の既存状態から花の形だけを導く。時間・乱数・保存状態には触れない。 */
export function bushFlowerStages(bush) {
  const { phase } = bush;
  if (!['bud', 'bloom', 'seed'].includes(phase)) return [];
  const growth = unit(bush.growth), vitality = unit(bush.vitality, 1), progress = unit(bush.progress);
  const potential = Math.round((3 + growth * 4) * vitality);
  const count = phase === 'bud' ? Math.round(potential * (0.55 + progress * 0.45)) : potential;
  const shape = (Number.isFinite(bush.shape) ? bush.shape : 0) >>> 0;
  return Array.from({ length: count }, (_, index) => {
    // 花の位置は固定し、各位置の進行のずれも株の形だけから決める。
    const offset = ((shape >>> (index * 4)) & 15) / 15;
    if (phase === 'bud') return progress < 0.45 + offset * 0.15 ? 'bud' : 'swollen';
    if (phase === 'seed') return progress < 0.4 + offset * 0.2 ? 'green-seed' : 'ripe-seed';
    const delay = index === 0 ? 0 : 0.04 + offset * 0.12;
    if (progress < delay) return 'swollen';
    const opening = (progress - delay) / (1 - delay);
    if (opening < 0.18) return 'opening';
    if (opening < 0.72) return 'open';
    if (opening < 0.9) return 'fading';
    return 'spent';
  });
}
