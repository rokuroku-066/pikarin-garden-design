import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 計算39の輪郭と地上葉廃止。制御配置を自然な長期の景観評価と区別する。 */
export async function gardenClearingsCase(page, output, natural = []) {
  const facts = await page.evaluate(async naturalWorlds => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites, drawPikarin } = await import('/src/rendering/pikarin.js');
    const { initializeTreeStructure } = await import('/src/simulation/tree-structure.js');
    const { saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    const { SIMULATION_VERSION } = await import('/src/core/config.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const check = (ok, label) => { if (!ok) failures.push(label); };
    const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const delta = (a, b, width, bounds) => {
      const points = [];
      for (let p = 0; p < a.length; p += 4) {
        const x = p / 4 % width, y = Math.floor(p / 4 / width);
        if (bounds && (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom)) continue;
        if ([0, 1, 2, 3].some(c => a[p + c] !== b[p + c])) points.push(p / 4);
      }
      return { pixels: points.length, width: points.length ? Math.max(...points.map(p => p % width)) - Math.min(...points.map(p => p % width)) + 1 : 0,
        height: points.length ? Math.floor(Math.max(...points) / width) - Math.floor(Math.min(...points) / width) + 1 : 0 };
    };
    const fixture = () => {
      const w = createWorld({ seed: '木立の輪郭と採葉', season: 'spring' });
      // 保存再開は現行版で確認し、下の旧38/39の描画比較は導入時の契約として保つ。
      w.simulationVersion = SIMULATION_VERSION; w.tick = 600; w.weather = 'sunny';
      for (const cell of w.tiles) Object.assign(cell, { terrain: 'land', shore: false, grass: .2,
        moisture: .5, fertility: .6, shade: 0, wear: 0, visits: 0, litter: 0, twigs: 0, puddle: 0, footprints: 0 });
      w.bushes = []; w.flowers = []; w.seeds = []; w.deadwood = []; w.abandonedNests = [];
      // 輪郭と地表の対照に、新しい移動物体の有無による画素差を混ぜない。
      w.butterflies = []; w.flowerSeeds = []; w.foodCaches = [];
      w.trees = [{ ...w.trees[0], x: 16, y: 15, growth: 1, vitality: 1, fruit: 2,
        heritage: { family: 4, generation: 1, height: .5, branchSpread: .5, leafWidth: .5, flowerCluster: .5 } }];
      initializeTreeStructure(w.trees[0], { overwrite: true });
      Object.assign(w.nest, { x: 8, y: 22 });
      Object.assign(w.character, { x: 30, y: 24, previousX: 30, previousY: 24, action: 'rest', intent: 'explore',
        path: [], target: null, carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, gatherTarget: null,
        cutTarget: null, lightTarget: null, nestTask: null, inspectKind: null, inspectFlowerId: null });
      return w;
    };
    const originalFill = CanvasRenderingContext2D.prototype.fillRect;
    let fractional = 0, recording = false;
    CanvasRenderingContext2D.prototype.fillRect = function (...args) {
      if (recording && args.some(v => !Number.isInteger(v))) fractional++;
      return originalFill.apply(this, args);
    };
    try {
      for (const compact of [false, true]) {
        const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const renderer = createRenderer(canvas, { compact });
        let draws = 0;
        const render = w => {
          const before = JSON.stringify(w); recording = true;
          try { renderer.render(w, 0); } finally { recording = false; }
          check(before === JSON.stringify(w), `${size}: 描画で世界/RNGを変更`); draws++;
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const frames = [], w = fixture(), noTree = structuredClone(w); noTree.trees = [];
        const ground = render(noTree), forms = [];
        // 足元の影から離れた草地で初回から色が確定していることを調べる。
        const meadow = { left: 24, right: 24 + 31 * tile, top: 44, bottom: 44 + 12 * tile };
        check(!delta(ground, render(noTree), canvas.width, meadow).pixels, `${size}: 初回の草地と再描画に差`);
        for (const [label, height, branchSpread] of [['neutral', .5, .5], ['tall', 1, 0], ['wide', 0, 1]]) {
          const variant = structuredClone(w); Object.assign(variant.trees[0].heritage, { height, branchSpread });
          const pixels = render(variant), measure = delta(ground, pixels, canvas.width,
            { left: 24 + 16.5 * tile - 40, right: 24 + 16.5 * tile + 40,
              top: 44 + 15.7 * tile - 90, bottom: 44 + 15.7 * tile + 10 });
          forms.push({ label, ...measure }); frames.push({ label, pixels });
          check(same(pixels, render(variant)), `${size}/${label}: 再描画差`);
          const identity = structuredClone(variant); identity.trees[0].heritage.family = 987; identity.trees[0].heritage.generation = 90;
          check(same(pixels, render(identity)), `${size}/${label}: 世代番号だけで輪郭が変化`);
          const data = new Map(), storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
          const saved = saveWorld(variant, storage), loaded = loadWorld(storage);
          check(saved.ok && loaded.world && same(pixels, render(loaded.world)), `${size}/${label}: 保存再開差 ${saved.error ?? loaded.error ?? ''}`);
        }
        check(forms[1].height >= forms[2].height + 8 && forms[2].width >= forms[1].width + 8, `${size}: 高い/広い輪郭を識別`);
        // 実を外した春の成木で、地面との差のうち緑の葉や草地の影を除く茶系の画素を根元からたどる。
        const fruitless = structuredClone(w), tree = fruitless.trees[0];
        tree.fruit = 0;
        const pixels = render(fruitless);
        const rootX = 24 + Math.round((tree.x + .5) * tile), rootY = 44 + Math.round((tree.y + .7) * tile);
        const wood = [];
        for (let y = rootY; y >= rootY - tile * 3; y--) {
          const row = [];
          for (let x = rootX - tile * 2; x <= rootX + tile * 2; x++) {
            const p = (y * canvas.width + x) * 4;
            if (pixels[p] - pixels[p + 1] > Math.max(0, ground[p] - ground[p + 1])) row.push(x);
          }
          if (!row.length) break;
          wood.push(row);
        }
        const trunkHeight = Math.floor(tile / 2), trunk = wood[trunkHeight] ?? [];
        check(trunk.length > 0 && wood[0].length > trunk.length, `${size}: 根元が幹より太くない`);
        check(wood.slice(trunkHeight + 1).some(row => row[0] < trunk[0] && row.at(-1) > trunk.at(-1)
          && row.at(-1) - row[0] + 1 > row.length), `${size}: 葉の下に左右の枝とその間の隙間が見えない`);
        const narrow = structuredClone(fruitless);
        narrow.trees[0].shape = 14;
        Object.assign(narrow.trees[0].heritage, { height: 1, branchSpread: 0 });
        const withoutFruit = render(narrow);
        narrow.trees[0].fruit = 4;
        check(delta(withoutFruit, render(narrow), canvas.width).pixels === 4 * 3 * 3, `${size}: 細い木で完熟した実が重なる`);
        const corner = structuredClone(fruitless);
        Object.assign(corner.trees[0], { x: 0, y: 0, shape: 69 });
        Object.assign(corner.trees[0].heritage, { height: 1, branchSpread: 1, leafWidth: 1 });
        const crown = render(corner);
        check(delta(ground, crown, canvas.width, { bottom: 0 }).pixels === 0
          && delta(ground, crown, canvas.width, { right: 0, bottom: 44 - tile }).pixels === 0,
        `${size}: 庭の角で葉の先が切れる`);
        for (const side of ['west', 'east']) {
          const variant = structuredClone(w);
          variant.trees[0].branches.push({ parent: side === 'west' ? 0 : 1, direction: side === 'west' ? 5 : 7, length: 1 });
          frames.push({ label: side, pixels: render(variant) });
        }
        check(!same(frames[3].pixels, frames[4].pixels), `${size}: 枝の方向差`);
        const onlyGround = structuredClone(noTree); onlyGround.character = null; onlyGround.nest.leaves = 0; onlyGround.nest.twigs = 0;
        const clean = render(onlyGround);
        for (const cell of onlyGround.tiles) cell.litter = 1;
        check(same(clean, render(onlyGround)), `${size}: 地上葉を描いている`);
        onlyGround.simulationVersion = 38;
        check(!same(clean, render(onlyGround)), `${size}: 旧38の葉描画を保持`);
        onlyGround.simulationVersion = 39;
        for (const cell of onlyGround.tiles) { cell.litter = 0; cell.twigs = .9; cell.footprints = .8; }
        check(!same(clean, render(onlyGround)), `${size}: 小枝/足跡まで消した`);
        const overlap = structuredClone(w); Object.assign(overlap.character, { x: 16, y: 14, previousX: 16, previousY: 14 });
        for (const vitality of [0, .1, .54, 1]) {
          overlap.trees[0].vitality = vitality;
          for (const edge of [{ x: 0, y: 0 }, { x: 39, y: 29 }, { x: 16, y: 15 }]) {
            Object.assign(overlap.trees[0], edge); const pixels = render(overlap);
            check(same(pixels, render(structuredClone(overlap))), `${size}: 端/衰弱/重なりの復元差`);
          }
        }
        const sheet = document.createElement('canvas'); sheet.width = frames.length * 128; sheet.height = 184;
        const s = sheet.getContext('2d'); s.imageSmoothingEnabled = false; s.fillStyle = '#edf0e2'; s.fillRect(0, 0, sheet.width, sheet.height);
        const source = document.createElement('canvas'); source.width = canvas.width; source.height = canvas.height;
        for (const [i, frame] of frames.entries()) {
          source.getContext('2d').putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
          s.fillStyle = '#34452c'; s.font = '12px sans-serif'; s.fillText(frame.label, i * 128 + 4, 14);
          s.drawImage(source, 24 + 16.5 * tile - 32, 44 + 15.7 * tile - 78, 64, 82, i * 128, 20, 128, 164);
        }
        scenes.push({ name: `garden-clearings-${size}`, data: sheet.toDataURL() });
        for (const natural of naturalWorlds) {
          if (natural.direct) {
            render(natural.world); scenes.push({ name: `garden-clearings-${natural.name}-${size}`, data: canvas.toDataURL() });
            continue;
          }
          const old = natural.world, next = structuredClone(old); next.simulationVersion = 39;
          for (const cell of next.tiles) cell.litter = 0;
          for (const [label, world] of [['before', old], ['after', next]]) {
            render(world); scenes.push({ name: `garden-clearings-${natural.name}-${size}-${label}`, data: canvas.toDataURL() });
          }
        }
        checks.push({ size, forms, draws, groundLeavesAbsent: true, legacyLeavesPresent: true, saveResume: true });
      }
      // 採葉は既存本体を持ち上げるだけ。実採取前に葉束を描かず、再開はtickから同じ姿勢。
      for (const facing of ['front', 'back', 'left', 'right']) {
        const c = document.createElement('canvas'); c.width = 80; c.height = 80;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        const paint = picking => { ctx.clearRect(0, 0, 80, 80); drawPikarin(ctx, 40, 60,
          { facing, action: 'gather', gatheringPlant: picking, actionTicks: 4, visualTime: 0 }); return ctx.getImageData(0, 0, 80, 80).data; };
        const picked = paint(true), down = paint(false);
        check(!same(picked, down) && same(picked, paint(true)), `${facing}: 採葉姿勢/再描画`);
        const count = data => { let n = 0; for (let i = 3; i < data.length; i += 4) if (data[i]) n++; return n; };
        check(count(picked) === count(down), `${facing}: 採葉で本体画素や手足を追加`);
      }
      check(fractional === 0, '整数ドット描画');
    } finally { CanvasRenderingContext2D.prototype.fillRect = originalFill; }
    return { failures, checks, scenes, fractional };
  }, natural);
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  await writeFile(resolve(output, 'garden-clearings.json'), JSON.stringify({ failures: facts.failures, checks: facts.checks, fractional: facts.fractional }, null, 2));
  assert.deepEqual(facts.failures, []);
  return facts.checks;
}
