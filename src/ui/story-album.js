import { familyHabitsOf } from '../character/family-habits.js';
import { habitMomentsOf } from '../character/habit-moments.js';
import { familyFigures, paintFamilyHeight } from '../rendering/family-height.js';
import { paintHabitPair } from '../rendering/habit-portraits.js';
import { actorName, ADULT_AGE } from '../simulation/actors.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';
import { button, el, pos, row } from './elements.js';
import { familyMember, familyStories } from './family-story.js';
import { flowerPortrait } from './flower-album.js';

function storyCard(world, actor, story, { open, focus }) {
  const { tick, child, parents, entry, learner, other } = story;
  const card = el('article');
  card.dataset.story = story.kind;
  const season = seasonInfo({ tick, config: world.config });
  const { day, phase } = dayInfo({ tick });
  card.append(el('small', season.year + '年目の' + season.label + ' · ' + day + '日目の' + phase),
    el('h3', story.caption));
  const links = row();
  const kin = person => links.append(button(person.id + '号の家系図', () => open('memories', { kin: person.id })));
  const place = (title, point) => links.append(button(title + pos(point), () => focus(point, story.caption)));
  if (child) {
    const figures = familyFigures(child, parents, tick - child.bornTick);
    const canvas = el('canvas', '', 'story-height');
    canvas.width = 144;
    canvas.height = 59;
    canvas.setAttribute('aria-hidden', 'true');
    paintFamilyHeight(canvas, world.config, figures);
    const names = el('div', '', 'height-names');
    for (const { actor: person } of figures) names.append(el('span', person.id + '号'));
    card.append(canvas, names);
    if (child.id === actor.id) parents.forEach(kin);
    else kin(child);
    if (story.kind === 'birth') {
      const birth = world.records.memories.find(item =>
        item.type === 'birth' && item.actorId === child.id && item.tick === tick);
      if (birth?.x != null && birth.y != null) place('生まれた場所', birth);
    }
  } else if (entry) {
    if (entry.learnedTick) {
      const frames = el('div', '', 'habit-frames');
      const canvas = el('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      paintHabitPair(canvas, story.parent, learner, story.habit, entry);
      frames.append(canvas);
      card.append(frames, el('p', dayInfo({ tick: entry.seenTick }).day + '日目に見た → ' + day + '日目に覚えた'));
    }
    kin(learner.id === actor.id ? story.parent : learner);
    place('見た場所', entry);
    const learned = habitMomentsOf(learner)[story.habit];
    if (entry.learnedTick && learned?.learnedTick === tick) place('覚えた場所', learned);
  } else if (other) {
    const pair = el('div', '', 'flower-pair');
    pair.append(flowerPortrait(world.config, other.actor, other.visit, false, true),
      flowerPortrait(world.config, actor, story.visit, false, false));
    card.append(pair);
    kin(other.actor);
    place('花の場所', story.visit);
  }
  card.append(links);
  return card;
}

export function showStories(world, content, actions, id = world.actor?.id ?? world.population.history.at(-1)?.id) {
  const album = el('section', '', 'story-album');
  content.append(album);
  let previous;
  function refresh() {
    const actor = familyMember(world, id);
    if (!actor) {
      album.textContent = '家族の記録はまだありません。';
      return;
    }
    // 生まれた子や親の記録が増えたときだけ、家族を調べ直す。
    const version = [world.population.nextId, world.population.history.length, actor.ageTicks >= ADULT_AGE];
    for (const person of world.characters) {
      version.push(person.personality.flowerVisits?.at(-1)?.lastTick);
      if (actor.id !== person.id && !person.parents.includes(actor.id)) continue;
      for (const item of Object.values(familyHabitsOf(person))) version.push(item.learnedTick ?? item.seenTick);
    }
    const key = version.join('/');
    if (key === previous) return;
    previous = key;
    const stories = familyStories(world, actor);
    album.replaceChildren(row(el('strong', actorName(id) + ' · 第' + (actor.generation + 1) + '世代'),
      button(id + '号の家系図', () => actions.open('memories', { kin: id }))));
    if (!stories.length) album.append(el('p', '子どもが生まれたり、家族のしぐさを見たりすると、ここに物語が増えます。'));
    for (const item of stories) album.append(storyCard(world, actor, item, actions));
  }
  refresh();
  return refresh;
}
