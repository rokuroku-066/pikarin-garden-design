import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 初期配置だけを制御し、実際に選んだ小花へ歩く。自然な庭の証跡とは区別する。 */
export async function flowerViewCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { describeAction } = await import('/src/ui/narrative.js');
    const { saveWorld, loadWorld, validateWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [], uiWorlds = [];
    const require = (ok, label) => { if (!ok && failures.length < 40) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const same = (a, b, p) => [0, 1, 2, 3].every(c => a[p + c] === b[p + c]);
    const clone = world => structuredClone(world);
    const directions = [
      { name: 'north', start: { x: 18, y: 14 }, target: { x: 18, y: 15 }, facing: 'front' },
      { name: 'west', start: { x: 14, y: 16 }, target: { x: 15, y: 16 }, facing: 'right' },
      { name: 'east', start: { x: 22, y: 16 }, target: { x: 21, y: 16 }, facing: 'left' },
    ];
    function fixture(phase, direction) {
      const world = createWorld({ seed: '小花を眺める実歩行', climate: 'mild', season: 'spring' });
      world.tick = 600; world.weather = 'sunny';
      world.trees = []; world.bushes = []; world.deadwood = []; world.seeds = []; world.abandonedNests = [];
      world.flowers = [{ id: 0, x: 18, y: 16, kind: 0, phase, progress: .4, vitality: 1, reserve: .65, lightReserve: 0 }];
      world.nextFlowerId = 1;
      for (const t of world.tiles) Object.assign(t, { terrain: 'land', shore: false, grass: .15, moisture: .5,
        fertility: .6, shade: 0, wear: 0, visits: 0, litter: 0, twigs: 0, puddle: 0, footprints: 0 });
      Object.assign(world.nest, { x: 3, y: 3, leaves: .8, twigs: .8, comfort: .8, dampExposure: 0 });
      Object.assign(world.character, direction.start, { previousX: direction.start.x, previousY: direction.start.y,
        facing: 'front', action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0,
        lastLeisureTick: 0, lastDecisionTick: 0, lastBuildTick: 600, moveCooldown: 0,
        // 観察の実歩行が対象。余剰光を渡す選択はこのfixtureでは起こさない。
        hunger: 15, energy: 90, light: 65, wetness: 0, carrying: null, carryingFrom: null,
        materialKind: null, inspectKind: null, inspectFlowerId: null, memory: [], experiences: [] });
      return world;
    }
    function resume(world) {
      const data = new Map(), storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
      require(saveWorld(world, storage).ok, '保存API失敗');
      const loaded = loadWorld(storage);
      require(Boolean(loaded.world) && JSON.stringify(loaded.world) === JSON.stringify(world), '保存再開の全状態差');
      return loaded.world;
    }
    const episodes = [];
    for (const phase of ['bud', 'bloom']) for (const direction of directions) {
      const world = fixture(phase, direction), label = `${phase}/${direction.name}`, before = clone(world);
      require(validateWorld(world).ok, `${label}: 初期形式`);
      stepWorld(world);
      require(world.character.action === 'walk' && world.character.inspectFlowerId === 0, `${label}: ID0の花へ出発しない`);
      require(JSON.stringify(world.character.target) === JSON.stringify(direction.target), `${label}: 北1/横3以外を選択`);
      require(describeAction(world) === '花のそばへ寄り道', `${label}: 歩行文言`);
      const selected = clone(world), resumedWalking = resume(world);
      for (let n = 0; n < 20 && world.character.action === 'walk'; n++) {
        stepWorld(world); if (resumedWalking) stepWorld(resumedWalking);
        require(world.character.inspectFlowerId === 0, `${label}: 歩行中に対象変更`);
      }
      require(Boolean(resumedWalking) && JSON.stringify(world) === JSON.stringify(resumedWalking), `${label}: 歩行再開の進行差`);
      require(world.character.action === 'inspect' && world.character.x === direction.target.x && world.character.y === direction.target.y, `${label}: 実到着しない`);
      const arrived = clone(world), ground = world.tiles[world.character.y * world.width + world.character.x];
      require(world.stats.steps === before.stats.steps + 1 && ground.visits > 0 && ground.wear > 0, `${label}: 実際の1歩と通行履歴`);
      stepWorld(world, 7);
      require(world.character.facing === direction.facing && world.character.inspectFlowerId === 0, `${label}: 同じ対象への向き`);
      require(describeAction(world) === (phase === 'bud' ? 'つぼみを眺めています' : '花を眺めています')
        && world.stats.inspections === before.stats.inspections, `${label}: 観察中の文言/早期完了`);
      const observing = clone(world), resumedObserving = resume(world);
      stepWorld(world, 13); if (resumedObserving) stepWorld(resumedObserving, 13);
      require(world.tick - arrived.tick === 20 && world.stats.inspections === before.stats.inspections + 1
        && world.character.inspectFlowerId === null, `${label}: 20tick完了/対象解除`);
      require(Boolean(resumedObserving) && JSON.stringify(world) === JSON.stringify(resumedObserving), `${label}: 観察再開の進行差`);
      require(validateWorld(world).ok, `${label}: 完了形式`);
      episodes.push({ phase, direction, stages: [{ label: 'selected', world: selected }, { label: 'arrived', world: arrived },
        { label: 'observing', world: observing }, { label: 'completed', world: clone(world) }] });
      if (phase === 'bloom' && direction.name !== 'east') uiWorlds.push({ label: direction.name, world: observing });
    }
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact }); let draws = 0, bounds, worldBounds;
      const render = (world, time = 0) => {
        const before = JSON.stringify(world), scene = renderer.render(world, time);
        bounds = scene.characterBounds; worldBounds = scene.worldBounds; draws++;
        require(worldBounds?.left === 24 && worldBounds?.top === 44
          && worldBounds.width === world.width * tile && worldBounds.height === world.height * tile, `${size}: 世界の描画原点/寸法`);
        require(before === JSON.stringify(world), `${size}: 描画で世界/RNG変更`);
        require(ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over' && ctx.getTransform().isIdentity && !ctx.imageSmoothingEnabled, `${size}: 描画状態復元`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      for (let n = 0; n < 5; n++) render(episodes[0].stages[0].world);
      for (const phase of ['bud', 'bloom']) {
        const gallery = document.createElement('canvas'); gallery.width = 1248; gallery.height = 1048;
        const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
        g.fillStyle = '#edf0e5'; g.fillRect(0, 0, gallery.width, gallery.height); g.fillStyle = '#34452c'; g.font = '12px sans-serif';
        g.fillText(`制御配置から実stepWorld / ${phase} / ${size} / 北1・左右3セルへ歩いて観察 / 本体44px`, 7, 18);
        for (const [row, episode] of episodes.filter(e => e.phase === phase).entries()) {
          // 行ごとに同じ範囲を保ち、出発時の本体も含めて整数倍率で見せる。
          const cropX = { north: 12, west: 10, east: 14 }[episode.direction.name];
          for (const [column, stage] of episode.stages.entries()) {
            const pixels = render(stage.world), box = { ...bounds };
            require(equal(pixels, render(stage.world)), `${size}/${phase}/${episode.direction.name}/${stage.label}: 再描画差`);
            require(box.width === 44 && Object.values(box).every(Number.isInteger), `${size}: 本体44px/整数座標`);
            require(box.left + 22 === worldBounds.left + Math.round((stage.world.character.x + .5) * tile)
              && box.top + 43 === worldBounds.top + Math.round((stage.world.character.y + .8) * tile), `${size}: 実歩行位置とアンカー不一致`);
            require(box.left >= worldBounds.left + cropX * tile && box.left + box.width <= worldBounds.left + (cropX + 13) * tile
              && box.top >= worldBounds.top + 9 * tile && box.top + box.height <= worldBounds.top + 21 * tile, `${size}: 比較画像で本体が切れる`);
            const x = column * 312, y = 30 + row * 334;
            g.fillStyle = '#34452c'; g.fillText(`${episode.direction.name}/${stage.label} tick${stage.world.tick}`, x + 5, y + 16);
            g.fillText(`${describeAction(stage.world)} / ${stage.world.character.facing}`, x + 5, y + 31);
            g.drawImage(canvas, worldBounds.left + cropX * tile, worldBounds.top + 9 * tile,
              13 * tile, 12 * tile, x, y + 40, 312, 288);
            if (stage.label !== 'observing') continue;
            const loaded = resume(stage.world);
            if (loaded) require(equal(pixels, render(loaded)), `${size}/${phase}/${episode.direction.name}: 保存再開の画素差`);
            for (const time of [0, 1200]) {
              const actual = render(stage.world, time), noFlower = clone(stage.world); noFlower.flowers = [];
              const actorOnly = render(noFlower, time), noActor = clone(stage.world); noActor.character = null;
              const flowerOnly = render(noActor, time); noActor.flowers = [];
              const groundOnly = render(noActor, time);
              let total = 0, head = 0, contribution = 0, headContribution = 0;
              for (let p = 0; p < flowerOnly.length; p += 4) if (!same(flowerOnly, groundOnly, p)) {
                total++; const brightHead = flowerOnly[p] > 160 && flowerOnly[p + 1] > 120;
                if (brightHead) head++;
                if (!same(actual, actorOnly, p)) { contribution++; if (brightHead) headContribution++; }
              }
              require(total >= 10 && head >= 2 && contribution === total && headContribution === head,
                `${size}/${phase}/${episode.direction.name}/${time}: 花頭部が本体で隠れる`);
              checks.push({ size, phase, direction: episode.direction.name, time, tick: stage.world.tick, targetId: stage.world.character.inspectFlowerId,
                facing: stage.world.character.facing, total, head, contribution, headContribution });
            }
          }
        }
        scenes.push({ name: `flower-view-${phase}-${size}`, data: gallery.toDataURL() });
      }
      checks.push({ size, draws });
    }
    return { failures, checks, scenes, uiWorlds };
  });
  await mkdir(output, { recursive: true });
  for (const s of facts.scenes) await writeFile(resolve(output, `${s.name}.png`), Buffer.from(s.data.split(',')[1], 'base64'));
  const uiChecks = [], errors = [];
  const writeUiDiagnostics = () => writeFile(resolve(output, 'flower-view-ui-diagnostics.json'),
    JSON.stringify({ uiChecks, errors }, null, 2));
  for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 900 }]) for (const sample of facts.uiWorlds) {
    const origin = new URL(page.url()).origin;
    const context = await page.context().browser().newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce',
      storageState: { cookies: [], origins: [{ origin, localStorage: [{ name: 'pikarin-garden.v1.world', value: JSON.stringify(sample.world) }] }] } });
    try {
      const resumed = await context.newPage();
      resumed.on('pageerror', error => errors.push(error.message));
      resumed.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      const epoch = new Date('2026-11-04T06:00:00+09:00');
      await resumed.clock.install({ time: epoch }); await resumed.clock.pauseAt(new Date(epoch.getTime() + 1000));
      await resumed.goto(origin, { waitUntil: 'load' }); await resumed.waitForSelector('body.observing', { state: 'attached' });
      await resumed.clock.runFor(64);
      const inspect = () => resumed.evaluate(async expected => {
        const { createRenderer } = await import('/src/rendering/renderer.js');
        const saved = JSON.parse(localStorage.getItem('pikarin-garden.v1.world'));
        const live = document.getElementById('garden'), wrap = document.getElementById('canvas-wrap');
        const compact = wrap.clientWidth < 384;
        const livePixels = live.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, live.width, live.height).data;
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const renderer = createRenderer(canvas, { compact }), pose = { x: expected.character.x, y: expected.character.y, moving: false };
        for (let n = 0; n < 5; n++) renderer.render(expected, 0, pose);
        const reference = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        // 製品helperをoracleにせず、実CSS配置から画面に触れる部分画素まで逆変換する。
        const css = Object.fromEntries(['width', 'height', 'left', 'top'].map(key => [key, parseFloat(live.style[key])]));
        const viewport = { width: wrap.clientWidth, height: wrap.clientHeight };
        const scaleX = css.width / live.width, scaleY = css.height / live.height;
        const viewportGeometryValid = Object.values(css).every(Number.isFinite)
          && Number.isFinite(scaleX) && scaleX > 0 && Number.isInteger(scaleX) && scaleX === scaleY
          && viewport.width > 0 && viewport.height > 0;
        const clamp = (value, maximum) => Math.max(0, Math.min(maximum, value));
        const visibleBounds = viewportGeometryValid ? {
          left: clamp(-css.left / scaleX, live.width), top: clamp(-css.top / scaleY, live.height),
          right: clamp((viewport.width - css.left) / scaleX, live.width),
          bottom: clamp((viewport.height - css.top) / scaleY, live.height),
        } : null;
        const pixelBounds = visibleBounds ? { left: Math.floor(visibleBounds.left), top: Math.floor(visibleBounds.top),
          right: Math.ceil(visibleBounds.right), bottom: Math.ceil(visibleBounds.bottom) } : null;
        let differingFull = 0, differingVisible = 0, outside = 0, maxDeltaFull = 0, maxDeltaVisible = 0, maxDeltaOutside = 0;
        let comparedPixels = 0, outsideComparedPixels = 0;
        const differenceSamples = { visible: [], outside: [] };
        for (let i = 0; i < reference.length; i += 4) {
          const x = i / 4 % canvas.width, y = Math.floor(i / 4 / canvas.width);
          const visible = pixelBounds && x >= pixelBounds.left && x < pixelBounds.right
            && y >= pixelBounds.top && y < pixelBounds.bottom;
          if (visible) comparedPixels++; else outsideComparedPixels++;
          let changed = false, delta = 0;
          for (let c = 0; c < 4; c++) { const d = Math.abs(reference[i + c] - livePixels[i + c]); delta = Math.max(delta, d); changed ||= d !== 0; }
          if (!changed) continue;
          differingFull++; maxDeltaFull = Math.max(maxDeltaFull, delta);
          if (visible) { differingVisible++; maxDeltaVisible = Math.max(maxDeltaVisible, delta); }
          else { outside++; maxDeltaOutside = Math.max(maxDeltaOutside, delta); }
          const samples = visible ? differenceSamples.visible : differenceSamples.outside;
          if (samples.length < 3) samples.push({ x, y, live: [...livePixels.slice(i, i + 4)], full: [...reference.slice(i, i + 4)] });
        }
        return { stateEqual: JSON.stringify(saved) === JSON.stringify(expected), text: document.getElementById('current-action').textContent,
          compact, css, viewport, scaleX, scaleY, viewportGeometryValid, visibleBounds, pixelBounds, comparedPixels, outsideComparedPixels,
          differingFull, differingVisible, outside, maxDeltaFull, maxDeltaVisible, maxDeltaOutside, differenceSamples,
          sameDimensions: live.width === canvas.width && live.height === canvas.height,
          targetId: saved.character.inspectFlowerId, facing: saved.character.facing };
      }, sample.world);
      const first = await inspect();
      const uiCheck = { viewport, direction: sample.label, first, again: null, reloadPixelsEqual: null };
      uiChecks.push(uiCheck); await writeUiDiagnostics();
      assert(first.stateEqual && first.targetId === 0, '実UI再開で世界/対象IDが変化');
      assert(first.sameDimensions, '実UIと直接描画の全Canvas寸法が一致');
      assert(first.viewportGeometryValid && first.comparedPixels > 0, '実DOMから全可視画素の比較範囲を得る');
      assert.equal(first.text, '花を眺めています'); assert.equal(first.differingVisible, 0, '実UIと同状態/同poseの直接full描画が全可視RGBAで一致');
      await resumed.clock.runFor(32);
      const before = await resumed.locator('#garden').evaluate(c => c.toDataURL());
      await resumed.reload({ waitUntil: 'load' }); await resumed.waitForSelector('body.observing', { state: 'attached' }); await resumed.clock.runFor(96);
      const after = await resumed.locator('#garden').evaluate(c => c.toDataURL());
      uiCheck.reloadPixelsEqual = before === after; await writeUiDiagnostics();
      assert.equal(after, before, '実UI再読込後の姿勢/位置一致');
      const again = await inspect();
      uiCheck.again = again; await writeUiDiagnostics();
      assert(again.stateEqual && again.text === first.text && again.facing === first.facing && again.targetId === 0, '実UI再開後の対象/向き/行動文');
      assert(again.sameDimensions, '再開後も全Canvas寸法が一致');
      assert(again.viewportGeometryValid && again.comparedPixels > 0, '再開後も実DOMの全可視範囲を比較');
      assert.equal(again.differingVisible, 0, '再開後も直接full描画と全可視RGBAが一致'); assert.equal(again.compact, viewport.width === 375);
      await resumed.screenshot({ path: resolve(output, `flower-view-ui-${sample.label}-${viewport.width}.png`) });
    } finally { await context.close(); }
  }
  const report = { checks: facts.checks, uiChecks, scenes: facts.scenes.map(s => s.name), failures: facts.failures, errors,
    setup: '初期配置制御の6行程。歩行/到着/観察/完了は実stepWorld。花なし/主役なしは寄与画素を測る独立診断。自然画像は別。' };
  await writeFile(resolve(output, 'flower-view-results.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(errors, [], '小花観察の実UIにブラウザエラーなし');
  assert.deepEqual(facts.failures, [], '小花へ実歩行・対象ID・向き・花頭部・保存再開と描画不変');
  return report;
}
