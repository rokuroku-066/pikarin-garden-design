import { dayInfo, seasonInfo } from '../simulation/time.js';
import { socialSummary } from '../character/social.js';
import { TREASURE_NAMES } from '../character/treasures.js';
import { drawTreasure } from '../rendering/treasures.js';
import { multiplier, formatLight } from '../progression/economy.js';
import { button, el, pos, row, types } from './elements.js';
import { download } from './backup.js';
import { actorName } from '../simulation/actors.js';
import { familyTree } from './companions.js';
import { flowerMemory } from './flower-album.js';
import { showFamilyHabits } from './family-habits.js';
import { showSeedJourney } from './seed-journey.js';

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

export function ledger(world, content) {
  const { balance, total, cycles, today, yesterday, unlocked } = world.progress;
  content.append(el('p', '光のかけら　' + formatLight(balance, true), 'highlight'));
  if (!unlocked.bloom) {
    content.append(el('p', '小花が咲くと、今日と昨日の収支を比べられます。'));
    return;
  }
  const labels = new Set([...Object.keys(today), ...Object.keys(yesterday)]);
  const lines = [...labels].map(label => {
    const difference = BigInt(today[label] ?? 0) - BigInt(yesterday[label] ?? 0);
    return [label, formatLight(yesterday[label], true), formatLight(today[label], true), formatLight(difference, true)];
  });
  content.append(table(['内訳', '昨日', '今日', '前日差'], lines),
    el('p', '累計獲得　' + formatLight(total, true)),
    el('p', '継承 ' + cycles + ' 回　花と受粉の光 ×' + formatLight(multiplier(cycles), true)));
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
  const { focus } = actions;
  const { items, carrying } = world.treasures;
  const shelf = el('div', '', 'treasure-shelf');
  content.append(el('h3', 'ぴかりんの宝物'), shelf);
  for (const [kind, name] of Object.entries(TREASURE_NAMES)) {
    const item = carrying?.kind === kind ? carrying : items.find(entry => entry.kind === kind);
    if (!item) {
      const empty = el('div', '', 'treasure-space');
      empty.append(el('span', '？'), el('small', 'まだひみつ'));
      shelf.append(empty);
      continue;
    }
    const when = { tick: item.tick, config: world.config };
    const date = seasonInfo(when).label + ' ' + dayInfo(when).day + '日目';
    const spot = name + 'を拾った場所' + pos(item);
    const card = button('', () => focus(item, spot));
    card.setAttribute('aria-label', date + '　' + spot + 'を見る');
    const icon = el('canvas');
    icon.width = icon.height = 16;
    drawTreasure(icon.getContext('2d'), item, 8, 8);
    card.append(icon, el('span', name), el('small', date));
    shelf.append(card);
  }
  if (carrying) content.append(el('p', TREASURE_NAMES[carrying.kind] + 'を大切に持ち帰るところです。'));
  content.append(el('small', items.length || carrying ? '宝物を押すと、拾った場所を見に行けます。'
    : '草木や道ばたで見つけたものを、寝床のそばに並べます。'));
  if (items.length) content.append(button('寝床を見に行く', () => focus(world.nest, '宝物を飾った寝床')));
  return showFamilyHabits(world, content, world.actor, actions, true);
}

function genealogy(world, content, { focus, queue }) {
  if (!world.progress.unlocked.bloom) {
    content.append(el('p', '小花が咲くと系譜を開けます。'));
    return;
  }
  for (const [id, family] of Object.entries(world.progress.families)) {
    const item = el('details');
    const name = Object.assign(el('input'), { type: 'text', value: family.name, maxLength: 32 });
    name.setAttribute('aria-label', '系統の名前');
    item.append(el('summary', family.name + '　開花 ' + family.blooms + ' 株'),
      row(name, button('名付ける', () => queue({ type: 'name', family: Number(id), name: name.value.trim() }))),
      el('p', '第' + family.generation + '世代　継承 ' + family.cycles + ' 回'));
    if (family.first) item.append(button('最初の場所' + pos(family.first), () => focus(family.first, family.name)));
    if (family.parents.length) item.append(el('p', '親株 ' + family.parents.join('・')));
    if (family.achievements.length) item.append(el('p', family.achievements.join('、')));
    for (const record of family.history.toReversed()) {
      item.append(el('p', '第' + record.generation + '世代　株 ' + record.flowerId + ' から' +
        types[record.trait] + 'を継承　' + record.achievements.join('、')));
    }
    const plants = world.flowers.filter(flower => flower.heritage.family === Number(id));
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

const pages = { diary: '今日のできごと', memories: 'ふたりの思い出', kin: '家系図', family: '庭の系譜',
  choices: '好きなもの', keepsakes: '癖と宝物', photos: '季節の一枚' };

export function memories(world, content, actions, page = 'diary') {
  const { session, focus, queue, open } = actions;
  const kin = page.kin;
  if (kin != null) page = 'kin';
  const tabs = row();
  for (const [key, label] of Object.entries(pages)) {
    const tab = button(label, () => open('memories', key));
    tab.setAttribute('aria-pressed', String(key === page));
    tabs.append(tab);
  }
  content.append(tabs);
  if (page === 'kin') return familyTree(world, content, actions, kin);
  if (page === 'choices' || page === 'keepsakes') {
    if (!world.actor) {
      content.append(el('p', '今は庭に住む仲間がいません。これまでの仲間は家系図で見られます。'));
      return;
    }
    if (page === 'keepsakes') content.append(el('p', actorName(world.actor.id), 'highlight'));
  }
  if (page === 'keepsakes') return keepsakes(world, content, actions);
  if (page === 'choices') return favorites(world, content, focus);
  if (page === 'family') return genealogy(world, content, actions);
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
}
