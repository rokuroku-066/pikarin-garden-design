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
