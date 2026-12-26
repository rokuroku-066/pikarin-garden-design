import { GLOWING } from '../simulation/living-light.js';

export function visiblePlume(cell, index, reserved) {
  return cell.plume && !reserved.has(index) && !cell.flowerGlow
    && !(cell.lightGrass?.strength >= GLOWING) && !cell.legacyGlow;
}
