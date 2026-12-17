import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { nestBuildingPlan } from '../../src/character/nest-work.js';
import { loadWorld, SAVE_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';
import { materialTripGarden as originalGarden, advanceMaterialCharacter as advance, materialFields,
  MATERIAL_HOME, MATERIAL_SOURCE } from '../support/material-trip-fixtures.js';

// 地上葉の廃止前の計算を明示版で検証する。
const materialTripGarden = (options = {}) => originalGarden({ version: options.kind === 'twig' ? SIMULATION_VERSION : 38, ...options });
const readSave = raw => loadWorld(memoryStorage({ [SAVE_KEY]: raw }));
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≈ ${expected}`);
function complete(world) {
  for (let i = 0; i < 180 && world.stats.nestBuilds === 0; i++) advance(world);
  assert.equal(world.stats.nestBuilds, 1, '予測した余裕の範囲で実際に組み込む');
  assert.ok(world.character.hunger < 48);
}

test('計算31以降の地上葉/枝は完了できない空腹では採らず、旧30の新規選択は維持する（CHECK-70）', () => {
  for (const kind of ['leaf', 'twig']) for (const version of [30, 31, kind === 'leaf' ? 38 : SIMULATION_VERSION]) {
    const world = materialTripGarden({ kind, version, hunger: 47 });
    const beforeGround = structuredClone(world.tiles), rng = world.rngState;
    advance(world);
    if (version === 30) {
      assert.equal(world.character.intent, 'gather'); assert.equal(world.character.gatherSource, null);
    } else {
      assert.notEqual(world.character.intent, 'gather');
      assert.equal(world.character.lastBuildTick, 0, '見送りで作業間隔を消費しない');
      assert.equal(world.stats.materialsGathered, 0); assert.equal(world.character.carrying, null);
      assert.deepEqual(world.tiles, beforeGround, '見送りでは材や通行跡を変更しない');
      assert.notEqual(world.rngState, rng, '次の探索選択を妨げない');
      if (version === SIMULATION_VERSION) assert.equal(readSave(JSON.stringify(world)).error, null);
    }
  }
});

test('葉/枝の往復・足元採取・帰路なし・残cooldownの空腹境界を実完了と照合する（CHECK-70）', () => {
  const layouts = [
    [{ x: 10, y: 9 }, { x: 10, y: 9 }], [MATERIAL_HOME, { x: 10, y: 9 }],
    [MATERIAL_SOURCE, MATERIAL_SOURCE], [MATERIAL_HOME, MATERIAL_SOURCE],
  ];
  for (const kind of ['leaf', 'twig']) for (const [start, source] of layouts) for (const cooldown of [0, 1, 2, 5]) {
    const initial = materialTripGarden({ kind, start, source, cooldown });
    const outgoing = findPath(initial, start, source).length;
    const returning = nestBuildingPlan(initial, source).path.length;
    const estimate = 3 * (outgoing + returning) + 12 + 24 + cooldown;
    for (const offset of [-.0001, 0, .0001]) {
      const world = materialTripGarden({ kind, start, source, cooldown,
        hunger: 48 - estimate * .035 - .035 + offset });
      advance(world);
      if (offset < 0) {
        assert.equal(world.character.intent, 'gather'); const selectedAt = world.tick;
        complete(world);
        assert.ok(world.tick - selectedAt <= estimate, '採取後の意思決定と帰路の待ちも見積りに収まる');
        const [nestField, groundField] = materialFields(kind);
        close(world.nest[nestField], .16);
        close(tileAt(world, source.x, source.y)[groundField], .32 - (kind === 'leaf' && outgoing > 0 ? .02 : 0));
        assert.equal(world.stats.materialsGathered, 1); assert.equal(world.character.carrying, null);
      } else {
        assert.notEqual(world.character.intent, 'gather'); assert.equal(world.stats.materialsGathered, 0);
        close(tileAt(world, source.x, source.y)[materialFields(kind)[1]], .48);
      }
      if (world.simulationVersion === SIMULATION_VERSION) assert.equal(readSave(JSON.stringify(world)).error, null);
    }
  }
});

test('同じ直線距離でも実迂回・残cooldown・帰路不能で出発を見送り、可能な次候補を選ぶ（CHECK-70）', () => {
  for (const condition of ['direct', 'cooldown', 'detour', 'unreachable']) {
    const world = materialTripGarden({ hunger: 46.15, cooldown: condition === 'cooldown' ? 5 : 0 });
    if (condition === 'detour') for (let y = 9; y <= 11; y++) tileAt(world, 11, y).terrain = 'water';
    if (condition === 'unreachable') for (let y = 0; y < world.height; y++) tileAt(world, 11, y).terrain = 'water';
    advance(world);
    assert.equal(world.character.intent === 'gather', condition === 'direct');
    if (condition === 'direct') complete(world);
    else assert.equal(world.stats.materialsGathered, 0);
  }
  const next = materialTripGarden({ hunger: 45 });
  // 直線距離では東の材が上位だが、実際には遠回りになる。
  for (let y = 4; y <= 16; y++) tileAt(next, 11, y).terrain = 'water';
  tileAt(next, 8, 11).litter = .48;
  advance(next); assert.equal(next.character.intent, 'gather');
  assert.deepEqual(next.character.target, { x: 8, y: 11 }); complete(next);
});
