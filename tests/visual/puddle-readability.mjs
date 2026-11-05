import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 水量だけを変えた裸地の診断。湿り色ではなく実際に描いた水面の支持画素を比較する。 */
export async function puddleReadabilityCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const failures = [], checks = [], scenes = [], invalid = [];
    const require = (condition, message) => { if (!condition && failures.length < 50) failures.push(message); };
    const equal = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
    const subset = (small, large) => small.length === large.length && small.every((value, index) => !value || large[index]);
    const count = mask => mask.reduce((sum, value) => sum + value, 0);
    const fixture = () => {
      const world = createWorld({ seed: 'puddle-visual-controlled', season: 'spring' });
      world.tick = 600; world.weather = 'sunny';
      world.trees = []; world.bushes = []; world.flowers = []; world.seeds = []; world.abandonedNests = [];
      world.nest = null; world.character = null;
      for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false, grass: .18,
        moisture: .55, fertility: .6, shade: 0, wear: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
      return world;
    };
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let calls = [], renders = 0;
      // fillRectの引数は世界内座標。実行時の平行移動を加え、読取画素と同じ座標系にする。
      const rectangleCall = (context, args) => {
        const matrix = context.getTransform();
        require(matrix.a === 1 && matrix.b === 0 && matrix.c === 0 && matrix.d === 1
          && Number.isInteger(matrix.e) && Number.isInteger(matrix.f), `${size}: 水面の座標変換が整数の平行移動ではない`);
        return { color: context.fillStyle, args: [args[0] + matrix.e, args[1] + matrix.f, args[2], args[3]] };
      };
      for (const name of ['fillRect', 'drawImage', 'translate']) {
        const original = ctx[name].bind(ctx);
        ctx[name] = (...args) => {
          const values = name === 'drawImage' ? args.slice(1) : args;
          if (values.some(value => !Number.isInteger(value))
            || (name === 'fillRect' && (values[2] <= 0 || values[3] <= 0))) {
            if (invalid.length < 10) invalid.push({ size, name, values });
          }
          if (name === 'fillRect') calls.push(rectangleCall(ctx, args));
          return original(...args);
        };
      }
      const render = (world, time = 0) => {
        const before = JSON.stringify(world), random = world.rngState;
        calls = []; const { worldBounds } = renderer.render(world, time); renders++;
        require(before === JSON.stringify(world) && random === world.rngState, `${size}: 描画による世界/乱数の変更`);
        require(!ctx.imageSmoothingEnabled && ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over'
          && ctx.getTransform().isIdentity, `${size}: Canvas状態の未復元`);
        require(worldBounds.width === world.width * tile && worldBounds.height === world.height * tile,
          `${size}: 地図領域とセル寸法が一致しない`);
        return { calls, worldBounds, width: canvas.width, height: canvas.height,
          pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
      };
      const probe = fixture(); probe.weather = 'rain';
      render(probe); render(probe);
      // 同じ天候・時刻の乾燥対照で使わなかった不透明色を、実fillRectから特定する。
      // 雨粒・湿りの半透明色を含めず、製品の色コードや水量→面積の式は写さない。
      const dryProbe = render(probe), dryColors = new Set(dryProbe.calls.map(call => call.color));
      for (const cell of probe.tiles) cell.puddle = 1;
      const wetProbe = render(probe), areas = new Map();
      for (const call of wetProbe.calls) if (/^#[0-9a-f]{6}$/i.test(call.color) && !dryColors.has(call.color)) {
        areas.set(call.color, (areas.get(call.color) ?? 0) + call.args[2] * call.args[3]);
      }
      const colors = [...areas].sort((a, b) => b[1] - a[1]);
      require(colors.length === 2, `${size}: 水面本体と反射の2色を独立に特定できない: ${JSON.stringify(colors)}`);
      const water = colors[0]?.[0], reflection = colors[1]?.[0];
      const maskFor = (frame, color) => {
        const mask = new Uint8Array(frame.width * frame.height);
        for (const call of frame.calls) if (call.color === color) {
          const [x, y, width, height] = call.args;
          require(x >= 0 && y >= 0 && x + width <= frame.width && y + height <= frame.height,
            `${size}: 水面/反射が画面外へ描き越す`);
          const bounds = frame.worldBounds;
          require(x >= bounds.left && y >= bounds.top && x + width <= bounds.left + bounds.width
            && y + height <= bounds.top + bounds.height, `${size}: 水面/反射が実地図の外へ描き越す`);
          for (let yy = y; yy < y + height; yy++) for (let xx = x; xx < x + width; xx++) {
            if (xx >= 0 && xx < frame.width && yy >= 0 && yy < frame.height) mask[yy * frame.width + xx] = 1;
          }
        }
        return mask;
      };
      const masks = frame => ({ water: maskFor(frame, water), reflection: maskFor(frame, reflection) });
      const countCell = (mask, frame, x, y) => {
        let total = 0;
        for (let dy = 0; dy < tile; dy++) for (let dx = 0; dx < tile; dx++) {
          total += mask[(frame.worldBounds.top + y * tile + dy) * frame.width + frame.worldBounds.left + x * tile + dx];
        }
        return total;
      };
      const world = fixture(), targets = [];
      const target = (kind, x, y) => targets.push({ kind, x, y });
      target('isolated', 6, 5); target('isolated', 14, 5);
      for (let x = 7; x <= 12; x++) target('horizontal', x, 10);
      for (let y = 5; y <= 12; y++) target('vertical', 20, y);
      for (const [x, y] of [[0, 0], [world.width - 1, 0], [0, world.height - 1], [world.width - 1, world.height - 1]]) {
        target('corner', x, y);
      }
      for (const [x, y] of [[0, 14], [world.width - 1, 15], [15, 0], [23, world.height - 1]]) target('edge', x, y);
      target('shore', 28, 8);
      for (let y = 7; y <= 10; y++) world.tiles[y * world.width + 29].terrain = 'water';
      const setAmount = amount => {
        for (const point of targets) world.tiles[point.y * world.width + point.x].puddle = amount;
      };
      const dry = render(world), levels = [], captured = [];
      let preceding;
      for (const amount of [1, .65, .35, .2, .035, 0]) {
        setAmount(amount);
        const frame = render(world), support = masks(frame), repeated = render(world);
        require(equal(frame.pixels, repeated.pixels) && equal(support.water, masks(repeated).water),
          `${size}/${amount}: 同じ状態と時刻の再描画不一致`);
        require(subset(support.reflection, support.water), `${size}/${amount}: 反射が水面外にある`);
        if (preceding) require(subset(support.water, preceding), `${size}/${amount}: 乾燥で水面の場所が入れ替わる`);
        preceding = support.water;
        let outside = 0;
        for (let index = 0; index < support.water.length; index++) if (support.water[index]) {
          const x = Math.floor((index % frame.width - frame.worldBounds.left) / tile);
          const y = Math.floor((Math.floor(index / frame.width) - frame.worldBounds.top) / tile);
          const cell = x >= 0 && x < world.width && y >= 0 && y < world.height ? world.tiles[y * world.width + x] : null;
          if (cell?.terrain !== 'land' || cell.puddle === 0) outside++;
        }
        require(outside === 0, `${size}/${amount}: 水岸や乾燥した隣接セルへ水面が漏れる`);
        const byCell = targets.map(point => ({ ...point, pixels: countCell(support.water, frame, point.x, point.y) }));
        if (amount >= .65) for (const point of byCell) {
          require(point.pixels >= 2, `${size}/${amount}/${point.kind}(${point.x},${point.y}): 深いのに水面を読めない`);
        }
        if (amount <= .035) require(count(support.water) === 0, `${size}/${amount}: 微量の湿りに水面が残る`);
        if (amount === 0) require(equal(frame.pixels, dry.pixels), `${size}: 乾燥後に地面が完全復帰しない`);
        levels.push({ amount, waterPixels: count(support.water), reflectionPixels: count(support.reflection), byCell });
        if ([1, .65, .2, 0].includes(amount)) {
          const image = document.createElement('canvas'); image.width = canvas.width; image.height = canvas.height;
          image.getContext('2d').drawImage(canvas, 0, 0); captured.push({ amount, image });
        }
      }
      require(levels[0].waterPixels > levels[2].waterPixels && levels[2].waterPixels > levels.at(-1).waterPixels,
        `${size}: 水量を減らしても水面自体が縮まない`);

      // 広い水面も使い、波紋が実際に出たことと全時刻の切り取りを非空の標本で確かめる。
      probe.weather = 'sunny';
      const clearSupport = masks(render(probe)), rippleSamples = [];
      let movingReflection = 0;
      probe.weather = 'rain';
      for (const time of [0, 410, 880, 1350]) {
        const frame = render(probe, time), support = masks(frame);
        require(equal(clearSupport.water, support.water), `${size}/${time}: 天候/時刻で水面の支持が変わる`);
        require(subset(support.reflection, support.water), `${size}/${time}: 雨の波紋が水面外にある`);
        const added = support.reflection.reduce((sum, value, index) => sum + Number(value && !clearSupport.reflection[index]), 0);
        movingReflection += added; rippleSamples.push({ time, reflectionPixels: count(support.reflection), ripplePixels: added });
        require(equal(frame.pixels, render(probe, time).pixels), `${size}/${time}: 雨の再描画が一致しない`);
      }
      require(movingReflection > 0, `${size}: 波紋が一度も現れず切り取り検証が空振り`);

      setAmount(1);
      const original = render(world), originalMask = masks(original).water;
      const otherSeed = structuredClone(world); otherSeed.config.seed = 'puddle-readability-alternate';
      require(!equal(originalMask, masks(render(otherSeed)).water), `${size}: 別seedでも同じ定型水面になる`);
      require(equal(original.pixels, render(world).pixels), `${size}: seed切替から戻した水面が復元しない`);
      const smaller = structuredClone(world); smaller.width = 32; smaller.height = 24;
      smaller.tiles = Array.from({ length: smaller.width * smaller.height }, (_, index) =>
        world.tiles[Math.floor(index / smaller.width) * world.width + index % smaller.width]);
      const smallFrame = render(smaller);
      require(smallFrame.worldBounds.left === 24 && smallFrame.worldBounds.top === 44
        && smallFrame.worldBounds.width === 32 * tile && smallFrame.worldBounds.height === 24 * tile
        && smallFrame.width === 32 * tile + 48 && smallFrame.height === 24 * tile + 50,
      `${size}: 地図寸法切替の領域/余白込みCanvasサイズ不一致`);
      require(equal(original.pixels, render(world).pixels), `${size}: 寸法切替から戻した水面が復元しない`);
      require(equal(original.pixels, render(JSON.parse(JSON.stringify(world))).pixels), `${size}: JSON復元で水面の形が変わる`);

      // 同じ参照・同じtickの変更にも追従するか、毎回未使用の描画器を対照にする。
      // 新しい色をキャッシュへ混ぜた場合も検出できるよう、支持だけでなく最終画像を比較する。
      let coldRenders = 0;
      const coldRender = (state, time) => {
        const coldCanvas = document.createElement('canvas');
        const coldCtx = coldCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const coldRenderer = createRenderer(coldCanvas, { compact });
        const before = JSON.stringify(state), coldCalls = [], fill = coldCtx.fillRect.bind(coldCtx);
        coldCtx.fillRect = (...args) => { coldCalls.push(rectangleCall(coldCtx, args)); return fill(...args); };
        const { worldBounds } = coldRenderer.render(state, time); coldRenders++;
        require(before === JSON.stringify(state), `${size}: 初回対照描画による世界/乱数の変更`);
        return { calls: coldCalls, worldBounds, width: coldCanvas.width, height: coldCanvas.height,
          pixels: coldCtx.getImageData(0, 0, coldCanvas.width, coldCanvas.height).data };
      };
      const checkCold = (state, label, time = 0) => {
        const cached = render(state, time), cold = coldRender(state, time);
        require(equal(cached.pixels, cold.pixels), `${size}/${label}: キャッシュと未使用描画器の画像が不一致`);
        require(equal(masks(cached).water, masks(cold).water), `${size}/${label}: キャッシュの水面支持が不一致`);
        return cached;
      };
      const boundary = fixture();
      for (const cell of boundary.tiles) cell.puddle = .2;
      const neighbor = boundary.tiles[3 * boundary.width + 4];
      const prior = checkCold(boundary, '隣接変更前');
      const priorSupport = masks(prior).water;
      neighbor.puddle = 1;
      const expanded = checkCold(boundary, '隣の水量だけ増加'), expandedSupport = masks(expanded).water;
      const beforeNeighbor = countCell(priorSupport, prior, 3, 3);
      const afterNeighbor = countCell(expandedSupport, expanded, 3, 3);
      require(afterNeighbor > beforeNeighbor, `${size}: 水量を変えていない隣のセルへ補間の変化が反映されない`);
      neighbor.puddle = .2;
      require(equal(prior.pixels, checkCold(boundary, '隣接水量復元').pixels), `${size}: 隣接水量を戻しても元の画素に戻らない`);

      // Float32で区別できない水量でも、元Numberが描画の段階を跨ぐ標本。
      // 式の結果ではなく、実際の支持変化と未使用描画器との一致を確かめる。
      const tiny = fixture(), tinyCell = tiny.tiles[5 * tiny.width + 6];
      const transition = compact ? .2 + .8 / 9 : .24;
      const low = transition - 1e-10, high = transition + 1e-10;
      require(Math.fround(low) === Math.fround(high), `${size}: Float32同値の境界fixtureになっていない`);
      tinyCell.puddle = low;
      const lowFrame = checkCold(tiny, '微小差の下側');
      tinyCell.puddle = high;
      const highFrame = checkCold(tiny, '微小差の上側');
      const lowPixels = count(masks(lowFrame).water), highPixels = count(masks(highFrame).water);
      require(highPixels > lowPixels, `${size}: Float32同値の水量差で水面支持が更新されない`);
      tinyCell.puddle = low;
      require(equal(lowFrame.pixels, checkCold(tiny, '微小差復元').pixels), `${size}: 微小差を戻しても形が復元しない`);

      checkCold(boundary, '地形変更前');
      neighbor.terrain = 'water';
      const waterTerrain = checkCold(boundary, '陸地から水地形');
      require(countCell(masks(waterTerrain).water, waterTerrain, 4, 3) === 0, `${size}: 水地形へ古い水たまりが残る`);
      neighbor.terrain = 'land';
      require(equal(prior.pixels, checkCold(boundary, '水地形から陸地').pixels), `${size}: 陸地復元後の形が戻らない`);
      const colorChanges = [];
      for (const [season, weather, time] of [['autumn', 'sunny', 0], ['winter', 'cloudy', 410], ['spring', 'rain', 880]]) {
        boundary.config.season = season; boundary.weather = weather;
        const frame = checkCold(boundary, `${season}/${weather}`, time);
        colorChanges.push({ season, weather, changed: !equal(prior.pixels, frame.pixels) });
      }
      require(colorChanges.every(sample => sample.changed), `${size}: 季節/天候の比較が同じ画像で空振り`);
      boundary.config.season = 'spring'; boundary.weather = 'sunny';
      require(equal(prior.pixels, checkCold(boundary, '季節天候復元').pixels), `${size}: 季節/天候復元後の画像が戻らない`);

      const gallery = document.createElement('canvas');
      gallery.width = original.width * 2; gallery.height = 34 + (original.height + 25) * 2;
      const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
      g.fillStyle = '#edf0e5'; g.fillRect(0, 0, gallery.width, gallery.height);
      g.fillStyle = '#34452c'; g.font = '12px sans-serif';
      g.fillText(`制御条件 / ${size} / 地形・水量を直接設定。自然経過ではない`, 5, 17);
      for (const [index, sample] of captured.entries()) {
        const x = index % 2 * original.width, y = 34 + Math.floor(index / 2) * (original.height + 25);
        g.fillText(`水量 ${sample.amount} / 孤立・縦横列・四隅・端・水岸`, x + 5, y + 16);
        g.drawImage(sample.image, x, y + 25);
      }
      scenes.push({ name: `puddle-readability-controlled-${size}`, data: gallery.toDataURL() });
      checks.push({ size, renders, coldRenders, colors: { water, reflection }, levels, rippleSamples,
        cacheBoundaries: { beforeNeighbor, afterNeighbor, low, high, lowPixels, highPixels, colorChanges },
        cacheRestored: true, jsonRestored: true });
    }
    return { failures, invalid, checks, scenes,
      setup: '水量・裸地・水岸・描画寸法を直接設定した表示診断。自然世界の時間経過や生態の変化ではない。水面支持は湿りoverlayを除外した実fillRectの画素。' };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const report = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'puddle-readability-results.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(facts.invalid, [], '水面描画は有限な整数座標と正の寸法');
  assert.deepEqual(facts.failures, [], '局所水面の可読性・乾燥・岸・波紋・再現性');
  return report;
}
