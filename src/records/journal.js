import { DAYS_PER_SEASON, ENVIRONMENT_INTERVAL, TICKS_PER_DAY } from '../core/config.js';
import { tileAt, distance } from '../simulation/spatial.js';
import { recordEvent } from '../simulation/events.js';
import { seasonInfo } from '../simulation/time.js';
import { actorName, actorView, residents } from '../simulation/actors.js';
import { react, witnessBloom } from '../character/social.js';
import { completeTraits, registerFamily, stockWildSeed } from '../progression/lineage.js';
import { post, multiplier, micro } from '../progression/economy.js';

const seasonTicks = DAYS_PER_SEASON * TICKS_PER_DAY;
const xy = ({ x, y }) => ({ x, y });

export function wishChoices(world) {
  const choices = [];
  const shade = world.flowers.find(f => tileAt(world, f.x, f.y).shade > 0.2);
  const shore = world.flowers.find(f => tileAt(world, f.x, f.y).shore);
  const flower = world.flowers.find(f => f.phase !== 'bloom');
  if (flower) choices.push({ id: 'bloom', text: 'このお花が咲くところを見たいな', ...xy(flower), flowerId: flower.id });
  if (shade) choices.push({ id: 'shade', text: '木陰にも花が咲くかな', ...xy(shade), flowerId: shade.id });
  if (shore) choices.push({ id: 'shore', text: '水辺の花を見てみたいな', ...xy(shore), flowerId: shore.id });
  if (world.flowers.length) choices.push({ id: 'pollen', text: '蝶にお花を見つけてほしいな', ...xy(world.flowers[0]) });
  if (world.trees.length) choices.push({ id: 'meal', text: '雨の日も実を濡らさずに運びたいな', ...xy(world.nest) });
  choices.push({ id: 'home', text: '寝床を一緒に直したいな', ...xy(world.nest) });
  return choices;
}

export function offerWishes(world, skip) {
  const p = world.progress;
  const choices = wishChoices(world);
  p.wishes = p.wishes.filter(item => item.id !== skip && (item.flowerId == null
    || world.flowers.some(f => f.id === item.flowerId)));
  for (const choice of choices) {
    if (p.wishes.length >= 2) break;
    if (choice.id !== skip && !p.wishes.some(item => item.id === choice.id)) {
      p.wishes.push({ ...choice, status: 'open', hint: '', since: world.tick });
    }
  }
}

function resolveWish(world, id, subject) {
  const wish = world.progress.wishes.find(item => item.status === 'accept' && item.id === id);
  if (!wish || (wish.flowerId != null && wish.flowerId !== subject.id)) return;
  const point = xy(subject);
  if (world.social) {
    world.social.discovery = { ...point, flowerId: subject.id ?? null };
    if (distance(world.character, point) <= 5) react(world, 'notice', 12);
  }
  recordEvent(world, 'wish', 'かなったよ！「' + wish.text + '」', { ...point, important: true, photo: true });
  offerWishes(world, id);
}

function rememberJourney(world, flower, color) {
  const { actorId } = flower.journey;
  const carrier = world.characters.find(a => a.id === actorId)
    ?? world.population.history.find(a => a.id === actorId);
  const bloom = { ...xy(flower), flowerId: flower.id };
  carrier.seedBloom = { ...flower.journey, ...bloom, color, bloomTick: world.tick };
  recordEvent(world, 'seed-bloom', actorName(actorId) + 'の毛にくっついて旅した種から、花が咲いた。',
    { ...bloom, actorId, color });
}

function celebrateBloom(world, flower) {
  const p = world.progress;
  const family = registerFamily(world, flower);
  const ground = tileAt(world, flower.x, flower.y);
  const heritage = completeTraits(flower.heritage);
  if (!flower.bloomed) {
    flower.bloomed = true;
    post(p, '初めての開花', 3n * multiplier(p.cycles));
    if (flower.journey) rememberJourney(world, flower, heritage.color);
  }
  if (flower.cycleSeen !== family.cycles) {
    family.blooms++;
    flower.cycleSeen = family.cycles;
  }
  if (!family.seen) {
    family.seen = true;
    p.unlocked.cross = Object.values(p.families).filter(item => item.seen).length >= 2;
  }
  family.generation = heritage.generation;
  family.parents = flower.parents ?? [];
  const color = heritage.color;
  world.records.colors[heritage.family] = color;
  for (const area of p.seasonal) if (distance(area, flower) <= 3) area.color = color;
  if (ground.shade > 0.2 && !family.achievements.includes('木陰で開花')) family.achievements.push('木陰で開花');
  if (ground.moisture < 0.3 && !family.achievements.includes('乾いた土地に定着')) family.achievements.push('乾いた土地に定着');
  p.unlocked.bloom = true;
  if (heritage.generation > 0) p.unlocked.child = true;
  if (flower.firstGift) {
    p.tutorial = 'done';
    recordEvent(world, 'first-garden-flower', '最初にまいたお花が咲いた！', {
      ...xy(flower), flowerId: flower.id, important: true, photo: true,
    });
  }
  for (const actor of residents(world)) witnessBloom(actorView(world, actor), flower);
  delete flower.firstGift;
  resolveWish(world, 'bloom', flower);
  if (ground.shade > 0.2) resolveWish(world, 'shade', flower);
  if (ground.shore) resolveWish(world, 'shore', flower);
}

function creditEvent(world, event) {
  const p = world.progress;
  switch (event.type) {
    case 'bloom': {
      const flower = world.flowers.find(item => item.id === event.flowerId);
      if (flower?.heritage) celebrateBloom(world, flower);
      break;
    }
    case 'growth': post(p, '果樹の成熟', micro(8)); break;
    case 'light-gift': post(p, '光のおすそ分け', micro(2)); break;
    case 'firefly': post(p, '蛍', micro(1)); break;
    case 'pollination': {
      const flower = world.flowers.find(item => item.id === event.flowerId);
      if (!flower?.heritage || flower.paidDay === p.day) break;
      flower.paidDay = p.day;
      post(p, '蝶の受粉', multiplier(p.cycles));
      const family = registerFamily(world, flower);
      if (!family.achievements.includes('蝶の受粉')) family.achievements.push('蝶の受粉');
      resolveWish(world, 'pollen', flower);
      break;
    }
    case 'meal':
      if (world.actor?.rainTrip && !world.actor.wetFruit) resolveWish(world, 'meal', world.character);
      break;
    case 'joint-repair': resolveWish(world, 'home', world.nest); break;
  }
}

function seasonCard(world) {
  const { records, progress: p } = world;
  const previous = seasonInfo({ tick: world.tick - 1, config: world.config });
  const mostVisited = Object.entries(records.visits).sort((a, b) => b[1] - a[1])[0];
  const color = records.colors[mostVisited?.[0]] ?? Object.values(records.colors)[0] ?? '#ffefa1';
  const count = Object.keys(records.colors).length;
  const text = previous.year + '年目の' + previous.label + '。' + (count ? count + '系統のお花が咲いたよ。' : 'この庭で過ごした季節。');
  recordEvent(world, 'season', text, { ...xy(world.character ?? world.nest), photo: true, color, areas: p.seasonal.slice(-24) });
  records.visits = {};
  records.colors = {};
  p.seasonal = [];
  stockWildSeed(world, Math.floor(world.tick / seasonTicks));
}

function updateHints(world) {
  const p = world.progress;
  offerWishes(world);
  for (const wish of p.wishes) {
    if (world.tick - wish.since < 3 * TICKS_PER_DAY) continue;
    const tile = tileAt(world, wish.x, wish.y);
    if (!p.seeds.length) wish.hint = '季節が変わると種箱に野生の種が届きます';
    else if (tile.moisture < 0.3) wish.hint = 'このあたりは水分が少なめです';
    else if (tile.shade > 0.5) wish.hint = 'このあたりは日陰です。光を注いでみましょう';
    else if (tile.puddle > 0.3) wish.hint = '水がたまっています';
    else if (tile.wear > 0.5) wish.hint = 'よく踏まれる場所です';
    else wish.hint = '';
  }
}

// 風化した旧居も引っ越し時の記録からたどる。花色や系統だけで親株を推測しない。
function noticeGiftChild(world) {
  const { character, records, social } = world;
  if (character.action === 'sleep' || !world.stats.nestMoves || !social.history.gift.days) return;
  for (const flower of world.flowers) {
    const motherId = flower.parents?.[0];
    if (flower.phase !== 'bloom' || motherId == null || distance(character, flower) > 2) continue;
    const memories = records.memories;
    const personal = entry => entry.actorId == null || entry.actorId === world.actor?.id;
    const gift = memories.find(entry => entry.type === 'gift' && personal(entry)
      && entry.flowerId === motherId
      && entry.family === flower.heritage.family);
    if (!gift || memories.some(entry => entry.type === 'home-flower' && personal(entry) && entry.flowerId === flower.id)) continue;
    const move = memories.find(entry => entry.type === 'nest-move' && personal(entry) && entry.id > gift.id
      && entry.flowerId === motherId && entry.previousNest && distance(entry.previousNest, flower) <= 2);
    if (!move) continue;
    react(world, 'notice', 12);
    recordEvent(world, 'home-flower', '前のおうちのそばに、もらったお花の子が咲いてたよ。', {
      ...xy(flower), flowerId: flower.id, parents: flower.parents, family: gift.family,
      previousNest: xy(move.previousNest), important: true, photo: true,
    });
    break;
  }
}

function updateResidentRecords(world) {
  const { records, character: c } = world;
  const p = world.actor ?? world.progress;
  if (c.carrying !== 'fruit') {
    p.rainTrip = false;
    p.wetFruit = false;
  } else if (world.weather === 'rain') {
    p.rainTrip = true;
    const tile = tileAt(world, c.x, c.y);
    if (tile.shade < 0.45 && distance(world.nest, c) > 0) p.wetFruit = true;
  }
  if (world.tick % ENVIRONMENT_INTERVAL) return;
  noticeGiftChild(world);
  if (c.action === 'inspect' && c.inspectFlowerId != null) {
    const subject = world.flowers.find(f => f.id === c.inspectFlowerId);
    if (subject?.heritage && subject.phase === 'bloom') {
      const key = subject.heritage.family;
      records.visits[key] = (records.visits[key] ?? 0) + 1;
      if (subject.heritage.color) records.colors[key] = subject.heritage.color;
    }
  }
}

export function settleEvents(world) {
  const { records } = world;
  for (const event of records.pending) {
    if (event.id <= records.processed) continue;
    const actor = event.actorId == null ? null : world.characters?.find(a => a.id === event.actorId);
    creditEvent(actorView(world, actor), event);
  }
  records.pending.length = 0;
  records.processed = records.nextId - 1;
  for (const actor of residents(world)) updateResidentRecords(actorView(world, actor));
  if (!(world.tick % seasonTicks)) seasonCard(world);
  if (!(world.tick % TICKS_PER_DAY)) updateHints(world);
}
