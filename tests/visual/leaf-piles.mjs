import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 配置した葉から実採取・実運搬して寄せる制御条件。自然な発生例とは分ける。 */
export async function leafPilesCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites, PIKARIN_SIZE, PIKARIN_ANCHOR } = await import('/src/rendering/pikarin.js');
    const { describeAction } = await import('/src/ui/narrative.js');
    const { saveWorld, loadWorld, validateWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const require = (condition, label) => { if (!condition) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const different = (a, b) => {
      const points = [];
      for (let p = 0; p < a.length; p += 4) if ([0, 1, 2, 3].some(c => a[p + c] !== b[p + c])) points.push(p / 4);
      return points;
    };
    const source = { x: 12, y: 10 }, destination = { x: 14, y: 10 };
    function fixture() {
      const w = createWorld({ seed: '葉を寄せる実歩行', climate: 'mild', season: 'spring', terrain: 'meadow' });
      w.tick = 600; w.weather = 'sunny'; w.weatherTicks = 1000;
      w.trees = []; w.bushes = []; w.flowers = []; w.seeds = []; w.deadwood = []; w.abandonedNests = [];
      for (const cell of w.tiles) Object.assign(cell, { terrain: 'land', shore: false, moisture: 0.5, grass: 0.2,
        fertility: 0.6, shade: 0, wear: 0, visits: 0, footprints: 0, litter: 0, twigs: 0, puddle: 0 });
      Object.assign(w.nest, { x: 3, y: 3, leaves: 0.9, twigs: 0.9, comfort: 0.9, dampExposure: 0 });
      Object.assign(w.character, { x: source.x, y: source.y, previousX: source.x, previousY: source.y,
        facing: 'right', action: 'rake', intent: 'rake', target: { ...source }, path: [], materialKind: 'leaf',
        carrying: null, carryingFrom: null, inspectKind: null, inspectFlowerId: null, actionTicks: 0,
        moveCooldown: 0, hunger: 20, energy: 90, light: 80, wetness: 0, memory: [], experiences: [],
        lastDecisionTick: 0, lastLeisureTick: 0, lastBuildTick: 0 });
      w.tiles[source.y * w.width + source.x].litter = 0.24;
      w.tiles[destination.y * w.width + destination.x].litter = 0.35;
      return w;
    }
    const w = fixture(), si = source.y * w.width + source.x, di = destination.y * w.width + destination.x;
    const initialHeaps = w.stats.leafHeaps;
    const samples = [{ name: 'initial', label: '制御開始・葉を拾う場所', world: structuredClone(w) }];
    const captured = new Set();
    let steps = 0;
    while (w.stats.leafHeaps === initialHeaps && steps < 100) {
      stepWorld(w); steps++;
      const c = w.character;
      const stage = c.action === 'rake' && c.actionTicks === 6 ? ['rake', '実際に葉を拾い集める']
        : c.intent === 'heap' && c.path.length ? ['carry', '一束の葉を持って歩く']
          : c.action === 'heap' && c.actionTicks === 10 ? ['heap', '寄せ先へ葉を重ねる'] : null;
      if (stage && !captured.has(stage[0])) {
        captured.add(stage[0]); samples.push({ name: stage[0], label: stage[1], world: structuredClone(w) });
      }
    }
    samples.push({ name: 'completed', label: '葉を一度だけ置いた直後', world: structuredClone(w) });
    require(['rake', 'carry', 'heap'].every(x => captured.has(x)), '実採取・運搬・寄せる状態が揃わない');
    require(w.stats.leafHeaps === initialHeaps + 1 && w.character.carrying === null, '一回の山作りが完了しない');
    require(w.tiles[di].litter > 0.49 && w.tiles[si].litter < 0.09, '採取元から寄せ先へ一束が移っていない');
    let awaySteps = 0;
    while (Math.abs(w.character.x - destination.x) + Math.abs(w.character.y - destination.y) < 3 && awaySteps < 80) {
      stepWorld(w); awaySteps++;
    }
    samples.push({ name: 'away', label: '実際に歩き去った後', world: structuredClone(w) });
    require(Math.abs(w.character.x - destination.x) + Math.abs(w.character.y - destination.y) >= 3,
      '完成後の実離脱が得られない');
    for (const sample of samples) require(validateWorld(sample.world).ok, `${sample.name}: 保存形式`);
    const carried = samples.find(s => s.name === 'carry');
    if (carried) {
      const values = new Map(), memory = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) };
      require(saveWorld(carried.world, memory).ok, '葉の運搬途中を保存できない');
      const loaded = loadWorld(memory);
      require(loaded.world && loaded.source === 'primary' && !loaded.error, '葉の運搬途中を再開できない');
      if (loaded.world) {
        const direct = structuredClone(carried.world);
        for (let i = 0; i < 50; i++) { stepWorld(direct); stepWorld(loaded.world); }
        require(JSON.stringify(direct) === JSON.stringify(loaded.world), '運搬途中の再開後に世界が異なる');
      }
    }
    require(PIKARIN_SIZE === 44 && PIKARIN_ANCHOR.x === 22 && PIKARIN_ANCHOR.y === 42, '本体寸法・基準点が変化');
    const expectedText = { rake: '落ち葉を拾い集めています', carry: '落ち葉を運んで、ひとところへ',
      heap: '落ち葉を重ねて寄せています' };
    for (const sample of samples) if (expectedText[sample.name]) {
      require(describeAction(sample.world) === expectedText[sample.name], `${sample.name}: 行動文`);
    }

    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12, scale = compact ? 3 : 2;
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let draws = 0, badRectangles = 0;
      const fill = ctx.fillRect.bind(ctx);
      ctx.fillRect = (x, y, width, height) => {
        if (![x, y, width, height].every(Number.isInteger) || width <= 0 || height <= 0) badRectangles++;
        return fill(x, y, width, height);
      };
      const render = (world, time = 0) => {
        const before = JSON.stringify(world); renderer.render(world, time); draws++;
        require(JSON.stringify(world) === before, `${size}: 世界・乱数が描画で変化`);
        require(ctx.getTransform().isIdentity && ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over'
          && !ctx.imageSmoothingEnabled, `${size}: Canvas状態が復帰しない`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      for (let i = 0; i < 5; i++) render(samples[0].world);
      const gallery = (name, frames, columns, crop, heading) => {
        const sw = crop.width * tile, sh = crop.height * tile, width = sw * scale, height = sh * scale + 34;
        const image = document.createElement('canvas'); image.width = width * columns; image.height = 30 + height * Math.ceil(frames.length / columns);
        const g = image.getContext('2d'); g.imageSmoothingEnabled = false;
        g.fillStyle = '#eef0e4'; g.fillRect(0, 0, image.width, image.height); g.fillStyle = '#39442c'; g.font = '12px sans-serif';
        g.fillText(`${heading} / ${size}`, 5, 18);
        const frame = document.createElement('canvas'); frame.width = canvas.width; frame.height = canvas.height;
        const f = frame.getContext('2d');
        for (let i = 0; i < frames.length; i++) {
          const sample = frames[i], x = i % columns * width, y = 30 + Math.floor(i / columns) * height;
          g.fillText(sample.label, x + 4, y + 13); g.fillText(sample.detail || '', x + 4, y + 28);
          f.putImageData(new ImageData(sample.pixels, canvas.width, canvas.height), 0, 0);
          g.drawImage(frame, crop.x * tile, crop.y * tile, sw, sh, x, y + 34, width, sh * scale);
        }
        scenes.push({ name: `${name}-${size}`, data: image.toDataURL() });
      };
      const frames = [], bundlePixels = {};
      for (const sample of samples) {
        const pixels = render(sample.world);
        require(equal(pixels, render(sample.world)), `${size}/${sample.name}: 再描画差`);
        frames.push({ pixels, label: sample.label, detail: `tick${sample.world.tick} / 元${sample.world.tiles[si].litter.toFixed(3)} 寄せ先${sample.world.tiles[di].litter.toFixed(3)}` });
        if (expectedText[sample.name]) {
          const without = structuredClone(sample.world); without.character.carrying = null; without.character.materialKind = null;
          bundlePixels[sample.name] = different(pixels, render(without)).length;
          require(bundlePixels[sample.name] > 0, `${size}/${sample.name}: 手元の葉が読めない`);
          if (sample.name !== 'carry') require(different(pixels, render(sample.world, 480)).length > 0, `${size}/${sample.name}: 作業の微動なし`);
        }
      }
      gallery('leaf-piles-actions', frames, 3, { x: 8, y: 5, width: 10, height: 10 }, 'CONTROLLED 初期配置→実stepWorldの採取・運搬・集積');
      const ground = fixture(); ground.character.x = 3; ground.character.y = 3;
      ground.character.action = 'rest'; ground.character.intent = 'rest'; ground.character.materialKind = null; ground.character.target = null;
      ground.tiles[si].litter = 0; ground.tiles[di].litter = 0;
      const empty = render(ground), groundFrames = [], areas = [];
      const values = [0, 0.16, 0.299, 0.30, 0.32, 0.47, 0.48, 0.65, 0.66, 0.83, 0.84, 1];
      for (const amount of values) {
        ground.tiles[di].litter = amount;
        const pixels = render(ground), points = different(empty, pixels);
        require(points.every(p => Math.floor(p / canvas.width) >= destination.y * tile && Math.floor(p / canvas.width) < (destination.y + 1) * tile
          && p % canvas.width >= destination.x * tile && p % canvas.width < (destination.x + 1) * tile), `${size}/${amount}: 葉が隣セルへ漏れる`);
        const xs = points.map(p => p % canvas.width - destination.x * tile);
        const ys = points.map(p => Math.floor(p / canvas.width) - destination.y * tile);
        const bounds = points.length ? { left: Math.min(...xs), right: Math.max(...xs),
          top: Math.min(...ys), bottom: Math.max(...ys) } : null;
        if (bounds) {
          bounds.width = bounds.right - bounds.left + 1;
          bounds.height = bounds.bottom - bounds.top + 1;
        }
        areas.push({ amount, pixels: points.length, bounds });
        if (amount >= 0.16) require(points.length > 0, `${size}/${amount}: 採取可能な葉が見えない`);
        if (amount >= 0.30) require(bounds && bounds.width <= (compact ? 6 : 8)
          && bounds.height <= (compact ? 4 : 5), `${size}/${amount}: 山の実画素が寸法上限を超える`);
        groundFrames.push({ pixels, label: `直接設定 litter ${amount}`, detail: `葉の画素 ${points.length}` });
      }
      require(areas[0].pixels === 0, `${size}: 材料0で残像`);
      require(areas.find(x => x.amount === 1).pixels > areas.find(x => x.amount === 0.32).pixels
        && areas.find(x => x.amount === 0.32).pixels > areas.find(x => x.amount === 0.16).pixels, `${size}: 葉量と重なりの大小が逆転`);
      // 描画実装の段階番号ではなく、材料0との実画素差から厚みと裾を調べる。
      const pileAreas = areas.filter(x => x.amount >= 0.30);
      const pileStages = [0.30, 0.48, 0.66, 0.84].map(amount => areas.find(x => x.amount === amount));
      for (let i = 1; i < pileStages.length; i++) {
        require(pileStages[i].pixels > pileStages[i - 1].pixels,
          `${size}/${pileStages[i].amount}: 4段階の実画素面積が増えない`);
      }
      for (let i = 1; i < pileAreas.length; i++) {
        const current = pileAreas[i], previous = pileAreas[i - 1];
        require(current.bounds && previous.bounds && current.bounds.top <= previous.bounds.top,
          `${size}/${current.amount}: 葉が増えると山の上端が下がる`);
        require(current.bounds && pileAreas[0].bounds && current.bounds.bottom === pileAreas[0].bounds.bottom,
          `${size}/${current.amount}: 葉量で山の裾の位置が変化`);
      }
      for (const amount of [0.66, 0.30, 0.84, 0.48, 0.32]) {
        ground.tiles[di].litter = amount;
        require(equal(render(ground), groundFrames[values.indexOf(amount)].pixels), `${size}/${amount}: 量の往復で配置が変化`);
      }
      ground.tiles[di].litter = 0;
      require(equal(empty, render(ground)), `${size}: 分解して0になっても跡が残る`);
      for (const point of [{ x: 0, y: 0 }, { x: 39, y: 0 }, { x: 0, y: 29 }, { x: 39, y: 29 }]) {
        const index = point.y * ground.width + point.x; ground.tiles[index].litter = 1;
        const points = different(empty, render(ground));
        require(points.length > 0 && points.every(p => Math.floor(p / canvas.width) >= point.y * tile
          && Math.floor(p / canvas.width) < (point.y + 1) * tile && p % canvas.width >= point.x * tile
          && p % canvas.width < (point.x + 1) * tile), `${size}: 端の葉が隣/範囲外へ漏れる`);
        ground.tiles[index].litter = 0;
      }
      gallery('leaf-piles-amounts', groundFrames, 4, { x: 11, y: 7, width: 7, height: 5 }, 'CONTROLLED 葉量の直接設定 / 自然経過とは別');
      require(badRectangles === 0, `${size}: 非整数矩形`);
      checks.push({ size, draws, bundlePixels, areas, badRectangles });
    }
    return { failures, checks, scenes, steps, awaySteps, phases: samples.map(s => ({ name: s.name, tick: s.world.tick,
      action: s.world.character.action, x: s.world.character.x, y: s.world.character.y, carrying: s.world.character.carrying, source: s.world.tiles[si].litter,
      destination: s.world.tiles[di].litter })) };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { ...facts, scenes: facts.scenes.map(s => s.name) };
  await writeFile(resolve(output, 'leaf-piles-results.json'), JSON.stringify(result, null, 2));
  assert.deepEqual(facts.failures, [], '落ち葉の実採取・運搬・集積と量の表示');
  return result;
}
