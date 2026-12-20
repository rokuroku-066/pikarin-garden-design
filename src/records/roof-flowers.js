import { favoriteFlower } from '../character/flower-memory.js';
import { furnishingsOf, FURNISHING_CAPACITY } from '../simulation/nest-furnishing.js';

export const roofLeaves = roof => Math.ceil(roof / FURNISHING_CAPACITY.roof * 12);

// 二枚の葉の継ぎ目ごとに一人分。屋根の分だけ取り出し、過去の全員の列は作らない。
export function roofFlowers(world, nest, roof = furnishingsOf(nest).roof) {
  const limit = Math.floor(roofLeaves(roof) / 2);
  if (!limit) return [];
  const group = world.groups?.find(g => g.nestId === nest.id);
  if (!group) return [];
  const entries = [];
  function add(actor) {
    if (actor.groupId !== group.id) return;
    const flower = favoriteFlower(actor);
    if (!flower) return;
    const i = entries.findIndex(item => item.flower.lastTick < flower.lastTick
      || (item.flower.lastTick === flower.lastTick && item.id > actor.id));
    if (i < 0 && entries.length === limit) return;
    entries.splice(i < 0 ? entries.length : i, 0, { id: actor.id, flower });
    if (entries.length > limit) entries.pop();
  }
  for (const actor of world.characters) add(actor);
  // 死亡記録は死亡時刻順。それより後に見た花が枠を埋めたら、古い記録は不要。
  const history = world.population?.history ?? [];
  for (let i = history.length - 1; i >= 0; i--) {
    if (entries.length === limit && history[i].deathTick < entries.at(-1).flower.lastTick) break;
    add(history[i]);
  }
  return entries;
}
