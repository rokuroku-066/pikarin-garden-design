import { initializeEmergence } from '../simulation/world.js';
import { validateWorld } from './storage.js';

export const canUpgrade = world => world.simulationVersion >= 60 && world.simulationVersion <= 63;

// 旧版を開いただけでは乱数や規則を変えない。旧版の個体、作業や地図は同じ参照を保つ。
export function upgradeGarden(world) {
  if (!canUpgrade(world) || !validateWorld(world).ok) return false;
  const candidate = { ...world, simulationVersion: 64 };
  initializeEmergence(candidate);
  if (!validateWorld(candidate).ok) return false;
  Object.assign(world, candidate);
  return true;
}
