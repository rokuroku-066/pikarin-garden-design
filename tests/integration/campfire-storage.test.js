import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { CAMPFIRE_TICKS } from '../../src/simulation/campfire.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, saveWorld, loadWorld } from '../support/memory-storage.js';
import { storyGarden } from '../support/story-garden.js';

const site = { x: 36, y: 25 };

function rejectChanges(world, changes) {
  assert.deepEqual(validateWorld(world), { ok: true });
  for (const [label, change] of changes) {
    const broken = structuredClone(world);
    change(broken);
    assert.equal(validateWorld(broken).ok, false, label);
  }
}

test('焚火を使う前から全項目を検証し、消えた火の点火時刻は保存する', () => {
  const world = createWorld(), storage = memoryStorage();
  rejectChanges(world, [
    ['火の記録なし', w => { delete w.campfire; }],
    ['時刻の記録なし', w => { delete w.lastCampfireTick; }],
    ['予定地の記録なし', w => { delete w.character.fireTarget; }],
  ]);
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  assert.deepEqual(loadWorld(storage).world, world);
  world.tick = 1200 + CAMPFIRE_TICKS;
  world.lastCampfireTick = 1200;
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  assert.deepEqual(loadWorld(storage).world, world);
  rejectChanges(world, [
    ['未来', w => { w.lastCampfireTick = w.tick + 1; }],
    ['端数', w => { w.lastCampfireTick += .5; }],
    ['目的のない予定地', w => { w.character.fireTarget = site; }],
    ['目的のない点火', w => { w.character.action = 'lightFire'; }],
  ]);
});

test('焚火用の小枝を集める子と運ぶ子の持ち物・足場・予定地を照合する', () => {
  const { world } = storyGarden();
  world.tick += 1200;
  const c = world.characters[1].character;
  const source = { x: 33, y: 25 }, seat = { x: 34, y: 25 };
  world.tiles[source.y * world.width + source.x].twigs = .16;
  Object.assign(c, source, { intent: 'gather', action: 'gather', target: source,
    fireTarget: site, materialKind: 'twig', lastDecisionTick: world.tick });
  rejectChanges(world, [
    ['地図外', w => { w.characters[1].character.fireTarget.y = w.height; }],
    ['採集予定地の記録なし', w => { delete w.characters[1].character.fireTarget; }],
    ['葉', w => { w.characters[1].character.materialKind = 'leaf'; }],
    ['旧寝床の枝', w => { w.characters[1].character.gatherSource = 'abandonedNest'; }],
    ['二人で準備', w => { Object.assign(w.character, w.characters[1].character); }],
  ]);
  Object.assign(c, { intent: 'lightFire', action: 'walk', path: [seat], target: seat,
    carrying: 'twig', carryingFrom: source, carriedTraits: { leafWidth: .5, branchSpread: .5 } });
  rejectChanges(world, [
    ['予定地なし', w => { w.characters[1].character.fireTarget = null; }],
    ['足場が火の上', w => { w.characters[1].character.fireTarget = seat; }],
    ['移動中に点火', w => { w.characters[1].character.action = 'lightFire'; }],
    ['燃料なし', w => { Object.assign(w.characters[1].character,
      { carrying: null, carryingFrom: null, carriedTraits: null }); }],
    ['採集元なし', w => { w.characters[1].character.carryingFrom = null; }],
    ['燃焼中に準備', w => { w.campfire = { ...site, litTick: w.tick }; w.lastCampfireTick = w.tick; }],
  ]);
});

test('焚火の時刻と合流中の席を確かめ、主保存の火が壊れたら予備の庭に戻る', () => {
  const { world } = storyGarden();
  world.tick += 1200;
  world.lastCampfireTick = world.tick - CAMPFIRE_TICKS + 1;
  world.campfire = { ...site, litTick: world.lastCampfireTick };
  const west = { x: 34, y: 25 }, east = { x: 38, y: 25 };
  Object.assign(world.character, west, { intent: 'warmByFire', action: 'warmByFire',
    target: west, lastDecisionTick: world.lastCampfireTick, actionTicks: CAMPFIRE_TICKS - 1 });
  Object.assign(world.characters[1].character, { x: 39, y: 25, intent: 'warmByFire',
    action: 'walk', path: [east], target: east, lastDecisionTick: world.tick });
  rejectChanges(world, [
    ['火がない', w => { w.campfire = null; }],
    ['点火の記録なし', w => { delete w.lastCampfireTick; }],
    ['地図外', w => { w.campfire.x = -1; }],
    ['履歴との不一致', w => { w.campfire.litTick++; }],
    ['燃え尽きた火', w => { w.tick++; }],
    ['点火前の合流', w => { w.characters[1].character.lastDecisionTick = w.campfire.litTick - 1; }],
    ['暖まった時間が長すぎる', w => { w.character.actionTicks++; }],
    ['火を横切る経路', w => { Object.assign(w.characters[1].character,
      { x: 35, path: [site, { x: 37, y: 25 }, east] }); }],
    ['立ち位置の重複', w => { Object.assign(w.characters[1].character, w.character); }],
    ['斜めの席', w => { w.character.x = 35; w.character.y = 24; w.character.target = { x: 35, y: 24 }; }],
    ['移動中に暖を取る', w => { w.characters[1].character.action = 'warmByFire'; }],
    ['火を囲んだまま小枝を持つ', w => { w.character.carrying = 'twig'; }],
  ]);
  const backup = JSON.stringify(world);
  const storage = memoryStorage({ primary: backup, backup });
  world.campfire.litTick++;
  assert.equal(saveWorld(world, storage).ok, false);
  assert.equal(storage.primary, backup);
  storage.primary = JSON.stringify(world);
  const restored = loadWorld(storage);
  assert.equal(restored.source, 'backup');
  assert.deepEqual(restored.world, JSON.parse(backup));
});
