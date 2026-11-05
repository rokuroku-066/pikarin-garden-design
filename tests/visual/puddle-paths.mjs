import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 制御した濡れた庭で、計画では状態を変えず実歩行だけが地面へ跡を残すことを確認する。 */
export async function puddlePathsCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { updateGarden } = await import('/src/simulation/ecology.js');
    const { findPath, tileAt } = await import('/src/simulation/spatial.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { saveWorld, loadWorld, validateWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const require = (condition, label) => { if (!condition) failures.push(label); };
    const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const pixelsEqual = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const world = createWorld({ seed: 'puddle-visual-controlled', climate: 'mild' });
    world.tick = 720; world.weather = 'sunny';
    world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.abandonedNests = [];
    for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: .3,
      wear: .1, visits: 0, moisture: .5, shade: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
    Object.assign(world.nest, { x: 16, y: 10, leaves: .6, twigs: .6, dampExposure: 0 });
    Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
      action: 'walk', intent: 'sleep', target: { x: 16, y: 10 }, path: [], moveCooldown: 0,
      actionTicks: 0, hunger: 10, energy: 20, light: 70, wetness: .1, carrying: null,
      carryingFrom: null, materialKind: null, inspectKind: null, memory: [], experiences: [],
      lastDecisionTick: 720, lastLeisureTick: 720, lastBuildTick: 720 });
    for (let x = 11; x <= 16; x++) tileAt(world, x, 10).puddle = 1;
    const original = JSON.stringify(world);
    const wetPath = findPath(world, world.character, world.character.target);
    require(original === JSON.stringify(world), '経路計算が生態・水量・踏圧・乱数を変更');
    require(wetPath.length === 8 && wetPath.some(p => p.y !== 10), '濡れた直線を脇へ回らない');
    world.character.path = wetPath;
    const wet = structuredClone(world), dry = structuredClone(world);
    // 晴れ・同じ時刻で庭だけを更新する因果対照。自然な全世界の時間経過ではない。
    let dryingUpdates = 0;
    while (dry.tiles.some(t => t.puddle > .2) && dryingUpdates < 1000) {
      updateGarden(dry); dryingUpdates++;
    }
    require(!dry.tiles.some(t => t.puddle > .2), '実updateGardenで水が引かない');
    require(equal(dry.character.path, wetPath), '乾燥時に計画済み経路を差し替えた');
    const dryBeforePlanning = JSON.stringify(dry), dryPath = findPath(dry, dry.character, dry.character.target);
    require(dryBeforePlanning === JSON.stringify(dry), '乾燥後の再計画が世界を変更');
    require(dryPath.length === 6 && dryPath.every(p => p.y === 10), '乾燥後の新計画が直線に戻らない');
    dry.character.path = dryPath;
    const snapshots = [];
    const routes = [];
    for (const [kind, state] of [['wet', wet], ['dry', dry]]) {
      const planned = structuredClone(state.character.path), initial = structuredClone(state);
      const visited = [], stages = [{ name: 'start', world: structuredClone(state) }];
      let elapsed = 0, checkpoint = null;
      while (state.character.path.length && elapsed < 80) {
        const steps = state.stats.steps; stepWorld(state); elapsed++;
        if (state.stats.steps > steps) visited.push({ x: state.character.x, y: state.character.y });
        if (visited.length === Math.ceil(planned.length / 2) && !checkpoint) {
          checkpoint = { tick: elapsed, world: structuredClone(state) };
          stages.push({ name: 'middle', world: structuredClone(state) });
        }
      }
      require(equal(visited, planned), `${kind}: 実歩行が計画と異なる`);
      require(state.character.x === 16 && state.character.y === 10 && state.character.action === 'sleep', `${kind}: 帰巣しない`);
      const visitedIndices = new Set(visited.map(p => p.y * state.width + p.x));
      require(state.tiles.every((t, i) => t.visits - initial.tiles[i].visits === (visitedIndices.has(i) ? 1 : 0)), `${kind}: 歩いていないセルへ訪問を記録`);
      require(visited.every(p => tileAt(state, p.x, p.y).wear > .14), `${kind}: 実歩行で道の表示量に達しない`);
      const store = new Map(), storage = { getItem: k => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
      require(saveWorld(checkpoint.world, storage).ok, `${kind}: 途中保存失敗`);
      const resumed = loadWorld(storage).world;
      require(!!resumed, `${kind}: 途中再開失敗`);
      if (resumed) {
        stepWorld(resumed, elapsed - checkpoint.tick);
        require(equal(resumed, state), `${kind}: 再開後の世界/乱数/道/行動が不一致`);
      }
      stages.push({ name: 'arrived', world: structuredClone(state) });
      snapshots.push(...stages.map(s => ({ ...s, kind })));
      routes.push({ kind, elapsed, visited, savedAt: checkpoint.tick });
    }
    for (const sample of snapshots) require(validateWorld(sample.world).ok, `${sample.kind}/${sample.name}: 保存不適合`);
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact }); let renders = 0, worldBounds;
      const render = state => {
        const before = JSON.stringify(state); ({ worldBounds } = renderer.render(state, 0)); renders++;
        require(before === JSON.stringify(state), `${size}: 描画で世界/生態/乱数が変化`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      for (let n = 0; n < 5; n++) render(wet);
      const gallery = document.createElement('canvas'); gallery.width = 936; gallery.height = 738;
      const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
      g.fillStyle = '#edf0e5'; g.fillRect(0, 0, gallery.width, gallery.height); g.fillStyle = '#34452c'; g.font = '13px sans-serif';
      g.fillText(`制御条件 / ${size} / 上: 濡れた直線を迂回 / 下: 晴れの庭更新で乾燥後に新計画`, 6, 19);
      const groundPixels = {};
      for (const [i, sample] of snapshots.entries()) {
        const first = render(sample.world);
        require(pixelsEqual(first, render(sample.world)), `${size}/${sample.kind}/${sample.name}: 再描画不一致`);
        const x = i % 3 * 312, y = 28 + Math.floor(i / 3) * 352;
        g.fillStyle = '#34452c'; g.fillText(`${sample.kind} / ${sample.name} / tick ${sample.world.tick}`, x + 5, y + 16);
        g.drawImage(canvas, worldBounds.left + 7 * tile, worldBounds.top + 4 * tile, 13 * tile, 13 * tile, x, y + 28, 312, 312);
        if (sample.name === 'arrived') {
          // 寝床・主役による遮蔽を分ける診断。足跡や地面全体はそのままに、実踏圧の寄与だけを比較。
          const ground = structuredClone(sample.world); ground.character = null;
          const actual = render(ground), noPass = structuredClone(ground);
          for (const p of routes.find(r => r.kind === sample.kind).visited) tileAt(noPass, p.x, p.y).wear -= .075;
          const prior = render(noPass); let count = 0;
          for (let p = 0; p < actual.length; p += 4) if ([0, 1, 2].some(c => actual[p + c] !== prior[p + c])) count++;
          require(count > 0, `${size}/${sample.kind}: 実通行の踏圧が地面画素に反映されない`);
          groundPixels[sample.kind] = count;
        }
      }
      checks.push({ size, renders, groundPixels }); scenes.push({ name: `puddle-paths-${size}`, data: gallery.toDataURL() });
    }
    return { failures, checks, routes, dryingUpdates, scenes,
      setup: '地面・水・初期踏圧 .1 は制御設定。乾燥は晴れ固定で庭のみ実更新。歩行・保存再開は実stepWorld。' };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const report = { ...facts, scenes: facts.scenes.map(s => s.name) };
  await writeFile(resolve(output, 'puddle-paths-results.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(facts.failures, [], '水たまりと実通行・踏圧・乾燥・保存再開');
  return report;
}
