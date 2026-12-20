import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { seedGarden, savedWorld } from './saved-garden.mjs';

/** 現在の正味回復を読む受光表現と、同じ姿勢を使う本体・遮蔽を確認する。 */
export async function sunbathExpressionCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { drawPikarin, loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { sunbathPose } = await import('/src/character/sunbath-pose.js');
    const { describeAction } = await import('/src/ui/narrative.js');
    const { saveWorld, loadWorld, validateWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], invalid = [], checks = [], scenes = [], contexts = new Set();
    const require = (condition, message) => { if (!condition && failures.length < 40) failures.push(message); };
    const equal = (a, b) => Boolean(a && b && a.length === b.length && a.every((value, i) => value === b[i]));
    const same = (a, b, p) => [0, 1, 2, 3].every(channel => a[p + channel] === b[p + channel]);
    const weatherText = { sunny: 'ひかりを集めています', cloudy: '薄明かりを少しずつ集めています', rain: '雨空のひかりを少しずつ集めています' };
    const base = createWorld({ seed: '曇雨の受光姿勢', season: 'spring' });
    base.tick = 600; base.weather = 'cloudy'; base.flowers = []; base.seeds = []; base.abandonedNests = [];
    Object.assign(base.nest, { x: 4, y: 4 });
    base.trees = [14, 15, 16].map((x, id) => ({ id, x, y: 13, growth: 1,
      vitality: 1, exhaustion: 0, shape: 5417 + id * 881, fruit: 3, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) }));
    base.bushes = [{ id: 0, x: 15, y: 14, shape: 4281, kind: 1, growth: 1,
      vitality: 0.9, reserve: 1, phase: 'bloom', progress: 0.4 }];
    base.nextBushId = 1;
    for (const cell of base.tiles) Object.assign(cell, { terrain: 'land', shore: false, grass: 0.3,
      moisture: 0.6, fertility: 0.6, wear: 0, visits: 0, shade: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
    Object.assign(base.character, { x: 15, y: 12, facing: 'front', action: 'sunbathe', intent: 'sunbathe',
      target: { x: 15, y: 12 }, path: [], actionTicks: 80, moveCooldown: 0, lastDecisionTick: 520,
      carrying: null, carryingFrom: null, materialKind: null, inspectKind: null, wetness: 0,
      hunger: 20, energy: 85, light: 50, sunbathGain: 12, sunbathRecorded: true });
    require(validateWorld(base).ok, '受光fixtureが保存形式に適合しない');
    let recording = false, layerCount = 0, renderCount = 0;
    const prototype = CanvasRenderingContext2D.prototype, originals = {}, originalCreate = document.createElement.bind(document);
    document.createElement = (...args) => { if (recording && args[0] === 'canvas') layerCount++; return originalCreate(...args); };
    for (const method of ['fillRect', 'clearRect', 'drawImage', 'translate']) {
      originals[method] = prototype[method];
      prototype[method] = function (...args) {
        if (recording) {
          contexts.add(this);
          const values = method === 'drawImage' ? args.slice(1) : args;
          if (values.some(value => !Number.isInteger(value))
            || method === 'fillRect' && (values[2] <= 0 || values[3] <= 0)) invalid.push({ method, values });
        }
        return originals[method].apply(this, args);
      };
    }
    const recorded = operation => { recording = true; try { return operation(); } finally { recording = false; } };
    try {
      for (const compact of [false, true]) {
        const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        layerCount = 0;
        const renderer = recorded(() => createRenderer(canvas, { compact }));
        let worldBounds;
        const render = (world, time = 0, pose = null) => {
          const before = JSON.stringify(world), beforePose = JSON.stringify(pose);
          worldBounds = recorded(() => renderer.render(world, time, pose)).worldBounds; renderCount++;
          require(worldBounds?.left === 24 && worldBounds?.top === 44
            && worldBounds.width === world.width * tile && worldBounds.height === world.height * tile, `${size}: 世界の描画原点/寸法`);
          require(before === JSON.stringify(world) && beforePose === JSON.stringify(pose), `${size}: 世界/RNG/poseの変更`);
          for (const c of contexts) require(c.globalAlpha === 1 && c.globalCompositeOperation === 'source-over'
            && c.getTransform().isIdentity, `${size}: Canvas合成状態の漏れ`);
          require(!ctx.imageSmoothingEnabled, `${size}: 画素補間が有効`);
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        for (let i = 0; i < 5; i++) render(base);
        const point = { x: worldBounds.left + Math.round(15.5 * tile), y: worldBounds.top + Math.round(12.8 * tile) };
        const maskCanvas = document.createElement('canvas'); maskCanvas.width = canvas.width; maskCanvas.height = canvas.height;
        const m = maskCanvas.getContext('2d', { willReadFrequently: true });
        const sprite = (world, time, sunbath = sunbathPose(world), y = point.y, action = world.character.action) => {
          m.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
          drawPikarin(m, point.x, y, { ...world.character, action, visualTime: time, sunbath });
          return m.getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
        };
        const checkSprite = (world, time, label) => {
          const mask = sprite(world, time), receiving = Math.floor(time / 1100) % 6 < 2;
          // 新素材を作らず、既存の閉眼を1px持ち上げる。粒の全位相でも本体を上書きしない。
          const expected = receiving ? sprite(world, 0, null, point.y - 1, 'shake') : sprite(world, time, null);
          let bodyMismatch = 0, extraPoints = 0, outsideBounds = 0;
          const particles = [[], []];
          for (let p = 0; p < mask.length; p += 4) {
            if (expected[p + 3] && !same(mask, expected, p)) bodyMismatch++;
            if (!expected[p + 3] && mask[p + 3]) {
              extraPoints++;
              const x = p / 4 % canvas.width, y = Math.floor(p / 4 / canvas.width);
              particles[x < point.x ? 0 : 1].push({ p, x, y, rgb: [...mask.slice(p, p + 3)], alpha: mask[p + 3] });
              if (x < point.x - 22 || x >= point.x + 22 || y < point.y - 43 || y >= point.y + 2) outsideBounds++;
            }
          }
          require(bodyMismatch === 0 && outsideBounds === 0
            && (world.weather === 'sunny' ? extraPoints === 0 : extraPoints === 6 || extraPoints === 10),
          `${label}: 既存本体/1px/2粒/44px範囲 ${bodyMismatch}/${extraPoints}/${outsideBounds}`);
          const details = world.weather === 'sunny' ? [] : particles.map((pixels, side) => {
            require(pixels.length === 1 || pixels.length === 5, `${label}/${side}: 芯1画素または小さい5画素の粒`);
            if (!pixels.length) return null;
            const minX = Math.min(...pixels.map(p => p.x)), maxX = Math.max(...pixels.map(p => p.x));
            const minY = Math.min(...pixels.map(p => p.y)), maxY = Math.max(...pixels.map(p => p.y));
            const x = (minX + maxX) / 2, y = (minY + maxY) / 2;
            const core = pixels.find(p => p.x === x && p.y === y), edge = pixels.filter(p => p !== core);
            require(core && pixels.every(p => p.alpha === 255), `${label}/${side}: 不透明な中心がある`);
            if (!core) return null;
            require(core.rgb[0] >= core.rgb[1] && core.rgb[1] > core.rgb[2], `${label}/${side}: 芯が暖色`);
            if (pixels.length === 5) {
              require(maxX - minX === 2 && maxY - minY === 2
                && edge.every(p => Math.abs(p.x - x) + Math.abs(p.y - y) === 1), `${label}/${side}: 3px幅の小さいひし形`);
              require(edge.every(p => equal(p.rgb, edge[0].rgb))
                && edge[0].rgb[0] > edge[0].rgb[1] && edge[0].rgb[1] > edge[0].rgb[2]
                && core.rgb.every((value, channel) => value > edge[0].rgb[channel]), `${label}/${side}: 淡い芯と暗い暖色の周囲`);
            }
            return { x, y: y - point.y + (receiving ? 1 : 0), area: pixels.length,
              core: core.rgb, edge: edge[0]?.rgb ?? null };
          });
          return { mask, bodyMismatch, extraPoints, particles, details };
        };
        const palettes = {};
        for (const weather of ['cloudy', 'rain']) for (const facing of ['front', 'right', 'back', 'left']) {
          const world = structuredClone(base); world.weather = weather; world.character.facing = facing;
          const frames = new Map([0, 700, 1400, 2100, 2200, 2800, 3500].map(time => [time,
            checkSprite(world, time, `${size}/${weather}/${facing}/${time}`)]));
          const cycles = [[0, 700, 1400, 2100], [1400, 2100, 2800, 3500]].map((times, side) => {
            const cycle = times.map(time => frames.get(time).details[side]);
            require(cycle.every(Boolean), `${size}/${weather}/${facing}/${side}: 全位相に粒がある`);
            if (cycle.some(p => !p)) return [];
            require(equal(cycle.map(p => p.area), [5, 5, 5, 1]), `${size}/${weather}/${facing}/${side}: 最後だけ芯へ縮む`);
            require(cycle.every(p => p.y === cycle[0].y), `${size}/${weather}/${facing}/${side}: 本体の上下を除いて水平`);
            require(cycle.slice(1).every((p, i) => Math.abs(p.x - point.x) < Math.abs(cycle[i].x - point.x)),
              `${size}/${weather}/${facing}/${side}: 体へ向かって近づく`);
            require(cycle.every(p => equal(p.core, cycle[0].core))
              && cycle.slice(0, 3).every(p => equal(p.edge, cycle[0].edge)), `${size}/${weather}/${facing}/${side}: 移動中に配色を再抽選しない`);
            return cycle;
          });
          require(equal(frames.get(0).details.map(p => p?.area), [5, 5])
            && equal(frames.get(700).details.map(p => p?.area), [5, 1])
            && equal(frames.get(1400).details.map(p => p?.area), [5, 5])
            && equal(frames.get(2100).details.map(p => p?.area), [1, 5]), `${size}/${weather}/${facing}: 2粒が同時に縮まず位相がずれる`);
          if (facing === 'front') palettes[weather] = frames.get(0).details[0];
          checks.push({ size, weather, facing, particleCycles: cycles });
        }
        require(palettes.cloudy?.edge && palettes.rain?.edge && palettes.cloudy.core.every((value, c) => value > palettes.rain.core[c])
          && palettes.cloudy.edge.every((value, c) => value > palettes.rain.edge[c]), `${size}: 実回復が弱い雨と強い曇りの両配色`);
        const gallery = document.createElement('canvas'); gallery.width = 768; gallery.height = 1140;
        const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height);
        let row = 0;
        for (const weather of ['sunny', 'cloudy', 'rain']) {
          for (const time of [0, 3300]) {
            for (const [column, facing] of ['front', 'right', 'back', 'left'].entries()) {
              const world = structuredClone(base); world.weather = weather; world.character.facing = facing;
              const label = `${size}/${weather}/${facing}/${time}`, moment = sunbathPose(world);
              require(moment?.gain > 0 && describeAction(world) === weatherText[weather], `${label}: 受光状態と文言が不一致`);
              const { mask, bodyMismatch, extraPoints } = checkSprite(world, time, label);
              const withoutActor = structuredClone(world); withoutActor.character = null;
              const plain = structuredClone(world); plain.trees = []; plain.bushes = [];
              const bare = structuredClone(plain); bare.character = null;
              const ground = render(bare, time), backdrop = render(withoutActor, time), actorOnly = render(plain, time);
              const combined = render(world, time);
              require(equal(combined, render(world, time)), `${label}: 再描画不一致`);
              require(equal(backdrop, render(withoutActor, time)), `${label}: 主役不在へ戻した時の残像`);
              let outsideChanged = 0, retentionFailures = 0, overlap = 0, bodyChanged = 0;
              for (let p = 0; p < mask.length; p += 4) {
                if (!mask[p + 3] && same(actorOnly, ground, p) && !same(combined, backdrop, p)) {
                  // 半透明の雨色を層へ合成する際の1階調の丸めだけを許す。
                  if (Math.max(...[0, 1, 2].map(c => Math.abs(combined[p + c] - backdrop[p + c]))) > 1) outsideChanged++;
                }
                if (mask[p + 3] === 255) {
                  if (!same(backdrop, ground, p)) overlap++;
                  if (!same(combined, actorOnly, p)) bodyChanged++;
                  for (let c = 0; c < 3; c++) if (combined[p + c] < actorOnly[p + c] * 0.68 - 3
                    || combined[p + c] > actorOnly[p + c] * 0.68 + 255 * 0.32 + 3) retentionFailures++;
                }
              }
              require(outsideChanged === 0 && retentionFailures === 0 && overlap >= 8 && bodyChanged >= 8,
                `${label}: 姿勢と遮蔽 外側${outsideChanged}/保持${retentionFailures}/重なり${overlap}/前景${bodyChanged}`);
              render(world, time);
              const ox = column * 192, oy = row * 190;
              g.fillStyle = '#39442c'; g.font = '12px sans-serif'; g.fillText(`${weather} / ${facing} / ${time}ms`, ox + 4, oy + 16);
              g.drawImage(canvas, point.x - 48, point.y - 65, 96, 84, ox, oy + 20, 192, 168);
              checks.push({ size, weather, facing, time, gain: moment.gain, bodyMismatch, extraPoints, overlap, outsideChanged, retentionFailures });
            }
            row++;
          }
          if (weather !== 'sunny') for (const time of [700, 2100]) {
            const world = structuredClone(base); world.weather = weather;
            const { particles } = checkSprite(world, time, `${size}/${weather}/粒の遮蔽/${time}`);
            const plain = structuredClone(world); plain.trees = []; plain.bushes = [];
            const bare = structuredClone(plain); bare.character = null;
            const absent = structuredClone(world); absent.character = null;
            const ground = render(bare, time), actorOnly = render(plain, time);
            const backdrop = render(absent, time), combined = render(world, time);
            const bushesOnly = render({ ...world, trees: [] }, time);
            const points = particles.flat();
            let particleOverlap = 0, retentionFailures = 0;
            const visible = particles.map(pixels => pixels.filter(({ p }) => !same(actorOnly, ground, p)).length);
            for (const { p } of points) {
              if (!same(backdrop, ground, p) && !same(combined, actorOnly, p)) particleOverlap++;
              for (let c = 0; c < 3; c++) if (combined[p + c] < actorOnly[p + c] * 0.68 - 3
                || combined[p + c] > actorOnly[p + c] * 0.68 + 255 * 0.32 + 3) retentionFailures++;
            }
            // どちらの幅でも、低い茂みは粒まで届かず、手前の成木は左右の粒に重なる。
            require(points.every(({ p }) => same(bushesOnly, actorOnly, p)), `${size}/${weather}/${time}: 茂みが頭脇の粒を隠す`);
            require(visible.every(count => count > 0) && particleOverlap === points.length
              && retentionFailures === 0,
              `${size}/${weather}/${time}: 実粒の表示・前景関係・保持 ${visible}/${particleOverlap}/${retentionFailures}`);
            checks.push({ size, weather, time, particleVisible: visible, particleOverlap,
              particleOcclusionExpected: true, retentionFailures });
          }
          const world = structuredClone(base); world.weather = weather;
          const pose = { x: 15.25, y: 12.25, moving: true };
          const moving = render(world, 0, pose), walking = structuredClone(world); walking.character.action = 'walk';
          require(equal(moving, render(walking, 0, pose)), `${size}/${weather}: 補間歩行に受光姿勢が混ざる`);
          const storage = new Map(), adapter = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
          require(saveWorld(world, adapter).ok, `${size}/${weather}: 途中保存失敗`);
          const loaded = loadWorld(adapter).world;
          require(JSON.stringify(loaded) === JSON.stringify(world), `${size}/${weather}: 保存再開の状態差`);
          if (loaded) require(equal(render(world, 0), render(loaded, 0)) && describeAction(loaded) === weatherText[weather], `${size}/${weather}: 再開時の姿勢/文言差`);
          for (const condition of ['shade', 'full', 'night', 'not-arrived']) {
            const inactive = structuredClone(world);
            if (condition === 'shade') inactive.tiles[12 * inactive.width + 15].shade = 1;
            if (condition === 'full') inactive.character.light = 100;
            if (condition === 'night') inactive.tick = 1800;
            if (condition === 'not-arrived') inactive.character.target.x++;
            require(sunbathPose(inactive) === null && describeAction(inactive) === 'ひと休みしています', `${size}/${weather}/${condition}: 受光の誤表示`);
            const resting = structuredClone(inactive); resting.character.action = 'rest';
            require(equal(render(inactive, 0), render(resting, 0)), `${size}/${weather}/${condition}: 正味回復なしで受光描画が残る`);
          }
        }
        const fixed = render(base, 0);
        require(equal(fixed, render(base, 0)), `${size}: 動き低減時の再描画が不一致`);
        require(!equal(fixed, render(base, 3300)), `${size}: 時間列で姿勢変化が見えない`);
        require(layerCount === 2, `${size}: 遮蔽Canvasが2枚で再利用されない ${layerCount}`);
        checks.push({ size, layerCount });
        scenes.push({ name: `sunbath-expression-${size}`, data: gallery.toDataURL() });
      }
    } finally {
      document.createElement = originalCreate;
      for (const [method, original] of Object.entries(originals)) prototype[method] = original;
    }
    return { failures, invalid: invalid.slice(0, 10), checks, scenes, renderCount, resumeWorld: base };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  await writeFile(resolve(output, 'sunbath-expression-results.json'), JSON.stringify({ ...facts,
    resumeWorld: undefined, scenes: facts.scenes.map(scene => scene.name), resumes: 'pending' }, null, 2));
  assert.deepEqual(facts.invalid, [], '受光姿勢と遮蔽は整数ドット');
  assert.deepEqual(facts.failures, [], '受光状態・既存本体・遮蔽・世界不変・保存再開');
  const resumes = [];
  // 実UIの保存再開も動き低減で固定し、意味を残したまま時刻だけで動かないことを調べる。
  const origin = new URL(page.url()).origin;
  for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 900 }]) {
    const context = await page.context().browser().newContext({ viewport, reducedMotion: 'reduce' });
    try {
      const resumed = await context.newPage();
      const errors = []; resumed.on('pageerror', error => errors.push(error.message));
      const epoch = new Date('2026-11-04T06:00:00+09:00');
      await resumed.clock.install({ time: epoch }); await resumed.clock.pauseAt(new Date(epoch.getTime() + 1000));
      await seedGarden(resumed, origin, facts.resumeWorld);
      await resumed.goto(origin); await resumed.locator('body.observing').waitFor({ state: 'attached' });
      await resumed.clock.runFor(32);
      const snapshot = () => resumed.evaluate(() => ({
        text: document.getElementById('current-action').textContent,
        pixels: document.getElementById('garden').toDataURL(),
        reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      }));
      const first = await snapshot(); await resumed.clock.runFor(96); const later = await snapshot();
      assert.equal(first.text, '薄明かりを少しずつ集めています');
      assert.equal(first.pixels, later.pixels, '動き低減で同じ世界が動かない');
      assert.deepEqual(await savedWorld(resumed), facts.resumeWorld, '再開で世界/RNGを変更しない');
      assert(first.reduced);
      await resumed.screenshot({ path: resolve(output, `sunbath-resume-${viewport.width}.png`), animations: 'disabled' });
      await resumed.reload(); await resumed.locator('body.observing').waitFor({ state: 'attached' }); await resumed.clock.runFor(32);
      const reopened = await snapshot();
      assert.equal(first.text, reopened.text); assert.equal(first.pixels, reopened.pixels, '再読込で受光姿勢が変わらない');
      assert.deepEqual(errors, []);
      resumes.push({ width: viewport.width, text: first.text, reduced: true, identical: true });
    } finally { await context.close(); }
  }
  const report = { ...facts, resumeWorld: undefined, resumes, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'sunbath-expression-results.json'), JSON.stringify(report, null, 2));
  return report;
}
