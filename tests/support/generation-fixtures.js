import assert from 'node:assert/strict';
import { initializeHeritage } from '../../src/simulation/heritage.js';
import { initializeNestArchitecture } from '../../src/simulation/homes.js';
import { initializeFurnishings } from '../../src/simulation/nest-furnishing.js';
import { withoutEmergence, withNeutralEmergence } from './emergence-fixtures.js';

/** 旧契約との比較でも、39で明示的に廃止した葉と計画だけは新しい期待へ変換する。 */
export function withRetiredGroundLeaves(world) {
  const copy = structuredClone(world);
  for (const tile of copy.tiles ?? []) {
    if (!Object.hasOwn(tile, 'litter')) continue;
    if (tile.terrain === 'land') tile.fertility = Math.min(1, tile.fertility + tile.litter * .06);
    tile.litter = 0;
  }
  const c = copy.character;
  if (!c) return copy;
  c.gatherTarget = null;
  if (['rake', 'heap'].includes(c.intent) || ['rake', 'heap'].includes(c.action)
    || (c.intent === 'gather' && c.materialKind === 'leaf' && !c.gatherSource)) {
    Object.assign(c, { intent: 'explore', action: 'explore', target: null, path: [], actionTicks: 0,
      moveCooldown: 0, previousX: c.x, previousY: c.y,
      materialKind: ['leaf', 'twig'].includes(c.carrying) ? c.carrying : null });
    for (const key of ['gatherSource', 'cutTarget', 'lightTarget', 'nestTask', 'inspectKind', 'inspectFlowerId']) {
      if (key in c) c[key] = null;
    }
  }
  return copy;
}

/** 計算36以降の項目を除き、計算35までの全既存フィールドを比較する。入力は変更しない。 */
export function withoutGenerations(world) {
  const copy = withoutEmergence(world);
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
    delete copy.character.gatherTarget;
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
  return withNeutralEmergence(withRetiredGroundLeaves(copy));
}

/** 旧版の保存契約は計算35までの全状態で比較し、新項目は世代保存試験で別に検査する。 */
export function assertLegacyFieldsEqual(actual, expected, message) {
  const project = value => value?.trees && value?.tiles && value?.nest && value?.character
    ? withoutGenerations(withRetiredGroundLeaves(value)) : value;
  assert.deepEqual(project(actual), project(expected), message);
}
