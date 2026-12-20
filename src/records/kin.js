// 親を一人でも共有すればきょうだい。直接の親子でもある場合はそちらを示す。
export function relation(focus, actor) {
  if (!focus || actor.id === focus.id) return '';
  if (focus.parents.includes(actor.id)) return '親';
  if (actor.parents.includes(focus.id)) return '子';
  if (actor.parents.some(id => focus.parents.includes(id))) return 'きょうだい';
  return '';
}

// 訪問者の記録だけで照合する。株が残っていなくても、光に還った子の一輪をたどれる。
export function flowerVisitors(world, id, flower) {
  const others = [];
  function matches(visit) {
    return visit?.id === flower.id && visit.x === flower.x && visit.y === flower.y
      && visit.color.toLowerCase() === flower.color.toLowerCase();
  }
  for (const actor of world.characters) {
    if (actor.id === id) continue;
    const visit = actor.personality.flowerVisits?.find(matches);
    if (visit) others.push({ actor, visit });
  }
  for (const actor of world.population.history) {
    if (actor.id !== id && matches(actor.favoriteFlower)) others.push({ actor, visit: actor.favoriteFlower });
  }
  return others.sort((a, b) => a.visit.firstTick - b.visit.firstTick || a.actor.id - b.actor.id);
}
