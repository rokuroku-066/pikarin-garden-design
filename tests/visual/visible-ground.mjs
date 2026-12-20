import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 全景と同じ履歴で可視地表を描き、画面端・再入場・全景復元を確認する。 */
export async function visibleGroundCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { gardenViewport } = await import('/src/rendering/viewport.js');
    const { gardenSceneLayout, gardenSceneViewport } = await import('/src/rendering/scene-layout.js');
    await loadPikarinSprites();
    const failures = [], checks = [], summaries = [];
    const require = (ok, label) => { if (!ok && failures.length < 30) failures.push(label); };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const difference = (a, b, width, bounds) => {
      let pixels = 0, maxChannelDelta = 0;
      const firstX = Math.floor(bounds.left), lastX = Math.ceil(bounds.right);
      const firstY = Math.floor(bounds.top), lastY = Math.ceil(bounds.bottom);
      for (let y = firstY; y < lastY; y++) for (let x = firstX; x < lastX; x++) {
        const i = (y * width + x) * 4;
        let changed = false;
        for (let channel = 0; channel < 4; channel++) {
          const delta = Math.abs(a[i + channel] - b[i + channel]);
          if (delta) { changed = true; maxChannelDelta = Math.max(maxChannelDelta, delta); }
        }
        if (changed) pixels++;
      }
      return { pixels, maxChannelDelta, readBounds: { firstX, lastX, firstY, lastY } };
    };

    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', viewport = compact ? [375, 700] : [1440, 900];
      const world = createWorld({ seed: 'visible-ground-contract', terrain: 'waterside', richness: 'lush' });
      const right = world.width - 1, bottom = world.height - 1;
      const middleX = Math.floor(world.width / 2), middleY = Math.floor(world.height / 2);
      const patch = { x: right - 5, y: bottom - 3, width: 5, height: 3 };
      const nearPatch = { x: patch.x + 1, y: patch.y - 2 };
      world.tick = 600; world.weather = 'sunny';
      // 地形と自然に生成された木・花・茂み・寝床は保持し、地表の表示条件だけを整える。
      for (const cell of world.tiles) if (cell.terrain === 'land') {
        Object.assign(cell, { grass: .95, moisture: .55, fertility: .7, wear: 0,
          puddle: 0, footprints: 0, litter: 0, twigs: .05 });
      }
      const land = (x, y) => x >= 0 && y >= 0 && x < world.width && y < world.height
        && world.tiles[y * world.width + x].terrain === 'land';
      const adjacent = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      let bank;
      for (let y = 4; y < world.height - 4 && !bank; y++) for (let x = 4; x < world.width - 4 && !bank; x++) {
        if (land(x, y) && adjacent.some(([dx, dy]) => world.tiles[(y + dy) * world.width + x + dx]?.terrain === 'water')) bank = { x, y };
      }
      require(!!bank, `${size}: 水と岸を含む自然地形が必要`);
      if (!bank) continue;
      const pathPoint = adjacent.map(([dx, dy]) => ({ x: bank.x + dx, y: bank.y + dy }))
        .find(point => land(point.x, point.y));
      require(!!pathPoint, `${size}: 岸の隣に地上の道を構成できない`);
      if (!pathPoint) continue;
      Object.assign(world.tiles[pathPoint.y * world.width + pathPoint.x],
        { wear: .7, grass: .25, puddle: .65, footprints: .8 });
      const naturalCounts = { trees: world.trees.length, flowers: world.flowers.length, bushes: world.bushes.length, nest: !!world.nest };
      require(naturalCounts.trees > 0 && naturalCounts.flowers > 0 && naturalCounts.bushes > 0 && naturalCounts.nest,
        `${size}: 木・花・茂み・寝床を保持したfixtureが必要`);
      const patchCells = [];
      for (let y = patch.y; y < patch.y + patch.height; y++) for (let x = patch.x; x < patch.x + patch.width; x++) {
        require(land(x, y), `${size}: 再入場用の領域は陸地であること`);
        patchCells.push(world.tiles[y * world.width + x]);
      }
      const make = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        return { canvas, ctx, renderer: createRenderer(canvas, { compact }) };
      };
      const oracle = make(), limited = make();
      let renders = 0, readbacks = 0, partialPixelStates = 0, patchBefore, hiddenBounds;
      const states = [
        { name: 'dense-center', x: middleX, y: middleY },
        { name: 'water-shore-path', ...bank, weather: 'rain', time: 1600 },
        ...[{ x: 0, y: 0 }, { x: right, y: 0 }, { x: 0, y: bottom }, { x: right, y: bottom }]
          .map((point, i) => ({ name: `corner-${i}`, ...point })),
        ...[{ x: 0, y: middleY }, { x: right, y: middleY }, { x: middleX, y: 0 }, { x: middleX, y: bottom }]
          .map((point, i) => ({ name: `edge-${i}`, ...point })),
        { name: 'same-frame-interpolation', x: 19.375, y: 14.625, moving: true, facing: 'right' },
        { name: 'patch-visible-before', ...nearPatch },
        { name: 'patch-hidden', x: 0, y: 0 },
        { name: 'patch-changed-outside-view', x: 0, y: 0, mutatePatch: true },
        { name: 'patch-reentered', ...nearPatch },
        { name: 'default-full-restoration', ...nearPatch, full: true },
        { name: 'limited-before-invalid', x: 0, y: 0 },
        { name: 'invalid-bounds-full-restoration', x: 0, y: 0, invalid: true },
      ];
      for (const state of states) {
        if (state.mutatePatch) for (const cell of patchCells) Object.assign(cell, { grass: .05, puddle: .95, footprints: .8 });
        world.weather = state.weather ?? 'sunny';
        // 位置/補間を直接与える描画診断であり、歩行や自然経過を再現した件数ではない。
        const pose = { x: state.x, y: state.y, moving: state.moving ?? false, facing: state.facing ?? 'front' };
        const time = state.time ?? 1200, layout = gardenSceneLayout(world, { compact, pose });
        const view = gardenSceneViewport(layout, ...viewport);
        require(!!view, `${size}/${state.name}: 有効なviewportを計算できない`);
        if (!view) continue;
        const raw = JSON.stringify(world), rng = world.rngState;
        const fullGeometry = oracle.renderer.render(world, time, pose); renders++;
        const full = oracle.ctx.getImageData(0, 0, oracle.canvas.width, oracle.canvas.height).data; readbacks++;
        const options = state.full ? undefined : state.invalid
          ? { visibleBounds: { left: 0, top: 0, right: NaN, bottom: 1 } }
          : { visibleBounds: view.visibleBounds };
        const limitedGeometry = limited.renderer.render(world, time, pose, options); renders++;
        const pixels = limited.ctx.getImageData(0, 0, limited.canvas.width, limited.canvas.height).data; readbacks++;
        const frameLabel = `${size}/${state.name}`;
        require(raw === JSON.stringify(world) && world.rngState === rng, `${frameLabel}: 描画が世界/RNGを変更`);
        const sameFrameGeometry = same(fullGeometry, limitedGeometry) && same(fullGeometry.worldBounds, layout.worldBounds)
          && same(fullGeometry.characterBounds, layout.characterBounds);
        require(sameFrameGeometry, `${frameLabel}: 同frameのscene形状が一致しない`);
        const placementFromDraw = gardenViewport(oracle.canvas.width, oracle.canvas.height, ...viewport,
          fullGeometry.characterBounds, { width: layout.viewWidth, height: layout.viewHeight });
        require(same(view.placement, placementFromDraw), `${frameLabel}: 事前配置と描画後の配置が違う`);
        require(oracle.canvas.width === limited.canvas.width && oracle.canvas.height === limited.canvas.height
          && oracle.canvas.width === layout.pixelWidth && oracle.canvas.height === layout.pixelHeight,
        `${frameLabel}: 全景Canvas寸法を変更`);
        const bounds = state.full || state.invalid
          ? { left: 0, top: 0, right: layout.pixelWidth, bottom: layout.pixelHeight } : view.visibleBounds;
        const diff = difference(full, pixels, layout.pixelWidth, bounds);
        require(diff.pixels === 0, `${frameLabel}: 可視/full復元のRGBA差${diff.pixels}、最大${diff.maxChannelDelta}`);
        if (Object.values(view.visibleBounds).some(value => !Number.isInteger(value))) partialPixelStates++;
        const patchBounds = { left: layout.offsetX + patch.x * layout.tile, top: layout.offsetY + patch.y * layout.tile,
          right: layout.offsetX + (patch.x + patch.width) * layout.tile, bottom: layout.offsetY + (patch.y + patch.height) * layout.tile };
        if (state.name === 'patch-visible-before') patchBefore = full;
        if (state.name === 'patch-hidden') hiddenBounds = view.visibleBounds;
        if (state.mutatePatch) require(patchBounds.left > hiddenBounds.right + layout.tile
          && patchBounds.top > hiddenBounds.bottom + layout.tile, `${frameLabel}: 変更する水/草が可視外haloの外ではない`);
        let changedPatchPixels = null;
        if (state.name === 'patch-reentered') {
          require(patchBounds.left >= view.visibleBounds.left && patchBounds.right <= view.visibleBounds.right
            && patchBounds.top >= view.visibleBounds.top && patchBounds.bottom <= view.visibleBounds.bottom,
          `${frameLabel}: 変更済み領域が画面内へ戻っていない`);
          changedPatchPixels = difference(patchBefore, full, layout.pixelWidth, patchBounds).pixels;
          require(changedPatchPixels > 0, `${frameLabel}: 再入場で水/草の実画素変化を検査できない`);
        }
        checks.push({ size, name: state.name, pose, time, visibleBounds: view.visibleBounds, placement: view.placement,
          comparedFullCanvas: !!(state.full || state.invalid), diff, changedPatchPixels, sameFrameGeometry,
          worldAndRngUnchanged: raw === JSON.stringify(world) && world.rngState === rng });
      }
      require(partialPixelStates > 0, `${size}: 部分logical pixelを検査できていない`);
      require(renders === readbacks && renders === states.length * 2, `${size}: 各描画1回だけのreadbackではない`);
      require(same(naturalCounts, { trees: world.trees.length, flowers: world.flowers.length, bushes: world.bushes.length, nest: !!world.nest }),
        `${size}: 自然の木花/寝床のfixtureを失った`);
      summaries.push({ size, states: states.length, renders, readbacks, partialPixelStates, bank, pathPoint, patch, naturalCounts });
    }
    return { failures, checks, summaries,
      method: '制御した描画位置と地表条件。木花/寝床は生成状態を保持。full/visibleで同じworld/time/poseと描画読取履歴、1描画1全Canvas読取後にtyped配列だけを比較。自然経過・速度の評価とは区別する。' };
  });
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, 'visible-ground.json'), JSON.stringify(facts, null, 2));
  assert.deepEqual(facts.failures, [], facts.failures.join('\n'));
  return facts.summaries;
}
