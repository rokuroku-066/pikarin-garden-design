// 計算27の手動fixture: 手動の木/倒木を作る時点で中立主枝を含める。保存直前の補正はしない。
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 残量を設定した制御画像。自然な枯死の記録とは分けて形・岸・重なりを確かめる。 */
export async function deadwoodCase(page, output) {
  const facts = await page.evaluate(async () => {
    const [{ createWorld }, { createRenderer }, { loadPikarinSprites, drawPikarin }, storage] = await Promise.all([
      import('/src/simulation/world.js'), import('/src/rendering/renderer.js'),
      import('/src/rendering/pikarin.js'), import('/src/persistence/storage.js')]);
    await loadPikarinSprites();
    const checks = [], failures = [], scenes = [], place = { x: 18, y: 16 };
    const require = (condition, label) => { if (!condition && failures.length < 60) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
    const differences = (a, b) => {
      const points = [];
      for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].some(c => a[i + c] !== b[i + c])) points.push(i / 4);
      return points;
    };
    const memory = () => { const values = new Map(); return { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) }; };
    function fixture(season = 'spring') {
      const world = createWorld({ seed: '同じ根元に残る倒木', terrain: 'meadow', climate: 'mild', season });
      world.tick = 600; world.weather = 'sunny';
      world.trees = []; world.flowers = []; world.seeds = []; world.bushes = []; world.abandonedNests = [];
      world.deadwood = []; world.nextTreeId = 2;
      for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false, moisture: 0.5,
        fertility: 0.6, grass: 0.2, shade: 0, wear: 0, visits: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
      Object.assign(world.nest, { x: 4, y: 4, leaves: 0.8, twigs: 0.8, comfort: 0.8, dampExposure: 0 });
      Object.assign(world.character, { x: 4, y: 4, previousX: 4, previousY: 4, facing: 'front', action: 'explore', intent: 'explore',
        path: [], target: null, carrying: null, carryingFrom: null, materialKind: null, inspectKind: null, actionTicks: 0, moveCooldown: 0,
        wetness: 0, hunger: 10, energy: 95, light: 90, memory: [], experiences: [] });
      return world;
    }
    const remnant = (remaining = 1, growth = 1) => ({ id: 0, ...place, shape: 2572115908, growth, remaining, branches: [4, 0].map(direction => ({ parent: -1, direction, length: growth })) });
    const originalCreate = document.createElement.bind(document);
    let recording = false, layers = 0;
    document.createElement = (...args) => { if (recording && args[0] === 'canvas') layers++; return originalCreate(...args); };
    try {
      for (const compact of [false, true]) {
        const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const renderer = createRenderer(canvas, { compact });
        let draws = 0, badRectangles = 0, worldBounds; layers = 0;
        const pointInCanvas = (point, yOffset = 0.7) => ({
          x: worldBounds.left + Math.round((point.x + 0.5) * tile),
          y: worldBounds.top + Math.round((point.y + yOffset) * tile),
        });
        const originalFill = ctx.fillRect.bind(ctx);
        ctx.fillRect = (x, y, width, height) => {
          if (![x, y, width, height].every(Number.isInteger) || width <= 0 || height <= 0) badRectangles++;
          return originalFill(x, y, width, height);
        };
        const render = world => {
          const raw = JSON.stringify(world); recording = true;
          try { ({ worldBounds } = renderer.render(world, 0)); } finally { recording = false; }
          draws++;
          require(raw === JSON.stringify(world), `${size}: 世界/RNG変更`);
          require(ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over' && !ctx.imageSmoothingEnabled
            && ctx.getTransform().isIdentity, `${size}: Canvas状態`);
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const gallery = (name, frames) => {
          const image = document.createElement('canvas'); image.width = 960; image.height = 34 + Math.ceil(frames.length / 4) * 150;
          const g = image.getContext('2d'); g.imageSmoothingEnabled = false;
          g.fillStyle = '#edf0e2'; g.fillRect(0, 0, image.width, image.height); g.fillStyle = '#34452c'; g.font = '12px sans-serif';
          g.fillText(`CONTROLLED deadwood / ${size}; state values set directly; original drawing rules`, 5, 18);
          const source = document.createElement('canvas'); source.width = canvas.width; source.height = canvas.height;
          const sourceContext = source.getContext('2d');
          for (const [index, frame] of frames.entries()) {
            const x = index % 4 * 240, y = 34 + Math.floor(index / 4) * 150;
            g.fillText(frame.label, x + 5, y + 15);
            sourceContext.putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
            const focus = pointInCanvas(frame.focus ?? place), sx = Math.max(0, Math.min(canvas.width - 80, focus.x - 40));
            const sy = Math.max(0, Math.min(canvas.height - 42, focus.y - 28));
            g.drawImage(source, sx, sy, 80, 42, x, y + 22, 240, 126);
          }
          scenes.push({ name: `${name}-${size}`, data: image.toDataURL() });
        };
        for (let i = 0; i < 5; i++) render(fixture());
        const amountFrames = [], summaries = [];
        for (const season of ['spring', 'summer', 'autumn', 'winter']) {
          const world = fixture(season), ground = render(world), samples = [];
          const absent = structuredClone(world); delete absent.deadwood;
          require(equal(ground, render(absent)), `${size}/${season}: 旧入力と空配列の差`);
          for (const remaining of [1, 0.5, 0.12, 0]) {
            world.deadwood = [remnant(remaining)];
            const pixels = render(world), points = differences(pixels, ground);
            require(equal(pixels, render(world)), `${size}/${season}/${remaining}: 再描画差`);
            if (remaining === 0) require(points.length === 0, `${size}/${season}: 残量0の跡`);
            else {
              require(storage.validateWorld(world).ok, `${size}/${season}: 制御保存形式`);
              require(points.length > 0, `${size}/${season}/${remaining}: 倒木が見えない`);
              const cache = memory(), saved = storage.saveWorld(world, cache), loaded = storage.loadWorld(cache);
              require(saved.ok && Boolean(loaded.world), `${size}/${season}/${remaining}: 保存再開`);
              if (loaded.world) require(equal(pixels, render(loaded.world)), `${size}/${season}/${remaining}: 再開画素差`);
            }
            samples.push({ remaining, pixels: points.length });
            amountFrames.push({ label: `${season} / remaining ${remaining}`, pixels });
          }
          require(samples[0].pixels > samples[1].pixels && samples[1].pixels > samples[2].pixels,
            `${size}/${season}: 風化による実面積の減少`);
          summaries.push({ season, samples });
        }
        gallery('deadwood-remaining', amountFrames);
        const world = fixture(), ground = render(world), formFrames = [];
        for (const growth of [0.06, 0.3, 0.6, 1]) {
          world.deadwood = [remnant(1, growth)];
          const pixels = render(world), points = differences(pixels, ground);
          require(points.length > 0, `${size}/${growth}: 元の成長量の跡`);
          formFrames.push({ label: `fixed growth ${growth}`, pixels });
        }
        const boundaryCounts = [];
        for (const position of [{ x: 0, y: 0 }, { x: 39, y: 0 }, { x: 0, y: 29 }, { x: 39, y: 29 }, place]) {
          const shore = fixture();
          for (let y = Math.max(0, position.y - 1); y <= Math.min(29, position.y + 1); y++) {
            for (let x = Math.max(0, position.x - 1); x <= Math.min(39, position.x + 1); x++) {
              if (x !== position.x || y !== position.y) shore.tiles[y * 40 + x].terrain = 'water';
            }
          }
          const empty = render(shore); shore.deadwood = [{ ...remnant(), ...position }];
          const pixels = render(shore), points = differences(pixels, empty);
          require(points.length > 0, `${size}/${position.x},${position.y}: 岸の根元消失`);
          require(points.every(p => {
            const x = Math.floor((p % canvas.width - worldBounds.left) / tile);
            const y = Math.floor((Math.floor(p / canvas.width) - worldBounds.top) / tile);
            return x >= 0 && x < shore.width && y >= 0 && y < shore.height
              && shore.tiles[y * shore.width + x].terrain === 'land';
          }),
            `${size}/${position.x},${position.y}: 水面へ伸びる倒木`);
          boundaryCounts.push({ ...position, pixels: points.length });
          formFrames.push({ label: `shore/root ${position.x},${position.y}`, pixels, focus: position });
        }
        // 同根の後代は古い低い跡の上に描く。現在の幹を跡が塗り潰さない。
        const successor = fixture(); successor.trees = [{ id: 1, ...place, shape: 1427, growth: 0.12, vitality: 0.9, exhaustion: 0, fruit: 0, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 0.12 })) }];
        successor.deadwood = [remnant()];
        formFrames.push({ label: 'same root: actual tree + remains', pixels: render(successor) });
        const without = structuredClone(successor); without.deadwood = [];
        const treePixels = render(without), withBoth = render(successor);
        const { x: rootX, y: rootY } = pointInCanvas(place);
        for (let y = rootY - 8; y <= rootY; y++) {
          const p = (y * canvas.width + rootX) * 4;
          require([0, 1, 2, 3].every(c => treePixels[p + c] === withBoth[p + c]), `${size}: 同根の幹を倒木が覆う`);
        }
        // 本体の実alpha領域に倒木の色が混ざらず、前後の植物にも従来の2層だけを使う。
        for (const facing of ['front', 'back', 'left', 'right']) {
          const actor = fixture(); Object.assign(actor.character, { ...place, previousX: place.x, previousY: place.y, facing });
          const plain = render(actor); actor.deadwood = [remnant()]; const actual = render(actor);
          const body = document.createElement('canvas'); body.width = canvas.width; body.height = canvas.height;
          const bodyCtx = body.getContext('2d');
          const foot = pointInCanvas(place, 0.8);
          drawPikarin(bodyCtx, foot.x, foot.y,
            { facing, action: 'explore', moving: false, carrying: null, visualTime: 0, wetness: 0 });
          const mask = bodyCtx.getImageData(0, 0, body.width, body.height).data;
          for (let p = 0; p < mask.length; p += 4) if (mask[p + 3] === 255) {
            require([0, 1, 2, 3].every(c => plain[p + c] === actual[p + c]), `${size}/${facing}: 本体の色へ倒木が混入`);
          }
          formFrames.push({ label: `actor ${facing} at same root`, pixels: actual });
        }
        const overlap = fixture(); Object.assign(overlap.character, { ...place, previousX: place.x, previousY: place.y });
        overlap.trees = [0, 1].map((id, i) => ({ id, x: place.x + i, y: place.y + 1, shape: 731 + id, growth: 1, vitality: 1, exhaustion: 0, fruit: 1, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) }));
        overlap.nextTreeId = 3; overlap.deadwood = [{ ...remnant(), id: 2 }];
        render(overlap); const layerCount = layers;
        for (const remaining of [0.5, 0.05, 0, 1]) { overlap.deadwood[0].remaining = remaining; render(overlap); }
        require(layerCount === 2 && layers === layerCount, `${size}: Canvas2枚の再利用 (${layers})`);
        require(badRectangles === 0, `${size}: 非整数または空の矩形`);
        gallery('deadwood-forms-and-overlap', formFrames);
        checks.push({ size, draws, layers, badRectangles, summaries, boundaryCounts });
      }
    } finally { document.createElement = originalCreate; }
    return { checks, failures, scenes };
  });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'deadwood-results.json'), `${JSON.stringify(result, null, 2)}\n`);
  assert.deepEqual(facts.failures, [], facts.failures.join('\n'));
  return { checks: facts.checks, screenshots: result.scenes };
}
