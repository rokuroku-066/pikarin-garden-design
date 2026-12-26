import { favoriteFlower } from '../character/flower-memory.js';
import { stageOf } from '../simulation/actors.js';
import { distance } from '../simulation/spatial.js';
import { CHEEK_COLORS } from './coat.js';

// 個体番号順の住人から、今ここに住む子だけを寝床の説明と同じ順に並べる。
export function homeLights(world, nest) {
  if (!nest.repairs || !nest.leaves || !nest.twigs) return [];
  return world.characters.filter(a => a.groupId === nest.id).slice(-5).map(actor => ({
    id: actor.id,
    stage: stageOf(actor),
    color: favoriteFlower(actor)?.color ?? CHEEK_COLORS[actor.traits.appearance.cheek] ?? '#ffbd91',
    light: actor.character.light / 100 * Math.max(0, 1 - distance(actor.character, nest) / 3),
  }));
}
