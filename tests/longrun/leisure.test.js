import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';
import { socialSummary } from '../../src/character/social.js';
import { validateWorld } from '../../src/persistence/storage.js';

function observeGarden(original, distance) {
  const world = structuredClone(original);
  // 同じ幼体を12日見守る。初代は成体で庭に来るので、年齢だけを戻すと
  // 増築した日の年齢と出生記録が食い違う。親を履歴に残し、3号を観察する。
  const subject = world.characters[0];
  world.tick = 1;
  const parent = { bornTick: 0, deathTick: 1, ageTicks: subject.ageTicks + 1, cause: 'hunger',
    generation: 0, parents: [], traits: subject.traits, groupId: subject.groupId,
    x: subject.character.x, y: subject.character.y };
  Object.assign(world.population, { nextId: 4, arrivals: 1, births: 1, history: [
    { ...structuredClone(parent), id: 1, origin: 'founder' },
    { ...structuredClone(parent), id: 2, origin: 'visitor' },
  ] });
  Object.assign(subject, { id: 3, origin: 'birth', parents: [1, 2], generation: 1,
    ageTicks: 1, lifespan: 13 * TICKS_PER_DAY });
  // 同じ成木だけを寝床の西へ移す。視認情報と日陰はその配置から引き直す。
  Object.assign(world.trees[0], { x: world.nest.x - distance, y: world.nest.y });
  world.character.memory = [];
  world.character.hunger = 50;
  updateShade(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  stepWorld(world);
  assert.equal(world.character.intent, 'forage');
  const firstTrip = world.character.path.length;
  stepWorld(world, 12 * TICKS_PER_DAY - 1);
  assert.deepEqual(validateWorld(world), { ok: true });
  assert.equal(world.characters[0].id, subject.id);
  assert.equal(world.social.days.length, 12);
  assert.ok(world.stats.meals > 1 && world.stats.sleptTicks > 0);
  const { previous, recent } = socialSummary(world);
  for (const span of [previous, recent]) {
    assert.ok(span.leisure > 0 && span.leisure < span.awake);
    assert.ok(span.forageSteps > 0);
  }
  return { firstTrip, steps: previous.forageSteps + recent.forageSteps,
    leisure: (previous.leisure + recent.leisure) / (previous.awake + recent.awake) };
}

test('同じ庭で果樹の配置を変え、3気候・3性格の採食距離と余暇を6日ずつ比較する', context => {
  const observations = [];
  for (const climate of ['mild', 'dry', 'wet']) {
    for (const personality of ['balanced', 'curious', 'cautious']) {
      const world = createWorld({ seed: '果樹の木陰', climate, personality });
      const near = observeGarden(world, 3), far = observeGarden(world, 6);
      assert.ok(near.firstTrip < far.firstTrip);
      observations.push({ climate, personality, near, far });
      context.diagnostic(JSON.stringify({ climate, personality, near, far }));
    }
  }
  // 成木はその後も育ち続け、天候と寄り道で暮らしは変わる。余暇の増加をノルマにしない。
  assert.ok(observations.some(({ near, far }) => near.steps !== far.steps && near.leisure !== far.leisure));
  assert.ok(new Set(observations.filter(item => item.climate === 'mild').map(item => item.near.leisure)).size > 1);
  assert.ok(new Set(observations.filter(item => item.personality === 'balanced').map(item => item.near.steps)).size > 1);
});
