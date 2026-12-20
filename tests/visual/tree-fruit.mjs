import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 木の総果実量の整数分と未熟な端数を、採取可能性と合う形で描く回帰。 */
export async function treeFruitCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { validateWorld, saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const require = (condition, label) => { if (!condition) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const differences = (a, b) => {
      const points = [];
      for (let p = 0; p < a.length; p += 4) if ([0, 1, 2, 3].some(c => a[p + c] !== b[p + c])) points.push(p / 4);
      return points;
    };
    function fixture(structured = false) {
      const world = createWorld({ seed: '採れる実と育つ実', season: 'spring' });
      world.tick = 600; world.weather = 'sunny';
      world.trees = [{ id: 0, x: 12, y: 12, growth: 1, vitality: structured ? .1 : 1,
        exhaustion: .3, fruit: 0, shape: 2572115908,
        branches: [{ parent: -1, direction: 4, length: 1 }, { parent: -1, direction: 0, length: 1 },
          ...(structured ? [{ parent: 0, direction: 5, length: .9 }, { parent: 1, direction: 7, length: .7 }] : [])] }];
      world.nextTreeId = 1; world.bushes = []; world.flowers = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
      for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false, grass: .2,
        moisture: .6, fertility: .6, shade: 0, wear: 0, visits: 0, litter: 0, twigs: 0, puddle: 0, footprints: 0 });
      Object.assign(world.nest, { x: 4, y: 4, leaves: .8, twigs: .8, comfort: .8, repairs: 0, dampExposure: 0 });
      Object.assign(world.character, { x: 4, y: 4, previousX: 4, previousY: 4, facing: 'front',
        action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0, moveCooldown: 0,
        hunger: 15, energy: 90, light: 90, wetness: 0, carrying: null, carryingFrom: null,
        materialKind: null, inspectKind: null, inspectFlowerId: null, cutTarget: null, gatherSource: null,
        memory: [], experiences: [] });
      return world;
    }
    const originalFill = CanvasRenderingContext2D.prototype.fillRect;
    let recording = false, currentCanvas, fruitInk = [];
    const fruitColors = new Set(['#985c3e', '#e3a46b', '#f3c68c', '#637b42', '#bbca85', '#d4dba2']);
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, width, height) {
      if (recording && this.canvas === currentCanvas && fruitColors.has(this.fillStyle))
        fruitInk.push({ color: this.fillStyle, x, y, width, height });
      return originalFill.call(this, x, y, width, height);
    };
    try {
      for (const compact of [false, true]) {
        const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const renderer = createRenderer(canvas, { compact }); currentCanvas = canvas;
        const render = world => {
          const before = JSON.stringify(world); fruitInk = []; recording = true;
          try { renderer.render(world, 0); } finally { recording = false; }
          require(JSON.stringify(world) === before, `${size}: 果実表示で世界/RNGを変更`);
          return { pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data, ink: fruitInk };
        };
        const frames = [], details = [];
        for (const structured of [false, true]) {
          const world = fixture(structured), tree = world.trees[0], label = `${size}/${structured ? 'weak branches' : 'healthy neutral'}`;
          require(validateWorld(world).ok, `${label}: fixtureを事前検証`);
          tree.fruit = 4; const full = render(world), anchors = full.ink.filter(r => r.color === '#985c3e');
          require(anchors.length === 4, `${label}: 完熟4個の従来位置`);
          tree.fruit = 0; const bare = render(world);
          require(bare.ink.length === 0, `${label}: 果実0で実を残す`);
          const samples = [];
          for (const fruit of [.01, .249999, .25, .649999, .65, .999999, 1, 1.01, 2, 4]) {
            tree.fruit = fruit; const image = render(world), ripe = image.ink.filter(r => r.color === '#985c3e');
            const green = image.ink.filter(r => r.color === '#637b42'), n = Math.floor(fruit);
            require(ripe.length === n && green.length === (fruit > n ? 1 : 0), `${label}/${fruit}: 採れる整数個と端数を区別`);
            for (const [i, body] of ripe.entries()) {
              const marks = image.ink.filter(r => r.x === body.x && r.y === body.y);
              require(body.x === anchors[i]?.x && body.y === anchors[i]?.y && body.width === 3 && body.height === 3
                && marks.some(r => r.color === '#e3a46b' && r.width === 2 && r.height === 2)
                && marks.some(r => r.color === '#f3c68c' && r.width === 1 && r.height === 1),
              `${label}/${fruit}: 完熟実の従来3x3画素・位置`);
            }
            if (green.length) {
              const portion = fruit - n, body = green[0], side = portion < .25 ? 1 : portion < .65 ? 2 : 3;
              require(body.width === side && body.height === side && body.x === anchors[n]?.x
                && body.y + side === anchors[n]?.y + 3, `${label}/${fruit}: 未熟の段階と固定した下端`);
              if (fruit < 1) require(differences(bare.pixels, image.pixels).length === side * side,
                `${label}/${fruit}: 葉や支持枝へ差が広がる`);
            }
            if (fruit === 1.01) {
              tree.fruit = 1; const one = render(world); tree.fruit = fruit;
              require(differences(one.pixels, image.pixels).length === 1, `${label}: 完熟後に次の小さい実だけが育つ`);
            }
            samples.push({ fruit, ripe: ripe.length, greenSide: green[0]?.width ?? 0 });
            if ([.01, .25, .65, 1, 2].includes(fruit)) frames.push({ label: `${structured ? 'weak' : 'healthy'} ${fruit}`, pixels: image.pixels });
          }
          tree.fruit = 0; require(equal(bare.pixels, render(world).pixels), `${label}: 0へ戻して元画像を復元`);
          details.push({ structured, samples });
        }
        // 一つの遮蔽例で、果実の増減が周囲の葉の透過率を変えないことを確認する。
        const overlap = fixture(true); Object.assign(overlap.character, { x: 12, y: 11, previousX: 12, previousY: 11 });
        const tree = overlap.trees[0], empty = render(overlap); tree.fruit = .65; const green = render(overlap);
        const noCharacter = structuredClone(overlap); noCharacter.character = null; noCharacter.trees[0].fruit = 0;
        const absentEmpty = render(noCharacter); noCharacter.trees[0].fruit = .65; const absentGreen = render(noCharacter);
        const footprint = new Set(differences(absentEmpty.pixels, absentGreen.pixels)), changes = differences(empty.pixels, green.pixels);
        const noTree = structuredClone(overlap); noTree.trees = []; const characterOnly = render(noTree);
        noTree.character = null; const noBody = render(noTree), body = new Set(differences(characterOnly.pixels, noBody.pixels));
        const bodyOverlap = [...footprint].filter(p => body.has(p)).length;
        require(bodyOverlap > 0, `${size}: 未熟実と主役が実際に重なる検査配置`);
        require(changes.length > 0 && changes.every(p => footprint.has(p)), `${size}: 遮蔽時に実以外の透過率が変化`);
        const data = new Map(), memory = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
        const saved = saveWorld(overlap, memory), loaded = loadWorld(memory);
        require(saved.ok && Boolean(loaded.world) && equal(green.pixels, render(loaded.world).pixels), `${size}: 未熟実と遮蔽の保存再開差`);
        const sheet = document.createElement('canvas'); sheet.width = 5 * 144; sheet.height = 2 * 214;
        const s = sheet.getContext('2d'); s.imageSmoothingEnabled = false; s.fillStyle = '#edf0e2'; s.fillRect(0, 0, sheet.width, sheet.height);
        const source = document.createElement('canvas'); source.width = canvas.width; source.height = canvas.height;
        for (const [i, frame] of frames.entries()) {
          source.getContext('2d').putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
          const x = i % 5 * 144, y = Math.floor(i / 5) * 214;
          s.fillStyle = '#34452c'; s.font = '11px sans-serif'; s.fillText(frame.label, x + 4, y + 12);
          s.drawImage(source, 24 + Math.round(12.5 * tile) - 36, 44 + Math.round(12.8 * tile) - 88, 72, 96, x, y + 18, 144, 192);
        }
        scenes.push({ name: `tree-fruit-${size}`, data: sheet.toDataURL() });
        checks.push({ size, details, occlusionChangedPixels: changes.length, bodyOverlap, saveResume: true });
      }
    } finally { CanvasRenderingContext2D.prototype.fillRect = originalFill; }
    return { checks, failures, scenes };
  });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  await writeFile(resolve(output, 'tree-fruit.json'), JSON.stringify({ checks: facts.checks, failures: facts.failures }, null, 2));
  assert.deepEqual(facts.failures, []);
  return facts.checks;
}
