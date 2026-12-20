import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 端の本体を独立した実素材の画素と照合する。配置は制御条件で、自然行動の発生検査ではない。 */
export async function worldEdgeCase(page, output) {
  const facts = await page.evaluate(async () => {
    const [{ createWorld, dayInfo }, { createRenderer }, sprites] = await Promise.all([
      import('/src/simulation/world.js'), import('/src/rendering/renderer.js'), import('/src/rendering/pikarin.js')]);
    await sprites.loadPikarinSprites();
    const failures = [], checks = [], scenes = [], pad = { left: 24, top: 44, right: 24, bottom: 6 };
    const require = (ok, label) => { if (!ok && failures.length < 80) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const samePixel = (a, b, p) => [0, 1, 2, 3].every(c => a[p + c] === b[p + c]);
    const freeze = value => {
      if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.values(value).forEach(freeze); Object.freeze(value);
      }
      return value;
    };
    require(sprites.PIKARIN_SIZE === 44 && sprites.PIKARIN_ANCHOR.x === 22 && sprites.PIKARIN_ANCHOR.y === 42,
      '本体44pxと足元アンカー(22,42)');
    function fixture() {
      const w = createWorld({ seed: 'world-edge-geometry', climate: 'mild', terrain: 'meadow', season: 'spring' });
      w.tick = 600; w.weather = 'sunny'; w.weatherTicks = 1000;
      w.trees = []; w.bushes = []; w.flowers = []; w.seeds = []; w.deadwood = []; w.abandonedNests = [];
      for (const cell of w.tiles) Object.assign(cell, { terrain: 'land', shore: false, moisture: .5, fertility: .6,
        grass: .3, shade: 0, wear: .1, footprints: 0, litter: 0, twigs: .2, puddle: 0 });
      Object.assign(w.nest, { x: 22, y: 22, leaves: 2.4, twigs: 2.4, comfort: 1, dampExposure: 0 });
      Object.assign(w.character, { x: 12, y: 12, previousX: 12, previousY: 12, facing: 'front', action: 'rest', intent: 'rest',
        target: null, path: [], actionTicks: 0, carrying: null, carryingFrom: null, materialKind: null,
        inspectKind: null, inspectFlowerId: null, wetness: 0, light: 60 });
      return w;
    }
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact }), layers = new Set(), frames = [];
      let renders = 0, invalidRectangles = 0;
      const fill = ctx.fillRect.bind(ctx);
      ctx.fillRect = (...args) => {
        if (!args.every(Number.isInteger) || args[2] <= 0 || args[3] <= 0) invalidRectangles++;
        return fill(...args);
      };
      const foot = p => ({ x: pad.left + Math.round((p.x + .5) * tile), y: pad.top + Math.round((p.y + .8) * tile) });
      function render(world, time = 0, pose = null) {
        const raw = JSON.stringify(world), rawPose = JSON.stringify(pose), rng = world.rngState;
        freeze(world); freeze(pose);
        const create = document.createElement;
        document.createElement = function (tag, ...args) {
          const element = create.call(this, tag, ...args);
          if (String(tag).toLowerCase() === 'canvas') layers.add(element);
          return element;
        };
        let result;
        try { result = renderer.render(world, time, pose); renders++; }
        finally { document.createElement = create; }
        require(raw === JSON.stringify(world) && rng === world.rngState && rawPose === JSON.stringify(pose), `${size}: 世界/RNG/pose変更`);
        for (const context of [ctx, ...[...layers].map(layer => layer.getContext('2d'))]) {
          require(context.getTransform().isIdentity && context.globalAlpha === 1
            && context.globalCompositeOperation === 'source-over' && !context.imageSmoothingEnabled, `${size}: Canvas状態未復元`);
        }
        require(canvas.width === world.width * tile + pad.left + pad.right
          && canvas.height === world.height * tile + pad.top + pad.bottom, `${size}: 余白込みCanvas寸法`);
        if (layers.size) {
          const [mask, ink] = layers;
          require(mask.width === ink?.width && mask.height === ink?.height
            && mask.width >= 44 && mask.height >= 44 && mask.width * mask.height < canvas.width * canvas.height / 2,
          `${size}: 補助Canvasは本体を収め、地図端でも局所合成に留める`);
        }
        const expectedWorld = { left: pad.left, top: pad.top, width: world.width * tile, height: world.height * tile };
        require(Object.keys(expectedWorld).every(key => result?.worldBounds?.[key] === expectedWorld[key]), `${size}: worldBounds`);
        if (world.character) {
          const point = foot(pose ?? world.character), b = result.characterBounds;
          require(b && b.left === point.x - 22 && b.top === point.y - 43 && b.width === 44 && b.height === 46,
            `${size}: 実セル足元と本体境界が不一致`);
          require(b && Object.values(b).every(Number.isInteger) && b.left >= 0 && b.top >= 0
            && b.left + b.width <= canvas.width && b.top + b.height <= canvas.height, `${size}: 全身境界がCanvas外`);
        } else require(result.characterBounds === null, `${size}: 本体不在の境界`);
        return { result, pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
      }
      const base = fixture();
      require(dayInfo(base).hour === 12 && dayInfo(base).minute === 0, `${size}: 昼fixture時刻`);
      require(renderer.viewWidth === (compact ? 256 : 384) && renderer.viewHeight === (compact ? 192 : 288), `${size}: 表示基準の維持`);
      for (let i = 0; i < 5; i++) render(base);

      // 端では切れない十分な大きさの単独Canvasから画素を採り、期待足元へ移す。
      // 同じ端Canvasに単独描画すると、両者の同じ欠けを見逃すため内側を基準にする。
      const oracle = document.createElement('canvas'); oracle.width = 128; oracle.height = 100;
      const ink = oracle.getContext('2d', { willReadFrequently: true }), origin = { x: 64, y: 68 };
      const actorInk = (w, time, pose) => {
        ink.clearRect(0, 0, oracle.width, oracle.height);
        const c = w.character;
        sprites.drawPikarin(ink, origin.x, origin.y, { facing: c.facing,
          action: pose?.moving ? (c.carrying ? 'carry' : 'walk') : c.action, moving: pose?.moving,
          actionTicks: c.actionTicks, carrying: c.carrying, materialKind: c.materialKind, wetness: c.wetness, visualTime: time });
        const pixels = ink.getImageData(0, 0, oracle.width, oracle.height).data, result = [];
        for (let p = 0; p < pixels.length; p += 4) if (pixels[p + 3] === 255) {
          result.push({ dx: p / 4 % oracle.width - origin.x, dy: Math.floor(p / 4 / oracle.width) - origin.y,
            rgb: [...pixels.slice(p, p + 3)] });
        }
        require(result.length > 500, `${size}: 単独本体oracleが空/欠け`);
        return result;
      };
      const capture = (label, pixels, point) => frames.push({ label, pixels, point });
      const right = base.width - 1, bottom = base.height - 1;
      const corners = [[0, 0], [right, 0], [0, bottom], [right, bottom]], probes = [];
      for (const [i, [x, y]] of corners.entries()) for (const action of ['gather', 'build', 'sleep']) {
        probes.push({ label: `${action}-${x}-${y}`, x, y, action, facing: ['front', 'right', 'back', 'left'][i], capture: action === 'sleep' });
      }
      for (let y = 0; y <= 6; y++) probes.push({ label: `top-row-${y}`, x: 12, y, action: y % 2 ? 'gather' : 'build', facing: 'right', capture: y === 0 || y === 3 });
      for (const x of [1, 2, right - 2, right - 1]) probes.push({ label: `side-${x}`, x, y: 12, action: 'gather',
        facing: x < base.width / 2 ? 'left' : 'right' });
      for (const axis of ['x', 'y']) for (const fraction of [0, .25, .5, .75, 1]) {
        probes.push({ label: `pose-${axis}-${fraction}`, x: axis === 'x' ? 1 : 12, y: axis === 'y' ? 1 : 12,
          action: 'build', facing: axis === 'x' ? 'right' : 'front', capture: fraction === .5,
          pose: { x: axis === 'x' ? fraction : 12, y: axis === 'y' ? fraction : 12, moving: true } });
      }
      const geometry = [];
      for (const probe of probes) {
        const w = structuredClone(base), c = w.character, pose = probe.pose ?? null, time = probe.action === 'sleep' ? 2800 : 0;
        Object.assign(c, { x: probe.x, y: probe.y, previousX: probe.x, previousY: probe.y,
          action: probe.action, intent: probe.action, facing: probe.facing, actionTicks: probe.action === 'build' ? 15 : 6,
          carrying: probe.action === 'build' ? 'leaf' : null, materialKind: probe.action === 'sleep' ? null : 'leaf' });
        if (probe.action === 'sleep') Object.assign(w.nest, { x: probe.x, y: probe.y });
        const point = foot(pose ?? c), actual = render(w, time, pose), expected = actorInk(w, time, pose);
        let outside = 0, wrong = 0;
        for (const pixel of expected) {
          const x = point.x + pixel.dx, y = point.y + pixel.dy, p = (y * canvas.width + x) * 4;
          if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) outside++;
          else if (pixel.rgb.some((v, channel) => actual.pixels[p + channel] !== v)) wrong++;
        }
        require(outside === 0 && wrong === 0, `${size}/${probe.label}: 足元に置いた実本体画素が不一致/欠け (${wrong}/${outside})`);
        require(equal(actual.pixels, render(w, time, pose).pixels), `${size}/${probe.label}: 全画面再描画差`);
        geometry.push({ label: probe.label, point, actorPixels: expected.length, wrong, outside });
        if (probe.capture) capture(probe.label, actual.pixels, point);
      }
      for (const prefix of ['top-row-', 'pose-x-', 'pose-y-']) {
        const group = geometry.filter(g => g.label.startsWith(prefix));
        require(new Set(group.map(g => `${g.point.x},${g.point.y}`)).size === group.length, `${size}/${prefix}: 一歩/補間が同じ表示位置に潰れる`);
      }

      const nestChecks = [];
      for (const [x, y] of corners) {
        const w = structuredClone(base); w.character = null; Object.assign(w.nest, { x, y });
        const empty = structuredClone(w); empty.nest.leaves = 0; empty.nest.twigs = 0;
        const ground = render(empty).pixels, full = render(w).pixels, points = [];
        for (let p = 0; p < full.length; p += 4) if (!samePixel(full, ground, p)) points.push(p / 4);
        const xs = points.map(p => p % canvas.width), ys = points.map(p => Math.floor(p / canvas.width));
        const box = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
        const root = { x: pad.left + Math.round((x + .5) * tile), y: pad.top + Math.round((y + .7) * tile) };
        require(points.length > 500 && box.right - box.left + 1 === 49 && box.bottom - box.top + 1 === 24,
          `${size}/nest-${x}-${y}: 満材49×24pxの欠け/重複`);
        require(box.left <= root.x && root.x <= box.right && box.top <= root.y && root.y <= box.bottom
          && !samePixel(full, ground, (root.y * canvas.width + root.x) * 4), `${size}/nest-${x}-${y}: 寝床が根元から離れる`);
        require(box.left >= 0 && box.top >= 0 && box.right < canvas.width && box.bottom < canvas.height, `${size}: 寝床が余白から欠ける`);
        require(equal(ground, render(empty).pixels) && equal(full, render(w).pixels), `${size}/nest-${x}-${y}: 撤去/再建の全画面復元差`);
        nestChecks.push({ x, y, root, pixels: points.length, box });
        if (x === 0) capture(`nest-2.4-${x}-${y}`, full, root);
      }

      const atmosphere = [];
      for (const scenario of [{ name: 'night', tick: 1800, hour: 0, weather: 'sunny' },
        { name: 'rain', tick: 600, hour: 12, weather: 'rain' }]) {
        const w = structuredClone(base); w.tick = scenario.tick; w.weather = scenario.weather; w.nest = null;
        Object.assign(w.character, { x: 0, y: 0, facing: 'front', action: 'build', intent: 'build', actionTicks: 15, carrying: 'leaf', materialKind: 'leaf' });
        if (scenario.weather === 'rain') for (const cell of w.tiles) cell.puddle = .65;
        require(dayInfo(w).hour === scenario.hour && dayInfo(w).minute === 0, `${size}/${scenario.name}: 時刻`);
        const absent = structuredClone(w); absent.character = null;
        const ground = render(absent, 1200).pixels, actual = render(w, 1200), point = foot(w.character), expected = actorInk(w, 1200, null);
        // 夜色と雨は本体の後に合成される。RGB一致とは区別し、期待位置の実寄与と全画面再現を確認。
        const visible = expected.filter(p => !samePixel(actual.pixels, ground,
          ((point.y + p.dy) * canvas.width + point.x + p.dx) * 4)).length;
        require(visible / expected.length > .95, `${size}/${scenario.name}: 期待した本体位置に実画素がない`);
        require(equal(actual.pixels, render(w, 1200).pixels), `${size}/${scenario.name}: 全画面再描画差`);
        capture(scenario.name, actual.pixels, point);
        atmosphere.push({ ...scenario, actorPixels: expected.length, visible });
      }
      // 境界付近の多重遮蔽でも追加層は2枚だけで、消去/再描画後に再利用する。
      const covered = structuredClone(base); Object.assign(covered.character, { x: 0, y: 0 }); covered.nest = null;
      covered.trees = [{ id: 0, x: 1, y: 1, shape: 5417, growth: 1, vitality: 1, exhaustion: 0, fruit: 2, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) }];
      covered.bushes = [{ id: 0, x: 0, y: 1, shape: 8421, kind: 1, growth: 1, vitality: 1, reserve: 1, phase: 'bloom', progress: .5 }];
      const first = render(covered, 1200).pixels, layerIdentities = [...layers];
      render(base); require(equal(first, render(covered, 1200).pixels), `${size}: 遮蔽の解除/復帰差`);
      require(layers.size === 2 && layerIdentities.length === 2 && [...layers].every((layer, i) => layer === layerIdentities[i]), `${size}: Canvas2枚の再利用`);
      require(invalidRectangles === 0, `${size}: 非整数/空の描画矩形`);

      const gallery = document.createElement('canvas'); gallery.width = 768; gallery.height = Math.ceil(frames.length / 4) * 204;
      const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#edf0e5'; g.fillRect(0, 0, gallery.width, gallery.height);
      g.font = '12px sans-serif'; const scratch = document.createElement('canvas'); scratch.width = canvas.width; scratch.height = canvas.height;
      const s = scratch.getContext('2d');
      for (const [i, frame] of frames.entries()) {
        const x = i % 4 * 192, y = Math.floor(i / 4) * 204;
        s.putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
        g.fillStyle = '#34452c'; g.fillText(`${size} / ${frame.label}`, x + 3, y + 16);
        const sx = Math.max(0, Math.min(canvas.width - 64, frame.point.x - 32));
        const sy = Math.max(0, Math.min(canvas.height - 60, frame.point.y - 49));
        g.drawImage(scratch, sx, sy, 64, 60, x, y + 24, 192, 180);
      }
      scenes.push({ name: `world-edge-${size}`, data: gallery.toDataURL() });
      checks.push({ size, renders, geometry, nestChecks, atmosphere, layers: layers.size, invalidRectangles });
    }
    return { failures, checks, scenes, scope: '正式/srcだけを使う制御表示検査。昼は独立素材のRGB、夜/雨は期待位置の実寄与と再描画を確認。' };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const report = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'world-edge-results.json'), `${JSON.stringify(report, null, 2)}\n`);
  assert.deepEqual(facts.failures, [], facts.failures.join('\n'));
  return report;
}
