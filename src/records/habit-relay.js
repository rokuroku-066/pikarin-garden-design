import { familyHabitsOf, HABIT_KINDS } from '../character/family-habits.js';
import { habitMomentsOf } from '../character/habit-moments.js';

// 親は必ず子より若い番号。長い家系でも列を何度も複製せず、末尾から一度だけたどる。
export function habitRelays(world, id) {
  const people = [...world.population.history, ...world.characters].sort((a, b) => a.id - b.id);
  const relays = [];
  for (const kind of HABIT_KINDS) {
    const entries = new Map();
    let last;
    for (const actor of people) {
      const moment = habitMomentsOf(actor)[kind];
      if (!moment?.learnedTick) continue;
      const model = familyHabitsOf(actor)[kind];
      const parent = model?.learnedTick ? entries.get(model.parentId) : null;
      const length = (parent?.length ?? 0) + 1;
      const includes = actor.id === id || parent?.includes;
      const entry = { actor, moment, parent, length, includes };
      entries.set(actor.id, entry);
      if (includes && (!last || length > last.length
        || (length === last.length && moment.learnedTick > last.moment.learnedTick))) last = entry;
    }
    if (!last || last.length < 2) continue;
    const line = [];
    for (let entry = last; entry; entry = entry.parent) line.push(entry.actor);
    relays.push({ kind, line: line.reverse(), tick: last.moment.learnedTick });
  }
  return relays.sort((a, b) => b.line.length - a.line.length || b.tick - a.tick);
}
