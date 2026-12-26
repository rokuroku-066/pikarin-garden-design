import { createWorld } from '../../src/simulation/world.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { neutralHeritage } from '../../src/simulation/heritage.js';
import { nextRandom, randomInt } from '../../src/core/random.js';

/** 満実からの落下だけを調べる局所世界。自然な頻度の評価とは区別する。 */
export function fruitFallGarden() {
  const w = createWorld({ seed: '余剰熟実の有限落下' }); w.tick = 620; w.weather = 'sunny';
  for (const t of w.tiles) Object.assign(t, { terrain: 'land', shore: false, moisture: .58,
    fertility: .7, grass: .5, shade: 0, wear: 0, twigs: .2, puddle: 0, footprints: 0 });
  w.trees = [{ id: 0, x: 18, y: 14, growth: 1, fruit: 4, vitality: .85, exhaustion: .2, shape: 1234, heritage: neutralHeritage() }];
  initializeTreeStructure(w.trees[0]); w.nextTreeId = 1;
  w.flowers = []; w.bushes = []; w.seeds = []; w.deadwood = []; w.abandonedNests = []; w.diary = [];
  return w;
}

/** 成功/雨境界の乱数を探すだけで、検証対象の世界は進めない。 */
export function findFruitFallRng(predicate) {
  for (let rngState = 0; rngState < 2_000_000; rngState++) {
    const state = { rngState }, chance = nextRandom(state), dx = randomInt(state, 7) - 3, dy = randomInt(state, 7) - 3;
    if (predicate({ chance, dx, dy })) return { initial: rngState, final: state.rngState, chance, dx, dy };
  }
  throw Error('制御乱数が見つからない');
}
export const FRUIT_FALL_RNG = Object.freeze(findFruitFallRng(r => r.chance < .003 && r.dx === 3 && r.dy === 2));
