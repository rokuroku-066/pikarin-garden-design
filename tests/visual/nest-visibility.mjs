import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 寝床の実画素と前後関係を対照画像から取り出し、近傍だけの透過を確かめる。 */
export async function nestVisibilityCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { PREVIOUS_WIDTH, PREVIOUS_HEIGHT } = await import('/src/core/config.js');
    const { createWorld } = await import('/src/simulation/world.js');
    const { loadPikarinSprites, drawPikarin } = await import('/src/rendering/pikarin.js');
    const storage = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [], invalid = [], contexts = new Set();
    const require = (condition, label) => { if (!condition && failures.length < 50) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const pixelEqual = (a, b, p) => [0, 1, 2, 3].every(c => a[p + c] === b[p + c]);
    const maskOf = (a, b) => {
      const mask = new Uint8Array(a.length / 4);
      for (let p = 0; p < a.length; p += 4) mask[p / 4] = Number(!pixelEqual(a, b, p));
      return mask;
    };
    const samplePixels = (mask, predicate) => {
      const found = [];
      for (let i = 0; i < mask.length; i++) if (mask[i] && predicate(i * 4)) found.push(i * 4);
      return found;
    };
    let recording = false, layers = 0;
    const prototype = CanvasRenderingContext2D.prototype, originals = {};
    const originalCreate = document.createElement.bind(document);
    document.createElement = (...args) => {
      if (recording && args[0] === 'canvas') layers++;
      return originalCreate(...args);
    };
    for (const name of ['fillRect', 'clearRect', 'drawImage', 'translate']) {
      originals[name] = prototype[name];
      prototype[name] = function (...args) {
        if (recording) {
          contexts.add(this);
          const values = name === 'drawImage' ? args.slice(1) : args;
          if (values.some(v => !Number.isInteger(v))
            || (name === 'fillRect' && (values[2] <= 0 || values[3] <= 0))) invalid.push({ name, values });
        }
        return originals[name].apply(this, args);
      };
    }
    try {
      for (const compact of [false, true]) {
        const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
        const place = { x: 15, y: 16 }, world = createWorld({ seed: '近くの寝床を見守る', season: 'spring' });
        const actor = { ...world.character, x: place.x - 2, y: place.y, facing: 'right', action: 'walk',
          intent: 'explore', target: null, path: [], carrying: null, materialKind: null, wetness: 0 };
        world.tick = 600; world.weather = 'sunny'; world.nest = null; world.character = null;
        world.trees = []; world.bushes = []; world.flowers = []; world.seeds = []; world.abandonedNests = [];
        for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false, moisture: 0.6,
          grass: 0.18, shade: 0, wear: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const renderer = createRenderer(canvas, { compact });
        layers = 0; let renders = 0, worldBounds;
        const canvasX = cellX => worldBounds.left + Math.round(cellX * tile);
        const canvasY = cellY => worldBounds.top + Math.round(cellY * tile);
        const render = (pose = null, actualWorld = world) => {
          const before = JSON.stringify(actualWorld), beforePose = JSON.stringify(pose);
          recording = true;
          try { worldBounds = renderer.render(actualWorld, 0, pose).worldBounds; } finally { recording = false; }
          require(worldBounds?.left === 24 && worldBounds?.top === 44
            && worldBounds.width === actualWorld.width * tile && worldBounds.height === actualWorld.height * tile
            && canvas.width === worldBounds.width + 48 && canvas.height === worldBounds.height + 50,
          `${size}: 世界原点/余白/実描画寸法`);
          require(before === JSON.stringify(actualWorld) && beforePose === JSON.stringify(pose), `${size}: 世界/乱数/poseの変更`);
          for (const context of contexts) require(!context.imageSmoothingEnabled && context.globalAlpha === 1
            && context.globalCompositeOperation === 'source-over' && context.getTransform().isIdentity,
          `${size}: Canvas状態の未復元`);
          renders++;
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        // Chromeの画像合成初回の丸め経路を厳密比較へ混ぜない。
        world.character = actor;
        for (let pass = 0; pass < 5; pass++) render();
        world.character = null;
        const ground = render();
        const maskCanvas = document.createElement('canvas'); maskCanvas.width = canvas.width; maskCanvas.height = canvas.height;
        const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
        const actorMask = pose => {
          maskCtx.clearRect(0, 0, canvas.width, canvas.height);
          const position = pose ?? actor;
          drawPikarin(maskCtx, canvasX(position.x + 0.5), canvasY(position.y + 0.8),
            { facing: actor.facing, action: pose?.moving ? 'walk' : actor.action, moving: pose?.moving,
              carrying: null, wetness: 0, visualTime: 0 });
          const pixels = maskCtx.getImageData(0, 0, canvas.width, canvas.height).data;
          return Uint8Array.from({ length: pixels.length / 4 }, (_, i) => pixels[i * 4 + 3] ? 1 : 0);
        };
        const tree = (id, x, y) => ({ id, x, y, shape: 5417 + id * 7, growth: 1, vitality: 1, exhaustion: 0, fruit: 3, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) });
        const bush = (id, x, y) => ({ id, x, y, shape: 8421, kind: 1, growth: 1, vitality: 1,
          reserve: 1, phase: 'bloom', progress: 0.4 });
        const distancePose = distance => ({ x: place.x - distance, y: place.y, moving: true });
        const distances = [3.25, 3, 2.75, 2.5, 2.25, 2];
        const masks = distances.map(d => actorMask(distancePose(d)));
        const occupied = Uint8Array.from(masks[0], (_, i) => Number(masks.some(mask => mask[i])));
        const materials = [];
        const gallery = (name, frames) => {
          const sheet = document.createElement('canvas'); sheet.width = 768; sheet.height = Math.ceil(frames.length / 4) * 156;
          const g = sheet.getContext('2d'); g.imageSmoothingEnabled = false;
          g.fillStyle = '#eef0e4'; g.fillRect(0, 0, sheet.width, sheet.height); g.font = '12px sans-serif';
          for (const [i, frame] of frames.entries()) {
            const x = (i % 4) * 192, y = Math.floor(i / 4) * 156;
            g.fillStyle = '#39442c'; g.fillText(frame.label, x + 5, y + 15);
            const source = document.createElement('canvas'); source.width = canvas.width; source.height = canvas.height;
            source.getContext('2d').putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
            g.drawImage(source, canvasX(place.x + 0.5) - 62, canvasY(place.y + 0.7) - 51,
              96, 65, x, y + 23, 192, 130);
          }
          scenes.push({ name: `${name}-${size}`, data: sheet.toDataURL() });
        };

        for (const amount of [0.48, 2.4]) {
          const nest = { ...place, leaves: amount, twigs: amount };
          world.character = null; world.trees = []; world.bushes = []; world.nest = nest;
          const clear = render(), nestMask = maskOf(ground, clear);
          require(nestMask.some(Boolean), `${size}/${amount}: 対照の寝床が空`);
          const frames = [{ label: `material ${amount} / clear`, pixels: clear }];
          // 奥行き境界の小数座標は、保存世界ではなく描画の前後判定だけのfixture。
          const depthFacts = [];
          for (const [relation, y] of [['behind', place.y - 0.25], ['equal', place.y], ['front', place.y + 1]]) {
            world.trees = [tree(1, place.x, y)]; world.nest = null;
            const plant = render(); world.nest = nest;
            const actual = render();
            const bark = samplePixels(nestMask, p => (plant[p] === 120 && plant[p + 1] === 107 && plant[p + 2] === 69)
              || (plant[p] === 161 && plant[p + 1] === 138 && plant[p + 2] === 84));
            require(bark.length > 0, `${size}/${amount}/${relation}: 奥行き比較に幹の実重なりがない`);
            require(bark.every(p => pixelEqual(actual, relation === 'behind' ? clear : plant, p)),
              `${size}/${amount}/${relation}: 寝床と植物の前後が違う`);
            depthFacts.push({ relation, opaqueOverlap: bark.length });
          }
          // 植物と寝床が同値深度で主役だけがその直後に来る時、寝床の再描画で透過を上書きしない。
          world.trees = [tree(1, place.x + 0.5, place.y)]; world.nest = null;
          const equalPlant = render(); world.nest = nest;
          const equalAbsent = render(); world.character = actor;
          const equalFocus = render(distancePose(2)); world.character = null;
          const equalSamples = samplePixels(nestMask, p => !occupied[p / 4] && pixelEqual(equalAbsent, equalPlant, p)
            && [0, 1, 2].some(c => Math.abs(clear[p + c] - equalAbsent[p + c]) >= 20));
          require(equalSamples.length >= 2, `${size}/${amount}: 同値深度の透過対照が不足 (${equalSamples.length})`);
          require(equalSamples.every(p => [0, 1, 2].every(c =>
            Math.abs(equalFocus[p + c] - (clear[p + c] * 0.68 + equalAbsent[p + c] * 0.32)) <= 2.1)),
          `${size}/${amount}: 主役の描画順で寝床を二重描画`);
          world.trees = [tree(1, place.x + 1, place.y + 1)]; world.nest = null;
          const plant = render(); world.nest = nest;
          const absent = render();
          const pixels = samplePixels(nestMask, p => !occupied[p / 4] && pixelEqual(absent, plant, p)
            && [0, 1, 2].some(c => Math.abs(clear[p + c] - absent[p + c]) >= 20));
          require(pixels.length >= 8, `${size}/${amount}: 主役外の遮られた寝床画素が不足 (${pixels.length})`);
          world.character = actor;
          const sequence = distances.map(distance => render(distancePose(distance)));
          for (let i = 0; i < distances.length; i++) {
            const distance = distances[i], intensity = Math.max(0, Math.min(1, 3 - distance));
            const actual = sequence[i]; let worst = 0;
            // 単木では同じ不透明寝床画素へ一様に強度がかかる。描画回数の多い中心だけ濃くしない。
            for (const p of pixels) for (const channel of [0, 1, 2]) {
              const expected = absent[p + channel] + (clear[p + channel] - absent[p + channel]) * 0.68 * intensity;
              worst = Math.max(worst, Math.abs(actual[p + channel] - expected));
            }
            require(worst <= 2.1, `${size}/${amount}/d${distance}: 寝床の一様な透過強度 (${worst.toFixed(2)})`);
            require(equal(actual, render(distancePose(distance))), `${size}/${amount}/d${distance}: 再描画が違う`);
            frames.push({ label: `distance ${distance}`, pixels: actual });
          }
          // 逆向きの補間でも履歴を持たず、出入りが同じ画素へ戻る。
          for (let i = distances.length - 1; i >= 0; i--) require(equal(sequence[i], render(distancePose(distances[i]))),
            `${size}/${amount}: 出入りの履歴で結果が変わる`);
          world.character = null;
          require(equal(absent, render()), `${size}/${amount}: 主役不在後も強調が残る`);
          world.character = actor;
          const nearPose = distancePose(2), focused = render(nearPose);
          world.nest = null; const without = render(nearPose); world.nest = nest;
          const bodyMask = actorMask(nearPose); let outside = 0;
          for (let p = 0; p < focused.length; p += 4) if (!nestMask[p / 4] && !bodyMask[p / 4]
            && !pixelEqual(focused, without, p)) outside++;
          require(outside === 0, `${size}/${amount}: 寝床/本体の実画素外が変化 (${outside})`);
          // 行動の変更だけでは寝床の見え方を切り替えない。姿勢が同じ歩行中で比較する。
          for (const intent of ['sleep', 'build', 'shelter', 'relocate']) {
            actor.intent = intent; actor.target = { ...place };
            require(equal(focused, render(nearPose)), `${size}/${amount}: ${intent}への目的変更で点滅`);
          }
          actor.intent = 'explore'; actor.target = null;
          materials.push({ amount, clear, nestMask, depthFacts, equalSamples: equalSamples.length, samples: pixels.length });
          gallery(`nest-visibility-material-${amount}`, frames);
        }

        // 木と茂みの多重遮蔽でも、下の寝床の色差を68%以上残す。
        world.trees = [tree(1, place.x + 1, place.y + 1), tree(2, place.x + 1, place.y + 2)];
        world.bushes = [bush(1, place.x + 1, place.y + 1)];
        const multi = [];
        for (const material of materials) {
          world.nest = { ...place, leaves: material.amount, twigs: material.amount }; world.character = null;
          const absent = render(); world.character = actor;
          const sequence = distances.map(distance => render(distancePose(distance)));
          multi.push({ absent, focused: sequence.at(-1), sequence });
        }
        let retained = 0, minimum = 1, multiOutside = 0, contrastEnergy = 0;
        const contributions = distances.map(() => 0);
        for (let p = 0; p < ground.length; p += 4) {
          if (occupied[p / 4] || !materials.every(m => m.nestMask[p / 4])
            || !pixelEqual(multi[0].absent, multi[1].absent, p)) continue;
          for (const channel of [0, 1, 2]) {
            const difference = materials[1].clear[p + channel] - materials[0].clear[p + channel];
            if (Math.abs(difference) < 20) continue;
            const contribution = (multi[1].focused[p + channel] - multi[0].focused[p + channel]) / difference;
            minimum = Math.min(minimum, contribution); retained++;
            contrastEnergy += difference * difference;
            for (let i = 0; i < distances.length; i++) contributions[i] += difference
              * (multi[1].sequence[i][p + channel] - multi[0].sequence[i][p + channel]);
            require(contribution >= 0.68 - 3 / Math.abs(difference) && contribution <= 1 + 3 / Math.abs(difference),
              `${size}: 多重遮蔽で寝床の色差を失う (${contribution.toFixed(3)})`);
          }
        }
        require(retained >= 8, `${size}: 多重遮蔽の色差対照が不足 (${retained})`);
        // 小さな色差の1階調丸めを集約し、nest自体の寄与が出入りに沿って連続的に増すことを測る。
        const weights = contributions.map(value => value / contrastEnergy);
        require(weights[0] === 0 && weights[1] === 0 && weights.at(-1) >= 0.67,
          `${size}: 多重遮蔽の遠方/近傍の寄与 (${weights.join(',')})`);
        require(weights.slice(2).every((value, i) => value > weights[i + 1] + 0.03),
          `${size}: 多重遮蔽の補間に停滞/逆転 (${weights.join(',')})`);
        world.nest = { ...place, leaves: 1, twigs: 1 };
        const nearPose = distancePose(2), focus = render(nearPose);
        world.nest = null; const noNest = render(nearPose);
        const bodyMask = actorMask(nearPose);
        for (let p = 0; p < focus.length; p += 4) if (!materials[1].nestMask[p / 4] && !bodyMask[p / 4]
          && !pixelEqual(focus, noNest, p)) multiOutside++;
        require(multiOutside === 0, `${size}: 多重遮蔽で実画素外が変化 (${multiOutside})`);
        gallery('nest-visibility-multiple', [
          { label: 'empty / absent', pixels: multi[0].absent }, { label: 'empty / near', pixels: multi[0].focused },
          { label: 'full / absent', pixels: multi[1].absent }, { label: 'full / near', pixels: multi[1].focused },
        ]);

        // 寝床だけにかかる植物が集合へ出入りしても、既存の主役の透過を急に変えない。
        // 3セル境界の両側でも本体の整数描画位置は同じである。
        world.nest = { ...place, leaves: 1, twigs: 1 };
        world.trees = [tree(1, place.x + 1, place.y + 1), tree(2, place.x + 3, place.y + 2)];
        world.bushes = [];
        const justOutside = render(distancePose(3.001)), justInside = render(distancePose(2.999));
        let boundaryDifference = 0;
        for (let p = 0; p < justInside.length; p++) boundaryDifference = Math.max(boundaryDifference, Math.abs(justInside[p] - justOutside[p]));
        require(boundaryDifference <= 2, `${size}: 距離3の微小境界で主役/寝床が跳ぶ (${boundaryDifference})`);

        // 材料量で寝床の粗い境界に木が出入りしても、主役側の透過率には波及させない。
        // 奥の小木は同値深度の寝床だけを遮り、前の成木は主役も遮る。
        const materialBody = [];
        for (const action of ['walk', 'sleep']) {
          actor.action = action; actor.x = place.x - (action === 'walk' ? 2 : 0);
          world.trees = [tree(1, place.x + 1, place.y + 1),
            { ...tree(2, place.x + 4, place.y), growth: compact ? 0.6 : 1 }];
          world.bushes = [];
          const pose = action === 'walk' ? distancePose(2) : null;
          const realBody = actorMask(pose);
          const pair = materials.map(({ amount }) => {
            world.nest = { ...place, leaves: amount, twigs: amount };
            return render(pose);
          });
          const plants = world.trees; world.trees = [];
          const clearBody = render(pose); world.trees = plants;
          let bodyPixels = 0, occludedPixels = 0, changed = 0;
          for (let p = 0; p < pair[0].length; p += 4) {
            if (!realBody[p / 4] || materials.some(m => m.nestMask[p / 4])) continue;
            bodyPixels++;
            if (!pixelEqual(clearBody, pair[1], p)) occludedPixels++;
            if (!pixelEqual(pair[0], pair[1], p)) changed++;
          }
          require(bodyPixels > 300 && occludedPixels > 5,
            `${size}/${action}: 寝床外の主役/遮蔽対照が不足 (${bodyPixels}/${occludedPixels})`);
          require(changed === 0, `${size}/${action}: 材料0/1で実寝床外の主役画素が変化 (${changed})`);
          materialBody.push({ action, bodyPixels, occludedPixels, changed });
        }
        actor.action = 'walk'; actor.x = place.x - 2;

        // 旧居と定着前の候補に、現役寝床の強調を波及させない。
        world.nest = { x: 30, y: 8, leaves: 1, twigs: 1 };
        world.abandonedNests = [{ ...place, leaves: 1, twigs: 1 }]; world.character = null;
        const abandoned = render(); world.character = actor; actor.intent = 'relocate'; actor.target = { ...place };
        const candidate = render(nearPose);
        let oldOutside = 0;
        // 主役の影・画素から十分離れた旧居右側だけを比較し、影色を透過と誤認しない。
        for (let p = 0; p < candidate.length; p += 4) {
          const x = p / 4 % canvas.width, y = Math.floor(p / 4 / canvas.width);
          if (x <= canvasX(place.x + 0.5) + 5 || x > canvasX(place.x + 0.5) + 18
            || Math.abs(y - canvasY(place.y + 0.7)) > 10 || bodyMask[p / 4]) continue;
          if (!pixelEqual(candidate, abandoned, p)) oldOutside++;
        }
        require(oldOutside === 0, `${size}: 旧居/未定着候補へ強調が波及 (${oldOutside})`);
        actor.intent = 'explore'; actor.target = null; world.abandonedNests = [];
        world.nest = { ...place, leaves: 1, twigs: 1 };
        // 同じ場所の主役が寝床に塗りつぶされないことと、前後を跨ぐ再利用を確認。
        actor.x = place.x; actor.y = place.y; actor.action = 'sleep';
        world.trees = []; world.bushes = [];
        const home = render(), sleepingMask = actorMask(null);
        world.nest = null; const homeWithout = render();
        require(samplePixels(sleepingMask, () => true).every(p => pixelEqual(home, homeWithout, p)),
          `${size}: 同じ場所の主役を寝床が覆う`);
        actor.action = 'walk'; actor.x = place.x - 2;
        world.nest = { ...place, leaves: 1, twigs: 1 };
        world.trees = [tree(1, place.x + 1, place.y)]; render(nearPose);
        world.trees[0].y = place.y - 0.25; render(nearPose);
        world.trees[0].y = place.y + 1; render(nearPose);
        const allocated = layers;
        const tiles = world.tiles.filter((_, i) =>
          i % world.width < PREVIOUS_WIDTH && Math.floor(i / world.width) < PREVIOUS_HEIGHT);
        render(nearPose, { ...world, width: PREVIOUS_WIDTH, height: PREVIOUS_HEIGHT, tiles });
        render(nearPose);
        require(layers === allocated && layers <= 2, `${size}: Canvasの再利用/サイズ変更 (${layers})`);

        // 新しい立ち位置の到着中だけ、既存の寝床の実画素補助を保つ。
        // targetだけを無効にした同姿勢を対照にし、立ち位置や本体の違いを透過効果へ混ぜない。
        const viewing = [];
        for (const [name, dx, dy, facing] of [['north', 0, -2, 'front'], ['west', -5, 0, 'right'], ['east', 5, 0, 'left']]) {
          const observed = createWorld({ seed: '少し離れた自宅を眺める', climate: 'mild', season: 'spring' });
          observed.tick = 600; observed.weather = 'sunny'; observed.flowers = []; observed.seeds = [];
          observed.deadwood = []; observed.abandonedNests = [];
          for (const cell of observed.tiles) Object.assign(cell, { terrain: 'land', shore: false, moisture: 0.5,
            grass: 0.18, shade: 0, wear: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
          Object.assign(observed.nest, { ...place, leaves: 2.4, twigs: 2.4, comfort: 1, dampExposure: 0 });
          const person = observed.character, x = place.x + dx, y = place.y + dy;
          Object.assign(person, { x, y, previousX: x, previousY: y, facing, action: 'inspect', intent: 'inspect',
            inspectKind: 'nest', inspectFlowerId: null, actionTicks: 7, target: { x, y }, path: [],
            carrying: null, carryingFrom: null, materialKind: null, wetness: 0 });
          observed.trees = [tree(0, place.x + 1, place.y + 1), tree(1, x + 1, y + 2)];
          observed.bushes = [bush(0, place.x + 1, place.y + 1)]; observed.nextTreeId = 2; observed.nextBushId = 1;
          const isolated = structuredClone(observed); isolated.character = null; isolated.trees = []; isolated.bushes = [];
          const bedding = render(null, isolated); isolated.nest = null;
          const nestInk = maskOf(bedding, render(null, isolated));
          const disabled = structuredClone(observed); disabled.character.target = null;
          const inactive = render(null, disabled), focused = render(null, observed);
          let changed = 0, outside = 0, bodyChanged = 0, bodyPixels = 0;
          maskCtx.clearRect(0, 0, canvas.width, canvas.height);
          drawPikarin(maskCtx, canvasX(x + 0.5), canvasY(y + 0.8),
            { facing, action: 'inspect', inspectKind: 'nest', actionTicks: 7, carrying: null, wetness: 0, visualTime: 0 });
          const body = maskCtx.getImageData(0, 0, canvas.width, canvas.height).data;
          for (let p = 0; p < focused.length; p += 4) {
            const different = !pixelEqual(inactive, focused, p);
            changed += Number(different); outside += Number(different && !nestInk[p / 4]);
            if (body[p + 3] === 255) { bodyPixels++; bodyChanged += Number(different); }
          }
          require(name === 'north' ? changed === 0 : changed > 8, `${size}/${name}: 新地点到着の透過差 (${changed})`);
          require(outside === 0 && bodyPixels > 1000 && bodyChanged === 0,
            `${size}/${name}: 本体/実寝床画素外へ透過が波及 (${outside}/${bodyChanged})`);
          require(equal(focused, render(null, observed)), `${size}/${name}: 到着中の再描画`);
          const data = new Map(), memory = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
          const saved = storage.saveWorld(observed, memory), loaded = storage.loadWorld(memory);
          require(saved.ok && loaded.world && loaded.source === 'primary', `${size}/${name}: 到着中の保存/読込`);
          if (loaded.world) require(JSON.stringify(loaded.world) === JSON.stringify(observed)
            && equal(focused, render(null, loaded.world)), `${size}/${name}: 再開後の世界/画像`);
          // 本体姿勢を両対照で揃え、経路/目的/補間による解除を全Canvasで確かめる。
          const releases = [];
          if (name === 'east') {
            for (const [label, alter, pose] of [
              ['walking', w => { w.character.action = 'walk'; }, null],
              ['completed', w => { w.character.action = 'rest'; w.character.inspectKind = null; }, null],
              ['interrupted', w => { w.character.intent = 'sleep'; }, null],
              ['path', w => { w.character.path = [{ x, y }]; }, null],
              ['interpolating', () => {}, { x: x - 0.25, y, moving: true }],
            ]) {
              const released = structuredClone(observed); alter(released);
              const noTarget = structuredClone(released); noTarget.character.target = null;
              require(equal(render(pose, released), render(pose, noTarget)), `${size}/${label}: 観察以外へ透過が残る`);
              releases.push(label);
            }
            require(equal(focused, render(null, observed)), `${size}: 解除後の再到着が元画素へ戻る`);
          }
          viewing.push({ name, changed, outside, bodyPixels, bodyChanged, saved: saved.ok && Boolean(loaded.world), releases });
        }
        require(layers === allocated && layers <= 2, `${size}: 到着補助も既存Canvas2枚を再利用 (${layers})`);
        checks.push({ size, renders, materials: materials.map(({ amount, samples, depthFacts, equalSamples }) =>
          ({ amount, samples, depthFacts, equalSamples })), multiSamples: retained,
        minimumPixelContribution: minimum, aggregateContributions: weights, multiOutside, oldOutside, boundaryDifference, materialBody, viewing, layers });
      }
    } finally {
      document.createElement = originalCreate;
      for (const [name, original] of Object.entries(originals)) prototype[name] = original;
    }
    require(invalid.length === 0, `整数座標/正の矩形に違反: ${JSON.stringify(invalid.slice(0, 3))}`);
    return { checks, failures, invalid, scenes };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const report = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'nest-visibility-results.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(facts.failures, [], '寝床の前後・近傍の透過・実画素保持・描画不変');
  return report;
}
