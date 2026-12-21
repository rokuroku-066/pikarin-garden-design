import { dayInfo, seasonInfo } from '../simulation/time.js';
import { socialSummary } from '../character/social.js';
import { button, el, pos, row } from './elements.js';
import { download } from './backup.js';
import { actorName } from '../simulation/actors.js';
import { familyTree } from './companions.js';
import { flowerMemory } from './flower-album.js';
import { showFamilyHabits } from './family-habits.js';
import { showSeedJourney } from './seed-journey.js';
import { showTreasureAlbum } from './treasure-album.js';
import { showStories } from './story-album.js';
import { compareYear } from './year-photos.js';

function table(headings, entries) {
  const table = el('table');
  const header = table.createTHead().insertRow();
  for (const title of headings) header.append(el('th', title));
  const body = table.createTBody();
  for (const values of entries) {
    const line = body.insertRow();
    for (const value of values) line.insertCell().textContent = value;
  }
  return table;
}

function favorites(world, content, focus) {
  const { recent, previous, favorites } = socialSummary(world);
  const refresh = showSeedJourney(world, content, world.actor, focus);
  const visits = world.actor.personality.flowerVisits ?? [];
  content.append(el('h3', actorName(world.actor.id) + 'が覚えている花'));
  if (!visits.length) content.append(el('p', '咲いた花を眺めると、ここに花の色と場所が残ります。'));
  for (const visit of visits.toReversed()) content.append(flowerMemory(world, world.actor, visit, focus));
  content.append(el('h3', 'ぴかりんの好きなもの'));
  if (!favorites.length) content.append(el('p', 'よく選ぶ場所や遊びを見つけたら、ここに記録します。'));
  for (const choice of favorites) {
    content.append(button(choice.label + '　' + choice.count + '回', () => focus(choice, choice.label)));
  }
  content.append(el('h3', '起きていた時間の使いみち'));
  const values = span => span.awake ? [span.percent + '%', span.forageSteps + '歩', span.chases + '回'] : ['―', '―', '―'];
  content.append(table(['期間', '余暇', '採食', '蝶を追う'], [
    ['直近6日', ...values(recent)], ['その前の6日', ...values(previous)],
  ]));
  return refresh;
}

function keepsakes(world, content, actions) {
  const refreshAlbum = showTreasureAlbum(world, content, actions.focus);
  const refreshHabits = showFamilyHabits(world, content, world.actor, actions, true);
  return () => {
    refreshAlbum();
    refreshHabits();
  };
}

function genealogy(world, content, { focus, queue }) {
  for (const [id, family] of Object.entries(world.progress.families)) {
    const item = el('details');
    const name = Object.assign(el('input'), { type: 'text', value: family.name, maxLength: 32 });
    name.setAttribute('aria-label', '系統の名前');
    item.append(el('summary', family.name + '　開花 ' + family.blooms + ' 株'),
      row(name, button('名付ける', () => queue({ type: 'name', family: Number(id), name: name.value.trim() }))),
      el('p', '第' + family.generation + '世代'));
    if (family.first) item.append(button('最初の場所' + pos(family.first), () => focus(family.first, family.name)));
    if (family.parents.length) item.append(el('p', '親株 ' + family.parents.join('・')));
    if (family.achievements.length) item.append(el('p', family.achievements.join('、')));
    const plants = world.flowers.filter(flower => flower.heritage?.family === Number(id));
    for (const plant of plants) {
      const parents = plant.parents?.length ? '　親 ' + plant.parents.join('・') : '';
      item.append(button('株 ' + plant.id + '　第' + plant.heritage.generation + '世代' + parents,
        () => focus(plant, family.name)));
    }
    content.append(item);
  }
}

async function showPhoto(session, entry, holder) {
  const blob = await session.loadPhoto(entry.photoId);
  if (!holder.isConnected) return;
  if (!blob) {
    holder.append(el('p', '保存した画像が見つかりません。'));
    return;
  }
  const image = el('img');
  image.alt = entry.text;
  const url = URL.createObjectURL(blob);
  image.onload = image.onerror = () => URL.revokeObjectURL(url);
  image.src = url;
  holder.append(image, button('画像を保存', () => download(blob, '庭の思い出-' + entry.id + '.png')));
}

const pages = { diary: '今日のできごと', memories: 'ふたりの思い出', kin: '家系図', stories: '家族の物語', family: '庭の系譜',
  choices: '好きなもの', keepsakes: '癖と宝物', photos: '季節の一枚' };

export function memories(world, content, actions, page = 'diary') {
  const { session, focus, queue, open } = actions;
  const kin = page.kin;
  const story = page.story;
  if (kin != null) page = 'kin';
  if (story != null) page = 'stories';
  const tabs = row();
  for (const [key, label] of Object.entries(pages)) {
    const tab = button(label, () => open('memories', key));
    tab.setAttribute('aria-pressed', String(key === page));
    tabs.append(tab);
  }
  content.append(tabs);
  if (page === 'kin') return familyTree(world, content, actions, kin);
  if (page === 'stories') return showStories(world, content, actions, story);
  if (!world.actor && (page === 'choices' || page === 'keepsakes')) {
    content.append(el('p', '今は庭に住む仲間がいません。これまでの仲間は家系図で見られます。'));
    return;
  }
  if (page === 'keepsakes') return keepsakes(world, content, actions);
  if (page === 'choices') return favorites(world, content, focus);
  if (page === 'family') return genealogy(world, content, actions);
  const compare = page === 'photos' ? compareYear(world, content, actions) : undefined;
  const entries = page === 'diary' ? world.diary : world.records[page];
  if (!entries.length) content.append(el('p', 'ここにはまだ記録がありません。'));
  const pinned = new Set(world.records.memories.map(item => item.id));
  const list = el('div');
  const more = button('前の記録を見る', batch);
  let index = entries.length;
  content.append(list, more);
  function batch() {
    const limit = Math.max(index - 20, 0);
    while (index > limit) {
      const entry = entries[--index];
      const then = { tick: entry.type === 'season' ? entry.tick - 1 : entry.tick, config: world.config };
      const when = dayInfo(then);
      const record = el('article');
      const date = el('small', seasonInfo(then).label + '　' + when.day + '日目　' + when.phase
        + (entry.actorId ? '　' + actorName(entry.actorId) : ''));
      if (entry.color) {
        const swatch = el('span', '', 'flower-color');
        const color = entry.type === 'season' ? '季節の花の色' : entry.type === 'seed-bloom' ? '運んだ種の花色' : '眺めた花の色';
        swatch.title = color + ' ' + entry.color;
        swatch.style.backgroundColor = entry.color;
        date.prepend(swatch);
      }
      record.append(date, el('p', entry.text));
      if (entry.parents?.length) record.append(el('small', '親株 ' + entry.parents.join('・')));
      if (Number.isInteger(entry.x) && Number.isInteger(entry.y)) {
        record.append(button('場所を見る' + pos(entry), () => focus(entry, entry.text)));
      }
      if (entry.previousNest) {
        record.append(button('前の寝床' + pos(entry.previousNest), () => focus(entry.previousNest, entry.text)));
      }
      if (entry.type === 'seed-bloom' && entry.actorId) {
        record.append(button(entry.actorId + '号の家系図', () => open('memories', { kin: entry.actorId })));
      }
      if ((page === 'diary' || page === 'memories') && !entry.important) {
        record.append(button(pinned.has(entry.id) ? '固定を外す' : '固定する', () => queue({ type: 'pin', id: entry.id })));
      }
      list.append(record);
      if (page === 'photos') showPhoto(session, entry, record);
    }
    more.hidden = index === 0;
  }
  batch();
  return compare;
}
