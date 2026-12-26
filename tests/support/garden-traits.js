import { neutralHeritage, materialProfile } from '../../src/simulation/heritage.js';
import { neutralArchitecture } from '../../src/simulation/homes.js';

// 試験で個別に配置する花・旧居にも、作成時に形質を設定する。
export function flowerTraits() {
  const heritage = { ...neutralHeritage(), color: '#ffb6d8', bloomTime: 'any', retention: .5 };
  return { heritage, pollination: 0, lightReserve: 0 };
}

export function nestStructure() {
  return { architecture: neutralArchitecture(), materialTraits: materialProfile() };
}
