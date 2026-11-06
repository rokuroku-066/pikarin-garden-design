import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 配置した葉から実採取・実運搬して寄せる制御条件。自然な発生例とは分ける。 */
export async function leafPilesCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites, drawPikarin, PIKARIN_SIZE, PIKARIN_ANCHOR } = await import('/src/rendering/pikarin.js');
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
    let steps = 0, completedDeposit = null;
    while (w.stats.leafHeaps === initialHeaps && steps < 100) {
      const previousHeaps = w.stats.leafHeaps, destinationBefore = w.tiles[di].litter;
      stepWorld(w); steps++;
      if (w.stats.leafHeaps > previousHeaps) completedDeposit = {
        tick: w.tick, before: destinationBefore, after: w.tiles[di].litter,
      };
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
    // 寄せ先へ入る実一歩でも葉が減るため、置く直前の実在庫へ一束だけ足したことを確認する。
    require(completedDeposit && Math.abs(completedDeposit.after - completedDeposit.before - 0.16) < 1e-10
      && w.tiles[si].litter < 0.09, '持っていた一束だけを寄せ先の実在庫へ加えていない');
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

    // 背景の風を除き、本体単独の実画素と実所持の葉束から姿勢の変化を調べる。
    // 段階配列を期待値へ複写せず、往復/下降・原形の整数移動・束の形の保持を確認する。
    const actorWidth = 96, actorHeight = 88, actorX = 48, actorY = 64;
    const actorCanvas = document.createElement('canvas'); actorCanvas.width = actorWidth; actorCanvas.height = actorHeight;
    const actorContext = actorCanvas.getContext('2d', { willReadFrequently: true }); actorContext.imageSmoothingEnabled = false;
    const referenceCanvas = document.createElement('canvas'); referenceCanvas.width = actorWidth; referenceCanvas.height = actorHeight;
    const referenceContext = referenceCanvas.getContext('2d', { willReadFrequently: true });
    let actorDraws = 0, badActorCoordinates = 0;
    const materialCalls = [];
    for (const name of ['fillRect', 'drawImage', 'translate', 'scale']) {
      const original = actorContext[name].bind(actorContext);
      actorContext[name] = (...args) => {
        const numbers = name === 'drawImage' ? args.slice(1) : args;
        if (!numbers.every(Number.isInteger) || (name === 'fillRect' && (args[2] <= 0 || args[3] <= 0))) badActorCoordinates++;
        if (name === 'fillRect') materialCalls.push({ x: args[0], y: args[1], width: args[2], height: args[3], color: actorContext.fillStyle });
        return original(...args);
      };
    }
    const actorPixels = () => actorContext.getImageData(0, 0, actorWidth, actorHeight).data;
    const actor = (options, x = actorX, y = actorY) => {
      actorContext.clearRect(0, 0, actorWidth, actorHeight); materialCalls.length = 0;
      const before = JSON.stringify(options); Object.freeze(options);
      drawPikarin(actorContext, x, y, options); actorDraws++;
      require(JSON.stringify(options) === before, '本体単独: 描画入力が変化');
      require(actorContext.getTransform().isIdentity && actorContext.globalAlpha === 1
        && actorContext.globalCompositeOperation === 'source-over' && !actorContext.imageSmoothingEnabled, '本体単独: Canvas状態が復帰しない');
      return { pixels: actorPixels(), calls: materialCalls.map(call => ({ ...call })) };
    };
    const inkBounds = pixels => {
      let left = actorWidth, top = actorHeight, right = -1, bottom = -1;
      for (let p = 3; p < pixels.length; p += 4) if (pixels[p]) {
        const x = (p - 3) / 4 % actorWidth, y = Math.floor((p - 3) / 4 / actorWidth);
        left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      return right < 0 ? null : { left, top, right, bottom };
    };
    const shifted = (pixels, x, y) => {
      referenceContext.clearRect(0, 0, actorWidth, actorHeight);
      referenceContext.putImageData(new ImageData(pixels, actorWidth, actorHeight), x, y);
      return referenceContext.getImageData(0, 0, actorWidth, actorHeight).data;
    };
    const bundleShape = calls => {
      if (!calls.length) return null;
      const x = Math.min(...calls.map(call => call.x)), y = Math.min(...calls.map(call => call.y));
      return calls.map(call => ({ ...call, x: call.x - x, y: call.y - y }));
    };
    const poseChecks = [], actorFrames = [];
    for (const facing of ['front', 'right', 'back', 'left']) {
      const rest = actor({ action: 'rest', facing, moving: false, visualTime: 0 }), restBounds = inkBounds(rest.pixels);
      const carriedLeaf = actor({ action: 'carry', facing, moving: false, carrying: 'leaf', visualTime: 0 });
      require(carriedLeaf.calls.length > 0 && restBounds !== null, `${facing}: 本体/葉束の比較元がない`);
      const shape = JSON.stringify(bundleShape(carriedLeaf.calls));
      for (const action of ['rake', 'heap']) {
        const duration = action === 'rake' ? 12 : 20, progress = [], fullFrames = [];
        for (let actionTicks = 0; actionTicks < duration; actionTicks++) {
          const options = { action, facing, actionTicks, moving: false, visualTime: 0,
            carrying: action === 'heap' ? 'leaf' : null, materialKind: 'leaf' };
          const full = actor(options), body = actor({ ...options, carrying: null, materialKind: null });
          const bounds = inkBounds(body.pixels), dx = bounds.left - restBounds.left, dy = bounds.top - restBounds.top;
          require(Number.isInteger(dx) && Number.isInteger(dy) && Math.abs(dx) <= 2 && dy >= 0 && dy <= 2,
            `${action}/${facing}/${actionTicks}: 原形を超える姿勢移動`);
          require(equal(body.pixels, shifted(rest.pixels, dx, dy)), `${action}/${facing}/${actionTicks}: 本体の形/色/大きさが変化`);
          require((facing === 'front' || facing === 'back') ? dx === 0 : facing === 'left' ? dx <= 0 : dx >= 0,
            `${action}/${facing}/${actionTicks}: 向きと異なる横寄り`);
          require(equal(full.pixels, actor({ ...options }).pixels), `${action}/${facing}/${actionTicks}: 同時刻の再描画差`);
          require(equal(full.pixels, actor(JSON.parse(JSON.stringify(options))).pixels), `${action}/${facing}/${actionTicks}: JSON復元差`);
          // 同じ表情の装飾時刻で比較し、動き低減のtime=0でも実tickの姿勢を検査する。
          require(equal(full.pixels, actor({ ...options, visualTime: 1200 }).pixels), `${action}/${facing}/${actionTicks}: 装飾時刻で作業が進む`);
          if (action === 'rake') require(full.calls.length === 0 && equal(full.pixels, body.pixels),
            `${facing}/${actionTicks}: 所持前の完成葉束を描いている`);
          else require(full.calls.length > 0 && JSON.stringify(bundleShape(full.calls)) === shape
            && different(full.pixels, body.pixels).length > 0, `${facing}/${actionTicks}: 運搬時と束の形が異なる/束が消えた`);
          progress.push({ actionTicks, dx, dy, leafTop: full.calls.length ? Math.min(...full.calls.map(call => call.y)) : null });
          fullFrames.push(full.pixels);
          if (actionTicks % (action === 'rake' ? 2 : 5) === 0) actorFrames.push({ facing, action, actionTicks, pixels: full.pixels });
        }
        if (action === 'rake') {
          require(equal(fullFrames[0], rest.pixels) && equal(fullFrames[0], fullFrames.at(-1)), `${facing}: 採取でかがんだ後に元の姿勢へ戻らない`);
          require(progress.some(p => p.dy > 0), `${facing}: 採取のかがむ動きがない`);
          const peak = progress.findIndex(p => p.dy === Math.max(...progress.map(p => p.dy)));
          require(progress.every((p, i) => !i || (i <= peak ? p.dy >= progress[i - 1].dy : p.dy <= progress[i - 1].dy)),
            `${facing}: 採取の往復が途中で反転を繰り返す`);
        } else {
          require(progress.every((p, i) => !i || p.leafTop >= progress[i - 1].leafTop)
            && progress.at(-1).leafTop > progress[0].leafTop && new Set(progress.map(p => p.leafTop)).size === 4,
          `${facing}: 所持した葉を4段階で足元へ下ろしていない`);
        }
        const zero = { action, facing, actionTicks: 0, moving: false, visualTime: 0,
          carrying: action === 'heap' ? 'leaf' : null, materialKind: 'leaf' };
        for (const actionTicks of [undefined, null, -1, 0.5, NaN, Infinity, '5']) {
          require(equal(fullFrames[0], actor({ ...zero, actionTicks }).pixels), `${action}/${facing}: 不正なtickを0として描かない (${String(actionTicks)})`);
        }
        require(equal(fullFrames.at(-1), actor({ ...zero, actionTicks: duration + 100 }).pixels), `${action}/${facing}: 作業終端を越えると姿勢が循環`);
        const moving = { ...zero, moving: true, actionTicks: duration - 1, visualTime: 480 };
        require(equal(actor(moving).pixels, actor({ ...moving, action: moving.carrying ? 'carry' : 'walk' }).pixels),
          `${action}/${facing}: 移動中も作業姿勢/素材の推測が残る`);
        const edgeOptions = { ...zero, actionTicks: action === 'rake' ? 4 : 15 }, center = actor(edgeOptions).pixels;
        for (const [x, y] of [[0, 0], [0, actorHeight - 1], [actorWidth - 1, 0], [actorWidth - 1, actorHeight - 1]]) {
          require(equal(actor({ ...edgeOptions }, x, y).pixels, shifted(center, x - actorX, y - actorY)),
            `${action}/${facing}/${x},${y}: 端で本体/束の形が変わる`);
        }
        poseChecks.push({ action, facing, progress });
      }
      const realLeaf = actor({ action: 'rake', facing, actionTicks: 4, carrying: 'leaf', materialKind: 'leaf', visualTime: 0 });
      require(JSON.stringify(bundleShape(realLeaf.calls)) === shape, `${facing}: 実所持の葉まで非表示`);
      const completed = samples.find(sample => sample.name === 'completed').world.character;
      const completedOptions = { ...completed, facing, visualTime: 0 };
      require(actor(completedOptions).calls.length === 0, `${facing}: 実際の所持終了後も葉束が残る`);
      const held = actor({ ...completedOptions, carrying: 'leaf' });
      require(held.calls.length > 0 && different(held.pixels, actor({ ...completedOptions }).pixels).length > 0,
        `${facing}: 所持終了の比較が実葉を検出していない`);
    }
    require(badActorCoordinates === 0, '本体/葉束に非整数の矩形・変換');
    const poseGallery = document.createElement('canvas'); poseGallery.width = 960; poseGallery.height = 510;
    const pg = poseGallery.getContext('2d'); pg.imageSmoothingEnabled = false;
    pg.fillStyle = '#eef0e4'; pg.fillRect(0, 0, poseGallery.width, poseGallery.height);
    pg.fillStyle = '#39442c'; pg.font = '11px sans-serif'; pg.fillText('CONTROLLED 本体単独 / 保存tickからの採取往復・葉束下降（背景の風なし）', 5, 16);
    for (let i = 0; i < actorFrames.length; i++) {
      const frame = actorFrames[i], x = i % 10 * 96, y = 30 + Math.floor(i / 10) * 120;
      actorContext.putImageData(new ImageData(frame.pixels, actorWidth, actorHeight), 0, 0);
      pg.fillText(`${frame.facing} ${frame.action} ${frame.actionTicks}`, x + 3, y + 12);
      pg.drawImage(actorCanvas, actorX - 24, actorY - 46, 48, 50, x, y + 18, 96, 100);
    }
    scenes.push({ name: 'leaf-piles-body-progress', data: poseGallery.toDataURL() });

    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12, scale = compact ? 3 : 2;
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let draws = 0, badRectangles = 0, worldBounds;
      const cellLocal = (pixel, point) => ({
        x: pixel % canvas.width - worldBounds.left - point.x * tile,
        y: Math.floor(pixel / canvas.width) - worldBounds.top - point.y * tile,
      });
      const insideCell = (pixel, point) => {
        const { x, y } = cellLocal(pixel, point);
        return x >= 0 && x < tile && y >= 0 && y < tile;
      };
      const fill = ctx.fillRect.bind(ctx);
      ctx.fillRect = (x, y, width, height) => {
        if (![x, y, width, height].every(Number.isInteger) || width <= 0 || height <= 0) badRectangles++;
        return fill(x, y, width, height);
      };
      const render = (world, time = 0, pose = null) => {
        const before = JSON.stringify(world), beforePose = JSON.stringify(pose);
        ({ worldBounds } = renderer.render(world, time, pose)); draws++;
        require(JSON.stringify(world) === before, `${size}: 世界・乱数が描画で変化`);
        require(JSON.stringify(pose) === beforePose, `${size}: 移動補間位置が描画で変化`);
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
          g.drawImage(frame, worldBounds.left + crop.x * tile, worldBounds.top + crop.y * tile, sw, sh, x, y + 34, width, sh * scale);
        }
        scenes.push({ name: `${name}-${size}`, data: image.toDataURL() });
      };
      const frames = [], bundlePixels = {}, progressPixels = {};
      // 同じ背景・装飾時刻で進捗だけを変え、rendererから本体への接続も検査する。
      for (const [action, actionTicks] of [['rake', 4], ['heap', 15]]) {
        const work = structuredClone(samples.find(sample => sample.name === action).world);
        work.character.actionTicks = 0;
        const start = render(work);
        work.character.actionTicks = actionTicks;
        progressPixels[action] = different(start, render(work)).length;
        require(progressPixels[action] > 0, `${size}/${action}: 世界描画に作業進捗が届いていない`);
      }
      for (const sample of samples) {
        const pixels = render(sample.world);
        require(equal(pixels, render(sample.world)), `${size}/${sample.name}: 再描画差`);
        frames.push({ pixels, label: sample.label, detail: `tick${sample.world.tick} / 元${sample.world.tiles[si].litter.toFixed(3)} 寄せ先${sample.world.tiles[di].litter.toFixed(3)}` });
        if (expectedText[sample.name]) {
          const without = structuredClone(sample.world); without.character.carrying = null; without.character.materialKind = null;
          bundlePixels[sample.name] = different(pixels, render(without)).length;
          require(sample.name === 'rake' ? bundlePixels[sample.name] === 0 : bundlePixels[sample.name] > 0,
            `${size}/${sample.name}: 実所持と葉束表示が一致しない`);
          if (sample.name !== 'carry') {
            const moving = structuredClone(sample.world), pose = { x: moving.character.x - 0.5, y: moving.character.y, moving: true };
            const interpolated = render(moving, 480, pose);
            moving.character.action = moving.character.carrying ? 'carry' : 'walk';
            require(equal(interpolated, render(moving, 480, pose)), `${size}/${sample.name}: rendererの補間中に作業姿勢が混ざる`);
          }
        }
      }
      gallery('leaf-piles-actions', frames, 3, { x: 8, y: 5, width: 10, height: 10 }, 'CONTROLLED 初期配置→実stepWorldの採取・運搬・集積');
      const ground = fixture(); ground.character.x = 3; ground.character.y = 3;
      ground.character.action = 'rest'; ground.character.intent = 'rest'; ground.character.materialKind = null; ground.character.target = null;
      ground.tiles[si].litter = 0; ground.tiles[di].litter = 0;
      const empty = render(ground), groundFrames = [], areas = [];
      const values = [0, 0.16, 0.20, 0.299, 0.30, 0.32, 0.36, 0.47, 0.48, 0.52, 0.65, 0.66, 0.68, 0.83, 0.84, 1];
      for (const amount of values) {
        ground.tiles[di].litter = amount;
        const pixels = render(ground), points = different(empty, pixels);
        require(points.every(p => insideCell(p, destination)), `${size}/${amount}: 葉が隣セルへ漏れる`);
        const xs = points.map(p => cellLocal(p, destination).x);
        const ys = points.map(p => cellLocal(p, destination).y);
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
      const bundleAreas = [1, 0.84, 0.68, 0.52, 0.36, 0.20].map(amount => areas.find(x => x.amount === amount));
      for (let i = 1; i < bundleAreas.length; i++) {
        require(bundleAreas[i].pixels < bundleAreas[i - 1].pixels,
          `${size}/${bundleAreas[i - 1].amount}→${bundleAreas[i].amount}: 一束の採取で実画素面積が減らない`);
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
        require(points.length > 0 && points.every(p => insideCell(p, point)), `${size}: 端の葉が隣/範囲外へ漏れる`);
        ground.tiles[index].litter = 0;
      }
      gallery('leaf-piles-amounts', groundFrames, 4, { x: 11, y: 7, width: 7, height: 5 }, 'CONTROLLED 葉量の直接設定 / 自然経過とは別');
      require(badRectangles === 0, `${size}: 非整数矩形`);
      checks.push({ size, draws, bundlePixels, progressPixels, areas, badRectangles });
    }
    return { failures, checks, scenes, steps, awaySteps, actorDraws, badActorCoordinates, completedDeposit, poseChecks, phases: samples.map(s => ({ name: s.name, tick: s.world.tick,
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
