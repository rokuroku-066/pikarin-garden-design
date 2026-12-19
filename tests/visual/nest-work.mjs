// 計算27の手動fixture: 手動の木/倒木を作る時点で中立主枝を含める。保存直前の補正はしない。
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 制御配置から実採取・運搬・組込みを進める。自然な発生頻度の試験ではない。 */
export async function nestWorkCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { drawPikarin, loadPikarinSprites, PIKARIN_SIZE, PIKARIN_ANCHOR } = await import('/src/rendering/pikarin.js');
    const { updateNestComfort } = await import('/src/simulation/homes.js');
    const { initializeTreeStructure } = await import('/src/simulation/tree-structure.js');
    const { plantLeafStock } = await import('/src/character/plant-leaves.js');
    const { validateWorld, saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], scenes = [], poses = [], episodes = [], renderChecks = [];
    const check = (ok, label) => { if (!ok && failures.length < 80) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const samePixel = (a, b, p) => [0, 1, 2, 3].every(c => a[p + c] === b[p + c]);
    const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
    const restored = world => {
      const store = memory(); check(saveWorld(world, store).ok, '途中状態の実保存');
      const loaded = loadWorld(store); check(loaded.world && !loaded.error, '途中状態の実読込');
      return loaded.world;
    };
    const aw = 96, ah = 88, ax = 48, ay = 64;
    const actorCanvas = document.createElement('canvas'); actorCanvas.width = aw; actorCanvas.height = ah;
    const bodyCanvas = document.createElement('canvas'); bodyCanvas.width = aw; bodyCanvas.height = ah;
    const ac = actorCanvas.getContext('2d', { willReadFrequently: true });
    const bc = bodyCanvas.getContext('2d', { willReadFrequently: true });
    ac.imageSmoothingEnabled = false; bc.imageSmoothingEnabled = false;
    let actorDraws = 0, invalidActor = 0, calls = [];
    const image = ac.drawImage.bind(ac), fill = ac.fillRect.bind(ac);
    // 実carryingを消すと手ぶらbuildの姿勢へ変わる。本体の実drawImageだけを同じ変換で転写する。
    ac.drawImage = (...args) => {
      if (!args.slice(1).every(Number.isInteger)) invalidActor++;
      bc.save(); bc.setTransform(ac.getTransform()); bc.drawImage(...args); bc.restore();
      return image(...args);
    };
    ac.fillRect = (x, y, width, height) => {
      if (![x, y, width, height].every(Number.isInteger) || width <= 0 || height <= 0) invalidActor++;
      // 表情に添える光は本体と同じ変換内、材料の束は変換を戻した後に描く。
      const transform = ac.getTransform();
      if (!transform.isIdentity) {
        bc.save(); bc.setTransform(transform); bc.fillStyle = ac.fillStyle;
        bc.fillRect(x, y, width, height); bc.restore();
      } else calls.push({ x, y, width, height, color: ac.fillStyle });
      return fill(x, y, width, height);
    };
    const actor = options => {
      ac.clearRect(0, 0, aw, ah); bc.clearRect(0, 0, aw, ah); calls = [];
      const before = JSON.stringify(options); drawPikarin(ac, ax, ay, Object.freeze(options)); actorDraws++;
      check(JSON.stringify(options) === before, '本体入力不変');
      for (const c of [ac, bc]) check(c.getTransform().isIdentity && c.globalAlpha === 1
        && c.globalCompositeOperation === 'source-over' && !c.imageSmoothingEnabled, '本体Canvas状態復元');
      return { pixels: ac.getImageData(0, 0, aw, ah).data, body: bc.getImageData(0, 0, aw, ah).data, calls: [...calls] };
    };
    const bounds = pixels => {
      const points = [];
      for (let p = 3; p < pixels.length; p += 4) if (pixels[p]) points.push((p - 3) / 4);
      return { left: Math.min(...points.map(p => p % aw)), top: Math.min(...points.map(p => Math.floor(p / aw))),
        right: Math.max(...points.map(p => p % aw)), bottom: Math.max(...points.map(p => Math.floor(p / aw))) };
    };
    const translated = (pixels, dx, dy) => {
      const result = new Uint8ClampedArray(pixels.length);
      for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) {
        if (x + dx < 0 || x + dx >= aw || y + dy < 0 || y + dy >= ah) continue;
        const from = (y * aw + x) * 4, to = ((y + dy) * aw + x + dx) * 4;
        result.set(pixels.subarray(from, from + 4), to);
      }
      return result;
    };
    const bundleShape = list => {
      const x = Math.min(...list.map(c => c.x)), y = Math.min(...list.map(c => c.y));
      return JSON.stringify(list.map(c => ({ ...c, x: c.x - x, y: c.y - y })));
    };
    const bodyFrames = [];
    check(PIKARIN_SIZE === 44 && PIKARIN_ANCHOR.x === 22 && PIKARIN_ANCHOR.y === 42, '44pxと素材アンカー維持');
    for (const facing of ['front', 'right', 'back', 'left']) for (const kind of ['leaf', 'twig']) {
      const rest = actor({ action: 'rest', facing, moving: false, visualTime: 0 }), rb = bounds(rest.body);
      const carried = actor({ action: 'carry', facing, carrying: kind, moving: false, visualTime: 0 });
      check(carried.calls.length > 0, `${facing}/${kind}: 束比較が空振り`);
      for (const action of ['gather', 'build']) {
        const duration = action === 'gather' ? 12 : 24, progress = [];
        for (let tick = 0; tick < duration; tick++) {
          const options = { action, facing, actionTicks: tick, materialKind: kind, carrying: action === 'build' ? kind : null,
            gatheringPlant: action === 'gather' && kind === 'leaf', moving: false, visualTime: 0 };
          const frame = actor(options), b = bounds(frame.body), dx = b.left - rb.left, dy = b.top - rb.top;
          check(Number.isInteger(dx) && Number.isInteger(dy) && Math.abs(dx) <= 2
            && (options.gatheringPlant ? dy >= -2 && dy <= 0 : dy >= 0 && dy <= 2),
            `${action}/${facing}/${kind}/${tick}: 最大2pxの整数移動`);
          check(equal(frame.body, translated(rest.body, dx, dy)), `${action}/${facing}/${kind}/${tick}: 原形/色/寸法`);
          check((facing === 'front' || facing === 'back') ? dx === 0 : facing === 'left' ? dx <= 0 : dx >= 0,
            `${action}/${facing}/${kind}/${tick}: 向きに沿う動き`);
          check(equal(frame.pixels, actor({ ...options }).pixels), `${action}/${tick}: 単独再描画`);
          // 0/1200は同じ通常表情。blink時間帯と作業進捗を混同しない。
          check(equal(frame.pixels, actor({ ...options, visualTime: 1200 }).pixels), `${action}/${tick}: 装飾時刻依存`);
          if (action === 'gather') check(frame.calls.length === 0 && equal(frame.pixels, frame.body), `${kind}: 手ぶら採取に束`);
          else check(frame.calls.length > 0 && bundleShape(frame.calls) === bundleShape(carried.calls)
            && !equal(frame.pixels, frame.body), `${kind}: 組込み束の形/色/存在`);
          progress.push({ tick, dx, dy, bundleTop: frame.calls.length ? Math.min(...frame.calls.map(c => c.y)) : null });
          if (kind === 'leaf' && [0, Math.floor(duration / 2), duration - 1].includes(tick)) {
            bodyFrames.push({ label: `${facing} ${action} ${tick}`, pixels: frame.pixels });
          }
        }
        const peak = progress.findIndex(p => Math.abs(p.dy) === Math.max(...progress.map(p => Math.abs(p.dy))));
        check(progress[0].dx === 0 && progress[0].dy === 0 && progress.at(-1).dx === 0 && progress.at(-1).dy === 0
          && progress.some(p => p.dy !== 0) && progress.every((p, i) => !i || (i <= peak ? Math.abs(p.dy) >= Math.abs(progress[i - 1].dy) : Math.abs(p.dy) <= Math.abs(progress[i - 1].dy))),
        `${action}/${facing}/${kind}: 採葉/屈みから戻る一往復`);
        if (action === 'build') check(progress.at(-1).bundleTop > progress[0].bundleTop
          && progress.every((p, i) => !i || p.bundleTop >= progress[i - 1].bundleTop)
          && new Set(progress.map(p => p.bundleTop)).size >= 3
          && progress[Math.floor(duration / 2)].bundleTop > progress[0].bundleTop
          && progress.at(-1).bundleTop > progress[Math.floor(duration / 2)].bundleTop,
        `${facing}/${kind}: 作業の前半と後半にわたり段階的に束を下ろす`);
        const options = { action, facing, actionTicks: duration - 1, carrying: action === 'build' ? kind : null, materialKind: kind, visualTime: 480, moving: true };
        check(equal(actor(options).pixels, actor({ ...options, action: options.carrying ? 'carry' : 'walk' }).pixels), `${action}/${kind}: 移動中に作業姿勢`);
        check(actor({ ...options, moving: false, carrying: null }).calls.length === 0, `${action}/${kind}: materialKindだけの束`);
        poses.push({ action, facing, kind, progress });
      }
    }
    check(invalidActor === 0, '単独本体の整数座標');
    const source = { x: 12, y: 10 }, home = { x: 14, y: 10 };
    function fixture(kind) {
      const w = createWorld({ seed: '寝床の実作業姿勢', season: 'spring' });
      w.tick = 601; w.weather = 'sunny'; w.weatherTicks = 1000;
      w.trees = []; w.bushes = []; w.flowers = []; w.seeds = []; w.deadwood = []; w.abandonedNests = [];
      for (const t of w.tiles) Object.assign(t, { terrain: 'land', shore: false, grass: .2, moisture: .5, fertility: .4,
        shade: 0, wear: 0, visits: 0, footprints: 0, puddle: 0, litter: 0, twigs: 0 });
      Object.assign(w.nest, { ...home, leaves: 1.6, twigs: 1.6, repairs: 0, dampExposure: 0 }); updateNestComfort(w);
      Object.assign(w.character, { ...source, previousX: source.x, previousY: source.y, facing: 'right', action: 'gather', intent: 'gather',
        target: { ...source }, path: [], actionTicks: 0, moveCooldown: 0, carrying: null, carryingFrom: null, materialKind: kind,
        inspectKind: null, inspectFlowerId: null, hunger: 10, energy: 90, light: 90, wetness: 0,
        memory: [], experiences: [], lastDecisionTick: 601, lastLeisureTick: 601, lastBuildTick: 601 });
      if (kind === 'leaf') {
        const tree = { id: 0, x: source.x, y: source.y - 1, growth: 1, vitality: 1, exhaustion: 0, fruit: 0, shape: 0 };
        initializeTreeStructure(tree); w.trees = [tree]; w.nextTreeId = 1;
        w.character.gatherSource = 'tree'; w.character.gatherTarget = { id: 0, x: tree.x, y: tree.y };
        w.character.facing = 'back';
      } else w.tiles[source.y * w.width + source.x].twigs = .32;
      return w;
    }
    const samples = [];
    for (const kind of ['leaf', 'twig']) {
      const w = fixture(kind), captures = new Map([['gather-0', { offset: 0, world: structuredClone(w) }]]);
      let offset = 0, acquired = null, arrived = null, built = null;
      while (offset < 120 && !built) {
        const previous = structuredClone(w); stepWorld(w); offset++;
        check(validateWorld(w).ok, `${kind}/${offset}: 実作業の状態検査`);
        const c = w.character;
        if (c.intent === 'build' && c.carrying) {
          check(c.target?.x === home.x && c.target?.y === home.y - 1, `${kind}: 新規帰路は北1セル`);
          if (!c.path.length && c.action === 'build') {
            check(c.x === home.x && c.y === home.y - 1 && c.facing === 'front', `${kind}: 実到着後に寝床へ向く`);
            if (arrived === null) arrived = w.tick;
          }
        }
        const label = c.action === 'gather' && [6, 11].includes(c.actionTicks) ? `gather-${c.actionTicks}`
          : c.intent === 'build' && c.path.length ? 'carrying'
            : c.action === 'build' && [0, 12, 23].includes(c.actionTicks) ? `build-${c.actionTicks}` : null;
        if (label && !captures.has(label)) captures.set(label, { offset, world: structuredClone(w) });
        if (w.stats.materialsGathered > previous.stats.materialsGathered) {
          acquired = w.tick; check(c.carrying === kind && previous.character.carrying === null, `${kind}: 実採取時の所持切替`);
          const loss = kind === 'leaf' ? (previous.trees[0].vitality - w.trees[0].vitality)
            // 実採葉tickの季節葉量を使う。春の葉量もtickごとに少しずつ変わる。
            * plantLeafStock({ ...previous, tick: w.tick }, 'tree', previous.character.gatherTarget).capacity
            : previous.tiles[source.y * w.width + source.x].twigs - w.tiles[source.y * w.width + source.x].twigs;
          check(loss >= .16 - 1e-10 && loss <= .1604 && w.stats.materialsGathered === previous.stats.materialsGathered + 1,
            `${kind}: 一束だけの実採取（小枝は同tickの自然分解を含む）`);
        }
        if (w.stats.nestBuilds > previous.stats.nestBuilds) {
          built = w.tick; const field = kind === 'leaf' ? 'leaves' : 'twigs';
          check(c.carrying === null && previous.character.carrying === kind && w.nest[field] - previous.nest[field] > .159
            && w.nest[field] - previous.nest[field] <= .16 + 1e-10 && w.stats.nestBuilds === previous.stats.nestBuilds + 1,
            `${kind}: 完了時だけ束を消して実寝床へ組み込む`);
          captures.set('completed', { offset, world: structuredClone(w) });
        }
      }
      check(acquired && built && ['gather-6', 'gather-11', 'carrying', 'build-0', 'build-12', 'build-23', 'completed'].every(k => captures.has(k)), `${kind}: 実行程の採取`);
      check(arrived !== null && built - arrived === 24, `${kind}: 北1到着後に24tick組み込む`);
      for (const label of ['gather-6', 'carrying', 'build-12']) {
        const sample = captures.get(label); if (!sample) continue;
        const loaded = restored(sample.world); if (!loaded) continue;
        check(JSON.stringify(loaded) === JSON.stringify(sample.world), `${kind}/${label}: 保存直後一致`);
        stepWorld(loaded, offset - sample.offset); check(JSON.stringify(loaded) === JSON.stringify(w), `${kind}/${label}: 再開終端一致`);
      }
      const aborted = structuredClone(captures.get('build-12')?.world ?? w);
      aborted.character.hunger = 60; stepWorld(aborted);
      check(aborted.character.carrying === null && aborted.character.intent !== 'build' && validateWorld(aborted).ok, `${kind}: 身体必要性の実中断`);
      captures.set('aborted', { offset: null, world: aborted });
      for (const [label, sample] of captures) samples.push({ kind, label, ...sample });
      // 旧版が保存していた中心計画の形を構築時に残す。保存直前には補正しない。
      const legacy = structuredClone(captures.get('build-0')?.world ?? w);
      Object.assign(legacy.character, { ...home, previousX: home.x, previousY: home.y, facing: 'right',
        target: { ...home }, path: [], action: 'build', intent: 'build', actionTicks: 0 });
      check(validateWorld(legacy).ok, `${kind}: 旧中心計画も有効`);
      const legacyBuilds = legacy.stats.nestBuilds;
      stepWorld(legacy, 12);
      check(legacy.character.x === home.x && legacy.character.y === home.y && legacy.character.carrying === kind
        && legacy.character.action === 'build' && legacy.character.actionTicks === 12, `${kind}: 旧中心作業を途中で北へ移さない`);
      samples.push({ kind, label: 'legacy-center-12', world: structuredClone(legacy) });
      const legacyLoaded = restored(legacy); stepWorld(legacy, 12);
      if (legacyLoaded) {
        stepWorld(legacyLoaded, 12); check(JSON.stringify(legacyLoaded) === JSON.stringify(legacy), `${kind}: 旧中心作業も再開一致`);
      }
      check(legacy.stats.nestBuilds === legacyBuilds + 1 && legacy.character.carrying === null
        && legacy.character.x === home.x && legacy.character.y === home.y, `${kind}: 旧中心でも一度だけ完了`);
      samples.push({ kind, label: 'legacy-center-completed', world: structuredClone(legacy) });
      episodes.push({ kind, acquired, arrived, built, elapsed: offset, states: [...captures.keys()], legacyCenterPreserved: true });
    }

    const bodyGallery = document.createElement('canvas'); bodyGallery.width = 720; bodyGallery.height = 4 * 126;
    const bg = bodyGallery.getContext('2d'); bg.imageSmoothingEnabled = false; bg.fillStyle = '#eef0e4'; bg.fillRect(0, 0, 720, bodyGallery.height); bg.font = '11px sans-serif';
    for (const [i, f] of bodyFrames.entries()) {
      ac.putImageData(new ImageData(f.pixels, aw, ah), 0, 0); const x = i % 6 * 120, y = Math.floor(i / 6) * 126;
      bg.fillStyle = '#39442c'; bg.fillText(f.label, x + 2, y + 14); bg.drawImage(actorCanvas, ax - 25, ay - 46, 50, 52, x + 10, y + 20, 100, 104);
    }
    scenes.push({ name: 'nest-work-body', data: bodyGallery.toDataURL() });
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12, layers = new Set();
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact }), originalCreate = document.createElement.bind(document);
      let recording = false, draws = 0, invalid = 0, worldBounds, opaqueWorldChecks = 0, bundleWorldChecks = 0;
      document.createElement = (...args) => { const c = originalCreate(...args); if (recording && args[0] === 'canvas') layers.add(c); return c; };
      const rect = ctx.fillRect.bind(ctx);
      ctx.fillRect = (...args) => { if (!args.every(Number.isInteger) || args[2] <= 0 || args[3] <= 0) invalid++; return rect(...args); };
      const render = (world, time = 0, pose = null) => {
        const raw = JSON.stringify(world), pr = JSON.stringify(pose), rng = world.rngState;
        recording = true; try { ({ worldBounds } = renderer.render(world, time, pose)); draws++; } finally { recording = false; }
        check(raw === JSON.stringify(world) && pr === JSON.stringify(pose) && rng === world.rngState, `${size}: 世界/RNG/pose不変`);
        for (const c of [canvas, ...layers]) { const x = c.getContext('2d'); check(x.getTransform().isIdentity && x.globalAlpha === 1
          && x.globalCompositeOperation === 'source-over' && !x.imageSmoothingEnabled, `${size}: Canvas状態復元`); }
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const frames = [], visibility = [], beddingVisibility = [];
      try {
        for (let i = 0; i < 5; i++) render(samples[0].world);
        for (const sample of samples) {
          const pixels = render(sample.world); check(equal(pixels, render(sample.world)), `${size}/${sample.kind}/${sample.label}: 全画面再描画`);
          if (sample.label === 'build-12') {
            const loaded = restored(sample.world);
            if (loaded) check(equal(pixels, render(loaded)), `${size}/${sample.kind}: 実保存再開後の全画面一致`);
          }
          const options = { ...sample.world.character, visualTime: 0, moving: sample.world.character.path.length > 0,
            emotion: sample.label.endsWith('completed') ? 'proud' : null,
            gatheringPlant: sample.world.character.gatherSource === 'tree' && sample.world.character.action === 'gather'
              && !sample.world.character.carrying && sample.world.character.path.length === 0 };
          const single = actor(options);
          check(Boolean(single.calls.length) === ['leaf', 'twig'].includes(options.carrying), `${size}/${sample.label}: 実所持と束表示`);
          // 北の作業では寝床が足元に前描きされる。寝床を外した独立画像で本体/束のRGBを検査し、
          // 実画像には敷面が残ることを別の画素差分で確かめる。
          let actorPixels = pixels;
          if (['build-0', 'build-12', 'build-23', 'completed', 'aborted'].includes(sample.label)) {
            const noNest = structuredClone(sample.world); noNest.nest = null;
            actorPixels = render(noNest);
            const groundWorld = structuredClone(noNest); groundWorld.character = null; const ground = render(groundWorld);
            const bedWorld = structuredClone(sample.world); bedWorld.character = null; const bed = render(bedWorld);
            let bedPixels = 0, visible = 0, bodyOutsideBed = 0;
            for (let p = 0; p < pixels.length; p += 4) {
              if (!samePixel(bed, ground, p)) {
                bedPixels++; if (!samePixel(pixels, actorPixels, p)) visible++;
              } else if (!samePixel(pixels, actorPixels, p)) bodyOutsideBed++;
            }
            check(bedPixels > 100 && visible / bedPixels >= .95 && bodyOutsideBed === 0,
              `${size}/${sample.kind}/${sample.label}: 北1で敷面が見え、寝床外の描画が同じ (${visible}/${bedPixels}/${bodyOutsideBed})`);
            beddingVisibility.push({ kind: sample.kind, label: sample.label, bedPixels, visible, bodyOutsideBed });
          }
          // 昼・晴天・植物なしの実工程を、rendererから独立した本体/束の実RGBへ照合する。
          // 世界描画からcarryingやactionTicksの受渡しが抜けても、同じrenderer同士で見逃さない。
          const footX = worldBounds.left + Math.round((options.x + .5) * tile);
          const footY = worldBounds.top + Math.round((options.y + .8) * tile);
          let wrong = 0, bundlePixels = 0;
          for (let p = 3; p < single.pixels.length; p += 4) if (single.pixels[p] === 255) {
            const x = (p - 3) / 4 % aw + footX - ax;
            const y = Math.floor((p - 3) / 4 / aw) + footY - ay, q = (y * canvas.width + x) * 4;
            if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height
              || [0, 1, 2].some(k => single.pixels[p - 3 + k] !== actorPixels[q + k])) wrong++;
            opaqueWorldChecks++;
            if (!samePixel(single.pixels, single.body, p - 3)) bundlePixels++;
          }
          bundleWorldChecks += bundlePixels;
          check(wrong === 0 && (options.carrying ? bundlePixels > 0 : bundlePixels === 0),
            `${size}/${sample.kind}/${sample.label}: 世界内の本体/束が実所持・進捗と不一致 (${wrong}/${bundlePixels})`);
          if (['gather-6', 'carrying', 'build-12', 'completed', 'legacy-center-12', 'legacy-center-completed'].includes(sample.label)) {
            const label = sample.label.replace('legacy-center-completed', 'center-done').replace('legacy-center-12', 'center-12');
            frames.push({ pixels, label: `${sample.kind} ${label}`, point: sample.world.character });
          }
        }
        for (const action of ['gather', 'build']) for (const edge of [false, true]) {
          const w = fixture(edge ? 'twig' : 'leaf'), c = w.character;
          Object.assign(c, { x: edge ? 0 : 15, y: edge ? 0 : 12, action, intent: action, actionTicks: action === 'gather' ? 6 : 12,
            carrying: action === 'build' ? c.materialKind : null, facing: edge ? 'right' : 'front' }); w.nest = null;
          const plants = { trees: [{ id: 0, x: c.x + 1, y: c.y + 1, growth: 1, vitality: 1, exhaustion: 0, shape: 5417, fruit: 2, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) }],
            bushes: [{ id: 0, x: c.x, y: c.y + 1, shape: 8421, kind: 1, growth: 1, vitality: 1, reserve: 1, phase: 'bloom', progress: .5 }] };
          Object.assign(w, plants); for (let i = 0; i < 5; i++) render(w);
          const combined = render(w), without = structuredClone(w); without.character = null;
          const absent = render(without); without.trees = []; without.bushes = []; const ground = render(without);
          const plain = structuredClone(w); plain.trees = []; plain.bushes = []; const actorOnly = render(plain);
          const mask = actor({ ...c, moving: false, visualTime: 0 }).pixels;
          const px = worldBounds.left + Math.round((c.x + .5) * tile), py = worldBounds.top + Math.round((c.y + .8) * tile);
          const fullMask = new Uint8Array(canvas.width * canvas.height); let body = 0, overlap = 0, retained = 0, outside = 0;
          for (let p = 3; p < mask.length; p += 4) if (mask[p]) {
            const x = (p - 3) / 4 % aw + px - ax, y = Math.floor((p - 3) / 4 / aw) + py - ay;
            check(x >= 0 && x < canvas.width && y >= 0 && y < canvas.height, `${size}/${action}: 端の本体/束の欠け`);
            const q = (y * canvas.width + x) * 4; fullMask[q / 4] = 1; body++;
            if (!samePixel(absent, ground, q)) overlap++;
            if (mask[p] === 255) for (let k = 0; k < 3; k++) if (combined[q + k] < mask[p - 3 + k] * .68 - 3
              || combined[q + k] > mask[p - 3 + k] * .68 + 255 * .32 + 3) retained++;
          }
          for (let p = 0; p < fullMask.length; p++) if (!fullMask[p] && samePixel(actorOnly, ground, p * 4) && !samePixel(combined, absent, p * 4)) outside++;
          check(body > 500 && overlap > 8 && retained === 0 && outside === 0, `${size}/${action}/${edge}: 実作業マスク・68%保持・領域外不変 (${overlap}/${retained}/${outside})`);
          check(equal(combined, render(w)), `${size}/${action}/${edge}: 遮蔽解除後復元`);
          const pose = { x: c.x + .25, y: c.y, moving: true }, moving = render(w, 480, pose);
          const walking = structuredClone(w); walking.character.action = c.carrying ? 'carry' : 'walk';
          check(equal(moving, render(walking, 480, pose)), `${size}/${action}: 補間中に作業姿勢が残る`);
          frames.push({ pixels: combined, label: `${action} ${edge ? 'edge' : 'covered'}`, point: c });
          visibility.push({ action, edge, body, overlap, retained, outside });
        }
        check(layers.size === 2 && invalid === 0, `${size}: Canvas2枚再利用/整数矩形`);
        const gallery = document.createElement('canvas'); gallery.width = 768; gallery.height = Math.ceil(frames.length / 4) * 188;
        const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height); g.font = '12px sans-serif';
        for (const [i, f] of frames.entries()) {
          ctx.putImageData(new ImageData(f.pixels, canvas.width, canvas.height), 0, 0); const x = i % 4 * 192, y = Math.floor(i / 4) * 188;
          g.fillStyle = '#39442c'; g.fillText(`${size} ${f.label}`, x + 3, y + 16);
          const sx = Math.max(0, Math.min(canvas.width - 64, worldBounds.left + Math.round((f.point.x + .5) * tile) - 32));
          const sy = Math.max(0, Math.min(canvas.height - 54, worldBounds.top + Math.round((f.point.y + .8) * tile) - 46));
          g.drawImage(canvas, sx, sy, 64, 54, x, y + 24, 192, 162);
        }
        scenes.push({ name: `nest-work-world-${size}`, data: gallery.toDataURL() });
        renderChecks.push({ size, draws, layers: layers.size, opaqueWorldChecks, bundleWorldChecks, visibility, beddingVisibility });
      } finally { document.createElement = originalCreate; }
    }
    return { failures, poses, episodes, renderChecks, actorDraws, scenes,
      scope: '制御配置・実stepWorldと実保存再開。全進捗の原形/束/時刻不変、通常compactの全画面再現と遮蔽。自然頻度・旧版対象外画素の比較は含めない。' };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { ...facts, scenes: facts.scenes.map(s => s.name) };
  await writeFile(resolve(output, 'nest-work-results.json'), `${JSON.stringify(result, null, 2)}\n`);
  assert.deepEqual(facts.failures, [], facts.failures.join('\n'));
  return result;
}
