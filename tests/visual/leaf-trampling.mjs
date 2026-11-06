import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 制御した実経路の一歩を、葉山の段階境界と離脱後の地表表示へつなぐ。自然頻度は扱わない。 */
export async function leafTramplingCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { findPath } = await import('/src/simulation/spatial.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { validateWorld, saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [], point = { x: 11, y: 10 };
    const require = (ok, label) => { if (!ok) failures.push(label); };
    const close = (a, b) => Math.abs(a - b) < 1e-12;
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const differences = (a, b) => {
      const pixels = [];
      for (let p = 0; p < a.length; p += 4) if ([0, 1, 2, 3].some(k => a[p + k] !== b[p + k])) pixels.push(p / 4);
      return pixels;
    };
    function fixture(litter = .31) {
      const w = createWorld({ seed: '実通行で葉の跡が戻る', season: 'spring' });
      w.tick = 601; w.weather = 'sunny';
      w.trees = []; w.bushes = []; w.flowers = []; w.seeds = []; w.deadwood = []; w.abandonedNests = [];
      for (const cell of w.tiles) Object.assign(cell, { terrain: 'land', shore: false, grass: 0,
        moisture: .5, fertility: .4, shade: 0, wear: 0, visits: 0, litter: 0, twigs: 0, puddle: 0, footprints: 0 });
      Object.assign(w.nest, { x: 3, y: 3, leaves: .8, twigs: .8, comfort: .8, repairs: 0, dampExposure: 0 });
      Object.assign(w.character, { x: 10, y: 10, previousX: 10, previousY: 10, facing: 'right',
        action: 'walk', intent: 'explore', target: { x: 15, y: 10 }, actionTicks: 0, moveCooldown: 0,
        hunger: 15, energy: 95, light: 95, wetness: 0, carrying: null, carryingFrom: null,
        materialKind: null, gatherSource: null, cutTarget: null, lightTarget: null, inspectKind: null,
        inspectFlowerId: null, lastLeisureTick: 601, lastBuildTick: 0, memory: [], experiences: [] });
      w.character.path = findPath(w, w.character, w.character.target);
      w.tiles[point.y * w.width + point.x].litter = litter;
      require(validateWorld(w).ok && w.character.path?.length === 5, '事前に有効な5歩の実経路を構築');
      return w;
    }
    const initial = fixture(), after = structuredClone(initial), legacy = structuredClone(initial);
    legacy.simulationVersion = 31;
    const index = point.y * initial.width + point.x;
    stepWorld(after); stepWorld(legacy);
    require(after.character.x === point.x && after.character.y === point.y && after.stats.steps === 1,
      '最初の実一歩で対象セルへ到着');
    require(close(after.tiles[index].litter, .29) && close(after.tiles[index].fertility, .4012)
      && after.tiles[index].visits === 1, '一歩の実減少と同セルへの土の還元');
    const stepped = structuredClone(after), stock = after.tiles[index].litter, soil = after.tiles[index].fertility;
    stepWorld(after, 2);
    require(after.stats.steps === 1 && after.tiles[index].litter === stock && after.tiles[index].fertility === soil,
      '次の歩行までの待ちでは葉と還元を重複しない');
    stepWorld(after, 10); stepWorld(legacy, 12);
    require(after.character.x === 15 && after.character.y === 10 && after.stats.steps === 5,
      '同じ実経路を歩き、主役が葉から4セル離脱');
    require(after.tiles[index].litter === stock && validateWorld(after).ok, '離脱中も一歩分の葉量を維持');
    const noActor = world => { const copy = structuredClone(world); copy.character = null; return copy; };
    const data = new Map(), memory = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
    require(saveWorld(stepped, memory).ok, '一歩直後を正規保存');
    const restored = loadWorld(memory).world;
    require(restored && JSON.stringify(restored) === JSON.stringify(stepped), '一歩直後の全状態を復元');
    if (restored) { stepWorld(restored, 12); require(JSON.stringify(restored) === JSON.stringify(after), '保存再開後の離脱が一致'); }
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12, scale = compact ? 3 : 2;
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      const render = world => {
        const raw = JSON.stringify(world); renderer.render(world, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        require(JSON.stringify(world) === raw, `${size}: 描画で葉/土/世界/RNGを変更`);
        return pixels;
      };
      for (let warmup = 0; warmup < 5; warmup++) render(initial);
      const frames = [
        { label: 'before: pile .31', pixels: render(initial) },
        { label: 'real step: leaves .29', pixels: render(stepped) },
        { label: 'walked away: leaves .29', pixels: render(after) },
        { label: 'diagnostic: old .31', pixels: render(noActor(legacy)) },
        { label: 'diagnostic: stepped .29', pixels: render(noActor(after)) },
      ];
      const oldAway = render(legacy), newAway = render(after), changed = differences(oldAway, newAway);
      require(changed.length > 0 && changed.every(p => {
        const x = p % canvas.width - 24 - point.x * tile, y = Math.floor(p / canvas.width) - 44 - point.y * tile;
        return x >= 0 && x < tile && y >= 0 && y < tile;
      }), `${size}: 実葉量の段階差が離脱後の同セルだけへ戻る`);
      require(equal(newAway, render(after)), `${size}: 同量を再描画して同じ画素へ戻る`);
      if (restored) require(equal(newAway, render(restored)), `${size}: 保存再開後の地表画素差`);
      const zero = fixture(0), oldZero = structuredClone(zero); oldZero.simulationVersion = 31;
      stepWorld(zero, 13); stepWorld(oldZero, 13);
      require(equal(render(zero), render(oldZero)), `${size}: 葉0の実歩行は旧全画素を保持`);
      frames.push({ label: 'zero: old/new identical', pixels: render(zero) });
      const sheet = document.createElement('canvas'), sw = 11 * tile, sh = 9 * tile, fw = sw * scale, fh = sh * scale + 24;
      sheet.width = 3 * fw; sheet.height = 2 * fh;
      const g = sheet.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#edf0e2'; g.fillRect(0, 0, sheet.width, sheet.height);
      const source = document.createElement('canvas'); source.width = canvas.width; source.height = canvas.height;
      for (const [i, frame] of frames.entries()) {
        source.getContext('2d').putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
        const x = i % 3 * fw, y = Math.floor(i / 3) * fh;
        g.fillStyle = '#34452c'; g.font = '11px sans-serif'; g.fillText(frame.label, x + 4, y + 14);
        g.drawImage(source, 24 + 8 * tile, 44 + 4 * tile, sw, sh, x, y + 24, fw, sh * scale);
      }
      scenes.push({ name: `leaf-trampling-${size}`, data: sheet.toDataURL() });
      checks.push({ size, realSteps: after.stats.steps, changedLeafPixels: changed.length, stockAfterStep: stock,
        sameCellFertility: soil, saveResume: true, zeroLegacyPixels: true });
    }
    return { failures, checks, scenes };
  });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  await writeFile(resolve(output, 'leaf-trampling.json'), JSON.stringify({ failures: facts.failures, checks: facts.checks }, null, 2));
  assert.deepEqual(facts.failures, []);
  return facts.checks;
}
