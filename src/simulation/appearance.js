import { hashString, nextRandom, randomInt } from '../core/random.js';

const FOUNDER = { cheek: 'apricot', mark: 'plain', size: 'medium' };
const CHOICES = {
  cheek: [FOUNDER.cheek, 'peach', 'coral', 'honey'],
  size: [FOUNDER.size, 'small', 'large'],
  mark: [FOUNDER.mark, 'dots', 'leaves', 'star'],
};
const FEATURES = Object.keys(CHOICES);

// 個体ごとに乱数を分け、出生の成否や寿命、もとの体色の抽選に影響させない。
export function inheritAppearance(seed, id, parents = []) {
  if (id === 1) return { ...FOUNDER };
  const state = { rngState: hashString(seed + ':appearance:' + id) };
  const pick = choices => choices[randomInt(state, choices.length)];
  if (!parents.length) return {
    cheek: pick(CHOICES.cheek.slice(1)), mark: pick(CHOICES.mark.slice(1)), size: pick(CHOICES.size.slice(1)),
  };

  const [a, b] = parents.map(parent => parent.traits.appearance);
  const child = nextRandom(state) < 0.5
    ? { cheek: a.cheek, mark: b.mark } : { cheek: b.cheek, mark: a.mark };
  if (nextRandom(state) < 1 / 8) {
    const key = pick(FEATURES);
    child[key] = pick(CHOICES[key].filter(value => value !== a[key] && value !== b[key]));
  }
  child.size ??= pick([a.size, b.size]);
  return child;
}

export function validAppearance({ id, traits }, legacy) {
  if (id === 1 && traits.hue !== 0.5) return false;
  const look = traits.appearance;
  if (legacy) return look === undefined;
  return FEATURES.every(key => id === 1 ? look?.[key] === FOUNDER[key] : CHOICES[key].includes(look?.[key]));
}

// 家系を検証した後なら、光に還った親も含めて必ず子より先に姿を決められる。
export function restoreAppearances(world) {
  const { characters, population, config } = world;
  if ((characters[0] ?? population.history[0]).traits.appearance) return;
  const all = [...characters, ...population.history].sort((a, b) => a.id - b.id);
  for (const actor of all) {
    const parents = actor.parents.map(id => all[id - 1]);
    actor.traits = { ...actor.traits, appearance: inheritAppearance(config.seed, actor.id, parents) };
  }
}
