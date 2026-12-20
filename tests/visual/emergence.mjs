import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { TICKS_PER_DAY } from '../../src/core/config.js';

/** 制御した見た目と実更新の工程。自然な発生頻度は下の別観察へ分ける。 */
async function controlled(page) {
  return page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { drawPikarin, loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { updateHydrology } = await import('/src/simulation/hydrology.js');
    const { updateSeasons, stepOnSeasonGround } = await import('/src/simulation/seasons.js');
    const { updatePollinators } = await import('/src/simulation/pollinators.js');
    const { releaseFlowerSeeds } = await import('/src/simulation/dispersal.js');
    const { updateFlowers } = await import('/src/simulation/ecology.js');
    const { neutralHeritage } = await import('/src/simulation/heritage.js');
    const { saveWorld, loadWorld, validateWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const check = (ok, message) => { if (!ok && failures.length < 60) failures.push(message); };
    const equal = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
    const difference = (a, b) => {
      const positions = [];
      for (let p = 0; p < a.length; p += 4) if ([0, 1, 2, 3].some(c => a[p + c] !== b[p + c])) positions.push(p / 4);
      return positions;
    };
    const fruit = freshness => ({ freshness, heritage: neutralHeritage() });
    const visitor = overrides => ({ id: 0, x: 10, y: 10, targetFlowerId: 0, lastFlowerId: null,
      visitTicks: 0, phase: 'flower', remainingTicks: 840, roamTicks: 0, destination: null, ...overrides });
    const fixture = () => {
      const world = createWorld({ seed: '創発の形を読む庭', season: 'spring' });
      world.tick = 600; world.weather = 'sunny';
      world.trees = []; world.bushes = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
      world.flowers = [{ ...world.flowers[0], id: 0, x: 12, y: 10, kind: 1,
        phase: 'bloom', progress: .2, vitality: .8, reserve: .8, lightReserve: 0, pollination: 0 }];
      world.nextFlowerId = 1;
      world.flowerSeeds = []; world.nextFlowerSeedId = 1; world.butterflies = []; world.foodCaches = [];
      world.butterflyTraffic = { nextArrivalTick: world.tick + 960, nextId: 3 };
      for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
        const cell = world.tiles[y * world.width + x], water = x >= 27 && y >= 4 && y <= 24;
        Object.assign(cell, { terrain: water ? 'water' : 'land', shore: false,
          grass: water ? 0 : .15, moisture: water ? 1 : .52, fertility: .8, shade: 0,
          wear: 0, litter: 0, twigs: 0, puddle: 0, footprints: 0, shallow: 0 });
      }
      for (let y = 4; y <= 24; y++) world.tiles[y * world.width + 26].shore = true;
      Object.assign(world.nest, { x: 18, y: 20 });
      Object.assign(world.character, { x: 8, y: 20, previousX: 8, previousY: 20,
        facing: 'front', action: 'rest', intent: 'explore', target: null, path: [],
        carrying: null, carryingFrom: null, materialKind: null, carriedTraits: null, fruitHeritage: null,
        inspectKind: null, inspectFlowerId: null, gatherSource: null, gatherTarget: null,
        cutTarget: null, lightTarget: null, nestTask: null, cacheTarget: null });
      return world;
    };
    const resume = world => {
      const data = new Map(), storage = { getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, String(value)) };
      const saved = saveWorld(world, storage), loaded = loadWorld(storage);
      check(saved.ok && Boolean(loaded.world), `保存再開: ${saved.error ?? loaded.error ?? ''}`);
      if (loaded.world) check(JSON.stringify(loaded.world) === JSON.stringify(world), '保存で世界/RNGが変わる');
      return loaded.world;
    };
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let draws = 0, integerErrors = 0, rainStrokes = 0, geometry;
      const fill = ctx.fillRect.bind(ctx);
      ctx.fillRect = (x, y, width, height) => {
        if (ctx.fillStyle === 'rgba(221, 237, 225, 0.6)' && width === 1 && height === 3) rainStrokes++;
        if (![x, y, width, height].every(Number.isInteger) || width <= 0 || height <= 0) integerErrors++;
        return fill(x, y, width, height);
      };
      const render = (world, time = 0) => {
        const before = JSON.stringify(world);
        geometry = renderer.render(world, time); draws++;
        check(JSON.stringify(world) === before, `${size}: 描画が世界/RNGを変更`);
        check(ctx.getTransform().isIdentity && ctx.globalAlpha === 1 && !ctx.imageSmoothingEnabled,
          `${size}: 描画後のCanvas状態`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const frames = [], deltas = [], world = fixture();
      for (let i = 0; i < 3; i++) render(world);
      const capture = (label, w, focus, { restore = true } = {}) => {
        const pixels = render(w);
        check(equal(pixels, render(w)), `${size}/${label}: 再描画一致`);
        if (restore) {
          const restored = resume(w);
          if (restored) check(equal(pixels, render(restored)), `${size}/${label}: 保存再開画素`);
        }
        frames.push({ label, focus, pixels });
        return pixels;
      };

      let previous;
      for (const count of [0, 1, 3]) {
        const w = fixture(); w.foodCaches = count ? [{ x: 8, y: 10, fruits: Array.from({ length: count }, () => fruit(1)) }] : [];
        const pixels = capture(`fruit ${count}`, w, { x: 8, y: 10 });
        if (previous) {
          const pixelsChanged = difference(previous, pixels).length;
          check(pixelsChanged > 5, `${size}: 実${count}個の差`); deltas.push({ kind: `food-${count}`, pixelsChanged });
        }
        previous = pixels;
      }
      for (const freshness of [.5, .1]) {
        const w = fixture(); w.foodCaches = [{ x: 8, y: 10, fruits: [fruit(freshness), fruit(freshness), fruit(freshness)] }];
        const pixels = capture(`freshness ${freshness}`, w, { x: 8, y: 10 });
        check(difference(previous, pixels).length > 5, `${size}: 鮮度${freshness}の差`); previous = pixels;
      }
      previous = null;
      for (const shallow of [0, .4, .9]) {
        const w = fixture();
        for (const cell of w.tiles) if (cell.shore) cell.shallow = shallow;
        const pixels = capture(`shore ${shallow}`, w, { x: 26, y: 12 });
        if (previous) check(difference(previous, pixels).length > 30, `${size}: 浅瀬${shallow}の幅`);
        previous = pixels;
      }
      const winter = fixture(); winter.config.season = 'winter'; winter.weather = 'rain';
      winter.simulationVersion = 56;
      delete winter.seasons;
      winter.nest.leaves = 1.8; winter.nest.twigs = 1.2;
      winter.tiles[12 * winter.width + 10].footprints = .7;
      for (let i = 0; i < 80; i++) updateHydrology(winter);
      check(winter.tiles.every(cell => !Object.hasOwn(cell, 'snow')), `${size}: 旧版では冬の雨でも雪項目を作らない`);
      check(winter.hydrology.level > .4 && winter.tiles.some(cell => cell.shallow > 0), `${size}: 冬の雨も池と浅瀬へ届く`);
      rainStrokes = 0;
      const winterPixels = capture('winter rain v56', winter, winter.nest);
      check(rainStrokes > 0, `${size}: 旧版は冬にも雨線を描く`);
      // 旧値を渡す描画単独の診断。現行保存では拒否され、表示へも作用しない。
      const obsolete = structuredClone(winter);
      for (const cell of obsolete.tiles) cell.snow = cell.terrain === 'land' ? .8 : 0;
      check(equal(winterPixels, render(obsolete)), `${size}: 旧雪値が地面/足跡/寝床を再表示しない`);
      const restoredWinter = resume(winter);
      if (restoredWinter) check(equal(winterPixels, render(restoredWinter)), `${size}: 冬の雨の保存再開一致`);

      const snow = fixture(); snow.config.season = 'winter'; snow.weather = 'rain';
      rainStrokes = 0;
      const startSnow = render(snow);
      for (let i = 0; i < 30; i++) { snow.tick += 20; updateSeasons(snow); }
      const snowy = capture('winter snow', snow, snow.nest);
      check(rainStrokes === 0 && snow.seasons.snow > .5, `${size}: 降雪と雨線を区別`);
      check(difference(startSnow, snowy).length > tile * tile * 400, `${size}: 草地に広がる雪`);
      stepOnSeasonGround(snow, { x: 10, y: 12 });
      const prints = capture('snow tracks', snow, { x: 10, y: 12 });
      check(difference(snowy, prints).length >= 8, `${size}: 雪の上の足跡`);

      const rain = fixture(); rain.weather = 'rain';
      for (let i = 0; i < 44; i++) { rain.tick += 20; updateSeasons(rain); updateHydrology(rain); }
      check(rain.tiles.some(cell => !cell.shore && cell.shallow > .3), `${size}: 岸を越える増水`);
      capture('flood', rain, { x: 25, y: 12 });
      const sunny = fixture(); sunny.weather = 'rain'; updateSeasons(sunny);
      sunny.weather = 'sunny'; sunny.tick++; updateSeasons(sunny); sunny.tick += 32;
      const rainbow = capture('rainbow', sunny, { x: 24, y: 7 });
      sunny.seasons.rainbow = null;
      check(difference(rainbow, render(sunny)).length > 1000, `${size}: 雨上がりの虹`);

      const wind = fixture(); wind.flowers[0].phase = 'seed';
      releaseFlowerSeeds(wind, wind.flowers[0]); wind.flowers[0].phase = 'dormant';
      capture('seed release', wind, { x: 12, y: 10 });
      const spring = { temperature: 17, growthFactor: 1 };
      for (let i = 0; i < 5; i++) { wind.tick += 20; updateFlowers(wind, 1, spring); }
      check(wind.flowerSeeds.some(seed => seed.flight > 0 && (seed.x !== 12 || seed.y !== 10)), `${size}: 実種の飛行`);
      capture('seed flying', wind, { x: 12, y: 10 });
      for (let i = 0; i < 10; i++) { wind.tick += 20; updateFlowers(wind, 1, spring); }
      check(wind.stats.flowersSeeded > 0, `${size}: 実着地から発芽`);
      capture('seed germinated', wind, { x: 12, y: 10 });

      const butterfly = fixture();
      butterfly.butterflies = [visitor()];
      updatePollinators(butterfly);
      const flying = capture('butterfly flying', butterfly, { x: 11, y: 10 });
      for (let i = 0; i < 60 && butterfly.butterflies[0].x !== 12; i++) updatePollinators(butterfly);
      updatePollinators(butterfly);
      check(butterfly.butterflies[0].visitTicks > 0, `${size}: 蝶が実到着`);
      const arrived = capture('butterfly visiting', butterfly, { x: 12, y: 10 });
      check(difference(flying, arrived).length > 5, `${size}: 飛行/到着の姿勢`);
      for (let i = 0; i < 40; i++) updatePollinators(butterfly);
      check(butterfly.flowers[0].pollination > 0, `${size}: 実訪花の受粉`);
      capture('pollinated flower', butterfly, { x: 12, y: 10 });

      // 新しい物体を四隅へ置いても、既存の外縁に描画が収まり主役を押し戻さない。
      for (const x of [0, world.width - 1]) for (const y of [0, world.height - 1]) {
        const edge = fixture(); edge.character = null;
        edge.foodCaches = [{ x, y, fruits: [fruit(1), fruit(.5), fruit(.1)] }];
        edge.flowerSeeds = [{ id: 0, x, y, age: 0, flight: 200, kind: 1 }];
        edge.butterflies = [visitor({ id: 1, x, y })];
        const blank = structuredClone(edge); blank.foodCaches = []; blank.flowerSeeds = []; blank.butterflies = [];
        const changes = difference(render(blank), render(edge));
        check(changes.length > 20 && changes.every(p => p % canvas.width > 0 && p % canvas.width < canvas.width - 1
          && Math.floor(p / canvas.width) > 0 && Math.floor(p / canvas.width) < canvas.height - 1), `${size}/${x},${y}: 端で切れる`);
      }
      const overlap = fixture();
      overlap.foodCaches = [{ x: 8, y: 20, fruits: [fruit(1), fruit(1), fruit(1)] }];
      overlap.flowerSeeds = [{ id: 0, x: 8, y: 20, age: 0, flight: 200, kind: 1 }];
      overlap.butterflies = [visitor({ x: 8, y: 20 })];
      const added = capture('near Pikarin', overlap, { x: 8, y: 20 });
      const bodyCanvas = document.createElement('canvas'); bodyCanvas.width = 104; bodyCanvas.height = 94;
      const bodyCtx = bodyCanvas.getContext('2d', { willReadFrequently: true });
      drawPikarin(bodyCtx, 52, 68, { action: 'rest', facing: 'front', visualTime: 0 });
      const body = bodyCtx.getImageData(0, 0, 104, 94).data;
      const cx = 24 + Math.round(8.5 * tile), cy = 44 + Math.round(20.8 * tile);
      let bodyPixels = 0, preserved = 0;
      for (let p = 0; p < body.length; p += 4) if (body[p + 3] === 255) {
        const px = p / 4 % 104 - 52 + cx, py = Math.floor(p / 4 / 104) - 68 + cy;
        if (py >= cy - 14) continue;
        bodyPixels++; const q = (py * canvas.width + px) * 4;
        if ([0, 1, 2].every(c => body[p + c] === added[q + c])) preserved++;
      }
      check(bodyPixels > 400 && bodyPixels === preserved, `${size}: 新地物が顔を上書き ${preserved}/${bodyPixels}`);
      const treeSource = createWorld({ seed: '創発の前景' });
      const covered = fixture(); covered.trees = [{ ...treeSource.trees[0], x: 12, y: 11 }];
      covered.butterflies = [visitor({ x: 12, y: 10, visitTicks: 10 })];
      covered.flowerSeeds = [{ id: 0, x: 12, y: 10, age: 0, flight: 200, kind: 1 }];
      capture('under canopy', covered, { x: 12, y: 10 });
      const moving = structuredClone(butterfly), resumed = resume(moving);
      if (resumed) {
        stepWorld(moving, 80); stepWorld(resumed, 80);
        check(JSON.stringify(moving) === JSON.stringify(resumed), `${size}: 実stepWorld再開`);
        check(equal(render(moving), render(resumed)), `${size}: 実stepWorld再開画素`);
      }
      check(integerErrors === 0, `${size}: 整数ドット ${integerErrors}`);
      const sheet = document.createElement('canvas'); sheet.width = 768; sheet.height = Math.ceil(frames.length / 4) * 216;
      const out = sheet.getContext('2d'); out.imageSmoothingEnabled = false;
      out.fillStyle = '#edf0df'; out.fillRect(0, 0, sheet.width, sheet.height);
      const scratch = document.createElement('canvas'); scratch.width = canvas.width; scratch.height = canvas.height;
      for (const [index, frame] of frames.entries()) {
        scratch.getContext('2d').putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
        const x = index % 4 * 192, y = Math.floor(index / 4) * 216;
        out.fillStyle = '#34462d'; out.font = '12px sans-serif'; out.fillText(`${size}: ${frame.label}`, x + 4, y + 16);
        const px = geometry.worldBounds.left + Math.round((frame.focus.x + .5) * tile),
          py = geometry.worldBounds.top + Math.round((frame.focus.y + .5) * tile);
        out.drawImage(scratch, px - 32, py - 40, 64, 64, x, y + 22, 192, 192);
      }
      scenes.push({ name: `emergence-controlled-${size}`, data: sheet.toDataURL() });
      checks.push({ size, draws, integerErrors, bodyPixels, preserved, deltas,
        windBorn: wind.stats.flowersSeeded, pollination: butterfly.flowers[0].pollination,
        validation: validateWorld(butterfly) });
    }
    return { failures, checks, scenes };
  });
}

/** 自然条件の記録。表示用に状態を注入せず、未観測の現象を成功扱いしない。 */
async function naturalSnapshots(output) {
  const observations = [], snapshots = [];
  const folder = resolve(output, 'emergence-natural');
  await mkdir(folder, { recursive: true });
  // 描画だけの改良では、確認済みの自然保存を再利用し新しい実行日数へ加算しない。
  if (process.env.EMERGENCE_REUSE_NATURAL === '1') {
    const recorded = JSON.parse(await readFile(resolve(folder, 'observations.json'), 'utf8'));
    for (const observation of recorded) for (const label of observation.captured) {
      const name = `${observation.climate}-${label}`;
      const raw = await readFile(resolve(folder, `${name}.json`), 'utf8');
      const world = JSON.parse(raw);
      const result = validateWorld(world);
      assert.equal(result.ok, true, `${name}: ${result.error}`);
      snapshots.push({ name, world });
    }
    return { observations: recorded, snapshots, source: 'saved-natural-states',
      note: '記録された頻度は収録当時の計算版。現行の自然頻度とは扱わない。' };
  }
  for (const climate of ['mild', 'dry', 'wet']) {
    const world = createWorld({ seed: 'ぴかりんの庭', climate, terrain: 'waterside' });
    const samples = [], captured = new Set();
    const capture = label => {
      if (captured.has(label)) return;
      captured.add(label); snapshots.push({ name: `${climate}-${label}`, world: structuredClone(world) });
    };
    capture('initial');
    for (let tick = 400; tick <= TICKS_PER_DAY * 24; tick += 400) {
      stepWorld(world, 400);
      const result = validateWorld(world);
      assert.equal(result.ok, true, `${climate}/${world.tick}: ${result.error}`);
      assert.ok(world.tiles.every(cell => !Object.hasOwn(cell, 'snow')), `${climate}: 旧式のマスごとの積雪量は持たない`);
      const sample = { tick: world.tick, day: world.tick / TICKS_PER_DAY,
        seeds: world.flowerSeeds.length, flyingSeeds: world.flowerSeeds.filter(seed => seed.flight > 0).length,
        flyingButterflies: world.butterflies.filter(b => b.phase === 'wander' || b.phase === 'leave'
          || (b.targetFlowerId !== null && b.visitTicks === 0)).length,
        food: world.foodCaches.reduce((sum, cache) => sum + cache.fruits.length, 0),
        shallow: Math.max(...world.tiles.map(tile => tile.shallow)), snow: world.seasons.snow,
        meals: world.stats.meals, released: world.stats.windSeedsReleased, visits: world.stats.butterflyVisits,
        stored: world.stats.fruitStored, recovered: world.stats.fruitRecovered, spoiled: world.stats.fruitSpoiled };
      samples.push(sample);
      for (const [label, seen] of [['wind-seeds', sample.flyingSeeds > 0], ['butterflies', sample.flyingButterflies > 0],
        ['food-cache', sample.food > 0], ['shallow', sample.shallow > .08], ['snow', sample.snow > .2]]) if (seen) capture(label);
    }
    capture('day24');
    assert.ok(world.stats.meals > 0, `${climate}: 自然経過に食事がある`);
    observations.push({ climate, days: 24, observations: samples.length, captured: [...captured],
      maxSeeds: Math.max(...samples.map(sample => sample.seeds)), maxFood: Math.max(...samples.map(sample => sample.food)),
      maxShallow: Math.max(...samples.map(sample => sample.shallow)),
      stats: world.stats, samples });
  }
  for (const snapshot of snapshots) await writeFile(resolve(folder, `${snapshot.name}.json`), JSON.stringify(snapshot.world));
  await writeFile(resolve(folder, 'observations.json'), JSON.stringify(observations, null, 2));
  return { observations, snapshots, source: 'new-natural-run' };
}

async function naturalImages(page, snapshots) {
  return page.evaluate(async samples => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    await loadPikarinSprites();
    const scenes = [], failures = [];
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', canvas = document.createElement('canvas');
      const renderer = createRenderer(canvas, { compact });
      for (const sample of samples) {
        const before = JSON.stringify(sample.world);
        renderer.render(sample.world, 0);
        if (JSON.stringify(sample.world) !== before) failures.push(`${size}/${sample.name}: 世界不変`);
        scenes.push({ name: `emergence-natural-${size}-${sample.name}`, data: canvas.toDataURL() });
      }
    }
    return { failures, scenes };
  }, snapshots);
}

export async function emergenceCase(page, output) {
  await mkdir(output, { recursive: true });
  const facts = await controlled(page);
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const natural = await naturalSnapshots(output);
  const images = await naturalImages(page, natural.snapshots);
  for (const scene of images.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { failures: [...facts.failures, ...images.failures], controlled: facts.checks,
    naturalSource: natural.source, naturalNote: natural.note,
    natural: natural.observations.map(({ samples, ...summary }) => summary),
    scenes: [...facts.scenes, ...images.scenes].map(scene => scene.name) };
  await writeFile(resolve(output, 'emergence-results.json'), JSON.stringify(result, null, 2));
  assert.deepEqual(result.failures, []);
  return result;
}
