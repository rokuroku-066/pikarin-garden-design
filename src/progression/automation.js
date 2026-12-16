import { TICKS_PER_DAY, FLOWER_LIGHT_CAPACITY } from '../core/config.js';
import { distance, tileAt } from '../simulation/spatial.js';
import { AUTOMATIC, care, failure, TOOLS } from './care.js';
import { micro, post } from './economy.js';

export const POWERS = {
  spread: { label: '広がり', cost: 30 },
  resonance: { label: '共鳴', cost: 50 },
  watch: { label: '見守り', cost: 40 },
  inherit: { label: '種の継承', cost: 60 },
};

export function purchase(world, key, apply) {
  const p = world.progress;
  if (!Object.hasOwn(POWERS, key)) return failure('能力を選んでください');
  const power = POWERS[key];
  if (key === 'watch') {
    if (p.powers.watch >= 3) return failure('3枠すべて使えます');
    if (!AUTOMATIC.some(type => p.successes[type] >= 3)) return failure('同じ手入れを3回成功させよう');
  } else if (p.powers[key]) return failure('すでに使えます');
  if (['inherit', 'resonance'].includes(key) && !p.unlocked.child) return failure('子株の開花を見届けよう');
  const cost = power.cost * (key === 'watch' ? 2 ** p.powers.watch : 1);
  if (micro(cost) > BigInt(p.balance)) return failure('光が足りません');
  if (apply) {
    post(p, power.label, -micro(cost));
    if (key === 'watch') p.powers.watch++;
    else p.powers[key] = true;
  }
  return { ok: true, cost, text: power.label + 'が使えるようになりました' };
}

export function validRule(world, rule) {
  return rule && AUTOMATIC.includes(rule.type) && Number.isInteger(rule.x) && Number.isInteger(rule.y)
    && !!tileAt(world, rule.x, rule.y) && Number.isInteger(rule.radius) && rule.radius >= 0
    && rule.radius <= world.width + world.height && rule.threshold >= 0 && rule.threshold <= 1
    && Number.isFinite(rule.threshold) && [rule.budget, rule.reserve, rule.priority].every(n => Number.isSafeInteger(n) && n >= 0);
}

export function configure(world, slot, rule, apply) {
  const p = world.progress;
  if (!Number.isInteger(slot) || slot < 0 || slot >= p.powers.watch) return failure('見守りの枠を解放してください');
  if (rule !== null) {
    if (!validRule(world, rule)) return failure('範囲、条件、予算を確認してください');
    if (!(p.successes[rule.type] >= 3)) return failure('この手入れを3回成功させよう');
  }
  if (apply) p.rules[slot] = rule === null ? null : { ...rule, spent: p.slotSpent[slot], reason: '' };
  return { ok: true, text: rule ? '見守りを設定しました' : '見守りを解除しました' };
}

function matches(world, point, rule) {
  const tile = tileAt(world, point.x, point.y);
  if (tile?.terrain !== 'land') return false;
  switch (rule.type) {
    case 'dry': return Math.max(tile.puddle, tile.moisture) > rule.threshold;
    case 'water': return tile.moisture < rule.threshold;
    case 'soil': return tile.fertility < rule.threshold;
    case 'path': return tile.grass > rule.threshold;
    case 'light': {
      const flower = world.flowers.find(item => !distance(item, point));
      return flower && flower.lightReserve < FLOWER_LIGHT_CAPACITY * rule.threshold;
    }
  }
}

export function automate(world, occupied) {
  const p = world.progress;
  // tick 0 は朝6時。10時、17時、翌6時の境界だけで判定する。
  const offset = world.tick % TICKS_PER_DAY;
  if (!p.powers.watch || (offset !== 0 && offset !== 400 && offset !== 1100)) return;
  const rules = p.rules.filter(Boolean).sort((a, b) => b.priority - a.priority);
  for (const rule of rules) {
    const slot = p.rules.indexOf(rule);
    const cost = TOOLS[rule.type].cost;
    rule.reason = '';
    for (let index = 0; index < world.tiles.length; index++) {
      const point = { x: index % world.width, y: Math.floor(index / world.width) };
      if (occupied.has(index) || distance(rule, point) > rule.radius || !matches(world, point, rule)) continue;
      if (rule.spent + cost > rule.budget || BigInt(p.balance) < micro(rule.reserve) + micro(cost)) {
        rule.reason = rule.spent + cost > rule.budget ? '今日の予算に達しました' : '残しておく光が足りません';
        break;
      }
      const result = care(world, { type: rule.type, ...point }, true, true);
      if (result.ok) {
        rule.spent += cost;
        p.slotSpent[slot] = rule.spent;
        occupied.add(index);
      }
    }
  }
}
