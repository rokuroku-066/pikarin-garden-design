import { clamp, TICKS_PER_DAY } from '../core/config.js';
import { hashString } from '../core/random.js';
import { stageOf } from '../simulation/actors.js';
import { dayInfo } from '../simulation/time.js';

const HOUR = TICKS_PER_DAY / 24;

// 同じ活動性でも早寝・早起きの傾向は一人ずつ違う。就寝と起床で同じ値を使う。
function lateness(world, actor) {
  return hashString(`${world.config.seed}:${actor.id}:sleep`) / 2 ** 32;
}

export function isBedtime(world) {
  if (dayInfo(world).phase !== '夜') return false;
  const actor = world.actor ?? world.characters[0];
  const stage = stageOf(actor);
  const early = stage === 'baby' ? 0.8 : stage === 'elder' ? 0.5 : 0;
  const tired = (80 - world.character.energy) / 50;
  const unwell = actor.health < 85 || actor.stress >= 0.55;
  const delay = 0.5 + lateness(world, actor) * 1.4 + actor.traits.activity
    - early - tired - (unwell ? 0.6 : 0) - (world.weather === 'rain' ? 0.6 : 0);
  // tick 0 は朝6時。日付が変わっても、次の朝までは同じ夜として扱う。
  return world.tick % TICKS_PER_DAY >= Math.round((14 + clamp(delay, 0, 3)) * HOUR);
}

export function readyToWake(world) {
  const c = world.character;
  if (c.energy >= 96 && c.hunger >= 90) return true;
  if (dayInfo(world).phase === '夜') return false;

  const sinceMorning = world.tick % TICKS_PER_DAY;
  const sleptBeforeMorning = c.actionTicks - sinceMorning;
  if (sleptBeforeMorning <= 0) return c.energy >= 96; // 今朝以降に始めた昼寝
  // 朝に子へ体力を分けた親も、動けるだけ回復したらそれぞれの時刻に起きる。
  if (c.energy < 80) return false;
  const actor = world.actor ?? world.characters[0];
  // 朝の成長で、昨夜の眠りに必要な時間が変わらないようにする。
  const stage = stageOf({ ageTicks: actor.ageTicks - c.actionTicks });
  const extra = stage === 'baby' ? 0.5 : stage === 'elder' ? -0.2 : 0;
  const lateStart = clamp(8 - sleptBeforeMorning / HOUR, 0, 2);
  const delay = 0.1 + lateness(world, actor) + (1 - actor.traits.activity) * 0.4
    + extra + lateStart * 0.2;
  return sinceMorning >= Math.round(clamp(delay, 0, 2) * HOUR);
}
