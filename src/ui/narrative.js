import { friendScene } from '../simulation/friends.js';
import { isWarming } from '../simulation/campfire.js';
import { isSnowing } from '../simulation/seasons.js';
import { outingScene } from '../simulation/outings.js';
import { BUILDINGS, completedBuilding, constructionCaption } from '../simulation/settlements.js';
import { inventionCaption } from '../character/invention.js';
import { nearbyBuilding, USES } from '../simulation/gatherings.js';
import { distance } from '../simulation/spatial.js';
import { watchingBird } from '../simulation/birds.js';
import { familiarity } from '../character/experience.js';
import { sharedFlower, shelterPose } from '../character/shelter-pose.js';
import { flowerColorName } from '../core/color.js';
import { sunbathPose } from '../character/sunbath-pose.js';
import { lightSharingPose } from '../character/flower-light.js';
import { detourFlowerAtStop, flowerAtStop, scenery } from '../character/walks.js';
import { currentVisit } from '../character/flower-memory.js';
import { currentDream, DREAMS, habitStyle } from '../character/personality.js';
import { dreamNeighbor, dreamScene } from '../character/dreams.js';
import { watchingFamilyHabit } from '../character/family-habits.js';
import { greetings } from '../character/greeting.js';
import { familySunbaths } from '../character/family-sunbath.js';
import { parentApproach } from '../character/parent-approach.js';
import { relation } from '../records/kin.js';
import { treasureCaption } from '../character/treasures.js';
import { birthMoment } from './family-story.js';

const actions = { explore: 'あたりを見まわしています', forage: '木の実を採っています',
  stockForage: '蓄えるための実を採っています', storeFruit: '食料置き場に実を置いています',
  retrieveFruit: '蓄えた実を取り出しています',
  carry: '実を運んで、お食事の場所へ', eat: '木の実をいただきます', sleep: 'すやすや眠っています',
  sunbathe: 'ひかりを集めています', shelter: '雨宿りしながらひと休みしています', rest: 'ひと休みしています',
  chop: '寝床の材料にする木を伐っています', build: '寝床に材料を重ねています', relocate: '新しい寝床の場所を整えています',
  shake: '体の水滴を振り払っています' };
const destinations = { explore: '草地をあちこち、てくてく', forage: '覚えている実の木へ',
  stockForage: '実を蓄えに、近くの木へ', storeFruit: '実を運んで、食料置き場へ',
  retrieveFruit: '蓄えた実を取りに、食料置き場へ',
  carry: actions.carry,
  sleep: '寝床へ帰っています', sunbathe: '日当たりを探して歩いています', shelter: '雨をしのげる場所へ',
  chop: '寝床の枝を集めに、木のそばへ', build: '材料を運んで、寝床へ', relocate: '乾いた場所へ、寝床のお引っ越し',
  nestWork: '寝床を整えに、縁のそばへ',
  shareLight: '小花のそばへ、ひかりを分けに' };

const nestTasks = { pillow: '葉を重ねて、小さな枕を作っています',
  roof: '枝の骨組みに葉を重ねて、屋根を葺いています',
  mat: '入口の敷物に枝を組んでいます', frame: '寝床の背に枝を組んでいます',
  decor: '寝床の縁に葉を飾っています', fluff: '寝床の葉をふかふかに整えています',
  align: '寝床の枝と葉の並びを整えています', reclaim: '飾りの葉を敷き葉へ戻しています' };

const socialTasks = {
  play: 'いっしょに光を追いかけています', invite: '光をころがして遊びに誘っています',
  butterfly: '蝶を追いかけています', firefly: '蛍を追いかけています',
  visit: '思い出の場所でひと休み', pick: '落ちていた種を拾っています', plant: '種をまいています',
  return: 'お返しの実を採っています', deliver: '木の実のお返しを届けています',
  pack: '大切な花飾りをお引っ越しの荷物に',
};
const socialWalks = {
  visit: '思い出の場所へ', pick: '落ちている種のそばへ', plant: '種を運んで、空いているところへ',
  return: 'お返しの木の実を探しています', pack: '大切な花飾りを取りに寝床へ',
};
const reactions = {
  call: '呼んでくれたの？', gift: '花飾り、ありがとう！', invite: 'いっしょに遊ぼう！',
  'return-gift': 'お返しに、木の実をどうぞ！',
  sprout: 'ここ、ひとつ空いてたから！',
};

const shortDreams = { butterfly: '蝶に乗る夢', play: '光の玉と遊ぶ夢', fruit: '木の実をひとりじめする夢' };

function shortDream({ dream, flowerDreamColor }) {
  if (dream !== 'flower') return shortDreams[dream];
  const color = flowerColorName(flowerDreamColor);
  return (color ? color + 'の' : '') + 'お花の夢';
}

const dreamSubjects = { butterfly: '蝶', play: '光の玉', fruit: '木の実', flower: 'お花' };
const dreamShowers = { butterfly: '蝶の羽からきらきらと粉が舞います', play: '光のしずくがぽつぽつ',
  fruit: '木の実のまわりを葉っぱがくるり', flower: '花びらがひらひら' };

function dreamStory(world) {
  const { dream, flowerDreamColor, flowerVisits } = world.personality;
  const color = dream === 'flower' && flowerColorName(flowerDreamColor);
  const subject = color ? color + 'の花' : dreamSubjects[dream];
  switch (dreamScene(world.character.actionTicks)) {
    case 'lift': {
      const visit = flowerVisits?.at(-1);
      if (dream === 'flower' && flowerDreamColor && visit?.color === flowerDreamColor && visit.visits > 0) {
        return '夢で、' + visit.visits + '回眺めた' + subject + 'を見上げています';
      }
      return '夢で、' + subject + 'が頭の上にふわり';
    }
    case 'ride': return '夢で、' + subject + 'に乗って雲の上へ';
    case 'shower': return '夢で、' + dreamShowers[dream];
    case 'follow': return '夢で、' + subject + 'を追いかけています';
    case 'stars': return '夢で、' + subject + 'と星のあいだをお散歩';
    case 'hug': return '夢で、' + subject + 'をぎゅっと抱っこ';
    case 'hush': return '夢の中でも、' + subject + 'とすやすや';
  }
}

export function describeAction(world, pose, humming) {
  const c = world.character;
  if (!c) return '木の実と乾いた居場所がそろうと、旅の仲間が訪れます';
  const actor = world.actor ?? world.characters?.[0];
  const birth = actor && birthMoment(world, actor.id);
  if (birth) return birth.caption;
  const walking = pose?.moving || c.action === 'walk';
  const social = world.social;
  const reaction = social?.response?.kind;
  if (reaction === 'pet') return c.action === 'sleep' ? '小さく寝息をたてています' : 'なでられて、目を細めています';
  if (reactions[reaction]) return reactions[reaction];
  const dream = currentDream(world);
  if (!walking && dream) {
    const neighbor = dreamNeighbor(world);
    const story = dreamStory(world);
    if (story) return neighbor ? story + '。' + neighbor.id + '号は' + shortDream(neighbor.personality) : story;
    if (!neighbor) return DREAMS[dream] + 'を見ています';
    const mine = shortDream(world.personality), theirs = shortDream(neighbor.personality);
    if (mine === theirs) return neighbor.id + '号と、ふたりとも' + mine;
    return mine + '。' + neighbor.id + '号は' + theirs;
  }
  const visit = !walking && currentVisit(world);
  const gesture = world.personality?.gesture;
  const seen = gesture && world.personality.familyHabits?.[gesture.kind];
  const showing = gesture && !walking;
  if (showing && seen?.learnedTick) return seen.parentId + '号ゆずりの癖　' + habitStyle(world, gesture.kind).label;
  const pair = watchingFamilyHabit(world, actor);
  if (pair) {
    const name = { fruit: '実の持ち方', pillow: '枕ぽんぽん', bow: 'おじぎ' }[pair.kind];
    return actor === pair.child ? pair.parent.id + '号の' + name + '、じっと見てたよ'
      : pair.child.id + '号が' + name + 'を見てたよ';
  }
  if (visit?.visits > 1) return 'また会えたね！　この花を眺めるのは' + visit.visits + '回目';
  if (showing) return habitStyle(world, gesture.kind).label;
  const viewing = world.treasures?.viewing;
  if (!walking && viewing) return treasureCaption(world);
  if (watchingBird(world)) return '木の実を運ぶ小鳥を見ています';
  const outing = actor && outingScene(world, actor.id);
  if (outing) return outing.caption;
  const project = actor && constructionCaption(world, actor.id);
  if (project) return project;
  const finished = actor && completedBuilding(world, actor.id);
  if (finished) return BUILDINGS[finished.site.kind] + 'が完成したよ！';
  const company = actor && friendScene(world, actor.id);
  if (company) return company.caption;
  const idea = inventionCaption(world, actor);
  if (idea) return idea;
  if (c.fireTarget && c.intent === 'gather') {
    return walking ? '焚火の小枝を拾いに' : '焚火に使う小枝を集めています';
  }
  if (c.fireTarget && c.intent === 'lightFire' && c.carrying === 'twig') {
    return walking ? '小枝を抱えて、焚火の場所へ' : '小枝を組んで、火をおこしています';
  }
  if (world.campfire && c.intent === 'warmByFire') {
    if (walking) return '暖まりに、焚火のそばへ';
    if (isWarming(world, c)) {
      const others = world.characters.filter(a => a.character !== c && isWarming(world, a.character));
      if (!others.length) return '焚火のそばで座って暖まっています';
      return (others.length === 1 ? others[0].id + '号と、' : (others.length + 1) + '匹で') + '焚火を囲んでいます';
    }
  }
  if (c.target) {
    const refuge = c.intent === 'shelter' && nearbyBuilding(world, c.target, 0);
    if (refuge) return (USES[refuge.usage?.kind] ?? BUILDINGS[refuge.kind]) + (walking ? 'へ雨宿りに' : 'で雨宿り中');
    const square = c.intent === 'explore' && world.squares.find(p => !distance(c.target, p));
    if (square) return (square.open ? 'みんなの広場' : '仲間の待ち合わせ場所') + (walking ? 'へお出かけ' : 'でひと休み');
  }
  if (actor?.travellingSeed) return 'ふわふわの毛に、小さな種がくっついています';
  if (!walking && actor && c.action === 'explore') {
    const wave = greetings(world).get(actor.id);
    if (wave) {
      const friend = world.characters.find(other => other.id === wave.partnerId);
      const kin = relation(actor, friend);
      return (kin ? kin + 'の' : '') + friend.id + '号と、手を振ってごあいさつ';
    }
  }
  const approach = parentApproach(world, actor, pose);
  if (approach) {
    const parent = '親の' + approach.partnerId + '号のそば';
    return parent + (approach.lift ? 'で、ばんざい！' : 'へ、ぴょこぴょこ');
  }
  const site = world.group?.split;
  if (site?.builders.includes(world.actor.id) && c.target && !distance(site, c.target)) {
    if (c.intent === 'build') return walking ? '材料を運んで、新しい寝床へ' : '独立に向けて寝床を作っています';
    if (c.intent === 'explore') return '新しい寝床の場所に集まっています';
  }
  if (c.intent === 'social' && social?.task) {
    const kind = social.task.kind;
    if (walking && kind === 'stroll' && social.task.detour) return '水たまりをよけて、回り道しています';
    if (!walking && kind === 'stroll' && flowerAtStop(world)) return detourFlowerAtStop(world)
      ? '回り道で見つけた花を眺めています' : '覚えていた花のそばでひと休み';
    if (kind === 'stroll') {
      const stop = scenery(world, social.task.target);
      if (!walking) return 'お散歩の途中、' + stop + 'でひと休み';
      return social.task.index ? 'お散歩、次は' + stop + 'へ' : 'お散歩、まずは' + stop + 'へ';
    }
    return (walking && socialWalks[kind]) || socialTasks[kind];
  }
  if (social?.packed && c.intent === 'relocate') return 'お気に入りの花飾りといっしょにお引っ越し';
  if (!walking && c.action === 'nestWork') return nestTasks[c.nestTask] || 'ひと休みしています';
  if (!walking && c.action === 'shareLight') {
    return lightSharingPose(world) ? '小花へひかりを分けています' : 'ひと休みしています';
  }
  if (c.intent === 'gather' && c.gatherSource === 'abandonedNest') {
    return walking ? '古い寝床の材料を拾いに' : '古い寝床から材料を取り出しています';
  }
  if (c.intent === 'gather') {
    if (c.gatherSource === 'tree' || c.gatherSource === 'bush') {
      const plant = c.gatherSource === 'tree' ? '木' : '花の茂み';
      return walking ? `${plant}のそばへ、寝床の葉を集めに` : `${plant}から葉を集めています`;
    }
    return walking ? '寝床の小枝を拾いに' : '寝床の小枝を集めています';
  }
  if (humming) return humming.partnerId + (humming.duet ? '号と、鼻歌がぴったりそろいました' : '号のそばで、鼻歌をふんふん♪');
  if (!walking && c.action === 'sunbathe') {
    const sunlight = sunbathPose(world);
    if (!sunlight) return 'ひと休みしています';
    const family = actor && familySunbaths(world).get(actor.id);
    if (family) {
      const kin = actor.parents.includes(family.partnerId) ? '親' : '子';
      return kin + 'の' + family.partnerId + '号と、両手にひかりを集めています';
    }
    return { sunny: 'ひかりを集めています', cloudy: '薄明かりを少しずつ集めています',
      rain: isSnowing(world) ? '雪空のひかりを少しずつ集めています' : '雨空のひかりを少しずつ集めています' }[sunlight.weather];
  }
  const shelter = walking ? null : shelterPose(world);
  if (shelter?.kind === 'rest') {
    const flower = sharedFlower(world);
    if (flower) {
      const color = flowerColorName(flower.color);
      return flower.partnerId + '号と、あの' + (color ? color + 'の' : '') + '花を思い出しています';
    }
  }
  const shelterName = isSnowing(world) ? '雪宿り' : '雨宿り';
  if (shelter?.kind === 'shake') return shelterName + 'しながら身震いしています';
  if (shelter?.kind === 'look') {
    const subject = { flower: '花', bush: '花の茂み', water: '水面', puddle: '水たまり' }[shelter.subject];
    return shelterName + 'しながら' + (subject ?? 'あたり') + (subject ? 'を眺めています' : 'を見まわしています');
  }
  if (c.intent === 'shelter' && isSnowing(world)) return walking ? '雪をしのげる場所へ' : '雪宿りしながらひと休みしています';
  if (c.intent === 'inspect') {
    if (visit) return '花の色が、ふわっと光に映りました';
    if (!walking && c.action === 'inspect' && c.inspectKind === 'flower'
      && Array.isArray(c.path) && c.path.length === 0 && c.target?.x === c.x && c.target?.y === c.y
      && Number.isInteger(c.inspectFlowerId)) {
      const flower = Array.isArray(world.flowers) ? world.flowers.find(item => item.id === c.inspectFlowerId) : null;
      if (flower?.phase === 'bud' && (distance(c, flower) <= 1
        || (c.y === flower.y && Math.abs(c.x - flower.x) === 3))) return 'つぼみを眺めています';
    }
    const subject = { flower: '花', bush: '花の茂み', water: '水面', puddle: '水たまり', nest: '寝床' }[c.inspectKind];
    if (subject) return walking ? `${subject}のそばへ寄り道` : `${subject}を眺めています`;
  }
  if (walking && c.intent === 'explore' && world.personality?.flowerGlow) return '歩くたびに、足もとに花あかり';
  if (walking && c.target && familiarity(world, c.intent, c.target) >= 0.6) {
    if (c.intent === 'forage') return '何度か実を採った場所へ';
    if (c.intent === 'sunbathe') return 'ひかりを蓄えた場所へ';
  }
  return walking ? destinations[c.intent] || 'てくてく歩いています'
    : actions[c.action] || 'ひと休みしています';
}
