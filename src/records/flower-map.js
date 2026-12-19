export const onFlowerMap = plant => plant.phase === 'bloom' || Boolean(plant.journey);

// 眺めた場所に別の株が育つことがある。株IDが同じ記憶の中から最もよく訪れた子を紹介する。
function visitor(world, plant) {
  let best = null;
  function consider(actor, visit) {
    if (visit?.id !== plant.id) return;
    if (!best || visit.visits > best.visits || (visit.visits === best.visits && visit.lastTick > best.lastTick)) {
      best = { actorId: actor.id, visits: visit.visits, lastTick: visit.lastTick };
    }
  }
  for (const actor of world.characters) {
    consider(actor, actor.personality.flowerVisits?.find(visit => visit.id === plant.id));
  }
  for (const actor of world.population.history) consider(actor, actor.favoriteFlower);
  return best;
}

export function flowerMap(world, id, actorId) {
  const plants = world.flowers.filter(onFlowerMap).sort((a, b) => a.id - b.id);
  const blooming = plants.filter(plant => plant.phase === 'bloom');
  const carried = plants.filter(plant => plant.journey);
  const order = [...blooming.filter(plant => plant.journey), ...blooming.filter(plant => !plant.journey),
    ...carried.filter(plant => plant.phase !== 'bloom')];
  const selected = id == null
    ? blooming.find(plant => plant.journey && plant.journey.actorId === actorId) ?? order[0]
    : plants.find(plant => plant.id === id);
  const result = { order, selected, blooming: blooming.length, carried: carried.length };
  if (!selected) return result;
  return { ...result, visitor: visitor(world, selected),
    sameCarrier: selected.journey ? carried.filter(plant => plant.journey.actorId === selected.journey.actorId).length : 0,
    parent: plants.find(plant => selected.parents?.includes(plant.id)),
    child: plants.find(plant => plant.parents?.includes(selected.id)) };
}
