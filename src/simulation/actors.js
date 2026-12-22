import { TICKS_PER_DAY } from '../core/config.js';
import { distance } from './spatial.js';

export const actorName = id => 'ぴかりん' + id + '号';
export const NEARBY_RADIUS = 4;
export const ADULT_AGE = 2 * TICKS_PER_DAY;
export const ELDER_AGE = 10 * TICKS_PER_DAY;

export function stageOf(actor) {
  const age = actor.ageTicks;
  return age < TICKS_PER_DAY ? 'baby' : age < ADULT_AGE ? 'young' : age < ELDER_AGE ? 'adult' : 'elder';
}

export const residents = world => world.characters ?? [world];
export const homes = world => world.nests ?? [world.nest];
export const carriedSeeds = world => residents(world).reduce((n, a) =>
  n + Number(!!a.social?.seed) + Number(!!a.travellingSeed), 0);

export function distanceToHome(world, point) {
  let min = Infinity;
  for (const nest of homes(world)) min = Math.min(min, distance(nest, point));
  return min;
}

export function isClaimed(world, intent, point) {
  return residents(world).some(({ character: c }) => c !== world.character && c.intent === intent
    && [c.target, c.gatherTarget, c.cutTarget, c.cacheTarget].some(p => p && !distance(p, point)));
}

const personal = ['character', 'personality', 'social', 'treasures'];

// 庭単位の既存処理は先頭の住人を基準にする。カメラやクリックでは変えない。
export function bindPrimary(world) {
  const first = world.characters[0];
  for (const key of personal) world[key] = first?.[key] ?? null;
  if (first) world.nest = actorView(world, first).nest;
  return world;
}

// 行動中の個人状態と所属先だけを差し替え、配列の再代入や乱数の更新も同じ庭へ返す。
// ビューは保存せず、他の住人を処理する間も参照先を固定する。
const views = new WeakMap();
export function actorView(world, actor) {
  const root = world.root ?? world;
  if (!actor || actor === root) return root;
  const cached = views.get(actor);
  if (cached?.root === root) return cached;
  const view = Object.create(root, {
    root: { value: root },
    actor: { value: actor },
    group: { get: () => root.groups.find(group => group.id === actor.groupId) },
    nest: {
      get() { return root.nests.find(n => n.id === this.group.nestId); },
      set(value) {
        const previous = this.nest;
        value.id = previous.id;
        root.nests[root.nests.indexOf(previous)] = value;
        if (previous === root.nest) root.nest = value;
      },
    },
  });
  for (const key of personal) Object.defineProperty(view, key, { get: () => actor[key] });
  const shared = new Proxy(view, {
    set(target, key, value) {
      if (key === 'nest') target.nest = value;
      else if (personal.includes(key)) actor[key] = value;
      else root[key] = value;
      return true;
    },
  });
  views.set(actor, shared);
  return shared;
}
