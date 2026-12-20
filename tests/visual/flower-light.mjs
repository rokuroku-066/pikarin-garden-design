import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 制御配置で実対象・到着・完了と、粒を含めない本体マスクを確認する。自然頻度は扱わない。 */
export async function flowerLightCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites, drawPikarin } = await import('/src/rendering/pikarin.js');
    const { createCharacterMotion } = await import('/src/rendering/motion.js');
    const { lightSharingPose } = await import('/src/character/flower-light.js');
    const { initializeTreeStructure } = await import('/src/simulation/tree-structure.js');
    const { saveWorld, loadWorld, validateWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const check = (ok, label) => { if (!ok) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const differences = (a, b) => {
      const pixels = [];
      for (let p = 0; p < a.length; p += 4) if ([0, 1, 2, 3].some(c => a[p + c] !== b[p + c])) pixels.push(p);
      return pixels;
    };
    function fixture(facing = 'right', covered = false) {
      const w = createWorld({ seed: '小花へ光を分ける実作業', season: 'spring', speed: 1 });
      w.tick = 601; w.weather = 'sunny'; w.weatherTicks = 1000;
      w.trees = []; w.bushes = []; w.seeds = []; w.deadwood = []; w.abandonedNests = [];
      for (const t of w.tiles) Object.assign(t, { terrain: 'land', shore: false, moisture: .55,
        fertility: .7, shade: 0, grass: .55, puddle: 0, wear: 0, footprints: 0, litter: 0, twigs: 0 });
      w.flowers = [{ id: 0, x: 13, y: 10, kind: 0, phase: 'bud', progress: .6,
        vitality: .8, reserve: .7, lightReserve: 0 }];
      w.nextFlowerId = 1;
      Object.assign(w.nest, { x: 10, y: 16 });
      const x = facing === 'right' ? 10 : 16;
      Object.assign(w.character, { x, y: 10, previousX: x, previousY: 10, action: 'shareLight',
        intent: 'shareLight', actionTicks: 3, facing, target: { x, y: 10 }, path: [], moveCooldown: 0,
        lightTarget: { id: 0, x: 13, y: 10 }, inspectFlowerId: null, inspectKind: null,
        carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, cutTarget: null,
        light: 85, energy: 90, hunger: 15, wetness: 0 });
      if (covered) {
        // 成木の樹冠が光の粒を覆うよう、花の3マス手前に置く。
        w.trees = [12, 14].map((tx, id) => ({ id, x: tx, y: 13, growth: 1, vitality: 1,
          exhaustion: .1, fruit: 0, shape: 5 + id }));
        w.nextTreeId = 2;
        for (const tree of w.trees) initializeTreeStructure(tree, { overwrite: true });
        Object.assign(w.nest, { x: 11, y: 10 });
        w.flowers.push({ id: 1, x: 14, y: 10, kind: 1, phase: 'bloom', progress: .3,
          vitality: .9, reserve: .7, lightReserve: 0 });
        w.nextFlowerId = 2;
      }
      check(validateWorld(w).ok && Boolean(lightSharingPose(w)), '初期構築済みの有効な光分けfixture');
      return w;
    }
    const inspection = w => {
      const copy = structuredClone(w);
      Object.assign(copy.character, { action: 'inspect', intent: 'inspect', lightTarget: null,
        inspectKind: 'flower', inspectFlowerId: 0 });
      return copy;
    };
    const reload = w => {
      const data = new Map(), storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
      check(saveWorld(w, storage).ok, '実保存成功');
      const loaded = loadWorld(storage);
      check(Boolean(loaded.world) && !loaded.error && JSON.stringify(loaded.world) === JSON.stringify(w), '保存全状態の復元');
      return loaded.world;
    };
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let geometry;
      const render = (w, pose = null) => {
        const before = JSON.stringify(w), poseBefore = JSON.stringify(pose);
        geometry = renderer.render(w, 0, pose);
        check(JSON.stringify(w) === before && JSON.stringify(pose) === poseBefore, `${size}: 世界/RNG/pose不変`);
        check(ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over' && ctx.getTransform().isIdentity,
          `${size}: Canvas状態復元`);
        if (geometry.characterBounds) check(geometry.characterBounds.width === 44, `${size}: 本体44px保持`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      // 初回readbackの影色丸めを比較へ混ぜず、同じ固定入力の末尾2回を厳密比較する。
      const stable = w => {
        let prior, pixels;
        for (let i = 0; i < 6; i++) { prior = pixels; pixels = render(w); }
        check(equal(prior, pixels), `${size}: 6描画末尾一致`);
        return pixels;
      };
      const frames = [];
      for (const facing of ['right', 'left']) {
        const w = fixture(facing), pixels = stable(w), reference = render(inspection(w));
        const delta = differences(pixels, reference);
        check(delta.length === 5, `${size}/${facing}: 移動中の光粒を5画素で描く`);
        check(equal(pixels, render(w)), `${size}/${facing}: 即時再描画`);
        check(equal(pixels, render(reload(w))), `${size}/${facing}: 保存再開画素`);
        render(fixture(facing === 'right' ? 'left' : 'right'));
        check(equal(pixels, render(w)), `${size}/${facing}: 別世界から復元`);
        const actor = document.createElement('canvas'); actor.width = canvas.width; actor.height = canvas.height;
        const ac = actor.getContext('2d', { willReadFrequently: true }), bounds = geometry.worldBounds;
        drawPikarin(ac, bounds.left + Math.round((w.character.x + .5) * tile), bounds.top + Math.round(10.8 * tile),
          { action: 'inspect', inspectKind: 'flower', facing, moving: false, visualTime: 0 });
        const mask = ac.getImageData(0, 0, actor.width, actor.height).data;
        check(mask.filter((v, i) => i % 4 === 3 && v === 255).length > 900, `${size}: 実本体マスクが空でない`);
        check(delta.every(p => mask[p + 3] === 0), `${size}/${facing}: 粒は本体の外`);
        frames.push({ label: `${facing} sharing`, pixels, x: w.character.x });
        checks.push({ size, facing, particlesChangedPixels: delta.length, saveReloadExact: true, worldRngUnchanged: true });
        // 株へ着く直前は芯だけに縮め、芽が一瞬咲いたような輪郭を残さない。
        for (const phase of [5, 6, 7]) {
          const terminal = structuredClone(w); terminal.character.actionTicks = phase;
          const terminalPixels = render(terminal), terminalReference = render(inspection(terminal));
          const terminalDelta = differences(terminalPixels, terminalReference);
          const expected = (phase === 7 ? 0 : 1) + (compact ? 0 : 5);
          check(terminalDelta.length === expected, `${size}/${facing}/${phase}: 終端縮小と消灯`);
          check(terminalDelta.every(p => mask[p + 3] === 0), `${size}/${facing}/${phase}: 終端も本体の外`);
          checks.push({ size, facing, phase, particlesChangedPixels: terminalDelta.length, expected });
        }
      }
      const covered = fixture('right', true), coveredPixels = stable(covered), coveredInspect = render(inspection(covered));
      check(equal(coveredPixels, coveredInspect), `${size}: 前景に隠れた粒が本体/寝床/他株の透過を変えない`);
      const open = structuredClone(covered); open.trees = [];
      const openPixels = render(open);
      check(differences(openPixels, render(inspection(open))).length === 5, `${size}: 木を除けば粒の5画素が見える`);
      check(differences(coveredPixels, openPixels).length > 100, `${size}: 実前景による遮蔽確認が空振りしない`);
      frames.push({ label: 'foreground occlusion', pixels: coveredPixels, x: 10 });
      // 実際の最後の一歩を補間中は粒も観察姿勢も出ない。
      const arriving = fixture();
      Object.assign(arriving.character, { x: 9, previousX: 9, action: 'walk', path: [{ x: 10, y: 10 }], actionTicks: 0 });
      const motion = createCharacterMotion(); motion.sample(arriving, 0);
      stepWorld(arriving);
      check(arriving.character.x === 10 && arriving.character.action === 'shareLight', `${size}: 実歩行到着`);
      motion.sample(arriving, 10);
      const moving = motion.sample(arriving, 385), walking = structuredClone(arriving);
      Object.assign(walking.character, { action: 'walk', intent: 'explore', lightTarget: null });
      check(moving.moving && equal(render(arriving, moving), render(walking, moving)), `${size}: 補間中に先行する光なし`);
      const arrived = motion.sample(arriving, 760);
      check(!arrived.moving && equal(render(arriving, arrived), render(arriving)), `${size}: 補間終了で実作業へ`);
      // 対象がない・完了済みなら、隣の花から光分け対象を推測しない。
      for (const [name, arrange] of [
        ['missing-id', w => { w.character.lightTarget.id = 99; }],
        ['removed', w => { w.flowers = []; }],
        ['ended-32', w => { w.character.actionTicks = 32; }],
      ]) {
        const invalid = fixture(); arrange(invalid);
        check(lightSharingPose(invalid) === null, `${size}/${name}: 無効対象を抑止`);
        const noTarget = structuredClone(invalid); noTarget.character.lightTarget = null;
        check(equal(render(invalid), render(noTarget)), `${size}/${name}: 残った対象効果なし`);
      }
      const ending = fixture(); ending.character.actionTicks = 31;
      const restored = reload(ending), previousGifts = ending.stats.lightGifts, previousLight = ending.character.light;
      stepWorld(ending); stepWorld(restored);
      check(JSON.stringify(ending) === JSON.stringify(restored), `${size}: 完了境界の実再開一致`);
      check(ending.stats.lightGifts === previousGifts + 1 && ending.flowers[0].lightReserve > 0
        && ending.character.light < previousLight && lightSharingPose(ending) === null, `${size}: 実移転完了と表示解除`);
      check(equal(render(ending), render(reload(ending))), `${size}: 完了後再開画素`);
      frames.push({ label: 'actual completed', pixels: render(ending), x: 10 });
      const gallery = document.createElement('canvas'); gallery.width = 768; gallery.height = 356;
      const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#eff0e2'; g.fillRect(0, 0, 768, 356);
      g.fillStyle = '#30422c'; g.font = '12px sans-serif';
      for (const [i, frame] of frames.entries()) {
        const x = i % 2 * 384, y = Math.floor(i / 2) * 178;
        ctx.putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
        g.fillText(`${size} / ${frame.label}`, x + 4, y + 16);
        const center = geometry.worldBounds.left + ((frame.x + 13) / 2 + .5) * tile;
        g.drawImage(canvas, Math.round(center) - 64,
          geometry.worldBounds.top + Math.round(10.8 * tile) - 48, 128, 50, x, y + 24, 384, 150);
      }
      scenes.push({ name: `flower-light-${size}`, data: gallery.toDataURL() });
    }
    return { failures, checks, scenes };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'flower-light-results.json'), JSON.stringify(result, null, 2));
  assert.deepEqual(facts.failures, [], facts.failures.join('\n'));
  return result;
}
