import { tryEncounter } from '../simulation/outings.js';
import { tryConstruction } from '../simulation/settlements.js';
import { dayInfo } from '../simulation/time.js';

// 探索に出る前に、今だけ参加できる外出を調べる。
export function tryOuting(world, start) {
  const { actor, character: c } = world;
  if (!actor || !world.outings || c.hunger >= 48 || c.energy < 35 || c.light < 48 || c.carrying
    || world.weather === 'rain' || dayInfo(world).phase === '夜' || actor.social.invitationUntil > world.tick) return false;
  return tryConstruction(world, start) || tryEncounter(world, start);
}
