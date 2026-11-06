import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_MARGIN, gardenSceneLayout, gardenSceneViewport } from '../../src/rendering/scene-layout.js';

const world = (x = 30, y = 8) => ({ width: 40, height: 30, character: { x, y }, rngState: 123 });

test('同じ外縁と主役の丸めから通常/compactのscene寸法を得る（CHECK-76）', () => {
  assert.deepEqual(WORLD_MARGIN, { left: 24, right: 24, top: 44, bottom: 6 });
  assert.equal(Object.isFrozen(WORLD_MARGIN), true);
  assert.deepEqual(gardenSceneLayout(world()), {
    width: 40, height: 30, tile: 12, viewWidth: 384, viewHeight: 288,
    worldWidth: 480, worldHeight: 360, offsetX: 24, offsetY: 44, pixelWidth: 528, pixelHeight: 410,
    worldBounds: { left: 24, top: 44, width: 480, height: 360 },
    characterPoint: { x: 366, y: 106 }, characterBounds: { left: 368, top: 107, width: 44, height: 46 },
  });
  assert.deepEqual(gardenSceneLayout(world(), { compact: true }), {
    width: 40, height: 30, tile: 8, viewWidth: 256, viewHeight: 192,
    worldWidth: 320, worldHeight: 240, offsetX: 24, offsetY: 44, pixelWidth: 368, pixelHeight: 290,
    worldBounds: { left: 24, top: 44, width: 320, height: 240 },
    characterPoint: { x: 244, y: 70 }, characterBounds: { left: 246, top: 71, width: 44, height: 46 },
  });
});

test('寸法は従来の有限補完・整数化・上限を保ち、tiles欠落を補完しない', () => {
  for (const value of [undefined, NaN, Infinity, -Infinity, '40']) {
    const scene = gardenSceneLayout({ width: value, height: value });
    assert.equal(scene.width, 32); assert.equal(scene.height, 24);
    assert.equal(scene.pixelWidth, 432); assert.equal(scene.pixelHeight, 338);
    assert.equal(scene.characterPoint, null); assert.equal(scene.characterBounds, null);
  }
  for (const [value, expected] of [[-5, 1], [.9, 1], [40.9, 40], [256.9, 256], [999, 256]]) {
    const scene = gardenSceneLayout({ width: value, height: value });
    assert.equal(scene.width, expected); assert.equal(scene.height, expected);
  }
  assert.equal(gardenSceneLayout(null).pixelWidth, 432);
  const missingTiles = world();
  assert.equal(gardenSceneLayout(missingTiles).pixelWidth, 528, '計算上の寸法とrendererのresize判断は分離する');
  assert.equal(Object.hasOwn(missingTiles, 'tiles'), false);
});

test('同frameの補間poseを使い、世界位置・pose・乱数を変更しない', () => {
  const w = Object.freeze({ width: 40, height: 30, character: Object.freeze({ x: 20, y: 15 }), rngState: 123 });
  const pose = Object.freeze({ x: 20.25, y: 15.5, moving: true });
  const scene = gardenSceneLayout(w, { pose });
  assert.deepEqual(scene.characterPoint, { x: 249, y: 196 });
  assert.deepEqual(scene.characterBounds, { left: 251, top: 197, width: 44, height: 46 });
  assert.deepEqual(gardenSceneLayout(w).characterPoint, { x: 246, y: 190 });
  assert.deepEqual(gardenSceneLayout(w, { pose: { x: 20.75, y: 15.5 } }).characterPoint, { x: 255, y: 196 });
  assert.deepEqual(w, { width: 40, height: 30, character: { x: 20, y: 15 }, rngState: 123 });
  assert.deepEqual(pose, { x: 20.25, y: 15.5, moving: true });
});

test('主役の有限座標を入口条件とし、無効poseを主役位置で置き換えない', () => {
  for (const character of [null, {}, { x: NaN, y: 8 }, { x: 30, y: Infinity }, { x: '30', y: 8 }]) {
    const scene = gardenSceneLayout({ width: 40, height: 30, character }, { pose: { x: 3, y: 4 } });
    assert.equal(scene.characterPoint, null); assert.equal(scene.characterBounds, null);
  }
  const scene = gardenSceneLayout(world(), { pose: { x: NaN, y: Infinity } });
  assert.ok(Number.isNaN(scene.characterPoint.x)); assert.equal(scene.characterPoint.y, Infinity);
  assert.ok(Number.isNaN(scene.characterBounds.left)); assert.equal(scene.characterBounds.top, Infinity);
});

test('既知の成熟位置から同じCSS配置と端数を保った可視矩形を返す', () => {
  assert.deepEqual(gardenSceneViewport(gardenSceneLayout(world()), 1440, 900), {
    placement: { width: 2112, height: 1640, left: -672, top: -70 },
    visibleBounds: { left: 168, top: 17.5, right: 528, bottom: 242.5 },
  });
  assert.deepEqual(gardenSceneViewport(gardenSceneLayout(world(), { compact: true }), 375, 700), {
    placement: { width: 1472, height: 1160, left: -884, top: -26 },
    visibleBounds: { left: 221, top: 6.5, right: 314.75, bottom: 181.5 },
  });
});

test('四辺でCanvas範囲へ止まり、右端の四分の一画素も落とさない', () => {
  assert.deepEqual(gardenSceneViewport(gardenSceneLayout(world(0, 0)), 1440, 900), {
    placement: { width: 2112, height: 1640, left: 0, top: 0 },
    visibleBounds: { left: 0, top: 0, right: 360, bottom: 225 },
  });
  assert.deepEqual(gardenSceneViewport(gardenSceneLayout(world(39, 29), { compact: true }), 375, 700), {
    placement: { width: 1472, height: 1160, left: -1097, top: -460 },
    visibleBounds: { left: 274.25, top: 115, right: 368, bottom: 290 },
  });
  const noCharacter = gardenSceneLayout({ width: 40, height: 30 });
  assert.deepEqual(gardenSceneViewport(noCharacter, 1440, 900), {
    placement: { width: 2112, height: 1640, left: -336, top: -370 },
    visibleBounds: { left: 84, top: 92.5, right: 444, bottom: 317.5 },
  });
});

test('世界寸法の切替とresizeで現在のlayoutから計算し、古い寸法を保持しない', () => {
  const expanded = gardenSceneLayout(world(20, 15));
  const legacy = gardenSceneLayout({ ...world(20, 15), width: 32, height: 24 });
  assert.deepEqual([legacy.pixelWidth, legacy.pixelHeight], [432, 338]);
  assert.deepEqual([legacy, expanded, legacy].map(scene => gardenSceneViewport(scene, 900, 375).placement.width),
    [1296, 1584, 1296]);
  assert.deepEqual(gardenSceneViewport(expanded, 1440, 900).visibleBounds,
    { left: 90, top: 101.5, right: 450, bottom: 326.5 });
  const before = structuredClone(expanded);
  Object.freeze(expanded.worldBounds); Object.freeze(expanded.characterPoint); Object.freeze(expanded.characterBounds); Object.freeze(expanded);
  const narrow = gardenSceneViewport(expanded, 375, 700);
  assert.equal(narrow.placement.width, 1584, 'normalの基準寸法はresizeでもcompactへ切り替えない');
  assert.deepEqual(expanded, before);
});

test('幅高0・負数・非有限のviewportは全景へのfallbackを返す', () => {
  const scene = gardenSceneLayout(world());
  for (const [width, height] of [[0, 900], [1440, 0], [-1, 900], [1440, -1], [NaN, 900],
    [1440, Infinity], [undefined, 900], ['1440', 900]]) {
    assert.equal(gardenSceneViewport(scene, width, height), null);
  }
});
