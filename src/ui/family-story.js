import { birthScene } from '../character/birth.js';
import { familyHabitsOf } from '../character/family-habits.js';
import { flowerColorName } from '../core/color.js';
import { flowerVisitors, relation } from '../records/kin.js';
import { ADULT_AGE } from '../simulation/actors.js';
import { dayInfo } from '../simulation/time.js';

const gestures = {
  fruit: ['木の実とにらめっこ', '木の実を二度持ち上げる'],
  pillow: ['枕をぽん', '枕をぽんぽん'],
  bow: ['花にぺこり', '花に二度おじぎ'],
};
const name = actor => actor.id + '号';
const day = tick => dayInfo({ tick }).day + '日目';

export function familyMember(world, id) {
  return world.characters.find(actor => actor.id === id)
    ?? world.population.history.findLast(actor => actor.id === id);
}

// 親の今の行動と、生まれた子の記録は別に扱う。子は次のtickから自分の行動を伝える。
export function birthMoment(world, id) {
  const scene = birthScene(world, id);
  if (!scene) return;
  const [a, b] = scene.parents;
  if (scene.kind === 'newborn') {
    if (scene.elapsed === 0) return { kind: 'newborn', caption: a + '号と' + b + '号のもとに生まれました' };
    return;
  }
  const together = (id === a ? b : a) + '号と、';
  return scene.kind === 'giveBirth'
    ? { kind: 'giveBirth', caption: together + '子を産むためにひかりを集めています' }
    : { kind: 'birth', caption: together + '生まれたばかりの' + scene.childId + '号を見守っています' };
}

// parentId があるときは、親の物語に残る子の誕生と、その親をお手本にしたしぐさだけ。
function moments(world, actor, since, parentId) {
  const items = [];
  const recent = tick => tick >= since && tick <= (actor.deathTick ?? world.tick);
  const grown = actor.bornTick + ADULT_AGE;
  const showGrowth = parentId == null && actor.ageTicks >= ADULT_AGE && recent(grown);
  if (actor.origin === 'birth' && (recent(actor.bornTick) || showGrowth)) {
    const parents = actor.parents.map(id => familyMember(world, id));
    if (parents.length === 2 && parents.every(Boolean)) {
      if (recent(actor.bornTick)) {
        items.push({ kind: 'birth', tick: actor.bornTick, child: actor, parents,
          caption: parents.map(name).join('と') + 'の子、' + name(actor) + 'が生まれたよ' });
      }
      if (showGrowth) {
        const same = parents.filter(p => p.traits.appearance.size === actor.traits.appearance.size);
        const size = same.length === 2 ? '親子でおそろいの体格' : same.length ? name(same[0]) + 'と同じ体格'
          : '両親とは違う体格';
        items.push({ kind: 'grown', tick: grown, child: actor, parents,
          caption: name(actor) + 'が大人に。' + size + 'だね' });
      }
    }
  }
  for (const [habit, entry] of Object.entries(familyHabitsOf(actor))) {
    if (parentId != null && parentId !== entry.parentId) continue;
    const { seenTick, learnedTick, double } = entry;
    const tick = learnedTick ?? seenTick;
    if (!recent(tick)) continue;
    const parent = familyMember(world, entry.parentId);
    if (!parent) continue;
    const gesture = '「' + gestures[habit][Number(double)] + '」';
    const caption = learnedTick
      ? name(actor) + '、' + day(seenTick) + 'に見た' + name(parent) + 'の' + gesture + 'ができた！'
      : name(actor) + '、親の' + name(parent) + 'の' + gesture + 'を初めて見たよ';
    items.push({ kind: learnedTick ? 'inherit' : 'watch', tick, caption, parent, learner: actor, habit, entry });
  }
  if (parentId != null) return items;
  const visits = actor.cause ? [actor.favoriteFlower] : actor.personality?.flowerVisits ?? [];
  for (const visit of visits) {
    if (!visit || !recent(visit.firstTick)) continue;
    const other = flowerVisitors(world, actor.id, visit).find(item =>
      item.visit.firstTick < visit.firstTick && relation(actor, item.actor));
    if (!other) continue;
    const color = flowerColorName(visit.color);
    const flower = color ? color + 'の花' : '一輪';
    const caption = name(actor) + 'も、' + relation(actor, other.actor) + 'の' + name(other.actor)
      + 'が眺めた' + flower + 'を見つけたよ';
    items.push({ kind: 'flower', tick: visit.firstTick, caption, visit, other });
  }
  return items;
}

export function familyStory(world, actor) {
  const items = moments(world, actor, world.tick - 31);
  if (!items.length) return null;
  return items.reduce((best, item) => item.tick > best.tick ? item : best);
}

export function familyStories(world, actor) {
  const items = moments(world, actor, 0);
  for (const child of [...world.characters, ...world.population.history]) {
    if (child.parents.includes(actor.id)) items.push(...moments(world, child, 0, actor.id));
  }
  return items.sort((a, b) => b.tick - a.tick);
}
