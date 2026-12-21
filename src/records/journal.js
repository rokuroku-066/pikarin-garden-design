import { DAYS_PER_SEASON, ENVIRONMENT_INTERVAL, TICKS_PER_DAY } from '../core/config.js';
import { tileAt, distance } from '../simulation/spatial.js';
import { recordEvent } from '../simulation/events.js';
import { seasonInfo } from '../simulation/time.js';
import { actorName, actorView, residents } from '../simulation/actors.js';
import { react, witnessBloom } from '../character/social.js';
import { completeTraits, registerFamily } from '../progression/lineage.js';

const seasonTicks = DAYS_PER_SEASON * TICKS_PER_DAY;
const xy = ({ x, y }) => ({ x, y });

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
  const family = registerFamily(world, flower);
  const ground = tileAt(world, flower.x, flower.y);
  const heritage = completeTraits(flower.heritage);
  if (!flower.bloomed) {
    flower.bloomed = true;
    family.blooms++;
    if (flower.journey) rememberJourney(world, flower, heritage.color);
  }
  family.generation = heritage.generation;
  family.parents = flower.parents ?? [];
  const color = heritage.color;
  world.records.colors[heritage.family] = color;
  if (ground.shade > 0.2 && !family.achievements.includes('木陰で開花')) family.achievements.push('木陰で開花');
  if (ground.moisture < 0.3 && !family.achievements.includes('乾いた土地に定着')) family.achievements.push('乾いた土地に定着');
  for (const actor of residents(world)) witnessBloom(actorView(world, actor), flower);
}

function recordFlowerEvent(world, event) {
  const flower = world.flowers.find(item => item.id === event.flowerId);
  if (!flower?.heritage) return;
  if (event.type === 'bloom') celebrateBloom(world, flower);
  if (event.type === 'pollination') {
    const family = registerFamily(world, flower);
    if (!family.achievements.includes('蝶の受粉')) family.achievements.push('蝶の受粉');
  }
}

function seasonCard(world) {
  const { records } = world;
  const previous = seasonInfo({ tick: world.tick - 1, config: world.config });
  const mostVisited = Object.entries(records.visits).sort((a, b) => b[1] - a[1])[0];
  const color = records.colors[mostVisited?.[0]] ?? Object.values(records.colors)[0] ?? '#ffefa1';
  const count = Object.keys(records.colors).length;
  const text = previous.year + '年目の' + previous.label + '。' + (count ? count + '系統のお花が咲いたよ。' : 'この庭で過ごした季節。');
  recordEvent(world, 'season', text, { ...xy(world.character ?? world.nest), photo: true, color });
  records.visits = {};
  records.colors = {};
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
    recordEvent(world, 'home-flower', '前のおうちのそばに、花飾りとおそろいのお花の子が咲いてたよ。', {
      ...xy(flower), flowerId: flower.id, parents: flower.parents, family: gift.family,
      previousNest: xy(move.previousNest), important: true, photo: true,
    });
    break;
  }
}

function updateResidentRecords(world) {
  const { records, character: c } = world;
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
    recordFlowerEvent(world, event);
  }
  records.pending.length = 0;
  records.processed = records.nextId - 1;
  for (const actor of residents(world)) updateResidentRecords(actorView(world, actor));
  if (!(world.tick % seasonTicks)) seasonCard(world);
}
