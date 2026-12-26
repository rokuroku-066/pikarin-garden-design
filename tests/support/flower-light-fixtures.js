import { flowerTraits } from './garden-traits.js';
import { createWorld } from '../../src/simulation/world.js';
import { initializeFlowerLight } from '../../src/character/flower-light.js';

/** 実行規則の局所確認用。fixture構築時だけ単株と適地を明示し、保存時には補正しない。 */
export function flowerLightGarden({ phase = 'bud', bank = 0, progress = .1, kind = 0 } = {}) {
  const world = createWorld({ seed: '小花へ有限な光を分ける', season: 'spring', climate: 'mild' });
  world.tick = 600; world.weather = 'sunny';
  world.trees = []; world.bushes = []; world.deadwood = []; world.seeds = []; world.abandonedNests = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: [.34, .52, .68][kind], fertility: .8, grass: .3, shade: 0, wear: 0,
    twigs: 0, puddle: 0, footprints: 0 });
  world.flowers = [{ ...flowerTraits(), id: 0, x: 14, y: 10, kind, phase, progress, vitality: .8, reserve: .7 }];
  world.nextFlowerId = 1;
  Object.assign(world.nest, { x: 3, y: 3, leaves: 2.4, twigs: 2.4, dampExposure: 0 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10, facing: 'back',
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, cutTarget: null,
    inspectKind: null, inspectFlowerId: null, lightTarget: null, hunger: 15, energy: 90, light: 90,
    wetness: 0, memory: [], experiences: [], lastDecisionTick: 0, lastLeisureTick: 0, lastBuildTick: 600 });
  initializeFlowerLight(world);
  world.flowers[0].lightReserve = bank;
  return world;
}

/** 到着済み作業を明示する。実歩行の検査はこの補助を使わず選択から進める。 */
export function arriveToShareLight(world, side = 'left') {
  const flower = world.flowers[0], x = flower.x + (side === 'left' ? -3 : 3), y = flower.y;
  Object.assign(world.character, { x, y, previousX: x, previousY: y,
    action: 'shareLight', intent: 'shareLight', path: [], target: { x, y }, actionTicks: 0,
    lightTarget: { id: flower.id, x: flower.x, y: flower.y }, lastLeisureTick: world.tick });
  return world;
}
