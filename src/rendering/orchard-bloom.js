import { traitValue } from '../simulation/heritage.js';

// 青い実の成長につれて花が開き、熟す前に散る。収穫しても端数は残る。
export function orchardBloom(tree) {
  const progress = tree.fruit % 1;
  if (tree.growth < .8 || tree.vitality < .45 || !(progress > 0 && progress < .65)) return null;
  const leaf = traitValue(tree, 'leafWidth');
  return {
    progress, color: leaf < .38 ? '#fff2bc' : leaf < .62 ? '#ffbdcc' : '#ff91b9',
    count: 1 + Math.round(traitValue(tree, 'flowerCluster') * 2),
  };
}
