import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 制御した株の実画素を対照と比較し、根元・小葉・葉塊と本体の読み取りを確かめる。 */
export async function bushGrowthCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites, drawPikarin } = await import('/src/rendering/pikarin.js');
    const { saveWorld, loadWorld, validateWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const require = (condition, label) => { if (!condition && failures.length < 80) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const samePixel = (a, b, p) => [0, 1, 2, 3].every(c => a[p + c] === b[p + c]);
    const changed = (a, b) => {
      const points = [];
      for (let p = 0; p < a.length; p += 4) if (!samePixel(a, b, p)) points.push(p / 4);
      return points;
    };
    const place = { x: 18, y: 16 };
    const memoryStorage = () => {
      const values = new Map();
      return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    };
    function fixture(season = 'spring') {
      const world = createWorld({ seed: '芽から低い花の茂みへ', terrain: 'meadow', climate: 'mild', season });
      world.tick = 600; world.weather = 'sunny';
      world.trees = []; world.flowers = []; world.seeds = []; world.abandonedNests = [];
      world.bushes = [{ id: 0, ...place, shape: 8421, kind: 1, growth: 0.12,
        vitality: 0.8, reserve: 0.7, phase: 'sprout', progress: 0 }];
      world.nextBushId = 1;
      Object.assign(world.nest, { x: 4, y: 4, leaves: 0.8, twigs: 0.8, comfort: 0.8, dampExposure: 0 });
      for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false, moisture: 0.6,
        fertility: 0.6, grass: 0.18, wear: 0, visits: 0, shade: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
      Object.assign(world.character, { x: 4, y: 4, previousX: 4, previousY: 4, facing: 'front',
        action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0, moveCooldown: 0,
        carrying: null, carryingFrom: null, materialKind: null, inspectKind: null, wetness: 0,
        hunger: 20, energy: 90, light: 90, memory: [], experiences: [] });
      return world;
    }
    // 描画中に遅延作成するレイヤーだけを数える。診断用Canvasは対象外。
    const originalCreate = document.createElement.bind(document);
    let recording = false, layers = 0;
    document.createElement = (...args) => {
      if (recording && args[0] === 'canvas') layers++;
      return originalCreate(...args);
    };
    try {
      for (const compact of [false, true]) {
        const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const renderer = createRenderer(canvas, { compact });
        layers = 0; let renders = 0, worldBounds;
        const canvasX = cellX => worldBounds.left + Math.round(cellX * tile);
        const canvasY = cellY => worldBounds.top + Math.round(cellY * tile);
        const render = (world, pose = null, time = 0) => {
          const before = JSON.stringify(world), beforePose = JSON.stringify(pose);
          recording = true;
          try { worldBounds = renderer.render(world, time, pose).worldBounds; } finally { recording = false; }
          renders++;
          require(worldBounds?.left === 24 && worldBounds?.top === 44
            && worldBounds.width === world.width * tile && worldBounds.height === world.height * tile
            && canvas.width === worldBounds.width + 48 && canvas.height === worldBounds.height + 50,
          `${size}: 世界原点/余白/実描画寸法`);
          require(before === JSON.stringify(world) && beforePose === JSON.stringify(pose), `${size}: 世界/乱数/poseの変更`);
          require(!ctx.imageSmoothingEnabled && ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over'
            && ctx.getTransform().isIdentity, `${size}: Canvas状態の未復元`);
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const measure = (pixels, ground) => {
          const points = changed(pixels, ground), xs = points.map(i => i % canvas.width), ys = points.map(i => Math.floor(i / canvas.width));
          return { pixels: points.length, width: points.length ? Math.max(...xs) - Math.min(...xs) + 1 : 0,
            height: points.length ? Math.max(...ys) - Math.min(...ys) + 1 : 0,
            minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
        };
        const gallery = (name, frames) => {
          const sheet = document.createElement('canvas'); sheet.width = 960; sheet.height = Math.ceil(frames.length / 4) * 174;
          const g = sheet.getContext('2d'); g.imageSmoothingEnabled = false;
          g.fillStyle = '#eef0e4'; g.fillRect(0, 0, sheet.width, sheet.height); g.font = '12px sans-serif';
          const source = document.createElement('canvas'); source.width = canvas.width; source.height = canvas.height;
          const sourceCtx = source.getContext('2d');
          for (const [i, frame] of frames.entries()) {
            const x = i % 4 * 240, y = Math.floor(i / 4) * 174;
            g.fillStyle = '#39442c'; g.fillText(frame.label, x + 5, y + 15);
            sourceCtx.putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
            g.drawImage(source, canvasX(place.x + 0.5) - 40,
              canvasY(place.y + 0.7) - 40, 80, 50, x, y + 24, 240, 150);
          }
          scenes.push({ name: `${name}-${size}`, data: sheet.toDataURL() });
        };
        // 初回の画像合成・readbackの経路を厳密な再描画比較へ混ぜない。
        const warm = fixture();
        for (let i = 0; i < 5; i++) render(warm);
        for (const season of ['spring', 'summer', 'autumn', 'winter']) {
          const world = fixture(season), empty = structuredClone(world); empty.bushes = [];
          const ground = render(empty), frames = [];
          for (const phase of ['sprout', 'dormant']) {
            const samples = [];
            for (const growth of [0, 0.02, 0.12, 0.24, 0.34, 0.4, 0.45]) {
              Object.assign(world.bushes[0], { growth, phase, vitality: 0.8, reserve: 0.7 });
              const label = `${size}/${season}/${phase}/${growth}`;
              require(validateWorld(world).ok, `${label}: fixtureの保存形式`);
              const pixels = render(world), area = measure(pixels, ground);
              require(equal(pixels, render(world)), `${label}: 同状態の再描画差`);
              require(area.pixels > 0 && area.minX >= canvasX(place.x - 3) && area.maxX <= canvasX(place.x + 4)
                && area.minY >= canvasY(place.y - 4) && area.maxY <= canvasY(place.y + 2),
              `${label}: 株の画素が消失/位置からはみ出す`);
              if (growth <= 0.02) require(area.pixels <= 24 && area.width <= tile && area.height <= tile,
                `${label}: 地上部のない株に大きな葉塊/影が残る (${area.pixels}px)`);
              // 蓄え・統計・IDは同じ現在の地上部の葉を増やす理由にならない。
              const history = structuredClone(world);
              history.bushes[0].reserve = 0.2; history.bushes[0].id = 7; history.nextBushId = 8;
              history.stats.bushesSeeded += 5;
              require(equal(pixels, render(history)), `${label}: 蓄え/履歴から葉を描き足す`);
              if ([0, 0.12, 0.4, 0.45].includes(growth)) {
                const storage = memoryStorage(), saved = saveWorld(world, storage), loaded = loadWorld(storage);
                require(saved.ok && Boolean(loaded.world), `${label}: 保存再開の失敗`);
                if (loaded.world) {
                  require(JSON.stringify(loaded.world) === JSON.stringify(world), `${label}: 保存再開の状態差`);
                  require(equal(pixels, render(loaded.world)), `${label}: 保存再開の画素差`);
                }
              }
              samples.push({ growth, ...area }); frames.push({ label: `${phase} g=${growth}`, pixels });
            }
            const areaAt = growth => samples.find(sample => sample.growth === growth).pixels;
            require(areaAt(0.12) > areaAt(0.02) && areaAt(0.4) > areaAt(0.12) * 1.8,
              `${size}/${season}/${phase}: 根元→小葉→葉塊の実面積差が不足`);
            require(areaAt(0.24) > areaAt(0.12) && areaAt(0.34) > areaAt(0.24),
              `${size}/${season}/${phase}: 若株の成長が実画素へ反映されない`);
            checks.push({ size, season, phase, samples });
          }
          // 極弱の休眠株を健全株と区別し、季節だけでは世界を変更しない。
          for (const growth of [0, 0.12, 0.24, 0.4, 0.45]) {
            Object.assign(world.bushes[0], { phase: 'dormant', growth, vitality: 0.01 });
            const weak = render(world), weakArea = measure(weak, ground);
            world.bushes[0].vitality = 0.8;
            const healthyArea = measure(render(world), ground);
            require(weakArea.pixels > 0 && (growth <= 0.02 || weakArea.pixels < healthyArea.pixels),
              `${size}/${season}/${growth}: 極弱株の地上部が健全株と区別できない`);
            frames.push({ label: `dormant g=${growth} v=.01`, pixels: weak });
          }
          gallery(`bush-growth-${season}`, frames);
        }

        const world = fixture(), empty = structuredClone(world); empty.bushes = [];
        const ground = render(empty), boundaryFacts = [];
        // 実際に小葉・側枝が現れる境界も調べる。整数ドットの出現は許容し、
        // 微小な成長差で葉塊全体が広がらず、1セル内の局所変化に収まることを確認する。
        const appearanceFacts = [];
        for (const season of ['spring', 'summer', 'autumn', 'winter']) {
          const appearanceWorld = fixture(season);
          for (const phase of ['sprout', 'dormant']) for (const boundary of [0.0504, 0.12032, 0.20772]) {
            Object.assign(appearanceWorld.bushes[0], { phase, growth: boundary - 0.000001 });
            const before = render(appearanceWorld);
            appearanceWorld.bushes[0].growth = boundary + 0.000001;
            const points = changed(before, render(appearanceWorld));
            const xs = points.map(p => p % canvas.width), ys = points.map(p => Math.floor(p / canvas.width));
            const width = Math.max(...xs) - Math.min(...xs) + 1;
            const height = Math.max(...ys) - Math.min(...ys) + 1;
            require(points.length > 0 && points.length <= tile * 2 && width <= tile && height <= tile,
              `${size}/${season}/${phase}/${boundary}: 小葉・枝の出現が局所変化にならない`);
            appearanceFacts.push({ season, phase, boundary, difference: points.length, width, height });
          }
        }
        checks.push({ size, appearanceFacts });
        // 公開する成長区間の前後で、微小な状態差が大きな描き直しにならない。
        for (const phase of ['sprout', 'dormant']) for (const boundary of [0.02, 0.12, 0.24, 0.34, 0.4, 0.45]) {
          Object.assign(world.bushes[0], { phase, growth: boundary - 0.000001 }); const before = render(world);
          world.bushes[0].growth = boundary + 0.000001; const after = render(world);
          const difference = changed(before, after).length;
          require(difference <= 4, `${size}/${phase}/${boundary}: 微小境界をまたぐ形の飛び (${difference}px)`);
          boundaryFacts.push({ phase, boundary, difference });
        }
        // つぼみ・開花・種房は芽の根元表示に置き換わらない。
        const matureFrames = [];
        for (const phase of ['bud', 'bloom', 'seed']) for (const growth of [0.12, 0.4, 0.45, 1]) {
          Object.assign(world.bushes[0], { phase, growth, vitality: 0.8, progress: 0.5 });
          const pixels = render(world), area = measure(pixels, ground);
          require(area.pixels > 24, `${size}/${phase}/${growth}: 従来の生育段階が根元へ置き換わる`);
          require(equal(pixels, render(world)), `${size}/${phase}/${growth}: 生育段階の再描画差`);
          matureFrames.push({ label: `${phase} g=${growth}`, pixels });
        }
        gallery('bush-growth-mature', matureFrames);
        checks.push({ size, boundaryFacts });

        // 主役の不透明な実画素と葉の重なりから、前後と局所透過を検証する。
        const actor = { ...fixture().character, x: place.x, y: place.y - 1, action: 'explore', facing: 'front' };
        const focused = structuredClone(world); focused.character = actor;
        Object.assign(focused.bushes[0], { phase: 'sprout', growth: 0.45 });
        for (let i = 0; i < 5; i++) render(focused, { x: place.x, y: place.y - 0.11, moving: false });
        const maskCanvas = document.createElement('canvas'); maskCanvas.width = canvas.width; maskCanvas.height = canvas.height;
        const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
        const actorMask = pose => {
          maskCtx.clearRect(0, 0, canvas.width, canvas.height);
          drawPikarin(maskCtx, canvasX(pose.x + 0.5), canvasY(pose.y + 0.8),
            { facing: 'front', action: 'explore', carrying: null, wetness: 0, visualTime: 0 });
          return maskCtx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const overlapFrames = [], overlapFacts = [];
        for (const growth of [0, 0.12, 0.24, 0.4, 0.45]) {
          Object.assign(world.bushes[0], { phase: 'sprout', growth, vitality: 0.8, progress: 0 });
          world.character = null; const plant = render(world);
          const noPlant = structuredClone(world); noPlant.bushes = [];
          const bare = render(noPlant);
          for (const [relation, y] of [['behind', place.y - 0.11], ['front', place.y + 0.05]]) {
            const pose = { x: place.x, y, moving: false };
            world.character = actor; noPlant.character = actor;
            const body = render(noPlant, pose), both = render(world, pose), mask = actorMask(pose);
            let overlap = 0, outside = 0, worst = 0;
            for (let p = 0; p < both.length; p += 4) {
              if (mask[p + 3] === 255 && [0, 1, 2].some(c => Math.abs(plant[p + c] - bare[p + c]) >= 35)) {
                overlap++;
                for (const c of [0, 1, 2]) {
                  const expected = relation === 'front' ? body[p + c] : body[p + c] * 0.68 + plant[p + c] * 0.32;
                  worst = Math.max(worst, Math.abs(both[p + c] - expected));
                }
              }
              if (samePixel(body, bare, p) && !samePixel(plant, bare, p)) {
                outside++;
                require(samePixel(both, plant, p), `${size}/${growth}/${relation}: 主役外の株まで変化`);
              }
            }
            if (growth >= 0.24) require(overlap > 0, `${size}/${growth}/${relation}: 遮蔽検証の実重なり不足`);
            require(worst <= 2.1, `${size}/${growth}/${relation}: 本体の前後/透過が変化 (${worst})`);
            require(equal(both, render(world, pose)), `${size}/${growth}/${relation}: 遮蔽の再描画差`);
            overlapFacts.push({ growth, relation, overlap, outside, worst });
            overlapFrames.push({ label: `g=${growth} actor ${relation}`, pixels: both });
            noPlant.character = null;
          }
        }
        const allocated = layers;
        require(allocated === 2, `${size}: 遮蔽用Canvasが2枚でない (${allocated})`);
        for (let i = 0; i < 3; i++) render(world, { x: place.x, y: place.y - 0.11, moving: false });
        require(layers === allocated, `${size}: 遮蔽用Canvasを再利用していない`);
        gallery('bush-growth-overlap', overlapFrames);
        checks.push({ size, renders, additionalCanvases: layers, overlapFacts });
      }
    } finally {
      document.createElement = originalCreate;
    }
    return { checks, scenes, failures };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const report = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'bush-growth-results.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(facts.failures, [], '根元・若株・成熟株の表示、境界・四季・遮蔽・保存再開・世界不変');
  return report;
}
