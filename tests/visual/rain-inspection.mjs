// 計算27の手動fixture: 手動の木/倒木を作る時点で中立主枝を含める。保存直前の補正はしない。
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 制御した配置から実tickで出発・観察・雨宿りへ進む。自然庭の比較は別証跡に残す。 */
export async function rainInspectionCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { updateShade } = await import('/src/simulation/environment.js');
    const { tileAt } = await import('/src/simulation/spatial.js');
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
    function resume(world) {
      const data = new Map(), storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
      require(saveWorld(world, storage).ok, '実保存APIが失敗');
      const loaded = loadWorld(storage);
      require(Boolean(loaded.world) && JSON.stringify(loaded.world) === JSON.stringify(world), '再開直後に状態差');
      return loaded.world;
    }
    function fixture(detour) {
      const world = createWorld({ seed: 'rain-inspection-save-mild', climate: 'mild', season: 'spring' });
      world.tick = 600; world.weather = 'rain';
      for (const t of world.tiles) Object.assign(t, { terrain: 'land', shore: false, grass: .5,
        moisture: .6, fertility: .6, shade: 0, wear: 0, visits: 0, puddle: .2, footprints: 0, litter: 0, twigs: 0 });
      world.trees = [{ x: 10, y: 10 }, { x: 12, y: 11 }, { x: 13, y: 9 }].map((p, id) => ({ ...p, id,
        growth: 1, vitality: 1, exhaustion: 0, fruit: 3, shape: id + 1, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) }));
      world.nextTreeId = 3; world.deadwood = []; world.bushes = []; world.seeds = [];
      // 迂回は従来の4歩を保ち、新しい西3セルの立ち位置が(12,10)になる花を置く。
      world.flowers = [{ id: 0, x: detour ? 15 : 13, y: 10, kind: 0, phase: 'bloom', progress: .4, vitality: 1, reserve: .65, lightReserve: 0 }];
      world.nextFlowerId = 1; world.abandonedNests = [];
      Object.assign(world.nest, { x: 4, y: 4, leaves: .8, twigs: .7, comfort: .6, dampExposure: 0 });
      Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10, facing: 'front',
        action: 'shelter', intent: 'shelter', target: { x: 10, y: 10 }, path: [], actionTicks: 79,
        lastLeisureTick: 0, lastBuildTick: 600, lastDecisionTick: 521, moveCooldown: 0,
        hunger: 15, energy: 90, light: 90, wetness: .1, carrying: null, carryingFrom: null,
        materialKind: null, inspectKind: null, memory: [], experiences: [] });
      updateShade(world);
      // 迂回の初期日陰だけを制御。以後620tickの環境更新も含め、世界を一切補正しない。
      if (detour) {
        for (const t of world.tiles) t.shade = 0;
        for (const [x, y] of [[10, 10], [10, 9], [11, 9], [12, 9], [12, 10]]) tileAt(world, x, y).shade = .6;
      }
      return world;
    }
    const episodes = [];
    for (const detour of [false, true]) {
      const kind = detour ? 'detour' : 'nearby', world = fixture(detour), initial = clone(world);
      require(validateWorld(world).ok, `${kind}: 初期保存形式`);
      const stages = new Map([['rest', clone(world)]]), visited = [];
      let selectedPath = [], returned = false;
      for (let n = 1; n <= 80; n++) {
        const previous = { x: world.character.x, y: world.character.y };
        stepWorld(world);
        const c = world.character;
        if (previous.x !== c.x || previous.y !== c.y) {
          visited.push({ x: c.x, y: c.y, tick: world.tick, intent: c.intent });
          require(tileAt(world, c.x, c.y).footprints > 0, `${kind}: 実歩行の足跡がない`);
        }
        if (n === 1) {
          require(c.action === 'walk' && c.intent === 'inspect' && c.inspectKind === 'flower', `${kind}: 雨宿りから出発しない`);
          require(describeAction(world) === '花のそばへ寄り道', `${kind}: 出発の文言`);
          selectedPath = clone(c.path); stages.set('selected', clone(world));
          require(selectedPath.length > 0 && selectedPath.length <= 4, `${kind}: 近場の経路でない`);
          require(selectedPath.every(p => tileAt(world, p.x, p.y).shade >= .2 && tileAt(world, p.x, p.y).puddle <= .35), `${kind}: 木陰/水量の経路条件`);
          if (detour) require(JSON.stringify(selectedPath) === JSON.stringify([{ x: 10, y: 9 }, { x: 11, y: 9 }, { x: 12, y: 9 }, { x: 12, y: 10 }]), '日陰の4歩迂回を維持しない');
        }
        if (c.intent === 'inspect' && c.action === 'walk' && (c.x !== 10 || c.y !== 10) && !stages.has('walking')) stages.set('walking', clone(world));
        if (c.action === 'inspect' && !stages.has('arrived')) stages.set('arrived', clone(world));
        if (c.action === 'inspect' && c.actionTicks === 7) {
          stages.set('observing', clone(world));
          require(c.facing === (detour ? 'right' : 'front') && describeAction(world) === '花を眺めています', `${kind}: 到着後の向き/文言`);
          require(world.stats.inspections === initial.stats.inspections, `${kind}: 観察途中の完了重複`);
        }
        if (world.stats.inspections === initial.stats.inspections + 1 && !stages.has('completed')) {
          stages.set('completed', clone(world));
          require(world.tick - (stages.get('arrived')?.tick ?? world.tick) === 20, `${kind}: 観察20tickの完了時点`);
          require(c.intent === 'shelter', `${kind}: 観察後に雨宿りへ戻らない`);
          if (c.action === 'walk') require(describeAction(world) === '雨をしのげる場所へ', `${kind}: 帰還の文言`);
        }
        if (stages.has('completed') && c.action === 'shelter') {
          stages.set('returned', clone(world)); returned = true; break;
        }
      }
      require(returned && stages.size === 7, `${kind}: 実出発・歩行・到着・観察・完了・帰還が揃わない`);
      require(JSON.stringify(visited.filter(p => p.intent === 'inspect').map(({ x, y }) => ({ x, y })))
        === JSON.stringify(selectedPath), `${kind}: 選んだ経路と実歩行の位置が違う`);
      require(world.character.wetness > initial.character.wetness, `${kind}: 雨中も通常の濡れが進まない`);
      require(validateWorld(world).ok, `${kind}: 帰還後の保存状態`);
      for (const label of ['selected', 'observing']) {
        const sample = stages.get(label); if (!sample) continue;
        const loaded = resume(sample);
        if (loaded) { stepWorld(loaded, world.tick - sample.tick); require(JSON.stringify(loaded) === JSON.stringify(world), `${kind}/${label}: 実進行の再開差`); }
        if (!detour) uiWorlds.push({ label, world: sample, text: describeAction(sample) });
      }
      episodes.push({ kind, initial, stages: [...stages].map(([label, world]) => ({ label, world })), visited, selectedPath });
    }
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact }); let draws = 0, latestBounds, worldBounds;
      const render = world => {
        const before = JSON.stringify(world), scene = renderer.render(world, 0);
        latestBounds = scene.characterBounds; worldBounds = scene.worldBounds; draws++;
        require(worldBounds?.left === 24 && worldBounds?.top === 44
          && worldBounds.width === world.width * tile && worldBounds.height === world.height * tile, `${size}: 世界の描画原点/寸法`);
        require(before === JSON.stringify(world), `${size}: 描画が世界/乱数を変更`);
        require(ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over' && ctx.getTransform().isIdentity && !ctx.imageSmoothingEnabled, `${size}: Canvas状態の復元`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      for (let n = 0; n < 5; n++) render(episodes[0].initial);
      for (const episode of episodes) {
        const gallery = document.createElement('canvas'); gallery.width = 1152; gallery.height = 692;
        const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
        g.fillStyle = '#edf0e5'; g.fillRect(0, 0, gallery.width, gallery.height); g.fillStyle = '#34452c'; g.font = '12px sans-serif';
        g.fillText(`制御した配置 / ${episode.kind} / ${size} / 環境更新を含む実stepWorld・時間0（微動停止）`, 7, 18);
        let bodyVisible = 0, footprintPixels = 0, footprintDiagnosticPixels = 0, footprintGroundDiagnosticPixels = 0;
        const order = ['rest', 'selected', 'walking', 'arrived', 'observing', 'completed', 'returned'];
        for (const [column, label] of order.entries()) {
          const sample = episode.stages.find(s => s.label === label); if (!sample) continue;
          const world = sample.world, first = render(world), bounds = { ...latestBounds };
          require(equal(first, render(world)), `${size}/${episode.kind}/${label}: 同じ時刻の再描画差`);
          require(Object.values(bounds).every(Number.isInteger) && bounds.width === 44, `${size}: 本体の寸法/整数位置`);
          require(bounds.left + 22 === worldBounds.left + Math.round((world.character.x + .5) * tile)
            && bounds.top + 43 === worldBounds.top + Math.round((world.character.y + .8) * tile), `${size}/${label}: 実位置と本体アンカーが違う`);
          const x = (column % 4) * 288, y = 30 + Math.floor(column / 4) * 330;
          g.fillStyle = '#34452c'; g.fillText(`${label} (${world.character.x},${world.character.y}) tick${world.tick}`, x + 4, y + 14);
          g.fillText(describeAction(world), x + 4, y + 29);
          g.drawImage(canvas, worldBounds.left + 6 * tile, worldBounds.top + 4 * tile,
            12 * tile, 12 * tile, x, y + 36, 288, 288);
          if (label === 'selected' || label === 'observing') {
            const loaded = resume(world);
            if (loaded) require(equal(first, render(loaded)) && describeAction(loaded) === describeAction(world), `${size}/${label}: 保存再開の画素/文言差`);
          }
          if (label === 'observing') {
            const noActor = clone(world); noActor.character = null;
            const background = render(noActor);
            for (let y = bounds.top; y < bounds.top + bounds.height; y++) for (let x = bounds.left; x < bounds.left + bounds.width; x++) {
              const p = (y * canvas.width + x) * 4;
              // 明るい本体が木と重なっても読める。木の透過変化だけを本体と数えない。
              if (!same(first, background, p) && first[p] > 150 && first[p + 1] > 140 && first[p + 2] < 180 && first[p] - first[p + 2] > 25) bodyVisible++;
            }
            require(bodyVisible > 350, `${size}/${episode.kind}: 木陰で本体の明るい画素が埋もれる`);
          }
          if (label === 'returned') {
            const noFootprints = clone(world); for (const t of noFootprints.tiles) t.footprints = 0;
            const without = render(noFootprints);
            for (let p = 0; p < first.length; p += 4) if (!same(first, without, p)) footprintPixels++;
            // 主役だけを隠した診断も分けて数える。自然経過画像へ混ぜない。
            const ground = clone(world); ground.character = null; const actual = render(ground);
            const noFoot = clone(ground); for (const t of noFoot.tiles) t.footprints = 0;
            const prior = render(noFoot);
            for (let p = 0; p < actual.length; p += 4) if (!same(actual, prior, p)) footprintDiagnosticPixels++;
            // 北側へ回る近距離往復では実足跡が樹冠下へ隠れる。植物も除いた別診断で
            // 実際の足跡量の描画を確かめ、通常画面や主役だけ非表示の値と混同しない。
            ground.trees = []; ground.bushes = [];
            const exposed = render(ground), bare = clone(ground);
            for (const t of bare.tiles) t.footprints = 0;
            const bareWithout = render(bare);
            for (let p = 0; p < exposed.length; p += 4) if (!same(exposed, bareWithout, p)) footprintGroundDiagnosticPixels++;
            require(footprintGroundDiagnosticPixels > 0, `${size}/${episode.kind}: 実足跡の地面描画がない`);
            if (episode.kind === 'detour') require(footprintDiagnosticPixels > 0, `${size}/detour: 既存の迂回足跡が見えない`);
          }
        }
        scenes.push({ name: `rain-inspection-${episode.kind}-${size}`, data: gallery.toDataURL() });
        checks.push({ size, kind: episode.kind, selectedPath: episode.selectedPath, visited: episode.visited,
          stages: episode.stages.map(s => ({ label: s.label, tick: s.world.tick, x: s.world.character.x, y: s.world.character.y,
            action: s.world.character.action, facing: s.world.character.facing, text: describeAction(s.world) })),
          bodyVisible, footprintPixels, footprintDiagnosticPixels, footprintGroundDiagnosticPixels });
      }
      checks.push({ size, draws });
    }
    return { failures, checks, scenes, uiWorlds };
  });
  await mkdir(output, { recursive: true });
  for (const s of facts.scenes) await writeFile(resolve(output, `${s.name}.png`), Buffer.from(s.data.split(',')[1], 'base64'));
  const uiChecks = [], errors = [];
  const writeUiDiagnostics = () => writeFile(resolve(output, 'rain-inspection-ui-diagnostics.json'),
    JSON.stringify({ uiChecks, errors }, null, 2));
  // 実画面を別contextで再開する。製品のpagehide保存が次の試料を上書きしないよう隔離する。
  for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 900 }]) {
    for (const sample of facts.uiWorlds) {
      const origin = new URL(page.url()).origin;
      const context = await page.context().browser().newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce',
        storageState: { cookies: [], origins: [{ origin, localStorage: [{ name: 'pikarin-garden.v1.world', value: JSON.stringify(sample.world) }] }] } });
      try {
        const resumed = await context.newPage();
        resumed.on('pageerror', error => errors.push(error.message));
        resumed.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
        const epoch = new Date('2026-11-04T06:00:00+09:00');
        await resumed.clock.install({ time: epoch }); await resumed.clock.pauseAt(new Date(epoch.getTime() + 1000));
        await resumed.goto(origin, { waitUntil: 'load' });
        await resumed.waitForSelector('body.observing', { state: 'attached' }); await resumed.clock.runFor(32);
        const inspect = () => resumed.evaluate(async expected => {
          const { createRenderer } = await import('/src/rendering/renderer.js');
          const { describeAction } = await import('/src/ui/narrative.js');
          const saved = JSON.parse(localStorage.getItem('pikarin-garden.v1.world'));
          const live = document.getElementById('garden'), wrap = document.getElementById('canvas-wrap');
          const compact = wrap.clientWidth < 384;
          const livePixels = live.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, live.width, live.height).data;
          const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
          const renderer = createRenderer(canvas, { compact });
          const pose = { x: expected.character.x, y: expected.character.y, moving: false };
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
            expectedText: describeAction(expected), compact, css, viewport, scaleX, scaleY, viewportGeometryValid,
            visibleBounds, pixelBounds, comparedPixels, outsideComparedPixels, differingFull, differingVisible, outside,
            maxDeltaFull, maxDeltaVisible, maxDeltaOutside, differenceSamples,
            sameDimensions: live.width === canvas.width && live.height === canvas.height };
        }, sample.world);
        const first = await inspect();
        const uiCheck = { viewport, label: sample.label, first, again: null, reloadPixelsEqual: null };
        uiChecks.push(uiCheck); await writeUiDiagnostics();
        assert(first.stateEqual, '実UIの再開直後に保存状態が変化');
        assert(first.sameDimensions, '実UIと直接描画の全Canvas寸法が一致');
        assert(first.viewportGeometryValid && first.comparedPixels > 0, '実DOMから全可視画素の比較範囲を得る');
        assert.equal(first.text, sample.text, '実UIの行動文');
        // Chromeのreadback初期化を済ませてから、同じ製品画面の再読込を厳密比較する。
        await resumed.clock.runFor(32);
        const before = await resumed.locator('#garden').evaluate(c => c.toDataURL());
        await resumed.reload({ waitUntil: 'load' }); await resumed.waitForSelector('body.observing', { state: 'attached' });
        await resumed.clock.runFor(64);
        const after = await resumed.locator('#garden').evaluate(c => c.toDataURL());
        uiCheck.reloadPixelsEqual = before === after; await writeUiDiagnostics();
        assert.equal(before, after, '動き低減の実UIを再開しても姿勢・位置が一致');
        const again = await inspect();
        uiCheck.again = again; await writeUiDiagnostics();
        assert(again.stateEqual && again.text === sample.text, '実UI再開後の保存状態/文言');
        assert(again.sameDimensions, '実UI再開後も全Canvas寸法が一致');
        assert(again.viewportGeometryValid && again.comparedPixels > 0, '再開後も実DOMの全可視範囲を比較');
        assert.equal(again.compact, viewport.width === 375, '実UIの通常/compact');
        assert.equal(first.differingVisible, 0, '実UIと同状態・同poseの直接full描画が全可視RGBAで一致');
        assert.equal(again.differingVisible, 0, '実UI再開後も同状態・同poseの直接full描画が全可視RGBAで一致');
        await resumed.screenshot({ path: resolve(output, `rain-inspection-ui-${sample.label}-${viewport.width}.png`) });
      } finally { await context.close(); }
    }
  }
  const report = { checks: facts.checks, uiChecks, scenes: facts.scenes.map(s => s.name), failures: facts.failures, errors,
    setup: '配置・初期日陰のみ制御。以後は環境更新を含む実stepWorld。足跡差分、主役非表示、主役と植物非表示は別診断。実UIは動き低減で再開。' };
  await writeFile(resolve(output, 'rain-inspection-results.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(errors, [], '雨中観察の再開UIにブラウザエラーなし');
  assert.deepEqual(facts.failures, [], '雨中の実出発・木陰経路・観察・帰還と描画/保存再開');
  return report;
}
