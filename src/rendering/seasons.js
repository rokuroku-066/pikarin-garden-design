import { clamp } from '../core/config.js';

/** 先の季節への色移りは後半だけ。日照や生長の係数には使わない。 */
export function seasonBlend(progress) {
  const t = clamp(progress * 2 - 1);
  return t * t * (3 - 2 * t);
}
