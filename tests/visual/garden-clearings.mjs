import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 果樹の輪郭と地面の跡、採葉の姿勢を確かめる。 */
export async function gardenClearingsCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites, drawPikarin } = await import('/src/rendering/pikarin.js');
    const { initializeTreeStructure } = await import('/src/simulation/tree-structure.js');
    const { saveWorld, loadWorld } = await import('/src/persistence/storage.js');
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
      w.tick = 600; w.weather = 'sunny';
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
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 48;
      const body = sprite.getContext('2d', { willReadFrequently: true });
      const blank = body.getImageData(0, 0, 48, 48).data;
      drawPikarin(body, 24, 44);
      const adult = delta(blank, body.getImageData(0, 0, 48, 48).data, 48).height;
      check(adult === 40, '標準体格のぴかりんの高さ');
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
        // 根元より下の影を含めず、実際に描かれた葉先までを比べる。
        const rootY = 44 + Math.round(15.7 * tile);
        for (const [label, height, branchSpread] of [['neutral', .5, .5], ['tall', 1, 0], ['wide', 0, 1]]) {
          const variant = structuredClone(w); Object.assign(variant.trees[0].heritage, { height, branchSpread });
          const pixels = render(variant), measure = delta(ground, pixels, canvas.width,
            { left: 24 + 16.5 * tile - 40, right: 24 + 16.5 * tile + 40,
              top: rootY - 90, bottom: rootY });
          forms.push({ label, ...measure }); frames.push({ label, pixels });
          check(same(pixels, render(variant)), `${size}/${label}: 再描画差`);
          const identity = structuredClone(variant); identity.trees[0].heritage.family = 987; identity.trees[0].heritage.generation = 90;
          check(same(pixels, render(identity)), `${size}/${label}: 世代番号だけで輪郭が変化`);
          const data = new Map(), storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
          const saved = saveWorld(variant, storage), loaded = loadWorld(storage);
          check(saved.ok && loaded.world && same(pixels, render(loaded.world)), `${size}/${label}: 保存再開差 ${saved.error ?? loaded.error ?? ''}`);
        }
        check(forms[0].height >= adult * 1.55 && forms[0].height <= adult * 1.85,
          `${size}: 標準の成木とぴかりんの高さの比率`);
        check(forms.every(form => form.height > adult), `${size}: 背の低い成木でもぴかりんより高い`);
        const seedling = structuredClone(w);
        Object.assign(seedling.trees[0], { growth: .1, fruit: 0 });
        initializeTreeStructure(seedling.trees[0], { overwrite: true });
        const small = delta(ground, render(seedling), canvas.width, { bottom: rootY }).height;
        check(small > 0 && small < adult, `${size}: 苗はぴかりんより低い`);
        check(forms[1].height >= forms[2].height + 8 && forms[2].width >= forms[1].width + 8, `${size}: 高い/広い輪郭を識別`);
        // 実を外した春の成木で、地面との差のうち緑の葉や草地の影を除く茶系の画素を根元からたどる。
        const fruitless = structuredClone(w), tree = fruitless.trees[0];
        tree.fruit = 0;
        const pixels = render(fruitless);
        const rootX = 24 + Math.round((tree.x + .5) * tile);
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
        // 外向きの子枝が2本育つと、主枝よりも端に葉の房が寄る。風も同じ側に吹かせる。
        for (const [x, shape, parent, direction] of [[2, 65, 0, 4], [w.width - 3, 1744, 1, 0]]) {
          const edge = structuredClone(fruitless), edgeTree = edge.trees[0];
          Object.assign(edgeTree, { x, shape });
          Object.assign(edgeTree.heritage, { height: 0, branchSpread: 1, leafWidth: 1 });
          edgeTree.branches.push({ parent, direction, length: 1 }, { parent, direction: (direction + 1) % 8, length: 1 });
          const column = parent ? canvas.width - 1 : 0;
          check(!delta(ground, render(edge), canvas.width, { left: column, right: column, bottom: rootY - tile }).pixels,
            `${size}: 地図端の子枝に付いた葉が切れる（x=${x}）`);
        }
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
        for (const cell of onlyGround.tiles) { cell.litter = 0; cell.twigs = .9; cell.footprints = .8; }
        check(!same(clean, render(onlyGround)), `${size}: 小枝/足跡まで消した`);
        const overlap = structuredClone(w); Object.assign(overlap.character, { x: 16, y: 14, previousX: 16, previousY: 14 });
        for (const vitality of [0, .1, .54, 1]) {
          overlap.trees[0].vitality = vitality;
          for (const edge of [{ x: 0, y: 0 }, { x: w.width - 1, y: w.height - 1 }, { x: 16, y: 15 }]) {
            Object.assign(overlap.trees[0], edge); const pixels = render(overlap);
            check(same(pixels, render(structuredClone(overlap))), `${size}: 端/衰弱/重なりの復元差`);
          }
        }
        const sheet = document.createElement('canvas'); sheet.width = frames.length * 160; sheet.height = 212;
        const s = sheet.getContext('2d'); s.imageSmoothingEnabled = false; s.fillStyle = '#edf0e2'; s.fillRect(0, 0, sheet.width, sheet.height);
        const source = document.createElement('canvas'); source.width = canvas.width; source.height = canvas.height;
        for (const [i, frame] of frames.entries()) {
          source.getContext('2d').putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
          s.fillStyle = '#34452c'; s.font = '12px sans-serif'; s.fillText(frame.label, i * 160 + 4, 14);
          s.drawImage(source, rootX - 40, rootY - 92, 80, 96, i * 160, 20, 160, 192);
        }
        scenes.push({ name: `garden-clearings-${size}`, data: sheet.toDataURL() });
        checks.push({ size, adult, small, forms, draws, groundLeavesAbsent: true, saveResume: true });
      }
      check(Math.abs(checks[0].forms[0].height - checks[1].forms[0].height) <= 1, '画面幅で成木の高さを変えない');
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
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  await writeFile(resolve(output, 'garden-clearings.json'), JSON.stringify({ failures: facts.failures, checks: facts.checks, fractional: facts.fractional }, null, 2));
  assert.deepEqual(facts.failures, []);
  return facts.checks;
}
