import { TICKS_PER_DAY } from '../core/config.js';
import { FLOWER_COLORS } from '../core/color.js';
import { actorName, actorView, stageOf } from '../simulation/actors.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';
import { favoriteFlower } from '../character/flower-memory.js';
import { drawPikarin, pikarinScale } from '../rendering/pikarin.js';
import { coatTone } from '../rendering/coat.js';
import { describeAction } from './narrative.js';
import { button, el, here, percent, pos, row } from './elements.js';
import { paintFlower } from './icons.js';
import { showFamilyHabits } from './family-habits.js';
import { showHabitRelay } from './habit-relay.js';
import { showSeedJourney } from './seed-journey.js';

const stages = { baby: '幼体', young: '若体', adult: '成体', elder: '老体' };
const causes = { age: '寿命', hunger: '飢え', crowding: '過密' };
const traits = { metabolism: '代謝', activity: '活動性', sociality: '社交性', independence: '独立心',
  fertility: '繁殖力', resilience: 'ストレス耐性' };
const cheeks = { apricot: '薄い橙', peach: '桃色', coral: 'さんご色', honey: 'はちみつ色' };
const sizes = { small: '小柄', medium: '標準', large: '大柄' };
const age = actor => (Math.floor(actor.ageTicks / TICKS_PER_DAY * 10) / 10) + '日齢';
const groupName = id => '群れ ' + id;

export const groupColor = id => ['#fff3a6', '#a2f0ec', '#ffb4a9', '#b9beff', '#f2c4ff'][(id - 1) % 5];

function portrait(actor) {
  const canvas = el('canvas', '', 'member-portrait');
  const scale = pikarinScale(actor.ageTicks, actor.traits.appearance.size);
  canvas.width = 44;
  canvas.height = scale > 1 ? 46 : 44;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  ctx.translate(22, canvas.height - 2);
  ctx.scale(scale, scale);
  drawPikarin(ctx, 0, 0, { hue: actor.traits.hue, appearance: actor.traits.appearance });
  return canvas;
}

function nature(actor, parents = []) {
  const list = el('dl', '', 'traits');
  const { appearance } = actor.traits;
  function feature(key, label, names) {
    const value = appearance[key];
    const matches = parents.filter(parent => parent.traits.appearance[key] === value);
    const source = matches.length === 2 ? '両親と同じ' : matches.length ? matches[0].id + '号ゆずり' : '突然変異';
    list.append(el('dt', label), el('dd', names[value] + (parents.length ? '（' + source + '）' : '')));
  }
  const tone = coatTone(actor.traits.hue);
  const sample = el('span', '', 'coat-color');
  sample.style.backgroundColor = tone.color;
  const color = el('dd', tone.name);
  color.prepend(sample);
  list.append(el('dt', '体の色'), color);
  feature('cheek', '頬の色', cheeks);
  feature('size', '体格', sizes);
  for (const [key, title] of Object.entries(traits)) {
    list.append(el('dt', title), el('dd', percent(actor.traits[key])));
  }
  const details = el('details');
  details.append(el('summary', '生まれ持った特徴'), list);
  return details;
}

function status(world, actor) {
  const notes = [];
  if (actor.character.hunger >= 92) notes.push('おなかぺこぺこ');
  if (actor.stress > 0.55) notes.push('混雑で疲れ気味');
  if (actor.restUntil > world.tick) notes.push('子育ての休養中');
  return [stages[stageOf(actor)], age(actor), '健康 ' + Math.ceil(actor.health) + '%', ...notes].join(' · ');
}

// 親を一人でも共有すればきょうだい。直接の親子でもある場合はそちらを示す。
function relation(focus, actor) {
  if (!focus || actor.id === focus.id) return '';
  const name = focus.id + '号の';
  if (focus.parents.includes(actor.id)) return name + '親';
  if (actor.parents.includes(focus.id)) return name + '子';
  if (actor.parents.some(id => focus.parents.includes(id))) return name + 'きょうだい';
  return '';
}

export function friend(world, content, { open }) {
  const actor = world.actor;
  const identity = el('p'), health = el('p');
  content.append(row(portrait(actor), identity), health, nature(actor),
    row(button('家系図', () => open('memories', { kin: actor.id })),
      button('癖と宝物', () => open('memories', 'keepsakes'))));
  return () => {
    identity.textContent = groupName(actor.groupId) + '　' + age(actor) + '　' + stages[stageOf(actor)];
    health.textContent = '健康 ' + Math.ceil(actor.health) + '%　空腹 ' + Math.floor(actor.character.hunger) +
      '%　ストレス ' + percent(actor.stress);
  };
}

// 行動・健康の表示だけを更新し、ボタンのフォーカスとスクロール位置を保つ。
export function companions(world, content, { selectActor, open }, ids) {
  const list = ids ? world.characters.filter(actor => ids.includes(actor.id)) : world.characters;
  const updates = [];
  content.append(row(el('strong', ids ? 'どの子を見る？' : list.length + '匹 · ' + world.groups.length + 'つの群れ'),
    button('家系図', () => open('memories', 'kin'))));
  if (!list.length) content.append(el('p', '木の実と乾いた居場所がそろうと、旅の仲間がやって来ます。'));
  for (const group of world.groups) {
    const members = list.filter(actor => actor.groupId === group.id);
    if (!members.length) continue;
    const heading = el('h3', '', 'group-title');
    const nest = world.nests.find(item => item.id === group.nestId);
    heading.style.borderColor = groupColor(group.id);
    heading.textContent = groupName(group.id) + '　寝床' + pos(nest) + (group.split ? '　独立準備中' : '');
    content.append(heading);
    for (const actor of members) {
      const card = button('', () => selectActor(actor.id), 'companion');
      card.dataset.actor = actor.id;
      const selected = actor.id === world.actor?.id;
      card.setAttribute('aria-pressed', String(selected));
      const text = el('span');
      const condition = el('small'), action = el('span', '', 'activity');
      text.append(el('strong', actorName(actor.id) + (selected ? '　観察中' : '')));
      const kin = relation(world.actor, actor);
      if (kin) text.append(el('span', kin, 'relation'));
      text.append(condition, action);
      card.append(portrait(actor), text);
      const view = actorView(world, actor);
      updates.push(() => {
        condition.textContent = status(world, actor);
        action.textContent = describeAction(view);
      });
      content.append(card);
    }
  }
  const update = () => { for (const refresh of updates) refresh(); };
  update();
  return update;
}

// 花色と行き先は眺めた当時の記録を使う。同じ場所に別の株が育つこともある。
export function flowerMemory(world, actor, visit, focus) {
  const date = tick => seasonInfo({ tick, config: world.config }).label + ' ' + dayInfo({ tick }).day + '日目';
  const first = date(visit.firstTick), last = date(visit.lastTick);
  const plant = world.flowers.find(here(visit));
  const place = !plant ? '咲いていた場所' : plant.id === visit.id ? '花の場所' : '今は別の株';
  const name = FLOWER_COLORS[visit.color.toLowerCase()];
  const title = name ? name + 'の花' : '小花';
  const card = button('', () => {
    const note = actorName(actor.id) + 'が' + title + 'を眺めた場所' + pos(visit);
    const current = world.flowers.find(here(visit));
    focus(visit, current && current.id !== visit.id ? note + '。今は別の株が育っています。' : note);
  }, 'flower-memory');
  card.dataset.flower = visit.id;
  const icon = el('canvas');
  paintFlower(icon, visit.color);
  icon.setAttribute('aria-hidden', 'true');
  const text = el('span');
  text.append(el('strong', title + '　' + visit.visits + '回'),
    el('small', first === last ? first : first + ' → ' + last),
    el('small', place + pos(visit)));
  card.append(icon, text, el('span', '訪ねる', 'visit-flower'));
  return card;
}

export function familyTree(world, content, { selectActor, open, focus }, id) {
  const all = [...world.characters, ...world.population.history];
  const current = all.find(item => item.id === id) ?? world.actor ?? all.at(-1);
  if (!current) return;
  const link = person => {
    const choice = button(actorName(person.id), () => open('memories', { kin: person.id }));
    choice.append(el('small', person.cause ? '光に還った日　' + dayInfo({ tick: person.deathTick }).day + '日目'
      : groupName(person.groupId) + ' · ' + stages[stageOf(person)]));
    return choice;
  };
  // 顔と一輪を描くのは、この子の親と子の分だけ。過去の一覧は文字でページ送りする。
  const relatives = people => {
    const links = el('div', '', 'kin-links');
    for (const person of people) {
      const choice = link(person);
      choice.dataset.kin = person.id;
      const image = el('span', '', 'kin-portrait');
      image.append(portrait(person));
      const flower = favoriteFlower(person);
      if (flower) {
        const icon = el('canvas', '', 'kin-flower');
        icon.setAttribute('aria-hidden', 'true');
        paintFlower(icon, flower.color);
        image.append(icon);
      }
      choice.prepend(image);
      links.append(choice);
    }
    return links;
  };
  const tree = el('section', '', 'kin-tree');
  const parents = current.parents.map(parent => all.find(item => item.id === parent));
  if (parents.length) tree.append(el('h3', '親'), relatives(parents), el('span', '│'));
  const card = el('article');
  const when = tick => dayInfo({ tick }).day + '日目';
  const joined = { founder: 'に暮らし始めた', visitor: 'にやって来た', birth: 'に生まれた' }[current.origin];
  card.append(portrait(current), el('h3', actorName(current.id) + ' · 第' + (current.generation + 1) + '世代'),
    el('p', when(current.bornTick) + joined + ' · ' + age(current)));
  if (current.cause) {
    card.append(el('p', when(current.deathTick) + 'に光に還った（' + causes[current.cause] + '）'),
      button('最後の場所を見る', () => focus(current, actorName(current.id) + 'の思い出')));
  } else card.append(button('この子を見る', () => selectActor(current.id)));
  const refreshRelay = showHabitRelay(world, card, current.id, open);
  const flower = favoriteFlower(current);
  if (flower) card.append(el('h3', 'お気に入りの一輪'), flowerMemory(world, current, flower, focus));
  const refreshJourney = showSeedJourney(world, card, current, focus);
  const refreshHabits = showFamilyHabits(world, card, current, { open, focus });
  card.append(nature(current, parents));
  tree.append(card);
  const children = all.filter(actor => actor.parents.includes(current.id)).sort((a, b) => a.id - b.id);
  if (children.length) tree.append(el('span', '│'), el('h3', '子ども'), relatives(children));
  content.append(tree);
  const past = world.population.history;
  if (past.length) {
    const records = el('details');
    records.append(el('summary', '光に還った仲間たち（' + past.length + '匹）'));
    let index = past.length;
    const more = button('前の記録を見る', batch);
    records.append(more);
    function batch() {
      const start = Math.max(0, index - 12);
      while (index > start) more.before(link(past[--index]));
      more.hidden = !index;
    }
    batch();
    content.append(records);
  }
  return () => {
    // 観察中の子とは別の家系を読んでいる間にも、運び手が光に還ることがある。
    if (!current.cause && !world.characters.includes(current)) return open('memories', { kin: current.id });
    refreshRelay();
    refreshJourney();
    refreshHabits?.();
  };
}
