import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function nestEnrichmentCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const check = (ok, message) => { if (!ok) failures.push(message); };
    const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const world = createWorld({ seed: '積み重ねる寝床', season: 'spring' });
      world.tick = 600; world.weather = 'sunny'; world.weatherTicks = 1000;
      world.trees = []; world.bushes = []; world.flowers = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
      for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false, grass: 0.2, moisture: 0.5,
        shade: 0, wear: 0, litter: 0, twigs: 0, puddle: 0, footprints: 0 });
      Object.assign(world.nest, { x: 15, y: 14, leaves: 0, twigs: 0, comfort: 0, dampExposure: 0 });
      Object.assign(world.character, { x: 30, y: 20, previousX: 30, previousY: 20,
        action: 'rest', intent: 'explore', target: null, path: [], carrying: null, materialKind: null });
      const canvas = document.createElement('canvas'), renderer = createRenderer(canvas, { compact });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      let draws = 0, worldBounds;
      const canvasX = cellX => worldBounds.left + Math.round(cellX * tile);
      const canvasY = cellY => worldBounds.top + Math.round(cellY * tile);
      const render = (value = world) => {
        const before = JSON.stringify(value); worldBounds = renderer.render(value, 0).worldBounds; draws++;
        check(worldBounds?.left === 24 && worldBounds?.top === 44
          && worldBounds.width === value.width * tile && worldBounds.height === value.height * tile
          && canvas.width === worldBounds.width + 48 && canvas.height === worldBounds.height + 50,
        `${size}: 世界原点/余白/実描画寸法`);
        check(JSON.stringify(value) === before, `${size}: 描画が世界/乱数を変更`);
        check(ctx.getTransform().isIdentity && ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over'
          && !ctx.imageSmoothingEnabled, `${size}: Canvas状態が復帰しない`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      // 初回のGPU描画から画素読取用Canvasへの切替で影の丸めが変わる環境を除く。
      for (let pass = 0; pass < 5; pass++) render();
      const base = render(), noNest = structuredClone(world); noNest.nest = null;
      check(same(base, render(noNest)), `${size}: 材料0で敷面が現れる`);
      const amounts = [0, 0.16, 0.48, 1, 1.6, 2.4], frames = [], stages = [];
      const footprint = pixels => {
        const points = [];
        for (let p = 0; p < pixels.length; p += 4) if ([0, 1, 2, 3].some(c => pixels[p + c] !== base[p + c])) points.push(p / 4);
        const xs = points.map(p => p % canvas.width), ys = points.map(p => Math.floor(p / canvas.width));
        return { pixels: points.length, width: points.length ? Math.max(...xs) - Math.min(...xs) + 1 : 0,
          height: points.length ? Math.max(...ys) - Math.min(...ys) + 1 : 0 };
      };
      for (const amount of amounts) {
        Object.assign(world.nest, { leaves: amount, twigs: amount });
        const pixels = render(); check(same(pixels, render()), `${size}/${amount}: 再描画差`);
        const shape = footprint(pixels);
        check(shape.width <= 56 && shape.height <= 28, `${size}/${amount}: 低い寝床の寸法を超える`);
        stages.push({ amount, ...shape }); frames.push({ label: `葉/枝 ${amount}`, pixels });
      }
      check(stages[5].pixels > stages[3].pixels && stages[3].pixels > stages[1].pixels,
        `${size}: 材料の蓄積で見た目の量が増えない`);
      check(stages[5].width > stages[1].width && stages[5].height > stages[1].height,
        `${size}: 厚みと縁が育たない`);
      for (const [leaves, twigs, label] of [[2.4, 0, '葉だけ'], [0, 2.4, '枝だけ'], [2.4, 1, '葉多め'], [1, 2.4, '枝多め']]) {
        Object.assign(world.nest, { leaves, twigs }); frames.push({ label, pixels: render() });
      }
      check(!same(frames[6].pixels, frames[7].pixels) && !same(frames[8].pixels, frames[9].pixels), `${size}: 葉と枝の役割が同じ`);
      for (const amount of [1.6, 0.48, 2.4, 0]) {
        Object.assign(world.nest, { leaves: amount, twigs: amount });
        check(same(render(), frames[amounts.indexOf(amount)].pixels), `${size}/${amount}: 減量/再建で形を再抽選`);
      }
      Object.assign(world.nest, { leaves: 2.4, twigs: 2.4 });
      const full = render(), memory = new Map();
      const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)) };
      check(saveWorld(world, storage).ok, `${size}: 豪華な寝床を保存できない`);
      const loaded = loadWorld(storage);
      check(loaded.world && same(full, render(loaded.world)), `${size}: 保存再開で寝床の画素が変わる`);
      for (const action of ['sleep', 'build']) {
        Object.assign(world.character, { x: 15, y: 14, previousX: 15, previousY: 14, action, intent: action,
          target: { x: 15, y: 14 }, carrying: action === 'build' ? 'leaf' : null, materialKind: action === 'build' ? 'leaf' : null });
        frames.push({ label: action, pixels: render() });
      }
      const sheet = document.createElement('canvas'); sheet.width = 1152; sheet.height = 316;
      const g = sheet.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#eef0e4'; g.fillRect(0, 0, sheet.width, sheet.height);
      const scratch = document.createElement('canvas'); scratch.width = canvas.width; scratch.height = canvas.height;
      const sx = scratch.getContext('2d');
      for (let i = 0; i < frames.length; i++) {
        const x = i % 6 * 192, y = Math.floor(i / 6) * 158;
        sx.putImageData(new ImageData(frames[i].pixels, canvas.width, canvas.height), 0, 0);
        g.fillStyle = '#39442c'; g.font = '12px sans-serif'; g.fillText(`${size} / ${frames[i].label}`, x + 4, y + 17);
        g.drawImage(scratch, canvasX(15.5) - 32, canvasY(14.7) - 43, 64, 46, x, y + 20, 192, 138);
      }
      scenes.push({ name: `nest-enrichment-${size}`, data: sheet.toDataURL() });
      checks.push({ size, draws, stages });
    }
    return { failures, checks, scenes };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'nest-enrichment-results.json'), JSON.stringify(result, null, 2));
  assert.deepEqual(facts.failures, []);
  return result;
}
