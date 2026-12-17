import { ENVIRONMENT_INTERVAL, TICKS_PER_DAY } from '../core/config.js';
import { dayInfo } from '../simulation/time.js';

export const UNIT = 1_000_000n;
export const micro = amount => BigInt(amount) * UNIT;
const scales = ['万', '億', '兆', '京', '垓'];

export function formatLight(value, full = false) {
  const units = BigInt(value ?? 0);
  if (units < 0n) return '-' + formatLight(-units, full);
  const digits = String(units / UNIT);
  if (!full && digits.length > 4) {
    const group = Math.floor((digits.length - 1) / 4);
    const length = digits.length - group * 4;
    const fraction = digits[length] === '0' ? '' : '.' + digits[length];
    return digits.slice(0, length) + fraction + (scales[group - 1] ?? '×10^' + group * 4);
  }
  const tail = String(units % UNIT).padStart(6, '0').slice(0, full ? 6 : 1).replace(/0+$/, '');
  return tail ? digits + '.' + tail : digits;
}

// 整数平方根を求めてから最も近い百万分の一へ丸める。世代数を浮動小数へ変換しない。
export function multiplier(cycles) {
  const square = BigInt(cycles) * UNIT * UNIT;
  if (!square) return UNIT;
  let root = 1n << BigInt(Math.ceil(square.toString(2).length / 2));
  let next = (root + square / root) / 2n;
  while (next < root) {
    root = next;
    next = (root + square / root) / 2n;
  }
  return UNIT + root + (square - root * root > root ? 1n : 0n);
}

export function post(progress, label, amount) {
  if (!amount) return;
  progress.balance = String(BigInt(progress.balance) + amount);
  if (amount > 0n) progress.total = String(BigInt(progress.total) + amount);
  progress.today[label] = String(BigInt(progress.today[label] ?? 0) + amount);
}

export function grantAbsence(world, wholeLight) {
  if (wholeLight <= 0) return;
  post(world.progress, '不在中', micro(wholeLight));
  world.progress.lastAbsence = { tick: world.tick, light: String(wholeLight) };
}

export function startDay(world) {
  const p = world.progress;
  const { day } = dayInfo(world);
  if (day === p.day) return;
  p.day = day;
  p.yesterday = p.today;
  p.today = {};
  p.slotSpent.fill(0);
  for (const rule of p.rules) {
    if (!rule) continue;
    rule.spent = 0;
    rule.reason = '';
  }
}

export function passiveIncome(world) {
  const p = world.progress;
  post(p, '自然回復', 12n * UNIT / BigInt(TICKS_PER_DAY));
  if (world.tick % ENVIRONMENT_INTERVAL) return;
  const count = world.flowers.filter(flower => flower.phase === 'bloom').length;
  const divisor = BigInt(5 * TICKS_PER_DAY);
  const share = BigInt(p.fraction) + BigInt(count * ENVIRONMENT_INTERVAL) * multiplier(p.cycles);
  post(p, '花畑', share / divisor);
  p.fraction = String(share % divisor);
}
