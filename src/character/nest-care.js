import { distance } from '../simulation/spatial.js';
import { daylight, dayInfo } from '../simulation/time.js';
import { nextNestTask, canDoNestTask, NEST_WORK_TICKS } from '../simulation/nest-furnishing.js';
import { nestBuildingPlan, isNestBuildingPoint } from './nest-work.js';

export const NEST_WORK_INTERVAL = 360;

/** 暮らしの余裕と実経路を確かめる。参照だけで材料や乱数を変更しない。 */
export function nestCarePlan(world) {
  const c = world.character;
  if (world.simulationVersion < 37 || c.carrying !== null
    || world.tick - c.lastNestWorkTick < NEST_WORK_INTERVAL
    || world.weather === 'rain' || daylight(world) <= 0 || dayInfo(world).phase === '夜'
    || c.hunger >= 36 || c.energy < 60 || c.light < 60 || distance(c, world.nest) > 6) return null;
  const task = nextNestTask(world);
  if (!task) return null;
  const plan = nestBuildingPlan(world);
  if (!plan) return null;
  const ticks = plan.path.length * 3 + NEST_WORK_TICKS + c.moveCooldown;
  if (c.hunger + ticks * 0.035 >= 48 || c.energy - ticks * 0.03 < 25) return null;
  return { ...plan, task };
}

/** 到着前も足場と資源を再確認する。生活による中断は共通の優先順位で扱う。 */
export function canContinueNestCare(world) {
  const c = world.character;
  return world.simulationVersion >= 37 && c.intent === 'nestWork' && c.carrying === null
    && world.weather !== 'rain' && daylight(world) > 0 && dayInfo(world).phase !== '夜'
    && isNestBuildingPoint(world, c.target) && canDoNestTask(world, c.nestTask)
    && (c.path.length > 0 || (c.x === c.target.x && c.y === c.target.y));
}
