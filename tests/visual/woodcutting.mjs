// 計算27の手動fixture: 手動の木/倒木を作る時点で中立主枝を含める。保存直前の補正はしない。
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 条件を整えた世界から実際の選択・歩行・伐採・運搬・組込みを検証する。自然頻度とは区別する。 */
export async function woodcuttingCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { updateShade } = await import('/src/simulation/environment.js');
    const { updateNestComfort } = await import('/src/simulation/homes.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { createCharacterMotion } = await import('/src/rendering/motion.js');
    const { drawPikarin, loadPikarinSprites, PIKARIN_SIZE, PIKARIN_ANCHOR } = await import('/src/rendering/pikarin.js');
    const { describeAction } = await import('/src/ui/narrative.js');
    const { validateWorld, saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], scenes = [], episodes = [], renderChecks = [], samples = [], bodyFrames = [];
    const check = (ok, message) => { if (!ok && failures.length < 80) failures.push(message); };
    const equal = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
    const restored = world => {
      const items = new Map(), store = { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, String(value)) };
      const saved = saveWorld(world, store); check(saved.ok, '実保存成功');
      const loaded = loadWorld(store); check(loaded.world && !loaded.error, '実読込成功'); return loaded.world;
    };
    const aw = 96, ah = 88, ax = 48, ay = 64;
    const actorCanvas = document.createElement('canvas'); actorCanvas.width = aw; actorCanvas.height = ah;
    const bodyCanvas = document.createElement('canvas'); bodyCanvas.width = aw; bodyCanvas.height = ah;
    const ac = actorCanvas.getContext('2d', { willReadFrequently: true }), bc = bodyCanvas.getContext('2d', { willReadFrequently: true });
    ac.imageSmoothingEnabled = false; bc.imageSmoothingEnabled = false;
    let actorDraws = 0, invalid = 0, calls = [];
    const draw = ac.drawImage.bind(ac), fill = ac.fillRect.bind(ac);
    ac.drawImage = (...args) => {
      if (!args.slice(1).every(Number.isInteger)) invalid++;
      bc.save(); bc.setTransform(ac.getTransform()); bc.drawImage(...args); bc.restore(); return draw(...args);
    };
    ac.fillRect = (...args) => {
      if (!args.every(Number.isInteger) || args[2] <= 0 || args[3] <= 0) invalid++;
      calls.push({ args, color: ac.fillStyle }); return fill(...args);
    };
    const actor = options => {
      ac.clearRect(0, 0, aw, ah); bc.clearRect(0, 0, aw, ah); calls = [];
      const raw = JSON.stringify(options); drawPikarin(ac, ax, ay, Object.freeze(options)); actorDraws++;
      check(raw === JSON.stringify(options), '単独本体の入力不変');
      check(ac.getTransform().isIdentity && ac.globalAlpha === 1 && ac.globalCompositeOperation === 'source-over' && !ac.imageSmoothingEnabled, '本体Canvas状態復元');
      return { pixels: ac.getImageData(0, 0, aw, ah).data, body: bc.getImageData(0, 0, aw, ah).data, calls: [...calls] };
    };
    const bounds = pixels => {
      let left = aw, top = ah, right = -1, bottom = -1;
      for (let p = 3; p < pixels.length; p += 4) if (pixels[p]) {
        const x = (p - 3) / 4 % aw, y = Math.floor((p - 3) / 4 / aw);
        left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      return { left, top, right, bottom };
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
    // c9c6919の未変更原稿・従来斧を96×88pxへ描いたRGBAのSHA-256。
    // 旧隣接作業の外見を、新しい距離の導入で書き換えないための固定比較。
    const legacyFrames = {
      right: ['440cb69b5d1f1001be636b66defd4ac9900baf4a4a0f682eab88fa5202b1266c',
        '7c284d1c26fa69bd2501952614fc44857f9a4f624fdb43dc2afb959a6170462a',
        '56849c8cb49ab8da23096c049f7ef2905770bc29ba89779ea8d40ed466551a6d',
        'f317be2a737ca6cdee97d05a54c45a588a0f33e83c3262e7da04bb5d5a688e36',
        '122d2efd16ceb2fe87e72606f540b2e1dd513344b51bb6a303fe9704f1c240cb',
        '8f05335cc9bf11660e4b88d606cc3a771e9e56b0d2b8ef8b5fcc9cbd4f6de3e2'],
      left: ['4eba40856c1fce6e32a891a39affd63dcadab9029193ee604aa165623a0284e8',
        '2c2923c7039cf84e401c833a2d1bd860dc5fbc7eddf806c6526676ba3ce07d40',
        '99be173d89eac45c6c39a6652ed452705823d39b008c2c372bda3c4600ad9b01',
        'b10c3e1a5a9aade1ed513fed323fe447c69d9643fb7b9605c960d9fdb60b8f55',
        'd9f3bf9360fdac5dba4259387b19515fa7f72bf45eccc49e751e6ab4c642cb1d',
        '84194edc4173292cf3ad8cc6aa729e973651fae128bc6efd91f6a85bbcefa76f'],
    };
    check(PIKARIN_SIZE === 44 && PIKARIN_ANCHOR.x === 22 && PIKARIN_ANCHOR.y === 42, '44px・共通アンカー維持');
    for (const cutReach of [undefined, 24, 36]) for (const facing of ['right', 'left']) {
      const mode = cutReach === undefined ? 'legacy' : `reach-${cutReach}`;
      const idle = actor({ action: 'rest', facing, visualTime: 0 }), initial = bounds(idle.body), progress = [];
      for (let tick = 0; tick < 48; tick++) {
        const options = { action: 'chop', actionTicks: tick, facing, moving: false, carrying: null, materialKind: 'twig', cutReach, visualTime: 0 };
        const frame = actor(options), b = bounds(frame.body), total = bounds(frame.pixels);
        const dx = b.left - initial.left, dy = b.top - initial.top;
        check(equal(frame.body, translated(idle.body, dx, dy)) && Math.abs(dx) <= 1 && dy >= 0 && dy <= 1,
          `${facing}/${tick}: 原画本体と全身最大1px`);
        check((facing === 'right' ? dx >= 0 : dx <= 0) && b.left >= ax - 22 && b.right < ax + 22
          && b.top >= ay - 42 && b.bottom < ay + 2, `${mode}/${facing}/${tick}: 本体の向きと44px枠`);
        check(total.left >= 0 && total.right < aw && total.top >= 0 && total.bottom < ah,
          `${mode}/${facing}/${tick}: 外側の道具も検査Canvas内`);
        if (cutReach === undefined) for (const legacyReach of [8, 12]) {
          check(equal(frame.pixels, actor({ ...options, cutReach: legacyReach }).pixels), `${facing}/${tick}: 旧隣接斧の画素維持`);
        }
        if (cutReach === undefined && tick < 12 && tick % 2 === 0) {
          const digest = await crypto.subtle.digest('SHA-256', frame.pixels);
          const hash = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
          check(hash === legacyFrames[facing][tick / 2], `${facing}/${tick}: c9c6919の旧隣接画像と一致`);
        }
        if (cutReach && tick % 12 === 6) check(facing === 'right' ? total.right >= ax + cutReach - 2 : total.left <= ax - cutReach + 1,
          `${mode}/${facing}/${tick}: 刃が幹の近側まで届く`);
        check(frame.calls.some(c => c.color === '#a9b9ae') && !frame.calls.some(c => c.color === '#785b3f'), `${facing}/${tick}: 斧だけを所持表示`);
        check(equal(frame.pixels, actor({ ...options, visualTime: 1200 }).pixels), `${facing}/${tick}: 作業進捗は装飾時間に非依存`);
        check(equal(frame.pixels, actor(options).pixels), `${facing}/${tick}: 再描画一致`);
        if (tick >= 12) check(equal(frame.pixels, progress[tick % 12]), `${facing}/${tick}: 4回の作業周期`);
        progress.push(frame.pixels);
        if (tick < 12 && tick % 2 === 0) bodyFrames.push({ label: `${mode} ${facing} ${tick}`, pixels: frame.pixels });
      }
      check(new Set(progress.slice(0, 12).map(p => String(p))).size >= 4, `${facing}: 斧の振りが変化`);
      const moving = { action: 'chop', actionTicks: 7, facing, moving: true, carrying: null, cutReach, visualTime: 480 };
      check(equal(actor(moving).pixels, actor({ ...moving, action: 'walk' }).pixels), `${facing}: 移動中は斧と作業姿勢を消す`);
      check(actor({ ...moving, moving: false, action: 'rest' }).calls.length === 0, `${facing}: 中断後に斧を残さない`);
    }
    for (const cutReach of [undefined, 24, 36]) for (let tick = 0; tick < 48; tick++) {
      const right = actor({ action: 'chop', facing: 'right', actionTicks: tick, cutReach, visualTime: 0 }).pixels;
      const left = actor({ action: 'chop', facing: 'left', actionTicks: tick, cutReach, visualTime: 0 }).pixels;
      let mismatch = 0;
      for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) for (let k = 0; k < 4; k++) {
        if (right[(y * aw + x) * 4 + k] !== left[(y * aw + aw - x - 1) * 4 + k]) mismatch++;
      }
      check(mismatch === 0, `${cutReach}/${tick}: 斧を含む左右反転`);
    }
    check(invalid === 0, '本体と斧の整数矩形');

    function fixture(facing) {
      const w = createWorld({ seed: `木を伐る姿勢-${facing}`, season: 'spring' });
      w.tick = 601; w.weather = 'sunny'; w.weatherTicks = 1000;
      w.bushes = []; w.flowers = []; w.seeds = []; w.deadwood = []; w.abandonedNests = [];
      for (const tile of w.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: .2, moisture: .5, fertility: .4,
        shade: 0, wear: 0, visits: 0, footprints: 0, puddle: 0, litter: 0, twigs: 0 });
      const point = x => facing === 'right' ? x : 40 - x;
      w.trees = [
        { id: 0, x: point(13), y: 10, growth: .6, fruit: 0, vitality: .5, exhaustion: .9, shape: 5417, branches: [4, 0].map(direction => ({ parent: -1, direction, length: .6 })) },
        { id: 1, x: point(12), y: 8, growth: 1, fruit: 4, vitality: 1, exhaustion: 0, shape: 8471, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) },
        { id: 2, x: point(12), y: 12, growth: 1, fruit: 4, vitality: 1, exhaustion: 0, shape: 7841, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) },
      ];
      w.nextTreeId = 3;
      Object.assign(w.nest, { x: point(9), y: 10, leaves: .8, twigs: 0, repairs: 0, dampExposure: 0 }); updateNestComfort(w);
      Object.assign(w.character, { x: point(8), y: 10, previousX: point(8), previousY: 10, action: 'explore', intent: 'explore',
        target: null, path: [], actionTicks: 0, moveCooldown: 0, carrying: null, carryingFrom: null, materialKind: null,
        gatherSource: null, cutTarget: null, inspectKind: null, inspectFlowerId: null, hunger: 10, energy: 90, light: 90, wetness: 0,
        memory: [], experiences: [], lastDecisionTick: 0, lastLeisureTick: 601, lastBuildTick: 0 });
      updateShade(w); return w;
    }
    for (const facing of ['right', 'left']) {
      const w = fixture(facing), captures = new Map(), initialDeaths = w.stats.withered;
      let elapsed = 0, chopTicks = 0, fellAt = null, builtAt = null;
      while (elapsed < 220 && !builtAt) {
        const before = structuredClone(w); stepWorld(w); elapsed++;
        check(validateWorld(w).ok, `${facing}/${elapsed}: 実状態検査`);
        const c = w.character;
        if (before.character.action === 'chop') chopTicks++;
        const label = c.intent === 'chop' && c.action === 'walk' ? 'walking'
          : c.action === 'chop' && [0, 6, 24, 47].includes(c.actionTicks) ? `chop-${c.actionTicks}`
            : c.intent === 'build' && c.path.length ? 'carrying'
              : c.action === 'build' && [0, 12].includes(c.actionTicks) ? `build-${c.actionTicks}` : null;
        if (label && !captures.has(label)) captures.set(label, { elapsed, world: structuredClone(w) });
        if (c.action === 'chop') {
          check(c.x === c.target.x && c.y === c.target.y && c.y === c.cutTarget.y && Math.abs(c.x - c.cutTarget.x) === 3,
            `${facing}/${elapsed}: 水平3セルの実足場へ到着`);
          check(c.facing === facing && c.carrying === null && w.trees.some(t => t.id === 0) && w.deadwood.length === 0,
            `${facing}/${elapsed}: 作業中は生木と手ぶらを保つ`);
          check(describeAction(w) === '寝床の材料にする木を伐っています', '伐採の事実文言');
        }
        if (c.intent === 'chop' && c.action === 'walk') check(describeAction(w) === '寝床の枝を集めに、木のそばへ', '木へ向かう事実文言');
        if (w.stats.treesFelled > before.stats.treesFelled) {
          fellAt = elapsed;
          check(before.character.action === 'chop' && before.character.actionTicks === 47 && chopTicks === 48,
            `${facing}: 到着後ちょうど48tickで伐採`);
          check(!w.trees.some(t => t.id === 0) && w.deadwood.length === 1 && c.carrying === 'twig'
            && w.stats.withered === initialDeaths, `${facing}: 完了時だけ生木→倒木と実束、自然枯死は増やさない`);
          captures.set('felled', { elapsed, world: structuredClone(w) });
        }
        if (w.stats.nestBuilds > before.stats.nestBuilds) {
          builtAt = elapsed; check(before.character.carrying === 'twig' && c.carrying === null
            && w.nest.twigs - before.nest.twigs > .159, `${facing}: 実運搬した束だけを寝床へ組込む`);
          captures.set('completed', { elapsed, world: structuredClone(w) });
        }
      }
      check(fellAt && builtAt && ['walking', 'chop-0', 'chop-6', 'chop-24', 'chop-47', 'carrying', 'build-12', 'completed'].every(k => captures.has(k)),
        `${facing}: 歩行・伐採・運搬・組込みの全行程`);
      for (const label of ['walking', 'chop-24', 'carrying', 'build-12']) {
        const sample = captures.get(label); if (!sample) continue;
        const loaded = restored(sample.world); if (!loaded) continue;
        check(JSON.stringify(loaded) === JSON.stringify(sample.world), `${facing}/${label}: 保存直後の全状態一致`);
        stepWorld(loaded, elapsed - sample.elapsed); check(JSON.stringify(loaded) === JSON.stringify(w), `${facing}/${label}: 実再開終端一致`);
      }
      const mid = captures.get('chop-24');
      if (mid) {
        const aborted = structuredClone(mid.world); aborted.character.hunger = 60; stepWorld(aborted);
        check(aborted.character.action !== 'chop' && aborted.character.carrying === null && aborted.trees.some(t => t.id === 0)
          && aborted.stats.treesFelled === 0, `${facing}: 途中の身体優先では木と材料を変えない`);
        captures.set('aborted', { elapsed: null, world: aborted });
      }
      for (const [label, sample] of captures) samples.push({ facing, label, ...sample });
      episodes.push({ facing, elapsed, chopTicks, fellAt, builtAt, states: [...captures.keys()] });
    }
    const bodyGallery = document.createElement('canvas'); bodyGallery.width = 1008; bodyGallery.height = 6 * 144;
    const bg = bodyGallery.getContext('2d'); bg.imageSmoothingEnabled = false; bg.fillStyle = '#eef0e4'; bg.fillRect(0, 0, bodyGallery.width, bodyGallery.height); bg.font = '11px sans-serif';
    for (const [i, frame] of bodyFrames.entries()) {
      ac.putImageData(new ImageData(frame.pixels, aw, ah), 0, 0); const x = i % 6 * 168, y = Math.floor(i / 6) * 144;
      bg.fillStyle = '#39442c'; bg.fillText(frame.label, x + 2, y + 14); bg.drawImage(actorCanvas, ax - 42, ay - 50, 84, 60, x, y + 20, 168, 120);
    }
    scenes.push({ name: 'woodcutting-body', data: bodyGallery.toDataURL() });
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12, layers = new Set();
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact }), originalCreate = document.createElement.bind(document);
      let recording = false, draws = 0, worldBounds, badRect = 0, opaqueChecks = 0, edgeChecks = 0, gateChecks = 0, maskChecks = 0;
      document.createElement = (...args) => { const c = originalCreate(...args); if (recording && args[0] === 'canvas') layers.add(c); return c; };
      const rect = ctx.fillRect.bind(ctx); ctx.fillRect = (...args) => {
        if (!args.every(Number.isInteger) || args[2] <= 0 || args[3] <= 0) badRect++; return rect(...args);
      };
      const render = (world, time = 0, pose = null) => {
        const raw = JSON.stringify(world), rawPose = JSON.stringify(pose), rng = world.rngState;
        recording = true; try { ({ worldBounds } = renderer.render(world, time, pose)); draws++; } finally { recording = false; }
        check(raw === JSON.stringify(world) && rawPose === JSON.stringify(pose) && rng === world.rngState, `${size}: 世界/乱数/pose不変`);
        for (const c of [canvas, ...layers]) {
          const context = c.getContext('2d'); check(context.getTransform().isIdentity && context.globalAlpha === 1
            && context.globalCompositeOperation === 'source-over' && !context.imageSmoothingEnabled, `${size}: Canvas状態復元`);
        }
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const frames = [];
      try {
        if (samples.length) for (let i = 0; i < 5; i++) render(samples[0].world);
        for (const sample of samples) {
          const pixels = render(sample.world);
          check(equal(pixels, render(sample.world)), `${size}/${sample.facing}/${sample.label}: 全画面再描画一致`);
          // 対象木だけを残した診断描画で、実距離・進捗・斧・実束を独立した画素と照合する。
          const plain = structuredClone(sample.world); plain.trees = plain.trees.filter(t => t.id === plain.character.cutTarget?.id);
          plain.bushes = []; plain.flowers = []; plain.seeds = []; plain.nest = null;
          const single = actor({ ...sample.world.character, cutReach: sample.world.character.action === 'chop' ? 3 * tile : undefined,
            emotion: sample.label === 'completed' ? 'proud' : null,
            visualTime: 0, moving: sample.world.character.path.length > 0 });
          const isolated = render(plain), footX = worldBounds.left + Math.round((plain.character.x + .5) * tile);
          const footY = worldBounds.top + Math.round((plain.character.y + .8) * tile);
          let wrong = 0;
          for (let p = 3; p < single.pixels.length; p += 4) if (single.pixels[p] === 255) {
            const x = (p - 3) / 4 % aw + footX - ax, y = Math.floor((p - 3) / 4 / aw) + footY - ay;
            const target = (y * canvas.width + x) * 4;
            if ([0, 1, 2].some(k => single.pixels[p - 3 + k] !== isolated[target + k])) wrong++;
            opaqueChecks++;
          }
          check(wrong === 0, `${size}/${sample.facing}/${sample.label}: 世界内の本体/道具/実束のRGB (${wrong})`);
          if (sample.label === 'chop-24') {
            const loaded = restored(sample.world); if (loaded) check(equal(pixels, render(loaded)), `${size}: 実保存後画像一致`);
            const movingPose = { x: sample.world.character.x - .25, y: sample.world.character.y, moving: true };
            const walking = structuredClone(sample.world); walking.character.action = 'walk';
            check(equal(render(sample.world, 480, movingPose), render(walking, 480, movingPose)), `${size}: 補間中は作業姿勢を消す`);
            const motion = createCharacterMotion(); motion.sample(sample.world, 0); motion.reset();
            const pose = motion.sample(sample.world, 500);
            check(!pose.moving && equal(pixels, render(sample.world, 0, pose)), `${size}: reset後の作業姿勢復元`);
            check(equal(pixels, render(sample.world, 0, motion.sample(sample.world, 600, true))), `${size}: 動き低減でも保存tickの作業姿勢`);
          }
          if (['walking', 'chop-0', 'chop-6', 'chop-47', 'felled', 'build-12', 'completed', 'aborted'].includes(sample.label)) {
            frames.push({ pixels, label: `${sample.facing} ${sample.label}`, point: sample.world.character });
          }
        }
        // 最終歩行と到着後の木向きが逆になる実選択。補間終了は同じtickでも反映する。
        for (const facing of ['right', 'left']) {
          const w = fixture(facing), c = w.character, fromX = facing === 'right' ? 11 : 29;
          const walkingFacing = facing === 'right' ? 'left' : 'right';
          // 到着補間を分離して測る。新しい手入れは直前に終えた条件にし、伐採の実選択を使う。
          Object.assign(c, { x: fromX, previousX: fromX, facing: walkingFacing, lastNestWorkTick: w.tick });
          const motion = createCharacterMotion(); motion.sample(w, 0);
          stepWorld(w); motion.sample(w, 250); stepWorld(w);
          check(c.action === 'chop' && c.facing === facing, `${size}/${facing}: 逆向きの最終歩行から実作業へ到着`);
          const raw = JSON.stringify(w), poses = [0, .5, .999, 1].map(progress => motion.sample(w, 500 + 750 * progress));
          for (const [index, pose] of poses.entries()) {
            const moving = index < 3, expected = structuredClone(w);
            expected.character.facing = moving ? walkingFacing : facing;
            const referencePose = { x: pose.x, y: pose.y, moving: pose.moving };
            const pixels = render(w, 0, pose), reference = render(expected, 0, referencePose);
            check(pose.moving === moving && pose.facing === expected.character.facing && equal(pixels, reference),
              `${size}/${facing}/${index}: 本体と遮蔽マスクは歩行方向、終了後だけ木向き`);
            check(describeAction(w, pose) === (moving ? '寝床の枝を集めに、木のそばへ' : '寝床の材料にする木を伐っています'),
              `${size}/${facing}/${index}: 同tickの補間終了で行動文も作業へ切替`);
            if (moving) {
              const walking = structuredClone(expected); walking.character.action = 'walk';
              check(equal(pixels, render(walking, 0, referencePose)), `${size}/${facing}/${index}: 到着前に斧を出さない`);
            } else check(equal(pixels, render(w)), `${size}/${facing}: 到着後の保存済み作業姿勢へ復帰`);
          }
          check(JSON.stringify(w) === raw, `${size}/${facing}: 最後の一歩の描画で世界/乱数不変`);
          const loaded = restored(w), resumed = createCharacterMotion();
          if (loaded) check(equal(render(w), render(loaded, 0, resumed.sample(loaded, 1000))), `${size}/${facing}: 到着保存の再開では歩行を作らない`);
        }
        const hit = samples.find(s => s.facing === 'right' && s.label === 'chop-6');
        if (hit) {
          // 旧1セルや失効した対象は長い斧へ変えない。比較側だけ対象を解除し、現行の木の輪郭は揃える。
          const invalidTargets = [
            ['old-adjacent', w => { const c = w.character; c.x = c.cutTarget.x - 1; c.target.x = c.x; }],
            ['missing-tree', w => { w.trees = w.trees.filter(t => t.id !== w.character.cutTarget.id); }],
            ['wrong-id', w => { w.character.cutTarget.id = 999; }],
            ['wrong-y', w => { w.character.cutTarget.y++; }],
            ['two-cells', w => { const c = w.character; c.x++; c.target.x = c.x; }],
            ['not-arrived', w => { w.character.target.x++; }],
            ['path-remains', w => { const c = w.character; c.path = [{ x: c.x + 1, y: c.y }]; }],
            ['facing-away', w => { w.character.facing = 'left'; }],
            ['other-intent', w => { w.character.intent = 'build'; }],
          ];
          for (const [label, change] of invalidTargets) {
            const w = structuredClone(hit.world); change(w);
            const previous = structuredClone(w); previous.character.cutTarget = null;
            check(equal(render(w), render(previous)), `${size}/${label}: 新斧の適用条件外は旧描画`); gateChecks++;
          }
          // 木と足場を上下左右の端へ配置する制御診断。実原画と斧の全画素でclipを検出する。
          for (const facing of ['left', 'right']) for (const row of [0, hit.world.height - 1]) for (const actionTicks of [0, 2, 4, 6, 8, 10]) {
            const w = structuredClone(hit.world), c = w.character;
            const tree = w.trees.find(t => t.id === c.cutTarget.id);
            tree.x = facing === 'left' ? 0 : w.width - 1; tree.y = row;
            Object.assign(c, { x: tree.x + (facing === 'left' ? 3 : -3), y: row, facing, actionTicks });
            c.previousX = c.x; c.previousY = c.y; c.target = { x: c.x, y: c.y }; c.cutTarget = { id: tree.id, x: tree.x, y: tree.y };
            w.trees = [tree]; w.bushes = []; w.flowers = []; w.seeds = []; w.nest = null;
            const pixels = render(w), single = actor({ ...c, cutReach: 3 * tile, visualTime: 0 });
            const footX = worldBounds.left + Math.round((c.x + .5) * tile), footY = worldBounds.top + Math.round((c.y + .8) * tile);
            let wrong = 0, clipped = 0;
            for (let p = 3; p < single.pixels.length; p += 4) if (single.pixels[p] === 255) {
              const x = (p - 3) / 4 % aw + footX - ax, y = Math.floor((p - 3) / 4 / aw) + footY - ay;
              if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) { clipped++; continue; }
              const q = (y * canvas.width + x) * 4;
              if ([0, 1, 2].some(k => single.pixels[p - 3 + k] !== pixels[q + k])) wrong++;
            }
            check(wrong === 0 && clipped === 0, `${size}/${facing}/${row}/${actionTicks}: 端の本体・斧を全画素保持 (${wrong}/${clipped})`); edgeChecks++;
          }
          for (const facing of ['left', 'right']) {
            const w = structuredClone(samples.find(s => s.facing === facing && s.label === 'chop-6').world), c = w.character;
            const target = w.trees.find(t => t.id === c.cutTarget.id), direction = facing === 'right' ? 1 : -1;
            // compactでは44pxの本体外へ出る斧先に合わせ、前景の木も1セル外へ置く。
            const foreground = { ...target, id: 99, x: c.x + direction * (compact ? 3 : 2), y: c.y + 1, growth: 1, vitality: 1, fruit: 0, shape: 5417, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) };
            w.trees = [target, foreground]; w.bushes = []; w.flowers = []; w.seeds = []; w.nest = null;
            const full = render(w), bare = structuredClone(w); bare.character = null;
            const plants = render(bare), noFront = structuredClone(w); noFront.trees = [target];
            const actorOnly = render(noFront); noFront.character = null;
            const background = render(noFront), single = actor({ ...c, cutReach: 3 * tile, visualTime: 0 });
            const footX = worldBounds.left + Math.round((c.x + .5) * tile), footY = worldBounds.top + Math.round((c.y + .8) * tile);
            let toolCovered = 0, wrong = 0, untouched = 0;
            for (let p = 3; p < single.pixels.length; p += 4) {
              const sx = (p - 3) / 4 % aw, sy = Math.floor((p - 3) / 4 / aw);
              const x = sx + footX - ax, y = sy + footY - ay, q = (y * canvas.width + x) * 4;
              if (y >= footY - 2 || [0, 1, 2].every(k => plants[q + k] === background[q + k])) continue;
              if (single.pixels[p] === 255 && (sx < ax - 22 || sx >= ax + 22)) {
                toolCovered++;
                if ([0, 1, 2].some(k => Math.abs(full[q + k] - (actorOnly[q + k] * .68 + plants[q + k] * .32)) > 3)) wrong++;
              } else if (single.pixels[p] === 0 && y < footY - 6) {
                untouched++;
                if ([0, 1, 2].some(k => full[q + k] !== plants[q + k])) wrong++;
              }
            }
            check(toolCovered > 0 && untouched > 0 && wrong === 0,
              `${size}/${facing}: 外側斧の局所透過と道具外の植物保持 (${toolCovered}/${untouched}/${wrong})`); maskChecks++;
          }
        }
        check(layers.size === 2 && badRect === 0, `${size}: 既存Canvas2枚再利用・整数矩形`);
        const gallery = document.createElement('canvas'); gallery.width = 768; gallery.height = Math.ceil(frames.length / 4) * 188;
        const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height); g.font = '12px sans-serif';
        for (const [i, frame] of frames.entries()) {
          ctx.putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0); const x = i % 4 * 192, y = Math.floor(i / 4) * 188;
          g.fillStyle = '#39442c'; g.fillText(`${size} ${frame.label}`, x + 3, y + 16);
          const sx = Math.max(0, Math.min(canvas.width - 96, worldBounds.left + Math.round((frame.point.x + .5) * tile) - 48));
          const sy = Math.max(0, Math.min(canvas.height - 72, worldBounds.top + Math.round((frame.point.y + .8) * tile) - 56));
          g.drawImage(canvas, sx, sy, 96, 72, x, y + 24, 192, 144);
        }
        scenes.push({ name: `woodcutting-world-${size}`, data: gallery.toDataURL() });
        renderChecks.push({ size, draws, layers: layers.size, opaqueChecks, edgeChecks, gateChecks, maskChecks });
      } finally { document.createElement = originalCreate; }
    }
    return { failures, episodes, renderChecks, actorDraws, scenes,
      scope: '制御配置からの実選択・実48tickと保存再開。両方向の本体・斧・通常/compact。自然頻度と長期性能は含めない。' };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'woodcutting-results.json'), `${JSON.stringify(result, null, 2)}\n`);
  assert.deepEqual(facts.failures, [], facts.failures.join('\n'));
  return result;
}
