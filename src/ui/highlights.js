import { friendScene } from '../simulation/friends.js';
import { outingScene, guests } from '../simulation/outings.js';
import { construction } from '../simulation/settlements.js';
import { waveAge, WAVE_GLOW } from '../simulation/seasons.js';

// 観察対象を決める履歴はカメラにだけ置く。庭の行動選択や交流予約とは独立。
export function startHighlights(camera) {
  camera.tour = { original: camera.actorId, since: 0, shot: null, seen: new Map() };
}

export function stopHighlights(camera, world) {
  if (!camera.tour) return;
  const id = camera.tour.original;
  if (world.characters.some(actor => actor.id === id)) camera.actorId = id;
  camera.tour = null;
}

export function chooseHighlight(camera, world) {
  const tour = camera.tour;
  if (!tour) return;
  const shots = world.characters.map(({ id, character: c, social }) => {
    const company = friendScene(world, id);
    const playing = ['play', 'butterfly', 'firefly'].includes(social.task?.kind);
    const score = company ? 3 + company.priority : outingScene(world, id) || playing ? 5
      : construction(world, id) ? 4 : c.action === 'sleep' ? 0 : c.action === 'shelter' ? 1
        : ['build', 'shareLight', 'chop', 'eat'].includes(c.action) ? 3 : 2;
    return { key: id, score };
  });
  const guest = world.simulationVersion >= 57 && world.outings?.guest;
  if (guest) shots.push({ key: 'guest', score: 4, point: { x: guest.x, y: guest.y }, caption: guests[guest.kind] + 'が遊びに来ました' });
  const wave = world.simulationVersion >= 57 && world.seasons?.wave;
  if (wave) {
    const active = world.flowers.filter(f => {
      const age = waveAge(wave, f.id, world.tick);
      return f.phase === 'bloom' && age >= 0 && age < WAVE_GLOW;
    });
    if (active.length) {
      const flower = active.at(-1);
      shots.push({ key: 'bloom', score: 4, point: { x: flower.x, y: flower.y }, caption: '花畑に一輪、花がひらきました' });
    }
  }
  for (const key of tour.seen.keys()) if (!shots.some(s => s.key === key)) tour.seen.delete(key);
  const previous = shots.find(s => s.key === tour.shot?.key);
  const age = world.tick - tour.since;
  const last = s => tour.seen.get(s.key) ?? -Infinity;
  const rank = s => s.score - (s.score && s.score < 7 && world.tick - last(s) < 100 ? 2 : 0);
  shots.sort((a, b) => rank(b) - rank(a) || last(a) - last(b)
    || Number(b.key === tour.original) - Number(a.key === tour.original));
  const next = shots[0];
  if (!next) {
    tour.shot = null;
    return;
  }
  // 原則7秒以上同じ場面を映す。打ち上げの最中や、全員が眠った時には巡回しない。
  const hold = previous && (age < 28 && next.score < 8 || previous.score >= 7
    || previous.score >= next.score && age < 64 || !next.score);
  const shot = hold ? previous : next;
  if (shot.key !== previous?.key || age >= 64) {
    tour.since = world.tick;
    tour.seen.set(shot.key, world.tick);
  }
  if (!shot.point) camera.actorId = shot.key;
  tour.shot = shot;
}
