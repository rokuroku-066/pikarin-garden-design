import { isWalkable } from '../simulation/spatial.js';

// 実を口元でかじる時刻を、表情と効果音で共有する。
export const BITE_TICKS = Object.freeze([6, 13, 20]);

// 食事中に変わらない固定地形だけを読む。植物・水量・描画寸法は向きに使わない。
function landRoom(world, character, direction) {
  let count = 0;
  for (let offset = 1; offset <= 2; offset++) {
    if (!isWalkable(world, character.x + direction * offset, character.y)) break;
    count++;
  }
  return count;
}

/** 到着済みの背面食事だけを横顔で示す。世界の向き・所持物・乱数は変更しない。 */
export function mealPose(world) {
  const c = world?.character;
  if (!c || c.action !== 'eat' || c.intent !== 'carry' || c.carrying !== 'fruit' || c.facing !== 'back'
    || !Array.isArray(c.path) || c.path.length !== 0 || !c.target || c.target.x !== c.x || c.target.y !== c.y
    || !Number.isInteger(c.actionTicks) || c.actionTicks < 0 || c.actionTicks >= 24) return null;
  const left = landRoom(world, c, -1), right = landRoom(world, c, 1);
  const facing = left !== right ? (left > right ? 'left' : 'right')
    : c.x > (world.width - 1) / 2 ? 'left' : 'right';
  return { facing };
}
