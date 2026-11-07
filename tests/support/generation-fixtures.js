import assert from 'node:assert/strict';
import { initializeHeritage } from '../../src/simulation/heritage.js';
import { initializeNestArchitecture } from '../../src/simulation/homes.js';
import { initializeFurnishings } from '../../src/simulation/nest-furnishing.js';

/** 計算36以降の項目を除き、計算35までの全既存フィールドを比較する。入力は変更しない。 */
export function withoutGenerations(world) {
  const copy = structuredClone(world);
  for (const key of ['trees', 'flowers', 'bushes', 'seeds', 'deadwood']) {
    for (const entity of copy[key] ?? []) delete entity.heritage;
  }
  for (const entity of [...(copy.tiles ?? []), copy.nest, ...(copy.abandonedNests ?? [])]) {
    if (entity) { delete entity.materialTraits; delete entity.architecture; delete entity.furnishings; }
  }
  if (copy.character) {
    delete copy.character.fruitHeritage;
    delete copy.character.carriedTraits;
    delete copy.character.nestTask;
    delete copy.character.lastNestWorkTick;
  }
  if (copy.stats) { delete copy.stats.nestFurnishings; delete copy.stats.nestTendings; }
  return copy;
}

/** 既存の旧版試験が期待する全状態に、明示した中立の新項目だけを補う。 */
export function withNeutralGenerations(world) {
  const copy = structuredClone(world);
  initializeHeritage(copy, { legacy: true });
  initializeNestArchitecture(copy, { legacy: true });
  initializeFurnishings(copy, { legacy: true });
  return copy;
}

/** 旧版の保存契約は計算35までの全状態で比較し、新項目は世代保存試験で別に検査する。 */
export function assertLegacyFieldsEqual(actual, expected, message) {
  const project = value => value?.trees && value?.tiles && value?.nest && value?.character
    ? withoutGenerations(value) : value;
  assert.deepEqual(project(actual), project(expected), message);
}
