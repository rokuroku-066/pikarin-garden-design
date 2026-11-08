import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function firefliesCase(page, output, natural = []) {
  await mkdir(output, { recursive: true });
  const result = await page.evaluate(async naturalSamples => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { updateFireflies } = await import('/src/simulation/fireflies.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { drawFirefly } = await import('/src/rendering/fireflies.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { saveWorld, loadWorld, validateWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [], naturalChecks = [];
    const check = (value, message) => { if (!value) failures.push(message); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const world = createWorld({ seed: '夜に灯る蛍の庭', season: 'spring' });
    const tree = structuredClone(world.trees[0]);
    world.tick = 1450; world.weather = 'sunny';
    world.trees = []; world.bushes = []; world.flowers = []; world.seeds = [];
    world.deadwood = []; world.abandonedNests = []; world.flowerSeeds = []; world.foodCaches = [];
    world.butterflies = []; world.fireflies = [];
    world.fireflyTraffic.nextArrivalTick = world.tick + 40;
    for (let i = 0; i < world.tiles.length; i++) {
      const x = i % world.width, y = Math.floor(i / world.width);
      const habitat = x >= world.character.x + 3 && x <= world.character.x + 6
        && Math.abs(y - world.character.y) <= 2;
      Object.assign(world.tiles[i], { terrain: 'land', shore: false, shade: 0,
        grass: habitat ? .55 : .1, moisture: .5, fertility: .7, wear: 0,
        snow: 0, shallow: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
    }
    const snapshots = [{ label: 'waiting', world: structuredClone(world) }], found = new Set();
    const capture = label => {
      if (found.has(label)) return;
      found.add(label);
      check(validateWorld(world).ok, `${label}: 保存可能な制御状態`);
      snapshots.push({ label, world: structuredClone(world) });
    };
    const beforeRng = world.rngState;
    for (let i = 0; i < 400; i++) {
      world.tick++; updateFireflies(world);
      const first = world.fireflies[0];
      if (first?.age === 1) capture('appearing');
      if (first?.age === 20) capture('half-appeared');
      if (first?.age === 40) capture('glowing');
    }
    capture('night-flight');
    check(world.fireflies.length >= 3, '実更新で複数の蛍が現れる');
    world.weather = 'rain'; world.tick++; updateFireflies(world); capture('fading');
    for (let i = 0; i < 45; i++) {
      world.tick++; updateFireflies(world);
      if (world.fireflies[0]?.fadeTicks === 20) capture('half-faded');
      if (world.fireflies[0]?.fadeTicks === 1) capture('last-glow');
    }
    capture('gone');
    check(world.fireflies.length === 0, '雨で全個体が消灯する');
    check(world.rngState === beforeRng, '制御した蛍の実更新が共用RNGを変更しない');

    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let draws = 0, fractional = 0;
      const fill = ctx.fillRect.bind(ctx);
      ctx.fillRect = (...args) => { if (!args.every(Number.isInteger)) fractional++; return fill(...args); };
      const render = w => {
        const before = JSON.stringify(w);
        renderer.render(w, 0); draws++;
        check(JSON.stringify(w) === before, `${size}: 世界/乱数不変`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      for (let i = 0; i < 3; i++) render(snapshots[0].world);
      const crops = [];
      for (const snapshot of snapshots) {
        const pixels = render(snapshot.world);
        check(equal(pixels, render(snapshot.world)), `${size}/${snapshot.label}: 再描画一致`);
        const data = new Map(), storage = { getItem: key => data.get(key) ?? null,
          setItem: (key, value) => data.set(key, String(value)) };
        const saved = saveWorld(snapshot.world, storage), loaded = loadWorld(storage);
        check(saved.ok && loaded.world, `${size}/${snapshot.label}: 保存再開`);
        if (loaded.world) check(equal(pixels, render(loaded.world)), `${size}/${snapshot.label}: 再開画素一致`);
        scenes.push({ name: `fireflies-${size}-${snapshot.label}`, data: canvas.toDataURL() });
        crops.push({ label: snapshot.label, pixels: new Uint8ClampedArray(pixels) });
        if (['glowing', 'night-flight', 'fading', 'half-faded'].includes(snapshot.label)) {
          const empty = structuredClone(snapshot.world); empty.fireflies = [];
          check(!equal(pixels, render(empty)), `${size}/${snapshot.label}: 蛍が実画面に見える`);
        }
      }
      const bright = structuredClone(snapshots.find(s => s.label === 'glowing').world);
      bright.tick = 1608; bright.weather = 'sunny';
      const insect = bright.fireflies[0];
      Object.assign(insect, { id: 0, age: 80, remainingTicks: 520, phase: 'glow', fadeTicks: 0 });
      bright.fireflies = [insect];
      const isolated = document.createElement('canvas'); isolated.width = 640; isolated.height = 480;
      const ic = isolated.getContext('2d', { willReadFrequently: true });
      const single = (sample = insect, tick = bright.tick) => {
        ic.clearRect(0, 0, 640, 480);
        drawFirefly(ic, sample, { ...bright, tick }, tile);
        return ic.getImageData(0, 0, 640, 480).data;
      };
      const light = single(), dark = single(insect, 1624);
      const alpha = pixels => pixels.reduce((sum, v, i) => sum + (i % 4 === 3 ? v : 0), 0);
      check(alpha(light) > alpha(dark) * 2, `${size}: 緩やかな明滅の明暗差`);
      check(!equal(light, single({ ...insect, id: 1 })), `${size}: 個体別の位相`);
      check(alpha(single({ ...insect, age: 0 })) === 0, `${size}: 発生直後の透明`);
      check(alpha(single({ ...insect, phase: 'fade', fadeTicks: 20 })) < alpha(light), `${size}: 消灯の減光`);
      check(alpha(single({ ...insect, phase: 'fade', fadeTicks: 0 })) === 0, `${size}: 消灯完了の透明`);
      const earlyFade = alpha(single({ ...insect, age: 5, phase: 'fade', fadeTicks: 40 }));
      check(alpha(single({ ...insect, age: 15, phase: 'fade', fadeTicks: 30 })) < earlyFade,
        `${size}: 出現途中の消灯も明るくならない`);
      const emptyBright = structuredClone(bright); emptyBright.fireflies = [];
      const baseline = render(emptyBright), illuminated = render(bright);
      const px = 24 + Math.round((insect.x + .5) * tile);
      const py = 44 + Math.round((insect.y + .5) * tile) - (compact ? 5 : 7);
      const green = (py * canvas.width + px) * 4 + 1;
      // 夜の青いwashは255の芯も167前後へ下げる。背景との実コントラストを確認する。
      check(illuminated[green] > baseline[green] + 30, `${size}: 夜の暗転後にも芯が明るい (${baseline[green]}→${illuminated[green]})`);
      scenes.push({ name: `fireflies-${size}-bright-night`, data: canvas.toDataURL() });

      const behind = structuredClone(bright);
      behind.fireflies[0].x = behind.character.x;
      behind.fireflies[0].y = behind.character.y - 1;
      const withCharacter = render(behind);
      const noInsect = structuredClone(behind); noInsect.fireflies = [];
      check(equal(withCharacter, render(noInsect)), `${size}: 主役の体が奥の蛍を隠す`);
      const canopy = structuredClone(bright);
      // 主役への植物透過から独立に、通常の樹冠による遮蔽を検査する。
      canopy.character = null;
      canopy.trees = [{ ...tree, x: insect.x, y: insect.y + 2, growth: 1, vitality: 1 }];
      const underTree = render(canopy), noTreeInsect = structuredClone(canopy); noTreeInsect.fireflies = [];
      scenes.push({ name: `fireflies-${size}-canopy`, data: canvas.toDataURL() });
      check(equal(underTree, render(noTreeInsect)), `${size}: 前景の木が蛍を隠す`);
      const sheet = document.createElement('canvas'); sheet.width = 768; sheet.height = Math.ceil(crops.length / 3) * 280;
      const out = sheet.getContext('2d'); out.imageSmoothingEnabled = false;
      out.fillStyle = '#edf0df'; out.fillRect(0, 0, sheet.width, sheet.height);
      const scratch = document.createElement('canvas'); scratch.width = canvas.width; scratch.height = canvas.height;
      const center = snapshots[0].world.character;
      for (const [index, crop] of crops.entries()) {
        scratch.getContext('2d').putImageData(new ImageData(crop.pixels, canvas.width, canvas.height), 0, 0);
        const x = index % 3 * 256, y = Math.floor(index / 3) * 280;
        out.fillStyle = '#34462d'; out.font = '12px sans-serif'; out.fillText(crop.label, x + 4, y + 16);
        out.drawImage(scratch, 24 + Math.round((center.x + 2.5) * tile) - 64,
          44 + Math.round((center.y + .5) * tile) - 64, 128, 128, x, y + 22, 256, 256);
      }
      scenes.push({ name: `fireflies-${size}-sequence`, data: sheet.toDataURL() });
      for (const sample of naturalSamples) {
        const pixels = render(sample.world);
        check(validateWorld(sample.world).ok, `${size}/${sample.name}: 自然保存が有効`);
        check(equal(pixels, render(sample.world)), `${size}/${sample.name}: 自然世界の再描画一致`);
        scenes.push({ name: `fireflies-${size}-natural-${sample.name}`, data: canvas.toDataURL() });
        const point = sample.world.fireflies[0];
        const crop = document.createElement('canvas'); crop.width = 384; crop.height = 384;
        const cropCtx = crop.getContext('2d'); cropCtx.imageSmoothingEnabled = false;
        const left = Math.max(0, Math.min(canvas.width - 96, 24 + Math.round((point.x + .5) * tile) - 48));
        const top = Math.max(0, Math.min(canvas.height - 96, 44 + Math.round((point.y + .5) * tile) - 48));
        cropCtx.drawImage(canvas, left, top, 96, 96, 0, 0, 384, 384);
        scenes.push({ name: `fireflies-${size}-natural-${sample.name}-detail`, data: crop.toDataURL() });
        const noFireflies = structuredClone(sample.world); noFireflies.fireflies = [];
        naturalChecks.push({ size, name: sample.name, tick: sample.world.tick,
          count: sample.world.fireflies.length, visible: !equal(pixels, render(noFireflies)) });
      }
      check(fractional === 0, `${size}: 整数ドット`);
      checks.push({ size, draws, fractional, snapshots: snapshots.length });
    }
    if (naturalSamples.length) check(naturalChecks.some(sample => sample.visible), '自然な庭でも蛍が見える');
    return { failures, checks, naturalChecks, scenes, stages: snapshots.map(s => s.label) };
  }, natural);
  for (const scene of result.scenes) {
    await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  }
  const report = { ...result, scenes: result.scenes.map(s => s.name) };
  await writeFile(resolve(output, 'fireflies-results.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(report.failures, []);
  return report;
}
