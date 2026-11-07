import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { furnishingWorld } from '../support/nest-furnishing-fixtures.js';

/** 制御した段階画像と実歩行から葺く工程を確認する。自然発生頻度とは区別する。 */
export async function nestRoofCase(page, output) {
  const facts = await page.evaluate(async initial => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { drawPikarin, loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { emptyFurnishings, FURNISHING_CAPACITY } = await import('/src/simulation/nest-furnishing.js');
    const { saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    const { describeAction } = await import('/src/ui/narrative.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const check = (ok, label) => { if (!ok && failures.length < 60) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const difference = (a, b) => {
      const positions = [];
      for (let p = 0; p < a.length; p += 4) if ([0, 1, 2, 3].some(c => a[p + c] !== b[p + c])) positions.push(p / 4);
      return positions;
    };
    const restored = world => {
      const data = new Map(), storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
      const saved = saveWorld(world, storage), loaded = loadWorld(storage);
      check(saved.ok && Boolean(loaded.world), `保存と再開: ${saved.error ?? loaded.error ?? ''}`);
      if (loaded.world) check(JSON.stringify(world) === JSON.stringify(loaded.world), '保存で世界/乱数/工程が変わる');
      return loaded.world;
    };
    const fixture = () => {
      const world = structuredClone(initial);
      for (const t of world.tiles) Object.assign(t, { grass: .18, wear: 0, litter: 0, twigs: 0, puddle: 0, footprints: 0 });
      Object.assign(world.nest, { x: 16, y: 16, leaves: 1.8, twigs: 1.8,
        furnishings: { ...FURNISHING_CAPACITY, loft: .8, order: .8 } });
      Object.assign(world.character, { x: 32, y: 23, previousX: 32, previousY: 23,
        action: 'rest', intent: 'explore', target: null, path: [], nestTask: null });
      return world;
    };
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let draws = 0, rectangles = [];
      const fill = ctx.fillRect.bind(ctx);
      ctx.fillRect = (x, y, width, height) => {
        check([x, y, width, height].every(Number.isInteger) && width > 0 && height > 0, `${size}: 整数ドット`);
        const m = ctx.getTransform(); rectangles.push([x + m.e, y + m.f, width, height, ctx.fillStyle].join(','));
        return fill(x, y, width, height);
      };
      const render = world => {
        const before = JSON.stringify(world); rectangles = []; renderer.render(world, 0); draws++;
        check(before === JSON.stringify(world), `${size}: 世界/乱数不変`);
        check(ctx.getTransform().isIdentity && ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over'
          && !ctx.imageSmoothingEnabled, `${size}: Canvas状態を復元`);
        check(canvas.width === world.width * tile + 48 && canvas.height === world.height * tile + 50, `${size}: 既存の外縁を保持`);
        return { pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data, rectangles: [...rectangles] };
      };
      const frames = [], world = fixture();
      for (let i = 0; i < 4; i++) render(world);
      // 各量で床の材料をそろえ、実際に屋根へ加わった画素だけを取り出す。
      const stagePixels = [];
      for (const amount of [0, .08, .24, .48]) {
        const w = structuredClone(world); w.nest.furnishings.roof = amount;
        w.nest.leaves = 1.32 + amount;
        const pixels = render(w).pixels;
        check(equal(pixels, render(w).pixels), `${size}/${amount}: 再描画一致`);
        if (stagePixels.length) check(difference(stagePixels.at(-1), pixels).length > 20, `${size}/${amount}: 屋根の段階が変わらない`);
        stagePixels.push(pixels); frames.push({ label: `葉屋根 ${amount}`, world: w, pixels });
      }
      const fullPixels = render(world).pixels, resumed = restored(world);
      if (resumed) check(equal(fullPixels, render(resumed).pixels), `${size}: 保存再開画素`);
      const unsupported = structuredClone(world); unsupported.nest.furnishings.frame = 0;
      const unsupportedPixels = render(unsupported).pixels;
      check(difference(fullPixels, unsupportedPixels).length > 100, `${size}: 支えが失われても浮いた屋根`);
      frames.push({ label: '支えを失った残葉', world: unsupported, pixels: unsupportedPixels });
      const zero = structuredClone(world); zero.nest.leaves = zero.nest.twigs = 0;
      const absent = structuredClone(zero); absent.nest = null;
      check(equal(render(zero).pixels, render(absent).pixels), `${size}: 材料0で屋根が残る`);
      const old = fixture(); old.abandonedNests = [structuredClone(old.nest)];
      Object.assign(old.nest, { leaves: 0, twigs: 0, furnishings: emptyFurnishings() });
      const oldPixels = render(old).pixels, oldWithout = structuredClone(old);
      oldWithout.abandonedNests[0].furnishings.roof = 0; oldWithout.abandonedNests[0].leaves -= .48;
      check(difference(oldPixels, render(oldWithout).pixels).length > 50, `${size}: 旧居の残る屋根を表示`);
      frames.push({ label: '旧居の低い屋根', world: old, pixels: oldPixels });

      // 全部材/厚み最大でも四隅の実描画が既存Canvas内に収まる。
      for (const x of [0, world.width - 1]) for (const y of [0, world.height - 1]) for (const aspect of [0, 1])
        for (const roof of [.0001, .04, .08, .48]) {
        const corner = fixture(); corner.character = null;
        Object.assign(corner.nest, { x, y, leaves: 2.4, twigs: 2.4 });
        corner.nest.furnishings = { ...emptyFurnishings(), frame: .48, roof, loft: 1 };
        corner.nest.architecture.aspect = aspect;
        corner.nest.materialTraits = { leafWidth: 1, branchSpread: 1 };
        const none = structuredClone(corner); none.nest = null;
        const counts = new Map();
        for (const r of render(none).rectangles) counts.set(r, (counts.get(r) ?? 0) + 1);
        const added = render(corner).rectangles.filter(r => {
          if ((counts.get(r) ?? 0) > 0) { counts.set(r, counts.get(r) - 1); return false; } return true;
        });
        check(added.length > 100 && added.every(r => {
          const [px, py, width, height] = r.split(',').map(Number);
          return px >= 0 && py >= 0 && px + width <= canvas.width && py + height <= canvas.height;
        }), `${size}/${x},${y}/${aspect}/${roof}: 屋根/部位が端で切れる`);
      }

      // 屋根のある寝床で眠る時と北側で葺く時も、本体の上部/顔の色を保持する。
      const bodyCanvas = document.createElement('canvas'); bodyCanvas.width = 104; bodyCanvas.height = 94;
      const ink = bodyCanvas.getContext('2d', { willReadFrequently: true });
      const bodyChecks = [];
      for (const action of ['sleep', 'nestWork', 'shelter']) {
        const w = fixture(), y = w.nest.y - Number(action === 'nestWork');
        Object.assign(w.character, { x: w.nest.x, y, previousX: w.nest.x, previousY: y,
          action, intent: action, nestTask: action === 'nestWork' ? 'roof' : null, actionTicks: 12,
          target: { x: w.nest.x, y }, path: [], facing: 'front' });
        const pixels = render(w).pixels;
        ink.clearRect(0, 0, 104, 94);
        drawPikarin(ink, 52, 68, { action, nestTask: w.character.nestTask, actionTicks: 12, facing: 'front', visualTime: 0 });
        const body = ink.getImageData(0, 0, 104, 94).data;
        const cx = 24 + Math.round((w.character.x + .5) * tile), cy = 44 + Math.round((y + .8) * tile);
        let count = 0, preserved = 0;
        for (let p = 0; p < body.length; p += 4) if (body[p + 3] === 255) {
          const px = p / 4 % 104 - 52 + cx, py = Math.floor(p / 4 / 104) - 68 + cy;
          if (py >= cy - 14) continue;
          count++; const q = (py * canvas.width + px) * 4;
          if ([0, 1, 2].every(c => body[p + c] === pixels[q + c])) preserved++;
        }
        check(count > 400 && preserved === count, `${size}/${action}: 屋根が顔を上書き ${preserved}/${count}`);
        bodyChecks.push({ action, count, preserved }); frames.push({ label: action, world: w, pixels });
      }

      const episode = structuredClone(initial); Object.assign(episode.nest.furnishings, FURNISHING_CAPACITY, { roof: 0 });
      const timeline = []; let walking, working, finished;
      for (let t = 0; t < 160; t++) {
        stepWorld(episode);
        if (!walking && episode.character.intent === 'nestWork') walking = structuredClone(episode);
        if (!working && episode.character.nestTask === 'roof' && episode.character.action === 'nestWork'
          && episode.character.actionTicks === 12) working = structuredClone(episode);
        if (episode.nest.furnishings.roof > 0) { finished = structuredClone(episode); break; }
      }
      check(walking?.character.path.length > 0 && working && finished, `${size}: 実歩行と屋根作業完了`);
      if (walking && working && finished) {
        check(working.nest.furnishings.roof === 0 && finished.nest.furnishings.roof <= .08,
          `${size}: 完了時だけ実材料を配分`);
        check(describeAction(working).includes('屋根'), `${size}: 実作業の文言`);
        for (const [label, w] of [['屋根を葺きに歩く', walking], ['葺く途中', working], ['一束を葺いた', finished]]) {
          timeline.push({ label, tick: w.tick, task: w.character.nestTask, roof: w.nest.furnishings.roof });
          frames.push({ label, world: w, pixels: render(w).pixels });
        }
        const loaded = restored(working);
        if (loaded) {
          check(equal(render(working).pixels, render(loaded).pixels), `${size}: 作業途中の再開画像`);
          const continuous = structuredClone(working);
          for (let i = 0; i < 48; i++) { stepWorld(continuous); stepWorld(loaded); }
          check(JSON.stringify(continuous) === JSON.stringify(loaded), `${size}: 作業途中の再開計算`);
        }
      }
      // 前景の植物を重ね、屋根と主役の双方が残り、同じ保存から同じ画素へ戻る。
      const covered = fixture(); Object.assign(covered.character, { x: covered.nest.x, y: covered.nest.y,
        previousX: covered.nest.x, previousY: covered.nest.y, action: 'sleep', intent: 'sleep',
        target: { x: covered.nest.x, y: covered.nest.y } });
      const source = createWorld({ seed: '葉屋根の前景', richness: 'lush' });
      covered.trees = source.trees.slice(0, 2).map((tree, i) => ({ ...tree, x: covered.nest.x + i, y: covered.nest.y + 1 }));
      const coveredPixels = render(covered).pixels, without = structuredClone(covered); without.nest.furnishings.roof = 0; without.nest.leaves -= .48;
      check(difference(coveredPixels, render(without).pixels).length > 10, `${size}: 前景越しの屋根が消える`);
      const coveredAgain = restored(covered);
      if (coveredAgain) check(equal(coveredPixels, render(coveredAgain).pixels), `${size}: 前景の再開画素`);
      frames.push({ label: '前景と屋根の下', world: covered, pixels: coveredPixels });

      // 屋根/敷面の描画順が違っても、同じ屋根のマスクを重ねて透過を強めない。
      const maskWorld = fixture(); Object.assign(maskWorld.character, { x: maskWorld.nest.x + 2, y: maskWorld.nest.y,
        previousX: maskWorld.nest.x + 2, previousY: maskWorld.nest.y });
      // compactでも樹冠と実際に重なる、風化して少し垂れた屋根を使う。
      maskWorld.nest.furnishings.frame = .12;
      const noRoof = structuredClone(maskWorld); noRoof.nest.furnishings.roof = 0; noRoof.nest.leaves -= .48;
      const clearRoof = render(maskWorld).pixels, clearGround = render(noRoof).pixels;
      maskWorld.trees = source.trees.slice(0, 1).map(tree => ({ ...tree, x: maskWorld.nest.x, y: maskWorld.nest.y,
        growth: 1, vitality: 1, branches: tree.branches.map(branch => ({ ...branch, length: 1 })) }));
      noRoof.trees = structuredClone(maskWorld.trees);
      const masked = render(maskWorld).pixels, plantsOnly = render(noRoof).pixels;
      let attenuated = 0, maskFailures = 0;
      for (const p of difference(clearRoof, clearGround)) for (const channel of [0, 1, 2]) {
        const q = p * 4 + channel, contrast = clearRoof[q] - plantsOnly[q];
        if (Math.abs(contrast) < 30 || Math.abs(clearGround[q] - plantsOnly[q]) < 15) continue;
        const ratio = (masked[q] - plantsOnly[q]) / contrast;
        if (ratio >= .96) continue; // 植物の影だけが変わる画素は屋根より奥。
        attenuated++;
        if (Math.abs(ratio - .68) > 3 / Math.abs(contrast)) maskFailures++;
      }
      check(attenuated > 10 && maskFailures === 0, `${size}: 屋根マスクの一重合成 ${maskFailures}/${attenuated}`);

      const sheet = document.createElement('canvas'); sheet.width = 960; sheet.height = Math.ceil(frames.length / 5) * 230;
      const out = sheet.getContext('2d'); out.imageSmoothingEnabled = false; out.fillStyle = '#edf0df'; out.fillRect(0, 0, sheet.width, sheet.height);
      const scratch = document.createElement('canvas'); scratch.width = canvas.width; scratch.height = canvas.height;
      for (const [i, f] of frames.entries()) {
        scratch.getContext('2d').putImageData(new ImageData(f.pixels, canvas.width, canvas.height), 0, 0);
        const x = i % 5 * 192, y = Math.floor(i / 5) * 230;
        out.fillStyle = '#34462d'; out.font = '12px sans-serif'; out.fillText(`${size}: ${f.label}`, x + 4, y + 16);
        const nx = 24 + Math.round((f.world.nest.x + .5) * tile), ny = 44 + Math.round((f.world.nest.y + .7) * tile);
        out.drawImage(scratch, nx - 32, ny - 60, 64, 70, x, y + 20, 192, 210);
      }
      scenes.push({ name: `nest-roof-${size}`, data: sheet.toDataURL() });
      checks.push({ size, draws, bodyChecks, timeline, attenuatedRoofChannels: attenuated, roofMaskFailures: maskFailures });
    }
    return { failures, checks, scenes };
  }, furnishingWorld());
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'nest-roof-results.json'), JSON.stringify(result, null, 2));
  assert.deepEqual(facts.failures, []);
  return result;
}
