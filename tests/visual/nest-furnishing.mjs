import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { furnishingWorld } from '../support/nest-furnishing-fixtures.js';

/** 材料配分の制御画像と、実際に歩いて作る工程を分けて確認する。自然な頻度は長期検証で扱う。 */
export async function nestFurnishingCase(page, output) {
  const facts = await page.evaluate(async initial => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { drawPikarin, loadPikarinSprites, PIKARIN_SIZE, PIKARIN_ANCHOR } = await import('/src/rendering/pikarin.js');
    const { stepWorld } = await import('/src/simulation/world.js');
    const { emptyFurnishings, FURNISHING_CAPACITY, NEST_WORK_TICKS } = await import('/src/simulation/nest-furnishing.js');
    const { saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    const { describeAction } = await import('/src/ui/narrative.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const check = (ok, text) => { if (!ok && failures.length < 80) failures.push(text); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const different = (a, b) => {
      let count = 0;
      for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].some(c => a[i + c] !== b[i + c])) count++;
      return count;
    };
    const store = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) }; };
    const restored = (world, label) => {
      const storage = store(), saved = saveWorld(world, storage);
      check(saved.ok, `${label}: 保存 ${saved.error ?? ''}`);
      const loaded = loadWorld(storage); check(Boolean(loaded.world), `${label}: 読込 ${loaded.error ?? ''}`);
      return loaded.world;
    };
    // この回帰では既存4部位を独立確認する。屋根はnest-roofの専用画像で扱う。
    const capacities = Object.fromEntries(Object.entries(FURNISHING_CAPACITY).filter(([part]) => part !== 'roof'));
    const full = () => ({ ...emptyFurnishings(), ...capacities, loft: .8, order: .8 });
    const fixture = () => {
      const world = structuredClone(initial);
      for (const t of world.tiles) Object.assign(t, { grass: .18, wear: 0, litter: 0, twigs: 0, puddle: 0, footprints: 0 });
      Object.assign(world.nest, { x: 16, y: 16, leaves: 1.8, twigs: 1.8, furnishings: emptyFurnishings() });
      Object.assign(world.character, { x: 32, y: 23, previousX: 32, previousY: 23,
        action: 'rest', intent: 'explore', target: null, path: [], nestTask: null });
      return world;
    };
    check(PIKARIN_SIZE === 44 && PIKARIN_ANCHOR.x === 22 && PIKARIN_ANCHOR.y === 42, '本体の寸法/アンカーを保持');
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let draws = 0, rectangles = [], geometry;
      const fill = ctx.fillRect.bind(ctx);
      ctx.fillRect = (x, y, width, height) => {
        check([x, y, width, height].every(Number.isInteger) && width > 0 && height > 0, `${size}: 整数ドット`);
        const m = ctx.getTransform();
        rectangles.push([x + m.e, y + m.f, width, height, ctx.fillStyle].join(','));
        return fill(x, y, width, height);
      };
      const render = (world, pose = null) => {
        const before = JSON.stringify(world), beforePose = JSON.stringify(pose);
        rectangles = []; geometry = renderer.render(world, 0, pose); draws++;
        check(before === JSON.stringify(world) && beforePose === JSON.stringify(pose), `${size}: 世界/RNG/pose不変`);
        check(ctx.getTransform().isIdentity && ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over'
          && !ctx.imageSmoothingEnabled, `${size}: Canvas状態復元`);
        check(canvas.width === world.width * tile + 48 && canvas.height === world.height * tile + 50, `${size}: 表示範囲維持`);
        return { pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data, rectangles: [...rectangles] };
      };
      const world = fixture();
      for (let i = 0; i < 4; i++) render(world);
      const basic = render(world).pixels, missing = structuredClone(world); delete missing.nest.furnishings;
      check(equal(basic, render(missing).pixels), `${size}: 中立/省略で従来の寝床を保持`);
      const frames = [{ label: '敷面のみ', world: structuredClone(world), pixels: basic }], parts = [];
      for (const [part, capacity] of Object.entries(capacities)) {
        const w = fixture(); w.nest.furnishings[part] = capacity;
        const pixels = render(w).pixels, count = different(basic, pixels);
        check(count > 0, `${size}/${part}: 実配分が見えない`);
        check(equal(pixels, render(w).pixels), `${size}/${part}: 再描画で再抽選`);
        frames.push({ label: part, world: structuredClone(w), pixels }); parts.push({ part, changedPixels: count });
        const isolated = fixture(); isolated.nest.furnishings[part] = capacity;
        isolated.nest.leaves = ['pillow', 'decor'].includes(part) ? capacity : 0;
        isolated.nest.twigs = ['mat', 'frame'].includes(part) ? capacity : 0;
        const absent = structuredClone(isolated); absent.nest = null;
        check(different(render(isolated).pixels, render(absent).pixels) > 0, `${size}/${part}: 部位だけ残る量を描かない`);
      }
      const empty = fixture(); Object.assign(empty.nest, { leaves: 0, twigs: 0, furnishings: full() });
      const noNest = structuredClone(empty); noNest.nest = null;
      check(equal(render(empty).pixels, render(noNest).pixels), `${size}: 材料0なのに完成部位が見える`);
      const fullWorld = fixture(); fullWorld.nest.furnishings = full();
      for (const fraction of [.25, .5, 1]) {
        const w = structuredClone(fullWorld);
        for (const [part, amount] of Object.entries(capacities)) w.nest.furnishings[part] = amount * fraction;
        frames.push({ label: `配分 ${fraction}`, world: w, pixels: render(w).pixels });
      }
      check(different(frames[5].pixels, frames[6].pixels) > 0 && different(frames[6].pixels, frames[7].pixels) > 0,
        `${size}: 作りかけの量の違い`);
      for (const key of ['loft', 'order']) {
        const low = structuredClone(fullWorld), high = structuredClone(fullWorld);
        low.nest.furnishings[key] = 0; high.nest.furnishings[key] = 1;
        const a = render(low).pixels, b = render(high).pixels;
        check(different(a, b) > 0, `${size}/${key}: 手入れの仕上がりが見えない`);
        frames.push({ label: `${key} 0`, world: low, pixels: a }, { label: `${key} 1`, world: high, pixels: b });
      }
      const narrow = structuredClone(fullWorld), broad = structuredClone(fullWorld);
      narrow.nest.materialTraits = { leafWidth: 0, branchSpread: 0 };
      broad.nest.materialTraits = { leafWidth: 1, branchSpread: 1 };
      check(different(render(narrow).pixels, render(broad).pixels) > 0, `${size}: 由来の葉幅/枝幅の反映`);
      const snapshot = render(fullWorld).pixels, loaded = restored(fullWorld, size);
      if (loaded) check(equal(snapshot, render(loaded).pixels), `${size}: 保存再開の部位/仕上がり`);
      const old = fixture(); old.nest.leaves = 0; old.nest.twigs = 0;
      old.abandonedNests = [{ ...structuredClone(fullWorld.nest), x: old.nest.x, y: old.nest.y }];
      const oldPixels = render(old).pixels, bareOld = structuredClone(old);
      bareOld.abandonedNests[0].furnishings = emptyFurnishings();
      check(different(oldPixels, render(bareOld).pixels) > 0, `${size}: 旧居に残る部位`);
      frames.push({ label: '旧居の残材', world: old, pixels: oldPixels });

      // 本体のない対照の描画命令を差し引き、実際の寝床の全片が四隅で切れていないか確認する。
      for (const x of [0, world.width - 1]) for (const y of [0, world.height - 1]) for (const aspect of [0, .5, 1]) {
        const corner = structuredClone(fullWorld); corner.character = null; Object.assign(corner.nest, { x, y });
        Object.assign(corner.nest, { leaves: 2.4, twigs: 2.4 });
        corner.nest.architecture.aspect = aspect; corner.nest.furnishings.loft = 1;
        corner.nest.materialTraits = { leafWidth: 1, branchSpread: 1 };
        const absent = structuredClone(corner); absent.nest = null;
        const baseline = render(absent), counts = new Map();
        for (const rectangle of baseline.rectangles) counts.set(rectangle, (counts.get(rectangle) ?? 0) + 1);
        const added = render(corner).rectangles.filter(rectangle => {
          if ((counts.get(rectangle) ?? 0) > 0) { counts.set(rectangle, counts.get(rectangle) - 1); return false; }
          return true;
        });
        check(added.length > 0, `${size}/${x},${y}/${aspect}: 端の部位確認が空`);
        check(added.every(rectangle => {
          const [px, py, w, h] = rectangle.split(',').map(Number);
          return px >= 0 && py >= 0 && px + w <= canvas.width && py + h <= canvas.height;
        }), `${size}/${x},${y}/${aspect}: 端の実材料画素が切れる`);
      }

      // 原画像の全不透明画素を保ったまま、小さく屈み/左右へ整える。新しい手や材料を描かない。
      const actor = document.createElement('canvas'); actor.width = 104; actor.height = 94;
      const ac = actor.getContext('2d', { willReadFrequently: true });
      const actorPixels = options => {
        ac.clearRect(0, 0, actor.width, actor.height); drawPikarin(ac, 52, 68, { visualTime: 0, ...options });
        return ac.getImageData(0, 0, actor.width, actor.height).data;
      };
      const bounds = pixels => {
        const pts = [];
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) pts.push((i - 3) / 4);
        return { x: Math.min(...pts.map(p => p % actor.width)), y: Math.min(...pts.map(p => Math.floor(p / actor.width))) };
      };
      const shifted = (pixels, dx, dy) => {
        const result = new Uint8ClampedArray(pixels.length);
        for (let py = 0; py < actor.height; py++) for (let px = 0; px < actor.width; px++) {
          const x = px + dx, y = py + dy;
          if (x < 0 || y < 0 || x >= actor.width || y >= actor.height) continue;
          const p = (py * actor.width + px) * 4;
          result.set(pixels.subarray(p, p + 4), (y * actor.width + x) * 4);
        }
        return result;
      };
      for (const facing of ['front', 'back', 'left', 'right']) {
        const rest = actorPixels({ action: 'rest', facing }), origin = bounds(rest);
        for (const nestTask of ['pillow', 'mat', 'frame', 'decor', 'fluff', 'align', 'reclaim']) {
          let changed = false;
          for (const actionTicks of [0, 4, 8, 12, 16, 23]) {
            const pixels = actorPixels({ action: 'nestWork', nestTask, actionTicks, facing, carrying: null });
            const point = bounds(pixels), dx = point.x - origin.x, dy = point.y - origin.y;
            changed ||= dx !== 0 || dy !== 0;
            check(Math.abs(dx) <= 2 && dy >= 0 && dy <= 2 && equal(pixels, shifted(rest, dx, dy)),
              `${size}/${facing}/${nestTask}/${actionTicks}: 本体の原形と色`);
          }
          check(changed, `${size}/${facing}/${nestTask}: 手入れの姿勢が動かない`);
          check(equal(actorPixels({ action: 'nestWork', nestTask, actionTicks: 8, facing, moving: true }),
            actorPixels({ action: 'walk', facing, moving: true })), `${size}/${nestTask}: 歩行中に手入れ姿勢`);
        }
      }

      // 制御した余裕のある庭で、選択・実歩行・作業・完成まで実世界計算を進める。
      const episode = structuredClone(initial), timeline = [];
      const initialMaterial = { leaves: episode.nest.leaves, twigs: episode.nest.twigs };
      let start, halfway, finished, targetTask;
      for (let tick = 0; tick < 160; tick++) {
        stepWorld(episode);
        const c = episode.character;
        if (!start && c.intent === 'nestWork') { start = structuredClone(episode); targetTask = c.nestTask; }
        if (!halfway && c.action === 'nestWork' && c.actionTicks >= NEST_WORK_TICKS / 2) halfway = structuredClone(episode);
        if (episode.stats.nestFurnishings > initial.stats.nestFurnishings) { finished = structuredClone(episode); break; }
      }
      check(start && halfway && finished, `${size}: 実歩行から部位完成へ到達`);
      if (start && halfway && finished) {
        check(start.character.path.length > 0, `${size}: 作業足場まで実歩行`);
        check(halfway.character.carrying === null && halfway.nest.furnishings[targetTask] === 0,
          `${size}: 手ぶらで未完部位を先取りしない`);
        check(finished.nest.furnishings[targetTask] > 0 && finished.nest.leaves <= initialMaterial.leaves
          && finished.nest.twigs <= initialMaterial.twigs, `${size}: 完了で実材料の配分`);
        for (const [label, w] of [['歩いて作業足場へ', start], ['作業の途中', halfway], ['一部分を完成', finished]]) {
          timeline.push({ label, tick: w.tick, task: w.character.nestTask, description: describeAction(w) });
          frames.push({ label, world: w, pixels: render(w).pixels });
        }
        const resumed = restored(halfway, `${size}/実工程`);
        if (resumed) {
          check(equal(render(halfway).pixels, render(resumed).pixels), `${size}: 作業途中の姿勢/部位が再開で変化`);
          const uninterrupted = structuredClone(halfway);
          for (let i = 0; i < 32; i++) { stepWorld(uninterrupted); stepWorld(resumed); }
          check(JSON.stringify(uninterrupted) === JSON.stringify(resumed), `${size}: 手入れ途中の世界再開一致`);
        }
      }

      // 眠る本体は寝床より後。前景の植物は既存の局所透過で、本体の寄与を残す。
      const sleeping = structuredClone(fullWorld);
      Object.assign(sleeping.character, { x: sleeping.nest.x, y: sleeping.nest.y,
        previousX: sleeping.nest.x, previousY: sleeping.nest.y, action: 'sleep', intent: 'sleep', facing: 'front',
        target: { x: sleeping.nest.x, y: sleeping.nest.y } });
      const asleep = render(sleeping).pixels, sleepBody = actorPixels({ action: 'sleep', facing: 'front' });
      const sleepX = 24 + Math.round((sleeping.character.x + .5) * tile), sleepY = 44 + Math.round((sleeping.character.y + .8) * tile);
      let sleepingPixels = 0, sleepingPreserved = 0;
      for (let p = 0; p < sleepBody.length; p += 4) if (sleepBody[p + 3] === 255) {
        const px = p / 4 % actor.width - 52 + sleepX, py = Math.floor(p / 4 / actor.width) - 68 + sleepY;
        const q = (py * canvas.width + px) * 4; sleepingPixels++;
        if ([0, 1, 2].every(c => sleepBody[p + c] === asleep[q + c])) sleepingPreserved++;
      }
      check(sleepingPixels > 500 && sleepingPreserved === sleepingPixels, `${size}: 寝床の部位が眠る本体を上書き`);
      frames.push({ label: '眠るぴかりん', world: sleeping, pixels: asleep });
      // 横から着いても枕のそばでは寝入りから手の届く向き。たたき終えても同じ姿に戻る。
      const fromSide = structuredClone(sleeping);
      fromSide.character.facing = 'left';
      check(equal(asleep, render(fromSide).pixels), `${size}: 入眠時に枕に手が届かない向き`);
      fromSide.personality.gesture = { kind: 'pillow', tick: fromSide.tick - 2, double: false };
      check(different(asleep, render(fromSide).pixels) > 0, `${size}: 枕をたたく動きがない`);
      fromSide.personality.gesture = null;
      check(equal(asleep, render(fromSide).pixels), `${size}: 枕をたたいた直後に向きが変わる`);
      fromSide.nest.furnishings.pillow = 0;
      const side = render(fromSide).pixels;
      fromSide.character.facing = 'front';
      check(!equal(side, render(fromSide).pixels), `${size}: 枕がないときも寝る向きが固定される`);
      const obscured = structuredClone(fullWorld);
      Object.assign(obscured.character, { x: obscured.nest.x, y: obscured.nest.y - 1,
        previousX: obscured.nest.x, previousY: obscured.nest.y - 1,
        action: 'nestWork', intent: 'nestWork', nestTask: 'align', actionTicks: 12,
        target: { x: obscured.nest.x, y: obscured.nest.y - 1 }, path: [], facing: 'front' });
      const beforePlant = render(obscured).pixels;
      const bedding = structuredClone(obscured); bedding.character = null;
      const beddingOnly = render(bedding).pixels; bedding.nest = null;
      const clearGround = render(bedding).pixels;
      const { createWorld } = await import('/src/simulation/world.js');
      const plants = createWorld({ seed: '部位の前景', richness: 'lush' });
      obscured.bushes = plants.bushes.slice(0, 2).map((b, i) => ({ ...b,
        x: obscured.nest.x + i, y: obscured.nest.y + 1, growth: 1, vitality: 1, phase: 'leaf', progress: .5 }));
      const withPlant = render(obscured).pixels;
      check(different(beforePlant, withPlant) > 0, `${size}: 前景検査の植物が空`);
      const withoutActor = structuredClone(obscured); withoutActor.character = null;
      const plantOnly = render(withoutActor).pixels;
      const cx = 24 + Math.round((obscured.character.x + .5) * tile), cy = 44 + Math.round((obscured.character.y + .8) * tile);
      let bodyCount = 0, preserved = 0, retained = 0, bodyContrast = 0, behindNest = 0, clearBodyChanged = 0;
      const oracle = actorPixels({ action: 'nestWork', nestTask: 'align', actionTicks: 12, facing: 'front' });
      for (let p = 0; p < oracle.length; p += 4) if (oracle[p + 3] === 255) {
        const px = p / 4 % actor.width - 52 + cx, py = Math.floor(p / 4 / actor.width) - 68 + cy;
        const q = (py * canvas.width + px) * 4; bodyCount++;
        // 北の足場から作業する足元は寝床の後ろに隠れる。実寝床外の本体で原形と透過を評価する。
        if ([0, 1, 2, 3].some(c => beddingOnly[q + c] !== clearGround[q + c])) { behindNest++; continue; }
        if ([0, 1, 2].some(c => oracle[p + c] !== beforePlant[q + c])) clearBodyChanged++;
        if ([0, 1, 2].every(c => oracle[p + c] === withPlant[q + c])) preserved++;
        for (const channel of [0, 1, 2]) {
          const contrast = oracle[p + channel] - plantOnly[q + channel];
          if (Math.abs(contrast) < 20) continue;
          const contribution = (withPlant[q + channel] - plantOnly[q + channel]) / contrast;
          bodyContrast++;
          if (contribution >= .68 - 3 / Math.abs(contrast) && contribution <= 1 + 3 / Math.abs(contrast)) retained++;
        }
      }
      check(clearBodyChanged === 0, `${size}: 実寝床外の本体が変わる ${clearBodyChanged}`);
      check(bodyCount > 500 && bodyContrast > 500 && retained === bodyContrast,
        `${size}: 前景の透過で本体の寄与を失う ${retained}/${bodyContrast}`);
      frames.push({ label: '前景と手入れ', world: obscured, pixels: withPlant });

      const sheet = document.createElement('canvas'); sheet.width = 1152; sheet.height = Math.ceil(frames.length / 6) * 212;
      const ink = sheet.getContext('2d'); ink.imageSmoothingEnabled = false; ink.fillStyle = '#edf0df'; ink.fillRect(0, 0, sheet.width, sheet.height);
      const scratch = document.createElement('canvas'); scratch.width = canvas.width; scratch.height = canvas.height;
      const scratchInk = scratch.getContext('2d');
      for (const [i, frame] of frames.entries()) {
        const x = i % 6 * 192, y = Math.floor(i / 6) * 212;
        scratchInk.putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
        ink.fillStyle = '#34462d'; ink.font = '12px sans-serif'; ink.fillText(`${size}: ${frame.label}`, x + 4, y + 16);
        const nx = 24 + Math.round((frame.world.nest.x + .5) * tile), ny = 44 + Math.round((frame.world.nest.y + .7) * tile);
        ink.drawImage(scratch, nx - 32, ny - 55, 64, 64, x, y + 20, 192, 192);
      }
      scenes.push({ name: `nest-furnishing-${size}`, data: sheet.toDataURL() });
      checks.push({ size, draws, parts, timeline, bodyPixels: bodyCount, bodyPixelsUncovered: preserved,
        bodyPixelsBehindNest: behindNest, bodyColorContrasts: bodyContrast, bodyColorContrastsRetained: retained,
        sleepingPixels, sleepingPixelsPreserved: sleepingPreserved });
    }
    return { failures, checks, scenes };
  }, furnishingWorld());
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'nest-furnishing-results.json'), JSON.stringify(result, null, 2));
  assert.deepEqual(facts.failures, []);
  return result;
}
