// 計算27の手動fixture: 手動の木/倒木を作る時点で中立主枝を含める。保存直前の補正はしない。
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 保存された新旧の寝床・作業行動だけから、跡と姿勢が変わることを確認する。 */
export async function nestRelocationCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { createWorld } = await import('/src/simulation/world.js');
    const { updateAbandonedNests } = await import('/src/simulation/homes.js');
    const { loadPikarinSprites, drawPikarin } = await import('/src/rendering/pikarin.js');
    const { describeAction } = await import('/src/ui/narrative.js');
    await loadPikarinSprites();
    const checks = [], scenes = [], failures = [], invalid = [], contexts = new Set();
    const require = (condition, message) => { if (!condition && failures.length < 30) failures.push(message); };
    const same = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
    const samePixel = (a, b, p) => [0, 1, 2, 3].every(channel => a[p + channel] === b[p + channel]);
    const delta = (base, pixels, width) => {
      const mask = new Set(); let energy = 0, top = Infinity, bottom = -Infinity;
      for (let p = 0; p < pixels.length; p += 4) if (!samePixel(base, pixels, p)) {
        mask.add(p); top = Math.min(top, Math.floor(p / 4 / width)); bottom = Math.max(bottom, Math.floor(p / 4 / width));
        energy += Math.abs(base[p] - pixels[p]) + Math.abs(base[p + 1] - pixels[p + 1]) + Math.abs(base[p + 2] - pixels[p + 2]);
      }
      return { mask, count: mask.size, energy, height: mask.size ? bottom - top + 1 : 0 };
    };
    let recording = false, layers = 0;
    const prototype = CanvasRenderingContext2D.prototype, originals = {};
    const originalCreate = document.createElement.bind(document);
    document.createElement = (...args) => {
      if (recording && args[0] === 'canvas') layers++;
      return originalCreate(...args);
    };
    for (const name of ['fillRect', 'clearRect', 'drawImage', 'translate']) {
      originals[name] = prototype[name];
      prototype[name] = function (...args) {
        if (recording) {
          contexts.add(this);
          const values = name === 'drawImage' ? args.slice(1) : args;
          if (values.some(value => !Number.isInteger(value))
            || (name === 'fillRect' && (values[2] <= 0 || values[3] <= 0))) invalid.push({ name, values });
        }
        return originals[name].apply(this, args);
      };
    }
    try {
      for (const compact of [false, true]) {
        const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
        const world = createWorld({ seed: '寝床に残る暮らしの跡', season: 'spring' });
        const actor = { ...world.character, x: 15, y: 14, facing: 'front', carrying: null, materialKind: null,
          action: 'relocate', intent: 'relocate', actionTicks: 8, target: { x: 15, y: 14 }, path: [] };
        world.tick = 600; world.weather = 'sunny'; world.nest = null; world.character = null;
        world.trees = []; world.bushes = []; world.flowers = []; world.seeds = []; world.abandonedNests = [];
        for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false, moisture: 0.6,
          grass: 0.18, shade: 0, wear: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const renderer = createRenderer(canvas, { compact });
        layers = 0; let renders = 0, worldBounds;
        const canvasX = cellX => worldBounds.left + Math.round(cellX * tile);
        const canvasY = cellY => worldBounds.top + Math.round(cellY * tile);
        const render = (time = 0, pose = null) => {
          const before = JSON.stringify(world), poseBefore = JSON.stringify(pose);
          recording = true;
          let result;
          try { result = renderer.render(world, time, pose); } finally { recording = false; }
          worldBounds = result.worldBounds;
          require(worldBounds?.left === 24 && worldBounds?.top === 44
            && worldBounds.width === world.width * tile && worldBounds.height === world.height * tile
            && canvas.width === worldBounds.width + 48 && canvas.height === worldBounds.height + 50,
          `${size}: 世界原点/余白/実描画寸法`);
          require(before === JSON.stringify(world) && poseBefore === JSON.stringify(pose), `${size}: 世界/乱数/poseが変化`);
          require(Boolean(result.characterBounds) === Boolean(world.character), `${size}: 主役の境界情報`);
          for (const context of contexts) require(!context.imageSmoothingEnabled && context.globalAlpha === 1
            && context.globalCompositeOperation === 'source-over' && context.getTransform().isIdentity, `${size}: Canvas状態の復元`);
          renders++;
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        for (let pass = 0; pass < 5; pass++) render();
        const base = render(), place = { x: 15, y: 14 };
        const gallery = document.createElement('canvas'); gallery.width = 1344; gallery.height = 116;
        const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
        g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height); g.font = '12px sans-serif';
        let column = 0;
        const sample = label => {
          g.fillStyle = '#39442c'; g.fillText(label, column * 168 + 5, 16);
          g.drawImage(canvas, canvasX(place.x + 0.5) - 28, canvasY(place.y + 0.7) - 18,
            56, 28, column * 168, 26, 168, 84); column++;
        };
        world.nest = { ...place, leaves: 0, twigs: 0 }; const emptyActive = delta(base, render(), canvas.width); sample('active / empty');
        require(emptyActive.count === 0, `${size}: 材料0でも寝床の敷面が現れる`);
        world.nest = { ...place, leaves: 2.4, twigs: 2.4 }; const active = delta(base, render(), canvas.width); sample('active / full');
        world.nest = null;
        let previous, strongest;
        const stages = [];
        for (const amount of [2.4, 1, 0.55, 0.16, 0.001, 0]) {
          world.abandonedNests = [{ ...place, leaves: amount, twigs: amount }];
          const pixels = render(), change = delta(base, pixels, canvas.width); sample(`old / ${amount}`);
          require(same(pixels, render()), `${size}/${amount}: 再描画が不一致`);
          require(amount ? change.count > 0 : change.count === 0, `${size}/${amount}: 材料量と旧居の有無が不一致`);
          if (previous) require(change.count <= previous.count && change.energy <= previous.energy
            && [...change.mask].every(p => previous.mask.has(p)), `${size}/${amount}: 風化で位置が移る/跡が増える`);
          if (!strongest) strongest = { pixels, height: change.height };
          previous = change; stages.push({ amount, count: change.count, energy: change.energy, height: change.height });
        }
        require(strongest.height < active.height, `${size}: 旧居が現役寝床と同じ厚さ`);
        world.abandonedNests = [{ ...place, leaves: 2.4, twigs: 2.4 }];
        require(same(strongest.pixels, render()), `${size}: 材料量を戻すと元の位置へ戻らない`);
        scenes.push({ name: `nest-relocation-traces-${size}`, data: gallery.toDataURL() });
        // 実際の風化計算で材料と旧居がなくなった時にも、描画だけが残らない。
        world.abandonedNests = [{ ...place, leaves: 0.001, twigs: 0.001 }];
        require(delta(base, render(), canvas.width).count > 0, `${size}: 風化前の微量材料が見えない`);
        for (let step = 0; step < 25; step++) updateAbandonedNests(world);
        require(world.abandonedNests.length === 0 && same(base, render()), `${size}: 実際の風化後に旧居の跡が残る`);
        const counts = []; let prior = 0;
        for (let count = 1; count <= 4; count++) {
          world.abandonedNests = Array.from({ length: count }, (_, i) => ({ x: 8 + i * 7, y: 15, leaves: 0.9, twigs: 0.7 }));
          const changed = delta(base, render(), canvas.width).count;
          require(changed > prior, `${size}: ${count}か所の旧居が描かれない`); prior = changed; counts.push(changed);
        }
        // 木陰と同じ前後順で旧居は地面に残り、ぴかりんの本体を塗りつぶさない。
        world.nest = { x: 26, y: 11, leaves: 0.8, twigs: 0.7 };
        world.abandonedNests[1] = { ...place, leaves: 1, twigs: 1 };
        world.character = actor;
        // 初めて素材を合成した直後のChromeの影色の丸めを比較へ混ぜない。
        for (let pass = 0; pass < 5; pass++) render(0);
        const stationary = render(0), working = render(480);
        require(!same(stationary, working), `${size}: 移転先を整える仕草が見えない`);
        require(same(working, render(480)), `${size}: 整える仕草の再描画が不一致`);
        const narrationBefore = JSON.stringify(world);
        require(describeAction(world) === '新しい寝床の場所を整えています', `${size}: 定着作業の文言`);
        require(narrationBefore === JSON.stringify(world), `${size}: 観察文が世界を変える`);
        actor.actionTicks = 24;
        require(same(stationary, render(0)), `${size}: 動き低減時に整える姿勢が揺れる`);
        actor.action = 'build'; actor.materialKind = null;
        require(same(working, render(480)), `${size}: 既存作業姿勢と縮尺が異なる`);
        actor.action = 'relocate'; actor.materialKind = 'leaf';
        require(same(working, render(480)), `${size}: 持っていない材料を作業中に描く`);
        actor.materialKind = null; actor.action = 'walk';
        require(describeAction(world) === '乾いた場所へ、寝床のお引っ越し', `${size}: 移転中の文言`);
        const walk = render(480, { x: 14.5, y: 14, moving: true });
        actor.intent = 'explore';
        require(same(walk, render(480, { x: 14.5, y: 14, moving: true })), `${size}: 移転中の歩行姿勢が異なる`);
        actor.intent = 'relocate'; actor.action = 'relocate';
        world.trees = [{ id: 1, x: 15, y: 15, shape: 5417, growth: 1, vitality: 1, exhaustion: 0, fruit: 3, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) }];
        world.bushes = [{ id: 1, x: 16, y: 15, shape: 8421, kind: 1, growth: 1, vitality: 1, reserve: 1, phase: 'bloom', progress: 0.4 }];
        world.character = null; const absent = render(480);
        world.character = actor; const obscured = render(480);
        actor.action = 'build';
        require(same(obscured, render(480)), `${size}: 移転姿勢と遮蔽マスクが一致しない`);
        actor.action = 'relocate'; render(480);
        scenes.push({ name: `nest-relocation-canopy-${size}`, data: canvas.toDataURL() });
        const maskCanvas = document.createElement('canvas'); maskCanvas.width = canvas.width; maskCanvas.height = canvas.height;
        const maskCtx = maskCanvas.getContext('2d');
        drawPikarin(maskCtx, canvasX(actor.x + 0.5), canvasY(actor.y + 0.8),
          { facing: actor.facing, action: 'build', visualTime: 480 });
        const mask = maskCtx.getImageData(0, 0, canvas.width, canvas.height).data;
        let opaque = 0, visible = 0;
        for (let p = 0; p < mask.length; p += 4) if (mask[p + 3] === 255) {
          opaque++; if (!samePixel(absent, obscured, p)) visible++;
        }
        require(opaque > 500 && visible / opaque > 0.9, `${size}: 木と茂みの前後で整える主役が消える`);
        require(layers <= 2, `${size}: 遮蔽用Canvasを増やした`);
        world.trees = []; world.bushes = []; render(480);
        scenes.push({ name: `nest-relocation-garden-${size}`, data: canvas.toDataURL() });
        checks.push({ size, renders, stages, activeHeight: active.height, counts, opaque, visible, layers });
      }
    } finally {
      document.createElement = originalCreate;
      for (const [name, original] of Object.entries(originals)) prototype[name] = original;
    }
    require(invalid.length === 0, `整数座標/正の矩形に違反: ${JSON.stringify(invalid.slice(0, 3))}`);
    return { checks, scenes, failures, invalid };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const report = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'nest-relocation-results.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(facts.failures, [], '寝床移転の旧居・風化・文言・姿勢・遮蔽・描画不変');
  return report;
}
