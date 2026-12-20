import { TICKS_PER_DAY } from '../core/config.js';
import { actorView, distanceToHome, residents } from '../simulation/actors.js';
import { socialAction } from '../character/social.js';
import { distance, tileAt, tileIndex } from '../simulation/spatial.js';
import { recordEvent } from '../simulation/events.js';
import { care, TOOLS, failure } from './care.js';
import { configure, purchase, POWERS, validRule } from './automation.js';
import { micro, post, startDay } from './economy.js';
import { addToBox, inheritFlower, TRAITS } from './lineage.js';
import { offerWishes } from '../records/journal.js';

const interaction = ['call', 'pet', 'play', 'gift', 'suggest', 'supply', 'rest'];
const actions = [...Object.keys(TOOLS), ...interaction, 'inspect', 'buy', 'collect', 'rule', 'protect',
  'name', 'inherit', 'pin', 'wish', 'firefly', 'season', 'skip'];
const success = { ok: true, cost: 0 };
const xy = ({ x, y }) => ({ x, y });

function flowerAction(world, op, apply) {
  const p = world.progress;
  const kind = op.type === 'protect' ? op.kind ?? 'flower' : 'flower';
  const plants = kind === 'tree' ? world.trees : kind === 'bush' ? world.bushes : kind === 'flower' ? world.flowers : [];
  const item = plants.find(plant => plant.id === op.id);
  if (!item) return failure('この株はもうここにはありません');
  if (op.type === 'protect') {
    if (apply) item.protected = !item.protected;
    return { ...success, text: item.protected ? 'この株を大切に守ります' : '保護を解除しました' };
  }
  if (!p.powers.inherit) return failure('光の力で種の継承を解放してください');
  if (item.protected || item.early) return failure('大切に守っている株です');
  const family = p.families[item.heritage.family];
  if (!TRAITS.includes(op.trait) || item.heritage[op.trait] == null) return failure('引き継ぐ特徴を一つ選んでください');
  if (!family || family.blooms < 5) return failure('この系統で5株の開花を見届けよう');
  if (!p.seeds.some(seed => seed.kind === 'flower' && seed.heritage.family === item.heritage.family)) {
    return failure('この系統の種を先に確保してください');
  }
  if (apply) inheritFlower(world, item, op.trait);
  return { ...success, text: '記念の種が種箱に入りました' };
}

function collect(world, op, apply) {
  if (!world.progress.unlocked.bloom) return failure('初めての開花を待ってね');
  const tree = op.kind === 'tree';
  const list = tree ? world.seeds : world.flowerSeeds;
  const seed = tree ? list[op.id] : list.find(item => item.id === op.id);
  if (!seed?.heritage || seed.flight || seed.firstGift || seed.plantedBy || seed.wild
    || (op.x !== undefined && distance(op, seed) !== 0)
    || (op.source && (distance(op.source, seed) !== 0 || seed.heritage.family !== op.source.family))
    || (!tree && residents(world).some(a => a.social.task?.seedId === seed.id))) return failure('地面に落ちた種を選んでください');
  if (apply) {
    list.splice(list.indexOf(seed), 1);
    addToBox(world, seed, tree ? 'tree' : 'flower');
  }
  return { ...success, targets: [xy(seed)], text: '種を1粒、種箱に入れました' };
}

function recordAction(world, op, apply) {
  const p = world.progress;
  if (op.type === 'pin') {
    const records = world.records;
    const index = records.memories.findIndex(event => event.id === op.id);
    const entry = world.diary.find(event => event.id === op.id) ?? records.memories[index];
    if (!entry || entry.important) return failure('大切な思い出はいつでも読み返せます');
    if (apply) {
      if (index < 0) records.memories.push({ ...entry });
      else records.memories.splice(index, 1);
    }
    return success;
  }
  if (op.type === 'name') {
    const family = Object.hasOwn(p.families, op.family) && p.families[op.family];
    if (!family || typeof op.name !== 'string' || !op.name.trim() || op.name.length > 32) return failure('名前を32文字以内で付けてください');
    if (apply) family.name = op.name.trim();
    return success;
  }
  const wish = p.wishes.find(item => item.id === op.id);
  if (!wish || !['accept', 'hold', 'next'].includes(op.choice)) return failure('希望を選び直してください');
  if (apply) {
    if (op.choice === 'next') offerWishes(world, op.id);
    else {
      wish.status = op.choice;
      wish.since = world.tick;
    }
  }
  return success;
}

function seasonalLight(world, op, apply) {
  const p = world.progress;
  if (!Number.isInteger(op.x) || !Number.isInteger(op.y) || !tileAt(world, op.x, op.y)
    || !Number.isSafeInteger(op.count) || op.count <= 0) return failure('区画と口数を指定してください');
  const cost = 100n * BigInt(op.count);
  if (micro(cost) > BigInt(p.balance)) return failure('光が足りません');
  if (apply) {
    post(p, '季節の光', -micro(cost));
    p.seasonalTotal = String(BigInt(p.seasonalTotal) + BigInt(op.count));
    let area = p.seasonal.find(item => distance(item, op) === 0);
    if (!area) {
      const color = Object.values(world.records.colors).at(-1) ?? '#ffe393';
      area = { ...xy(op), count: '0', color };
      p.seasonal.push(area);
    }
    area.count = String(BigInt(area.count) + BigInt(op.count));
  }
  return { ok: true, cost: Number(cost), targets: [xy(op)] };
}

function operate(world, op, apply) {
  const p = world.progress;
  if (!op || !actions.includes(op.type)) return failure('操作を選んでください');
  if (Object.hasOwn(TOOLS, op.type)) return care(world, op, apply);
  if (interaction.includes(op.type)) {
    if (['supply', 'gift'].includes(op.type) && !p.unlocked.nest) return failure('寝床を調べてみよう');
    const actor = op.actorId === undefined ? world.actor ?? world.characters[0]
      : world.characters.find(a => a.id === op.actorId);
    if (!actor) return failure('その子はもう庭にいません');
    const result = socialAction(actorView(world, actor), op, apply);
    if (result.ok && apply && op.type === 'gift') p.saveTick = world.tick;
    return result;
  }
  switch (op.type) {
    case 'inspect': {
      const tile = tileAt(world, op.x, op.y);
      if (!tile || !Number.isInteger(op.x) || !Number.isInteger(op.y)) return failure('庭の中を選んでください');
      if (apply) {
        if (!distanceToHome(world, op)) p.unlocked.nest = true;
        if (tile.puddle > 0) p.unlocked.puddle = true;
      }
      return success;
    }
    case 'skip':
      if (apply) p.tutorial = 'done';
      return success;
    case 'firefly': {
      const night = Math.floor(world.tick / TICKS_PER_DAY);
      const visited = p.night === night ? p.fireflies : [];
      const visitor = world.fireflies.find(item => item.id === op.id && item.phase === 'glow');
      if (!visitor || visited.includes(op.id) || visited.length >= 5) return failure('この光はもう集めました');
      if (apply) {
        p.night = night;
        p.fireflies = [...visited, op.id];
        recordEvent(world, 'firefly', '蛍の光をひとつ集めた。', { x: Math.round(visitor.x), y: Math.round(visitor.y) });
      }
      return success;
    }
    case 'buy': return purchase(world, op.key, apply);
    case 'rule': return configure(world, op.slot, op.rule, apply);
    case 'collect': return collect(world, op, apply);
    case 'inherit':
    case 'protect': return flowerAction(world, op, apply);
    case 'season': return seasonalLight(world, op, apply);
    default: return recordAction(world, op, apply);
  }
}

export function previewOperation(world, op) {
  return operate(world, op, false);
}

export function enqueueOperation(world, op) {
  const preview = previewOperation(world, op);
  if (!preview.ok) return preview;
  const p = world.progress;
  const data = structuredClone(Object.fromEntries(Object.entries(op).filter(([, value]) => value !== undefined)));
  if (interaction.includes(op.type)) data.actorId ??= (world.actor ?? world.characters[0]).id;
  if (preview.materials) data.materials = structuredClone(preview.materials);
  if (op.type === 'collect' && op.kind === 'tree') {
    const source = world.seeds[op.id];
    data.source = { ...xy(source), family: source.heritage.family };
  }
  const seq = p.nextSeq++;
  p.queue.push({ seq, tick: world.tick + 1, op: data });
  return { ...preview, seq };
}

export function validQueue(world) {
  const p = world.progress;
  const point = item => item && Number.isInteger(item.x) && Number.isInteger(item.y) && !!tileAt(world, item.x, item.y);
  const id = value => Number.isSafeInteger(value) && value >= 0;
  return p.queue.every((item, index) => {
    if (item?.tick !== world.tick + 1 || item.seq !== p.nextSeq - p.queue.length + index
      || item.seq <= 0 || !actions.includes(item.op?.type)) return false;
    const op = item.op;
    if (op.limitToPreviousMap !== undefined && (op.limitToPreviousMap !== true || !op.area)) return false;
    if (interaction.includes(op.type) && (!id(op.actorId) || !op.actorId || op.actorId >= world.population.nextId)) return false;
    switch (op.type) {
      case 'pinwheel': case 'mobile': {
        const { twig, leaf } = op.materials ?? {};
        return point(op) && point(twig) && point(leaf) && id(leaf.id) && ['tree', 'bush'].includes(leaf.source);
      }
      case 'water': case 'dry': case 'path': case 'soil': case 'stone':
      case 'supply': case 'suggest': case 'rest': case 'inspect': return point(op);
      case 'light': return op.id === undefined ? point(op) : id(op.id);
      case 'sow': return point(op) && id(op.id);
      case 'move': return point(op) && point(op.to) && ['fruit', 'twig'].includes(op.kind);
      case 'wind': return ['N', 'E', 'S', 'W'].includes(op.direction);
      case 'pollinate': return id(op.id) && id(op.fatherId);
      case 'buy': return Object.hasOwn(POWERS, op.key);
      case 'rule': return id(op.slot) && op.slot < 3 && (op.rule === null || validRule(world, op.rule));
      case 'name': return id(op.family) && typeof op.name === 'string' && !!op.name.trim();
      case 'wish': return typeof op.id === 'string' && ['accept', 'hold', 'next'].includes(op.choice);
      case 'season': return point(op) && id(op.count) && op.count > 0;
      case 'inherit': return id(op.id) && TRAITS.includes(op.trait);
      case 'protect': return id(op.id) && ['flower', 'bush', 'tree'].includes(op.kind ?? 'flower');
      case 'gift': case 'collect': case 'pin': case 'firefly': return id(op.id);
      default: return true;
    }
  });
}

export function applyOperations(world) {
  const p = world.progress;
  startDay(world);
  const occupied = new Set();
  while (p.queue.length && p.queue[0].tick <= world.tick) {
    const { seq, op } = p.queue.shift();
    const result = operate(world, op, true);
    p.lastResult = { ...result, seq };
    if (result.ok && Object.hasOwn(TOOLS, op.type)) {
      for (const { x, y } of result.targets) occupied.add(tileIndex(world, x, y));
    }
  }
  return occupied;
}
