import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updatePollinators } from '../../src/simulation/pollinators.js';
import { validateWorld, saveWorld, loadWorld } from '../../src/persistence/storage.js';
import { TICKS_PER_DAY, SIMULATION_VERSION } from '../../src/core/config.js';

function storageFor(world) {
  const entries = new Map();
  const storage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, String(value)) };
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

function controlledJourney() {
  const world = createWorld({ seed: '蝶の訪問を描く庭', season: 'spring' });
  world.tick = 0; world.weather = 'sunny';
  world.butterflyTraffic.nextArrivalTick = 480;
  world.trees = []; world.bushes = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
  world.flowerSeeds = []; world.foodCaches = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, shade: 0,
    grass: .2, moisture: .5, fertility: .7, wear: 0, snow: 0, shallow: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  const original = world.flowers[0];
  world.flowers = [];
  for (const y of [3, 10, 18, 26]) for (const x of [3, 12, 22, 36]) {
    world.flowers.push({ ...structuredClone(original), id: world.flowers.length, x, y,
      phase: 'bloom', progress: .3, reserve: .8, vitality: .9, pollination: 0, lightReserve: 0 });
  }
  world.nextFlowerId = world.flowers.length;
  const snapshots = [], seen = new Set();
  const capture = label => {
    if (seen.has(label)) return;
    seen.add(label);
    assert.deepEqual(validateWorld(world), { ok: true }, `${label}: 保存対象の制御状態`);
    const restored = storageFor(world);
    const uninterrupted = structuredClone(world);
    for (let i = 0; i < 80; i++) {
      uninterrupted.tick++; restored.tick++;
      updatePollinators(uninterrupted); updatePollinators(restored);
    }
    assert.deepEqual(restored, uninterrupted, `${label}: 蝶の途中保存再開`);
    const actual = structuredClone(world), actualRestored = storageFor(world);
    stepWorld(actual, 40); stepWorld(actualRestored, 40);
    assert.deepEqual(actualRestored, actual, `${label}: 世界の固定更新から再開`);
    snapshots.push({ label, world: structuredClone(world) });
  };
  const initialRng = world.rngState;
  capture('empty before arrival');
  let arrived = false, departed = false;
  for (let i = 0; i < 2400; i++) {
    world.tick++;
    updatePollinators(world);
    const butterfly = world.butterflies[0];
    if (butterfly) {
      if (!arrived) { capture('arrival at edge'); arrived = true; }
      if (butterfly.phase === 'wander' && butterfly.x >= 0 && butterfly.x <= world.width - 1
        && butterfly.y >= 0 && butterfly.y <= world.height - 1) capture('entering garden');
      if (butterfly.phase === 'wander' && butterfly.x >= 1 && butterfly.x < world.width - 1
        && butterfly.y >= 1 && butterfly.y < world.height - 1) capture('wandering inside');
      if (butterfly.phase === 'flower' && butterfly.visitTicks === 0) capture('flying to flower');
      if (butterfly.phase === 'flower' && butterfly.visitTicks > 0) capture('visiting flower');
      if (world.stats.butterflyVisits > 0 && butterfly.phase === 'wander') capture('wandering after visit');
      if (butterfly.phase === 'leave') capture('leaving garden');
      if (butterfly.phase === 'leave' && butterfly.x >= 0 && butterfly.x <= world.width - 1
        && butterfly.y >= 0 && butterfly.y <= world.height - 1
        && Math.min(butterfly.x, butterfly.y, world.width - 1 - butterfly.x, world.height - 1 - butterfly.y) < .2) capture('exit at edge');
    } else if (arrived) { capture('empty after departure'); departed = true; break; }
  }
  assert.ok(arrived && departed, '縁から飛来し、有限滞在の後に無人へ戻る');
  for (const label of ['entering garden', 'wandering inside', 'visiting flower', 'wandering after visit', 'leaving garden', 'exit at edge']) {
    assert.ok(seen.has(label), `${label}: 制御条件の実更新で観測`);
  }
  assert.equal(world.rngState, initialRng, '蝶の移動と予定は共用乱数を消費しない');
  // 退出は天候が変わっても飛び続ける。描画確認用の雨・曇りも同じ実退出から作る。
  const leaving = structuredClone(snapshots.find(item => item.label === 'leaving garden').world);
  leaving.weather = 'rain'; leaving.tick++; updatePollinators(leaving);
  snapshots.push({ label: 'leaving in rain', world: leaving });
  return { snapshots, summary: { tick: world.tick, visits: world.stats.butterflyVisits,
    nextArrivalTick: world.butterflyTraffic.nextArrivalTick, stages: [...seen] } };
}

async function naturalVisitors(output) {
  if (process.env.BUTTERFLY_REUSE_NATURAL === '1') {
    const recorded = JSON.parse(await readFile(resolve(output, 'butterfly-visitors-results.json'), 'utf8'));
    for (const record of recorded.natural) {
      const saved = JSON.parse(await readFile(resolve(output, `butterfly-natural-${record.climate}-wander.json`), 'utf8'));
      assert.equal(saved.simulationVersion, SIMULATION_VERSION, '自然頻度の収録版と現行版を混同しない');
      assert.deepEqual(validateWorld(saved), { ok: true });
    }
    return recorded.natural;
  }
  const observations = [];
  for (const climate of ['mild', 'dry', 'wet']) {
    const world = createWorld({ seed: 'ぴかりんの庭', climate, terrain: 'waterside' });
    let emptyTicks = 0, arrivals = 0, departures = 0, wanderingTicks = 0, visitingTicks = 0, leavingTicks = 0;
    let previous = new Set();
    const snapshots = new Map();
    for (let tick = 1; tick <= 24 * TICKS_PER_DAY; tick++) {
      stepWorld(world);
      const ids = new Set(world.butterflies.map(butterfly => butterfly.id));
      arrivals += [...ids].filter(id => !previous.has(id)).length;
      departures += [...previous].filter(id => !ids.has(id)).length;
      if (ids.size === 0) emptyTicks++;
      for (const butterfly of world.butterflies) {
        if (butterfly.phase === 'wander') wanderingTicks++;
        if (butterfly.phase === 'flower' && butterfly.visitTicks > 0) visitingTicks++;
        if (butterfly.phase === 'leave') leavingTicks++;
        if (!snapshots.has(butterfly.phase)) snapshots.set(butterfly.phase, structuredClone(world));
      }
      previous = ids;
      if (tick % 400 === 0) assert.deepEqual(validateWorld(world), { ok: true }, `${climate}/${tick}`);
    }
    assert.ok(emptyTicks > 0 && arrivals > 0 && departures > 0, `${climate}: 自然な無人・飛来・退出`);
    assert.ok(world.stats.meals > 0, `${climate}: 通常生活が続く`);
    for (const [phase, snapshot] of snapshots) {
      await writeFile(resolve(output, `butterfly-natural-${climate}-${phase}.json`), JSON.stringify(snapshot));
    }
    observations.push({ climate, days: 24, ticks: world.tick, emptyTicks, emptyFraction: emptyTicks / world.tick,
      arrivals, departures, wanderingTicks, visitingTicks, leavingTicks, visits: world.stats.butterflyVisits,
      meals: world.stats.meals, remaining: world.butterflies.length });
  }
  return observations;
}

async function renderJourney(page, samples) {
  return page.evaluate(async snapshots => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { drawButterfly } = await import('/src/rendering/emergence.js');
    const { saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const checks = [], scenes = [], failures = [];
    const check = (ok, message) => { if (!ok) failures.push(message); };
    const equal = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let fractional = 0, draws = 0;
      const fill = ctx.fillRect.bind(ctx);
      ctx.fillRect = (...args) => {
        if (!args.every(Number.isInteger)) fractional++;
        return fill(...args);
      };
      const render = (world, time = 0) => {
        const before = JSON.stringify(world);
        renderer.render(world, time); draws++;
        check(JSON.stringify(world) === before, `${size}: 描画が世界/RNGを変更`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      // 他の描画検査と同じく、初回のCanvas読出し経路が安定してから画素を比較する。
      for (let i = 0; i < 3; i++) render(snapshots[0].world);
      const crops = [];
      for (const sample of snapshots) {
        const pixels = render(sample.world);
        check(equal(pixels, render(sample.world)), `${size}/${sample.label}: 再描画一致`);
        const data = new Map(), storage = { getItem: key => data.get(key) ?? null,
          setItem: (key, value) => data.set(key, String(value)) };
        const saved = saveWorld(sample.world, storage), loaded = loadWorld(storage);
        check(saved.ok && loaded.world, `${size}/${sample.label}: 保存再開`);
        if (loaded.world) check(equal(pixels, render(loaded.world)), `${size}/${sample.label}: 再開画素`);
        scenes.push({ name: `butterfly-${size}-${sample.label.replaceAll(' ', '-')}`, data: canvas.toDataURL() });
        if (sample.world.butterflies.length && sample.label !== 'arrival at edge') {
          const empty = structuredClone(sample.world); empty.butterflies = [];
          check(!equal(pixels, render(empty)), `${size}/${sample.label}: 実際に蝶が見える`);
        }
        const point = sample.world.butterflies[0] ?? sample.world.nest;
        crops.push({ label: sample.label, data: new Uint8ClampedArray(pixels), point });
      }
      // 他のアニメーションを除いた蝶だけで、悪天候の退出・徘徊の羽ばたきを検出する。
      for (const label of ['wandering inside', 'leaving in rain']) {
        const sample = snapshots.find(item => item.label === label), butterfly = sample.world.butterflies[0];
        const isolated = document.createElement('canvas'); isolated.width = 640; isolated.height = 480;
        const drawing = isolated.getContext('2d', { willReadFrequently: true });
        const before = JSON.stringify(sample.world);
        drawButterfly(drawing, butterfly, sample.world, tile, 0);
        const open = drawing.getImageData(0, 0, 640, 480).data;
        drawing.clearRect(0, 0, 640, 480);
        drawButterfly(drawing, butterfly, sample.world, tile, 140);
        check(!equal(open, drawing.getImageData(0, 0, 640, 480).data), `${size}/${label}: 羽ばたき`);
        check(JSON.stringify(sample.world) === before, `${size}/${label}: 単体描画不変`);
      }
      const sheet = document.createElement('canvas'); sheet.width = 768; sheet.height = Math.ceil(crops.length / 4) * 216;
      const out = sheet.getContext('2d'); out.imageSmoothingEnabled = false;
      out.fillStyle = '#edf0df'; out.fillRect(0, 0, sheet.width, sheet.height);
      const scratch = document.createElement('canvas'); scratch.width = canvas.width; scratch.height = canvas.height;
      for (const [index, crop] of crops.entries()) {
        scratch.getContext('2d').putImageData(new ImageData(crop.data, canvas.width, canvas.height), 0, 0);
        const x = index % 4 * 192, y = Math.floor(index / 4) * 216;
        out.fillStyle = '#34462d'; out.font = '12px sans-serif'; out.fillText(crop.label, x + 4, y + 16);
        const px = 24 + Math.round((crop.point.x + .5) * tile), py = 44 + Math.round((crop.point.y + .5) * tile);
        out.drawImage(scratch, px - 32, py - 40, 64, 64, x, y + 22, 192, 192);
      }
      scenes.push({ name: `butterfly-journey-${size}`, data: sheet.toDataURL() });
      // 同じ範囲を見続ける列も残し、蝶を中心にした拡大だけで移動を説明しない。
      const entry = snapshots.find(item => item.label === 'arrival at edge').world.butterflies[0];
      const fixedX = Math.max(5, Math.min(snapshots[0].world.width - 6, entry.x));
      const fixedY = Math.max(5, Math.min(snapshots[0].world.height - 6, entry.y));
      const fixed = document.createElement('canvas'); fixed.width = 768; fixed.height = Math.ceil(crops.length / 3) * 280;
      const fixedCtx = fixed.getContext('2d'); fixedCtx.imageSmoothingEnabled = false;
      fixedCtx.fillStyle = '#edf0df'; fixedCtx.fillRect(0, 0, fixed.width, fixed.height);
      for (const [index, crop] of crops.entries()) {
        scratch.getContext('2d').putImageData(new ImageData(crop.data, canvas.width, canvas.height), 0, 0);
        const x = index % 3 * 256, y = Math.floor(index / 3) * 280;
        fixedCtx.fillStyle = '#34462d'; fixedCtx.font = '12px sans-serif'; fixedCtx.fillText(crop.label, x + 4, y + 16);
        const px = 24 + Math.round((fixedX + .5) * tile), py = 44 + Math.round((fixedY + .5) * tile);
        fixedCtx.drawImage(scratch, px - 64, py - 64, 128, 128, x, y + 22, 256, 256);
      }
      scenes.push({ name: `butterfly-fixed-journey-${size}`, data: fixed.toDataURL() });
      check(fractional === 0, `${size}: 整数ドット ${fractional}`);
      checks.push({ size, draws, fractional });
    }
    return { scenes, checks, failures };
  }, samples);
}

export async function butterflyVisitorsCase(page, output) {
  await mkdir(output, { recursive: true });
  const journey = controlledJourney();
  const rendered = await renderJourney(page, journey.snapshots);
  for (const scene of rendered.scenes) {
    await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  }
  const natural = await naturalVisitors(output);
  const result = { simulationVersion: SIMULATION_VERSION, controlled: journey.summary,
    rendering: rendered.checks, failures: rendered.failures,
    naturalSource: process.env.BUTTERFLY_REUSE_NATURAL === '1' ? 'saved-current-version-observations' : 'new-natural-run',
    natural, scenes: rendered.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'butterfly-visitors-results.json'), JSON.stringify(result, null, 2));
  assert.deepEqual(result.failures, []);
  return result;
}
