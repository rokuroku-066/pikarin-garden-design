import { distance, tileAt } from '../simulation/spatial.js';
import { familiarity } from '../character/experience.js';

const actions = { explore: 'あたりを見まわしています', forage: '木の実を採っています',
  carry: '実を運んで、お食事の場所へ', eat: '木の実をいただきます', sleep: 'すやすや眠っています',
  sunbathe: 'ひかりを集めています', shelter: '雨がやむのを待っています', rest: 'ひと休みしています' };
const destinations = { explore: '草地をあちこち、てくてく', forage: '覚えている実の木へ',
  sleep: '寝床へ帰っています', sunbathe: '日当たりを探して歩いています', shelter: '雨をしのげる場所へ' };

export function describeAction(world) {
  const c = world.character;
  if (c.action === 'walk' && c.target && familiarity(world, c.intent, c.target) >= 0.6) {
    if (c.intent === 'forage') return '何度か実を採った場所へ';
    if (c.intent === 'sunbathe') return 'ひかりを蓄えた場所へ';
  }
  return c.action === 'walk' ? destinations[c.intent] || 'てくてく歩いています'
    : actions[c.action] || 'ひと休みしています';
}

export function describePlace(world, point = world.character) {
  if (distance(point, world.nest) < 2) return '寝床のそば';
  const tile = tileAt(world, point.x, point.y);
  if (tile?.shore) return '水辺のほとり';
  if (tile?.shade > 0.4) return '木陰';
  const dx = point.x - world.nest.x, dy = point.y - world.nest.y;
  return `${Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? '東' : '西') : dy > 0 ? '南' : '北'}の草地`;
}
