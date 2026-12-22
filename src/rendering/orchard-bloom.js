import { traitValue } from '../simulation/heritage.js';
import { paintPixels } from './pixels.js';

const pearl = { h: '#fffdf2', p: '#fff2bc', s: '#ce8e6c', c: '#ffb348' };
const blush = { h: '#fff7ef', p: '#ffbdcc', s: '#b95b78', c: '#ffcf54' };
const rose = { h: '#ffe8ed', p: '#ff91b9', s: '#ab4563', c: '#fff6ad' };
const bud = [' h ', 'ppp', ' ss'];
const bloom = [' hh  ', 'hpphp', ' pcp ', 'hppps', ' ss  '];

// 青い実の成長につれて花が開き、熟す前に散る。収穫しても端数は残る。
export function orchardBloom(tree) {
  const progress = tree.fruit % 1;
  if (tree.growth < .8 || tree.vitality < .45 || !Number.isFinite(tree.heritage?.flowerCluster)
    || !(progress > 0 && progress < .65)) return null;
  const leaf = traitValue(tree, 'leafWidth');
  return {
    progress, colors: leaf < .38 ? pearl : leaf < .62 ? blush : rose,
    count: 1 + Math.round(traitValue(tree, 'flowerCluster') * 2),
  };
}

export function drawOrchardBloom(ctx, tree, { clusters }) {
  const flowers = orchardBloom(tree);
  if (!flowers) return;
  const { progress, colors, count } = flowers;
  for (const [i, { x, y, rx, ry, reverse }] of clusters.entries()) {
    if (rx < 5 || ry < 4) continue;
    for (let j = 0; j < count; j++) {
      const delay = ((tree.shape >>> ((i * 3 + j) % 29)) & 7) * .018;
      const age = progress - delay;
      if (age <= 0 || age >= .52) continue;
      const dx = Math.round([-.32, .38, .2][j] * rx) * (reverse ? -1 : 1);
      const dy = Math.round([-.23, .15, -.47][j] * ry);
      const petals = age < .12 || age > .43 ? bud : bloom;
      const radius = (petals.length - 1) / 2;
      paintPixels(ctx, petals, colors, x + dx - radius, y + dy - radius, reverse);
    }
  }
}
