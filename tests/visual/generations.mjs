import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 形質と実材料を独立に変えた制御比較。自然な世代交代の頻度は生態検証で扱う。 */
export async function generationsCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { initializeTreeStructure } = await import('/src/simulation/tree-structure.js');
    const { saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const check = (ok, label) => { if (!ok) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const difference = (a, b) => {
      let pixels = 0;
      for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].some(c => a[i + c] !== b[i + c])) pixels++;
      return pixels;
    };
    const traits = value => ({ family: 17, generation: 2, leafWidth: value, branchSpread: value,
      height: value, flowerCluster: value });
    const architecture = value => ({ generation: 2, rim: [value, 0, value / 2, 0],
      weave: value, aspect: value, wet: [0, 0, 0, 0] });
    const fixture = () => {
      const world = createWorld({ seed: '世代の形を読む庭', richness: 'lush' });
      world.tick = 600; world.weather = 'sunny';
      world.trees = [{ ...world.trees[0], x: 9, y: 9, growth: 1, vitality: 1, fruit: 2, heritage: traits(.5) }];
      initializeTreeStructure(world.trees[0], { overwrite: true });
      world.flowers = [{ ...world.flowers[0], x: 18, y: 10, phase: 'bloom', progress: .4,
        vitality: 1, reserve: .8, heritage: traits(.5) }];
      world.bushes = [{ ...world.bushes[0], x: 26, y: 10, growth: 1, vitality: 1, phase: 'bloom',
        progress: .4, reserve: .8, heritage: traits(.5) }];
      world.seeds = []; world.deadwood = []; world.abandonedNests = [];
      for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false,
        grass: .2, moisture: .5, shade: 0, wear: 0, litter: 0, twigs: 0, puddle: 0, footprints: 0,
        materialTraits: { leafWidth: .5, branchSpread: .5 } });
      Object.assign(world.nest, { x: 17, y: 20, leaves: 1.6, twigs: 1.6,
        architecture: { ...architecture(.5), rim: [0, 0, 0, 0] }, materialTraits: { leafWidth: .5, branchSpread: .5 } });
      world.abandonedNests.push({ x: 9, y: 20, leaves: 1.6, twigs: 1.6,
        architecture: structuredClone(world.nest.architecture), materialTraits: { leafWidth: .5, branchSpread: .5 } });
      Object.assign(world.tiles[20 * world.width + 26], { litter: .85, twigs: .9 });
      Object.assign(world.character, { x: 35, y: 25, previousX: 35, previousY: 25,
        action: 'rest', intent: 'explore', target: null, path: [], carrying: null, carryingFrom: null,
        carriedTraits: null, fruitHeritage: null, materialKind: null });
      return world;
    };
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const world = fixture(), canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let geometry, draws = 0;
      const render = w => {
        const before = JSON.stringify(w);
        geometry = renderer.render(w, 0); draws++;
        check(before === JSON.stringify(w), `${size}: 描画で状態/乱数を変更`);
        check(ctx.getTransform().isIdentity && ctx.globalAlpha === 1 && !ctx.imageSmoothingEnabled,
          `${size}: Canvas状態の復帰`);
        check(geometry.characterBounds?.width === 44, `${size}: 本体44px保持`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      for (let i = 0; i < 4; i++) render(world);
      const neutral = render(world), absent = structuredClone(world);
      for (const plant of [...absent.trees, ...absent.flowers, ...absent.bushes]) delete plant.heritage;
      for (const material of [...absent.tiles, absent.nest, ...absent.abandonedNests]) delete material.materialTraits;
      for (const nest of [absent.nest, ...absent.abandonedNests]) delete nest.architecture;
      check(equal(neutral, render(absent)), `${size}: 中立値が既存の形を変える`);
      const identity = structuredClone(world);
      for (const plant of [...identity.trees, ...identity.flowers, ...identity.bushes]) {
        plant.heritage.family = 99; plant.heritage.generation = 50;
      }
      identity.nest.architecture.generation = 50;
      check(equal(neutral, render(identity)), `${size}: 世代番号だけで姿が変わる`);

      const frames = [{ label: 'neutral', pixels: neutral }], changes = [];
      for (const value of [0, 1]) {
        const variant = structuredClone(world);
        for (const plant of [...variant.trees, ...variant.flowers, ...variant.bushes]) plant.heritage = traits(value);
        for (const material of [...variant.tiles, variant.nest, ...variant.abandonedNests])
          material.materialTraits = { leafWidth: value, branchSpread: value };
        for (const nest of [variant.nest, ...variant.abandonedNests]) nest.architecture = architecture(value);
        const pixels = render(variant);
        check(equal(pixels, render(variant)), `${size}/${value}: 同状態の再描画が変化`);
        frames.push({ label: value ? 'wide / clustered / raised' : 'slender / open / low', pixels });
      }
      for (const [label, mutate] of [
        ['tree-height', (w, v) => { w.trees[0].heritage.height = v; }],
        ['tree-leaf', (w, v) => { w.trees[0].heritage.leafWidth = v; }],
        ['tree-spread', (w, v) => { w.trees[0].heritage.branchSpread = v; }],
        ['flower-height', (w, v) => { w.flowers[0].heritage.height = v; }],
        ['flower-cluster', (w, v) => { w.flowers[0].heritage.flowerCluster = v; }],
        ['bush-height', (w, v) => { w.bushes[0].heritage.height = v; }],
        ['bush-cluster', (w, v) => { w.bushes[0].heritage.flowerCluster = v; }],
        ['ground-material', (w, v) => { w.tiles[20 * w.width + 26].materialTraits = { leafWidth: v, branchSpread: v }; }],
        ['nest-leaf', (w, v) => { w.nest.materialTraits.leafWidth = v; }],
        ['nest-weave', (w, v) => { w.nest.architecture.weave = v; }],
        ['nest-aspect', (w, v) => { w.nest.architecture.aspect = v; }],
        ['nest-rim', (w, v) => { w.nest.architecture.rim = [v, 0, 0, 0]; }],
        ['old-nest-rim', (w, v) => { w.abandonedNests[0].architecture.rim = [v, 0, 0, 0]; }],
      ]) {
        const low = structuredClone(world), high = structuredClone(world); mutate(low, 0); mutate(high, 1);
        const pixels = difference(render(low), render(high));
        check(pixels > 0, `${size}/${label}: 形の差が画素へ現れない`);
        changes.push({ label, pixels });
      }
      const empty = structuredClone(world);
      for (const nest of [empty.nest, ...empty.abandonedNests]) Object.assign(nest, { leaves: 0, twigs: 0 });
      const beforeEmpty = render(empty);
      for (const nest of [empty.nest, ...empty.abandonedNests]) {
        nest.architecture = architecture(1); nest.materialTraits = { leafWidth: 1, branchSpread: 1 };
      }
      check(equal(beforeEmpty, render(empty)), `${size}: 材料0から縁や敷面が生じる`);
      // 端数のある混合材で、全片を同じ丸め幅へ一斉に置き換えない。
      // 固定片の一部が先に変わり、同じ平均へ戻せば同じ敷面へ戻る。
      const mixture = structuredClone(world);
      mixture.nest.materialTraits.leafWidth = .55;
      mixture.abandonedNests[0].materialTraits.leafWidth = .55;
      const mixed = render(mixture);
      check(difference(neutral, mixed) > 0, `${size}: 端数のある葉幅の混在が現れない`);
      mixture.nest.materialTraits.leafWidth = .75;
      mixture.abandonedNests[0].materialTraits.leafWidth = .75;
      check(difference(mixed, render(mixture)) > 0, `${size}: 混合途中と幅が揃う状態を区別できない`);
      mixture.nest.materialTraits.leafWidth = .55;
      mixture.abandonedNests[0].materialTraits.leafWidth = .55;
      check(equal(mixed, render(mixture)), `${size}: 同じ混合値で片の配置が変わる`);
      const saved = structuredClone(world); saved.nest.architecture = architecture(.8);
      const original = render(saved), data = new Map();
      const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
      const result = saveWorld(saved, storage); check(result.ok, `${size}: 保存失敗 ${result.error ?? ''}`);
      const loaded = loadWorld(storage);
      check(Boolean(loaded.world), `${size}: 再開失敗 ${loaded.error ?? ''}`);
      if (loaded.world) check(equal(original, render(loaded.world)), `${size}: 保存再開で形が変化`);

      const sheet = document.createElement('canvas'); sheet.width = 1008; sheet.height = 600;
      const g = sheet.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#edf0df'; g.fillRect(0, 0, sheet.width, sheet.height);
      const scratch = document.createElement('canvas'); scratch.width = canvas.width; scratch.height = canvas.height;
      const scratchContext = scratch.getContext('2d');
      for (let i = 0; i < frames.length; i++) {
        const x = i * 336;
        scratchContext.putImageData(new ImageData(frames[i].pixels, canvas.width, canvas.height), 0, 0);
        g.fillStyle = '#35452c'; g.font = '13px sans-serif'; g.fillText(`${size}: ${frames[i].label}`, x + 6, 20);
        const bounds = geometry.worldBounds;
        g.drawImage(scratch, bounds.left + 4 * tile, bounds.top + 2 * tile, 28 * tile, 22 * tile,
          x, 32, 336, 264);
        for (const [j, [cx, cy]] of [[9.5, 9.7], [18.5, 10.7], [26.5, 10.7], [17.5, 20.7], [9.5, 20.7], [26.5, 20.5]].entries()) {
          g.drawImage(scratch, bounds.left + Math.round(cx * tile) - 32, bounds.top + Math.round(cy * tile) - 48,
            64, 54, x + j % 2 * 168, 305 + Math.floor(j / 2) * 96, 112, 94.5);
        }
      }
      scenes.push({ name: `generations-${size}`, data: sheet.toDataURL() });
      checks.push({ size, draws, changes });
    }
    return { failures, checks, scenes };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'generations-results.json'), JSON.stringify(result, null, 2));
  assert.deepEqual(facts.failures, []);
  return result;
}
