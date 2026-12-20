import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 健全さを直接設定した制御列。自然な衰弱の時間列とは区別する。 */
export async function treeDeclineCase(page, output) {
  const facts = await page.evaluate(async () => {
    const [{ createWorld }, { createRenderer }, { loadPikarinSprites }, storage] = await Promise.all([
      import('/src/simulation/world.js'), import('/src/rendering/renderer.js'),
      import('/src/rendering/pikarin.js'), import('/src/persistence/storage.js')]);
    await loadPikarinSprites();
    const checks = [], failures = [], scenes = [], place = { x: 18, y: 16 };
    const require = (ok, label) => { if (!ok && failures.length < 80) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const changed = (a, b) => {
      const points = [];
      for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].some(c => a[i + c] !== b[i + c])) points.push(i / 4);
      return points;
    };
    const memory = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }; };
    function fixture(season = 'spring') {
      const world = createWorld({ seed: '弱った枝に残る実', terrain: 'meadow', climate: 'mild', season });
      world.tick = 600; world.weather = 'sunny';
      world.trees = []; world.bushes = []; world.flowers = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
      world.nextTreeId = 8;
      for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false, moisture: 0.5,
        fertility: 0.6, grass: 0, shade: 0, wear: 0, visits: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
      Object.assign(world.nest, { x: 4, y: 4, leaves: 0.8, twigs: 0.8, comfort: 0.8, dampExposure: 0 });
      Object.assign(world.character, { x: 4, y: 4, previousX: 4, previousY: 4, facing: 'front', action: 'explore', intent: 'explore',
        path: [], target: null, carrying: null, carryingFrom: null, materialKind: null, inspectKind: null, actionTicks: 0,
        moveCooldown: 0, wetness: 0, hunger: 10, energy: 95, light: 90, memory: [], experiences: [] });
      return world;
    }
    const tree = (vitality = 1, extra = {}) => ({ id: 0, ...place, shape: 2572115908, growth: 1, vitality,
      exhaustion: 0.3, fruit: 0, branches: [4, 0].map(direction => ({ parent: -1, direction, length: extra.growth ?? 1 })), ...extra });
    const originalCreate = document.createElement.bind(document), originalFill = CanvasRenderingContext2D.prototype.fillRect;
    let recording = false, layers = 0, badRectangles = 0;
    document.createElement = (...args) => { if (recording && args[0] === 'canvas') layers++; return originalCreate(...args); };
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, w, h) {
      if (recording && (![x, y, w, h].every(Number.isInteger) || w <= 0 || h <= 0)) badRectangles++;
      return originalFill.call(this, x, y, w, h);
    };
    try {
      for (const compact of [false, true]) {
        const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const renderer = createRenderer(canvas, { compact });
        let draws = 0, worldBounds; layers = 0; badRectangles = 0;
        const canvasX = cellX => worldBounds.left + Math.round(cellX * tile);
        const canvasY = cellY => worldBounds.top + Math.round(cellY * tile);
        const render = (world, time = 0) => {
          const before = JSON.stringify(world); recording = true;
          try { worldBounds = renderer.render(world, time).worldBounds; } finally { recording = false; }
          draws++;
          require(worldBounds?.left === 24 && worldBounds?.top === 44
            && worldBounds.width === world.width * tile && worldBounds.height === world.height * tile
            && canvas.width === worldBounds.width + 48 && canvas.height === worldBounds.height + 50,
          `${size}: 世界原点/余白/実描画寸法`);
          require(before === JSON.stringify(world), `${size}: 世界/RNG変更`);
          require(ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over' && ctx.getTransform().isIdentity
            && !ctx.imageSmoothingEnabled, `${size}: Canvas状態`);
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const gallery = (name, frames, columns = 6) => {
          const image = document.createElement('canvas'); image.width = columns * 144; image.height = 34 + Math.ceil(frames.length / columns) * 216;
          const g = image.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#edf0e2'; g.fillRect(0, 0, image.width, image.height);
          g.fillStyle = '#34452c'; g.font = '11px sans-serif'; g.fillText(`CONTROLLED tree vitality / ${size}; state values set directly`, 5, 18);
          const source = document.createElement('canvas'); source.width = canvas.width; source.height = canvas.height;
          const s = source.getContext('2d');
          for (const [index, frame] of frames.entries()) {
            const x = index % columns * 144, y = 34 + Math.floor(index / columns) * 216;
            g.fillText(frame.label, x + 4, y + 14);
            s.putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
            const focus = frame.focus ?? place, sx = Math.max(0, Math.min(canvas.width - 72, canvasX(focus.x + 0.5) - 36));
            const sy = Math.max(0, Math.min(canvas.height - 96, canvasY(focus.y + 0.7) - 89));
            g.drawImage(source, sx, sy, 72, 96, x, y + 20, 144, 192);
          }
          scenes.push({ name: `${name}-${size}`, data: image.toDataURL() });
        };
        for (let i = 0; i < 5; i++) render(fixture());
        const vitalityFrames = [], forms = [], seasons = [], boundaries = [], connections = [];
        for (const season of ['spring', 'summer', 'autumn', 'winter']) {
          const world = fixture(season), ground = render(world), samples = [];
          for (const vitality of [1, 0.55, 0.25, 0.12, 0.05, 0.035]) {
            world.trees = [tree(vitality)]; const pixels = render(world);
            require(equal(pixels, render(world)), `${size}/${season}/${vitality}: 再描画差`);
            const rootY = canvasY(place.y + 0.7);
            const aboveGround = changed(pixels, ground).filter(p => Math.floor(p / canvas.width) < rootY - 2).length;
            samples.push({ vitality, aboveGround });
            vitalityFrames.push({ label: `${season} / v ${vitality}`, pixels });
          }
          require(samples[1].aboveGround > samples[2].aboveGround && samples[2].aboveGround > samples[4].aboveGround,
            `${size}/${season}: .55→.25→.05で樹冠の面積が減らない`);
          seasons.push({ season, samples });
          world.trees = [tree(0.55)]; const restored = render(world);
          for (const v of [0.25, 0.035, 0, 0.55]) { world.trees[0].vitality = v; render(world); }
          require(equal(restored, render(world)), `${size}/${season}: 健全さ往復で元画像へ戻らない`);
          const cache = memory(); require(storage.saveWorld(world, cache).ok, `${size}/${season}: 制御保存失敗`);
          const loaded = storage.loadWorld(cache);
          require(Boolean(loaded.world) && equal(restored, render(loaded.world)), `${size}/${season}: 保存再開画素差`);
          for (const boundary of [0.55, 0.035]) {
            world.trees = [tree(boundary)]; const at = render(world);
            world.trees[0].vitality = boundary - 1e-9; const below = render(world);
            world.trees[0].vitality = boundary + 1e-9; const above = render(world);
            const lower = changed(at, below).length, upper = changed(at, above).length;
            require(lower === 0 && upper === 0, `${size}/${season}/${boundary}: 微小な境界差で枝や葉が急変 (${lower}/${upper})`);
            boundaries.push({ season, boundary, lower, upper });
          }
          for (const growth of [0, 0.06, 0.2]) {
            world.trees = [tree(0.55, { growth, shape: 0 })]; const at = render(world);
            world.trees[0].vitality = 0.55 - 1e-8; const below = render(world);
            world.trees[0].vitality = 0.55 + 1e-8; const above = render(world);
            const lower = changed(at, below).length, upper = changed(at, above).length;
            require(lower === 0 && upper === 0, `${size}/${season}/small${growth}: 微小な境界差で小枝が急変 (${lower}/${upper})`);
            boundaries.push({ season, boundary: 0.55, growth, shape: 0, lower, upper });
            if (season === 'spring') forms.push({ label: `g${growth} / v .55`, pixels: at },
              { label: `g${growth} / v .55-eps`, pixels: below });
          }
        }
        gallery('tree-decline-vitality', vitalityFrames);
        // 実の有無で支持枝が変わらず、露出した実が幹へつながることを実画素で見る。
        for (const shape of [2572115908, 731, 1427]) {
          for (const vitality of [0.25, 0.05, 0.035]) {
            const world = fixture(); world.trees = [tree(vitality, { shape })];
            const groundWorld = structuredClone(world); groundWorld.trees = [];
            const ground = render(groundWorld);
            for (const time of [0, 1234, 4321]) {
              world.trees[0].fruit = 0; const bare = render(world, time);
              world.trees[0].fruit = 6; const fruited = render(world, time), fruitPixels = changed(bare, fruited);
              require(fruitPixels.length > 0 && fruitPixels.length <= 54, `${size}/${shape}/${vitality}: 実以外へ差が波及`);
              const solid = new Set(changed(ground, fruited)), root = canvasY(place.y + 0.7) * canvas.width + canvasX(place.x + 0.5);
              const visited = new Set([root]), queue = [root];
              for (let i = 0; i < queue.length; i++) {
                const p = queue[i], x = p % canvas.width, y = Math.floor(p / canvas.width);
                for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                  const nx = x + dx, ny = y + dy, n = ny * canvas.width + nx;
                  if (nx >= 0 && nx < canvas.width && ny >= 0 && ny < canvas.height && solid.has(n) && !visited.has(n)) {
                    visited.add(n); queue.push(n);
                  }
                }
              }
              const disconnected = fruitPixels.filter(p => !visited.has(p)).length;
              require(disconnected === 0, `${size}/${shape}/${vitality}/${time}: 幹から離れた実 ${disconnected}px`);
              connections.push({ shape, vitality, time, fruitPixels: fruitPixels.length, disconnected });
              if (shape === 2572115908 && time === 0) forms.push({ label: `v ${vitality} / fruit 6`, pixels: fruited });
            }
          }
        }
        for (const growth of [0.06, 0.2, 0.4]) {
          const world = fixture(); world.trees = [tree(0.05, { growth, fruit: 1 })];
          const pixels = render(world); require(equal(pixels, render(world)), `${size}/growth${growth}: 小木再描画差`);
          forms.push({ label: `small growth ${growth}`, pixels });
        }
        const right = worldBounds.width / tile - 1, bottom = worldBounds.height / tile - 1;
        for (const position of [{ x: 0, y: 0 }, { x: right, y: 0 }, { x: 0, y: bottom }, { x: right, y: bottom }]) {
          const world = fixture(); world.trees = [tree(0.12, { ...position, fruit: 4 })];
          for (const [index, cell] of world.tiles.entries()) {
            if (Math.abs(index % world.width - position.x) + Math.abs(Math.floor(index / world.width) - position.y) === 1) cell.terrain = 'water';
          }
          const pixels = render(world); require(equal(pixels, render(world)), `${size}/edge${position.x},${position.y}: 端再描画差`);
          forms.push({ label: `edge ${position.x},${position.y}`, pixels, focus: position });
        }
        const overlap = fixture(); Object.assign(overlap.character, { ...place, previousX: place.x, previousY: place.y });
        overlap.trees = [0, 1, 2].map((id, i) => tree(0.12, { id, x: place.x + i - 1, y: place.y + 1, shape: 731 + id, fruit: 3 }));
        for (const facing of ['front', 'back', 'left', 'right']) {
          overlap.character.facing = facing; const pixels = render(overlap);
          require(equal(pixels, render(overlap)), `${size}/${facing}: 多重遮蔽再描画差`);
          forms.push({ label: `3 trees / ${facing}`, pixels });
        }
        const stableLayers = layers;
        for (const vitality of [0.035, 0.55, 1, 0.12]) { for (const t of overlap.trees) t.vitality = vitality; render(overlap); }
        require(layers === 2 && stableLayers === layers, `${size}: Canvas2枚再利用 (${layers})`);
        require(badRectangles === 0, `${size}: 非整数/空矩形 ${badRectangles}`);
        gallery('tree-decline-forms', forms, 4);
        checks.push({ size, draws, layers, badRectangles, seasons, boundaries, connections });
      }
    } finally { document.createElement = originalCreate; CanvasRenderingContext2D.prototype.fillRect = originalFill; }
    return { checks, failures, scenes };
  });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'tree-decline-results.json'), `${JSON.stringify(result, null, 2)}\n`);
  assert.deepEqual(facts.failures, [], facts.failures.join('\n'));
  return { checks: facts.checks, screenshots: result.scenes };
}
