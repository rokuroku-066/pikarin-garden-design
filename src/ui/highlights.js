import { friendScene } from '../simulation/friends.js';
import { inventionCaption } from '../character/invention.js';
import { newTreasureBead } from '../character/treasures.js';
import { outingScene } from '../simulation/outings.js';
import { completedBuilding, construction, renovationCaption } from '../simulation/settlements.js';
import { isSnowing, waveAge, WAVE_GLOW } from '../simulation/seasons.js';
import { distance } from '../simulation/spatial.js';
import { moonPool } from '../rendering/moonlight.js';
import { flowerColorName, petalColor } from '../core/color.js';
import { familyStory } from './family-story.js';
import { watchGarland } from './garland.js';
import { inTheOpen, moonHighlight, nightHighlight } from './night-watch.js';
import { TICKS_PER_DAY } from '../core/config.js';
import { followVisit, rememberVisit, visitReaction } from './visit.js';

// 雨や雪の中で一人が長く光を集めている時、見始めた時点からの回復を伝える。
function watchLight(world, tour, shot) {
  const actor = world.weather === 'rain' && !shot.caption && world.characters.find(a => a.id === shot.key);
  const c = actor?.character;
  if (c?.action !== 'sunbathe' || c.path.length || actor.social.response) {
    tour.light = null;
    return;
  }
  const start = tour.light;
  if (start?.id !== actor.id || world.tick - c.actionTicks > start.tick) {
    tour.light = { id: actor.id, tick: world.tick, value: c.light };
  } else if (world.tick - start.tick >= 128 && c.light > start.value) {
    const amount = Math.floor(c.light / 10);
    shot.caption = actor.id + '号　ひかりが戻って、今は' + (amount ? amount + '割ほど' : 'ほんのり');
  }
}

// 全員が休んでいる間だけ、見守る子から離れた景色に短く寄る。同じ休息中は近い場所を繰り返さない。
function restScenery(world, tour, shot) {
  if (shot.score || shot.story) {
    tour.quiet = null;
    return;
  }
  const quiet = tour.quiet ??= { since: world.tick, visited: [] };
  const current = tour.shot?.key === 'scenery' && tour.shot;
  if (current) {
    quiet.since = world.tick;
    if (world.tick - tour.since >= 32) return;
  } else if (world.tick - quiet.since < 160) return;
  const actor = world.characters.find(a => a.id === shot.key);
  const visible = (kind, p) => {
    if (current && (kind !== current.kind || distance(p, current.point))) return false;
    if (!current && (distance(p, actor.character) < 8 || quiet.visited.some(v => distance(v, p) < 6))) return false;
    return inTheOpen(world, p, kind === 'tree');
  };
  const view = (kind, { x, y }, caption) => {
    const point = { x, y };
    if (!current) quiet.visited.push(point);
    return { key: 'scenery', kind, score: 0, point, caption };
  };
  const snow = isSnowing(world);
  const rain = world.weather === 'rain' && !snow;
  const pool = current ? current.kind === 'pond' && current.point : moonPool(world);
  if (rain && pool && visible('pond', pool)) return view('pond', pool, '雨粒が池に小さな輪を描いています');
  const flower = world.flowers.find(f => f.phase === 'bloom' && visible('flower', f));
  if (flower) {
    const color = flowerColorName(petalColor(flower));
    return view('flower', flower, (color ? color + 'の花' : '小さな花') + 'が咲いています');
  }
  if (pool && visible('pond', pool)) return view('pond', pool, snow ? '池の上にも雪がひらひら' : '池の水面がゆらゆら');
  const tree = world.trees.find(t => t.growth >= .8 && t.fruit >= 1 && visible('tree', t));
  if (tree) return view('tree', tree, '枝の先に、木の実がなっています');
  quiet.since = world.tick;
}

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
  const guest = followVisit(world, tour);
  const shots = world.characters.map(actor => {
    const { id, character: c, social } = actor;
    const company = friendScene(world, id);
    if (company && company.kind !== 'wave') return { key: id, score: 3 + company.priority };
    const story = familyStory(world, actor);
    if (story) return { key: id, score: 6, caption: story.caption, story: story.kind };
    const work = renovationCaption(world, id);
    if (work) return { key: id, score: 6, caption: id + '号　' + work, story: 'renovation' };
    const finished = completedBuilding(world, id);
    if (finished) return { key: id, score: 6, caption: finished.caption, story: 'completion' };
    const outing = outingScene(world, id);
    const reaction = visitReaction(world, tour, actor, outing);
    if (reaction) return reaction;
    if (!social.response && !company && !outing) {
      if (newTreasureBead(actor) && c.action !== 'walk') return { key: id, score: 6, story: 'beads' };
      if (inventionCaption(world, actor)) return { key: id, score: 5, story: 'invention' };
      if (social.task?.kind === 'stroll') return { key: id, score: 4, story: 'stroll' };
    }
    const playing = ['play', 'butterfly', 'firefly'].includes(social.task?.kind);
    const resting = ['sleep', 'shelter', 'sunbathe'].includes(c.action)
      && !social.response && !actor.personality?.gesture && !actor.treasures?.viewing;
    const score = company ? 3 + company.priority : outing || playing ? 5
      : construction(world, id) ? 4 : resting ? 0
        : ['build', 'shareLight', 'chop', 'eat'].includes(c.action) ? 3 : 2;
    return { key: id, score };
  });
  if (guest) shots.push(guest);
  const night = nightHighlight(world, tour) ?? moonHighlight(world, tour);
  if (night) shots.push(night);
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
  const rank = s => s.score - (s.score && s.score < 6 && world.tick - last(s) < 100 ? 2 : 0);
  shots.sort((a, b) => rank(b) - rank(a) || last(a) - last(b)
    || Number(b.key === tour.original) - Number(a.key === tour.original));
  // 最近映した子も、動き出せば休息より先に見る。全員が休む間は蛍などの紹介後も同じ子へ戻る。
  const next = shots.find(s => s.score) ?? shots.find(s => s.key === camera.actorId) ?? shots[0];
  if (!next) {
    tour.shot = null;
    return;
  }
  // 活動中は原則7秒以上映す。休息からは短い寄り道にもすぐに目を向ける。
  const hold = previous?.score && (age < 28 && next.score < 7 || previous.score >= 7 && previous.score >= next.score
    || previous.score >= next.score && age < 64);
  const focus = hold ? previous : next;
  watchGarland(world, tour, focus);
  const shot = restScenery(world, tour, focus) ?? focus;
  if (shot.key !== tour.shot?.key || age >= 64) {
    tour.since = world.tick;
    tour.seen.set(shot.key, world.tick);
  }
  if (!shot.point) camera.actorId = shot.key;
  if (shot.key === 'moon') tour.moonDay = Math.floor(world.tick / TICKS_PER_DAY);
  rememberVisit(tour, shot);
  watchLight(world, tour, shot);
  tour.shot = shot;
}
