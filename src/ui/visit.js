import { guests } from '../simulation/outings.js';
import { distance } from '../simulation/spatial.js';
import { nightCenter } from './night-watch.js';

// 登場→気づいた子→別れを一度の滞在として扱う。ほかの場面に移っても紹介済みの印を保つ。
export function followVisit(world, tour) {
  const guest = world.simulationVersion >= 57 && world.outings?.guest;
  if (!guest) {
    const last = tour.visit;
    if (last?.shown && last.witness && world.tick - last.tick <= 1) {
      tour.departure = { id: last.witness, kind: last.kind, tick: world.tick };
    }
    tour.visit = null;
    return;
  }
  tour.departure = null;
  if (tour.visit?.since !== guest.since || tour.visit.kind !== guest.kind) {
    const familiar = new Set(world.outings.memories.filter(m => m.met[guest.kind] < guest.since).map(m => m.id));
    tour.visit = { since: guest.since, kind: guest.kind, familiar, shown: false };
  }
  tour.visit.tick = world.tick;
  const introducing = tour.shot?.key === 'guest' && tour.shot.guestSince === guest.since;
  if (tour.visit.shown && (!introducing || world.tick - tour.since >= 28)) return;
  return { key: 'guest', guestSince: guest.since, score: 4, point: { x: guest.x, y: guest.y },
    caption: guests[guest.kind] + 'が遊びに来ました' };
}

export function visitReaction(world, tour, actor, outing) {
  const { id, character: c } = actor;
  const visit = tour.visit;
  if (visit && outing?.kind === visit.kind) {
    const again = outing.again || visit.familiar.has(id);
    const name = guests[visit.kind];
    const reaction = outing.arrived == null
      ? again ? 'また' + name + 'を見つけて、そっと近づいています' : outing.caption
      : c.action === 'shelter' ? '雨宿りしながら' + (again ? 'また会えた' : '') + name + 'を眺めています'
        : outing.caption;
    return { key: id, score: 5, guestSince: visit.since, met: outing.arrived != null,
      caption: id + '号　' + reaction };
  }
  const farewell = tour.departure;
  if (farewell?.id === id && world.tick - farewell.tick < 20 && ['shelter', 'explore', 'rest'].includes(c.action)) {
    return { key: id, score: 4, caption: id + '号が見ていた' + guests[farewell.kind] + 'が帰っていきました' };
  }
}

export function rememberVisit(tour, shot) {
  if (shot.guestSince == null) return;
  tour.visit.shown = true;
  if (shot.met) tour.visit.witness = shot.key;
}

// 近づいている間も、すれ違いで調整した実際の足元と来訪者を一緒に収める。
export function highlightCenter(world, layout, shot, width, height) {
  if (shot?.key === 'firefly') return nightCenter(world, layout, shot, width, height);
  if (shot?.point) return shot.point;
  const guest = world.outings?.guest;
  if (!guest || shot?.guestSince !== guest.since || !layout.characterPoint) return;
  const { characterPoint, tile } = layout;
  const target = { x: characterPoint.x / tile - .5, y: characterPoint.y / tile - .5 };
  if (distance(target, guest) > 12) return;
  return { x: (guest.x + target.x) / 2, y: (guest.y + target.y) / 2 - 12 / tile };
}
