import { hashString } from '../core/random.js';
import { recordEventAt } from '../simulation/events.js';
import { distance, tileAt } from '../simulation/spatial.js';
import { dayInfo } from '../simulation/time.js';
import { leaveFlowerGlow } from '../simulation/flower-glow.js';
import { currentVisit, rememberFlower, validFlowerMemory } from './flower-memory.js';
import { flowerAtStop } from './walks.js';

const habits = {
  hop: ['飛び石の最後に、ぴょん', '飛び石の最後に、高くぴょーん'],
  fruit: ['食べる前に実をじっと見つめる', '食べる前に実を二度持ち上げる'],
  pillow: ['眠る前に枕をぽん', '眠る前に枕をぽんぽん'],
  bow: ['お花にぺこりとごあいさつ', 'お花に二度おじぎ'],
};

export const DREAMS = {
  butterfly: '大きな蝶に乗って空を飛ぶ夢',
  play: '光の玉と遊ぶ夢',
  flower: '大きなお花に包まれる夢',
  fruit: '大きな木の実をひとりじめする夢',
};

// 実際に本人が体験した出来事だけを候補にする。次の睡眠まで印象の強い方を覚えておく。
const subjects = {
  butterfly: 'butterfly', play: 'play', 'chase-firefly': 'play',
  'light-gift': 'flower', 'stroll-return': 'flower', plant: 'flower', meal: 'fruit',
};
const dreamPriority = ['fruit', 'flower', 'play', 'butterfly'];
const feelings = {
  'nest-build': 'proud', 'nest-furnish': 'proud', 'joint-repair': 'proud', plant: 'proud',
  'treasure-found': 'surprise', 'treasure-home': 'proud', 'bird-watch': 'surprise',
  play: 'joy', butterfly: 'joy', 'chase-firefly': 'joy',
};
const reactions = {
  pet: 'shy', gift: 'joy', play: 'joy', invite: 'joy', call: 'surprise', notice: 'surprise',
  sprout: 'proud', 'return-gift': 'proud',
};
const feelingTicks = 12;
const gestureTicks = kind => kind === 'hop' ? 4 : 8;

export function initializePersonality(world) {
  world.personality = {
    practice: { hop: 0, fruit: 0, pillow: 0, bow: 0 },
    gesture: null, feeling: null, impression: null, dream: null,
  };
}

// 性格とたねが同じなら、覚える早さとしぐさの調子は何度再開しても同じ。
export function habitStyle(world, kind) {
  const actor = world.actor ?? world.characters?.[0];
  const identity = [world.config.seed, world.config.personality, kind];
  if (actor && actor.origin !== 'founder') identity.push(actor.id);
  const hash = hashString(JSON.stringify(identity));
  const double = Boolean(hash >>> 31);
  return { double, label: habits[kind][Number(double)], threshold: 2 + (hash & 0x7fffffff) % 3 };
}

export function learnedHabits(world) {
  return Object.keys(habits).filter(kind => world.personality.practice[kind] >= habitStyle(world, kind).threshold);
}

function practice(world, kind) {
  const { practice, gesture } = world.personality;
  const { threshold, label, double } = habitStyle(world, kind);
  if (practice[kind] < threshold) {
    practice[kind]++;
    if (practice[kind] < threshold) return;
    recordEventAt(world, 'habit', '小さな癖を発見！　' + label + '。', world.character);
  }
  if (!gesture || gesture.kind !== kind) world.personality.gesture = { kind, tick: world.tick, double };
}

function inScene(world, kind) {
  const c = world.character;
  switch (kind) {
    case 'fruit': return c.action === 'eat' && c.carrying === 'fruit';
    case 'pillow': return c.action === 'sleep' && distance(c, world.nest) === 0 && world.nest.furnishings?.pillow > 0;
    case 'bow': return c.action === 'inspect' && c.inspectKind === 'flower'
      && world.flowers.some(f => f.id === c.inspectFlowerId && f.phase === 'bloom');
    case 'hop': return c.action !== 'sleep' && c.action !== 'eat';
    default: return false;
  }
}

function remember(p, subject) {
  if (dreamPriority.indexOf(subject) > dreamPriority.indexOf(p.impression)) {
    p.impression = subject;
  }
}

export function updatePersonality(world, moved) {
  const { personality: p, character: c, tick, diary } = world;
  const g = p.gesture;
  if (g && (tick - g.tick >= gestureTicks(g.kind) || !inScene(world, g.kind))) p.gesture = null;
  if (p.feeling?.until <= tick) p.feeling = null;
  if (moved) leaveFlowerGlow(world);
  // 到着時の歩行補間を待ち、同じ行動については一度だけ数える。
  if (moved && inScene(world, 'hop') && tileAt(world, c.previousX, c.previousY).stone && !tileAt(world, c.x, c.y).stone) {
    practice(world, 'hop');
  }
  if (c.actionTicks === 3) {
    if (inScene(world, 'fruit')) practice(world, 'fruit');
    else if (inScene(world, 'pillow')) practice(world, 'pillow');
    else if (inScene(world, 'bow')) {
      practice(world, 'bow');
      if (world.simulationVersion >= 48) rememberFlower(world, world.flowers.find(f => f.id === c.inspectFlowerId));
      remember(p, 'flower');
    } else if (world.simulationVersion >= 48 && c.action === 'social' && world.social.task?.kind === 'stroll') {
      const flower = flowerAtStop(world);
      if (flower) {
        rememberFlower(world, flower);
        remember(p, 'flower');
      }
    }
  }
  // 食べ終えたその場ですぐ眠ることもあるので、入眠判定より先に当日の体験を拾う。
  for (let i = diary.length - 1; i >= 0 && diary[i].tick === tick; i--) {
    if (diary[i].actorId !== undefined && diary[i].actorId !== (world.actor ?? world.characters?.[0])?.id) continue;
    if (world.characters?.length > 1 && diary[i].actorId === undefined) continue;
    const type = diary[i].type;
    if (Object.hasOwn(subjects, type)) remember(p, subjects[type]);
    if (Object.hasOwn(feelings, type)) p.feeling = { kind: feelings[type], until: tick + feelingTicks };
  }
  if (c.action === 'sleep') {
    p.feeling = null;
    if (c.actionTicks === 1) {
      delete p.flowerGlow;
      p.dream = p.impression;
      p.impression = null;
    }
    if (c.actionTicks === 12 && p.dream) {
      recordEventAt(world, 'dream', DREAMS[p.dream] + 'を見たよ。', c);
    }
    return;
  }
  if (p.dream) delete p.flowerDreamColor;
  p.dream = null;
}

export function currentDream(world) {
  const c = world.character;
  return c?.action === 'sleep' && c.actionTicks >= 12 ? world.personality?.dream : null;
}

export function emotion(world) {
  const { personality: p, character: c, social } = world;
  if (!p || ['sleep', 'eat', 'chop', 'gather', 'nestWork', 'build', 'shareLight', 'shake'].includes(c.action)) return null;
  const reaction = reactions[social?.response?.kind];
  if (reaction) return reaction;
  if (currentVisit(world)?.visits > 1) return 'joy';
  if (world.treasures?.viewing || social?.task?.kind === 'play') return 'joy';
  if (p.feeling) return p.feeling.kind;
  if (c.hunger >= 75) return 'sad';
  if (c.energy < 28 || (c.intent === 'sleep' && dayInfo(world).phase === '夜')) return 'sleepy';
  return null;
}

export function validPersonality(world) {
  const p = world.personality;
  if (!p?.practice || !validFlowerMemory(world)) return false;
  for (const kind of Object.keys(habits)) {
    const count = p.practice[kind];
    if (!Number.isInteger(count) || count < 0 || count > habitStyle(world, kind).threshold) return false;
  }
  const { gesture: g, feeling, dream, impression } = p;
  if (g !== null) {
    if (typeof g?.kind !== 'string' || !Object.hasOwn(habits, g.kind) || !Number.isSafeInteger(g.tick) || g.tick < 0 || g.tick > world.tick
      || world.tick - g.tick >= gestureTicks(g.kind) || !inScene(world, g.kind)) return false;
    const style = habitStyle(world, g.kind);
    if (g.double !== style.double || p.practice[g.kind] !== style.threshold) return false;
  }
  if (feeling !== null && (!Object.values(feelings).includes(feeling?.kind)
    || !Number.isSafeInteger(feeling.until) || feeling.until <= world.tick || feeling.until > world.tick + feelingTicks)) return false;
  return (dream === null || (dreamPriority.includes(dream) && world.character.action === 'sleep' && impression === null))
    && (impression === null || dreamPriority.includes(impression));
}
