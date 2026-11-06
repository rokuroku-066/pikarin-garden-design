// 計算27の手動fixture: 手動の木/倒木を作る時点で中立主枝を含める。保存直前の補正はしない。
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 制御配置の実花画素を使い、観察対象の局所補助と他主体の優先を確認する。 */
export async function flowerFocusCase(page, output) {
  const facts = await page.evaluate(async () => {
    const [{ createWorld }, { createRenderer }, { loadPikarinSprites, drawPikarin }, storage] = await Promise.all([
      import('/src/simulation/world.js'), import('/src/rendering/renderer.js'),
      import('/src/rendering/pikarin.js'), import('/src/persistence/storage.js')]);
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [], place = { x: 18, y: 16 };
    const require = (ok, label) => { if (!ok && failures.length < 80) failures.push(label); };
    const clone = structuredClone, equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const same = (a, b, p) => [0, 1, 2, 3].every(c => a[p + c] === b[p + c]);
    const changes = (a, b) => { const result = []; for (let p = 0; p < a.length; p += 4) if (!same(a, b, p)) result.push(p); return result; };
    const memory = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }; };
    function fixture(phase = 'bloom') {
      const w = createWorld({ seed: '眺める小花の向こうの葉', climate: 'mild', season: 'spring' });
      w.tick = 600; w.weather = 'sunny'; w.trees = []; w.bushes = []; w.seeds = []; w.deadwood = []; w.abandonedNests = [];
      w.flowers = [{ id: 0, ...place, kind: 1, phase, progress: 0.7, vitality: 1, reserve: 1, lightReserve: 0 },
        { id: 1, x: 20, y: 16, kind: 2, phase: 'bloom', progress: 0.5, vitality: 1, reserve: 1, lightReserve: 0 }];
      w.nextFlowerId = 2; w.nextTreeId = 8; w.nextBushId = 2;
      for (const cell of w.tiles) Object.assign(cell, { terrain: 'land', shore: false, moisture: 0.5,
        fertility: 0.6, grass: 0, shade: 0, wear: 0, visits: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
      Object.assign(w.nest, { x: 4, y: 4, leaves: 1, twigs: 1, comfort: 0.8, dampExposure: 0 });
      Object.assign(w.character, { x: 15, y: 16, previousX: 15, previousY: 16, facing: 'right', action: 'inspect', intent: 'inspect',
        inspectKind: 'flower', inspectFlowerId: 0, target: { x: 15, y: 16 }, path: [], actionTicks: 7, moveCooldown: 0,
        carrying: null, carryingFrom: null, materialKind: null, hunger: 20, energy: 90, light: 90, wetness: 0, memory: [], experiences: [] });
      return w;
    }
    const tree = (id, x, y) => ({ id, x, y, shape: 5417 + id, growth: 1, vitality: 1, exhaustion: 0.2, fruit: 2, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) });
    const bush = (id, x, y) => ({ id, x, y, shape: 8421 + id, kind: 2, growth: 1,
      vitality: 1, reserve: 1, phase: 'dormant', progress: 0 });
    function cover(w, kind) {
      if (kind !== 'bush') w.trees = [tree(0, place.x, place.y + 1), tree(1, place.x + 1, place.y + 2)];
      if (kind !== 'tree') w.bushes = [bush(0, place.x, place.y + 1)];
      return w;
    }
    const originalCreate = document.createElement.bind(document), prototype = CanvasRenderingContext2D.prototype, originals = {};
    let recording = false, layers = [], invalid = [];
    document.createElement = (...args) => { const element = originalCreate(...args); if (recording && args[0] === 'canvas') layers.push(element); return element; };
    for (const name of ['fillRect', 'clearRect', 'drawImage', 'translate']) {
      originals[name] = prototype[name];
      prototype[name] = function (...args) {
        if (recording) {
          const numbers = name === 'drawImage' ? args.slice(1) : args;
          if (numbers.some(v => !Number.isInteger(v)) || (name === 'fillRect' && (numbers[2] <= 0 || numbers[3] <= 0))) invalid.push({ name, numbers });
        }
        return originals[name].apply(this, args);
      };
    }
    try {
      for (const compact of [false, true]) {
        const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const renderer = createRenderer(canvas, { compact }); layers = []; invalid = []; let renders = 0, worldBounds;
        const render = (w, time = 0, pose = null) => {
          const raw = JSON.stringify(w), rawPose = JSON.stringify(pose); recording = true; let result;
          try { result = renderer.render(w, time, pose); } finally { recording = false; }
          renders++;
          worldBounds = result.worldBounds;
          require(worldBounds?.left === 24 && worldBounds?.top === 44
            && worldBounds.width === w.width * tile && worldBounds.height === w.height * tile, `${size}: 世界の描画原点/寸法`);
          require(JSON.stringify(w) === raw && JSON.stringify(pose) === rawPose, `${size}: 世界/RNG/pose変更`);
          require(!ctx.imageSmoothingEnabled && ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over' && ctx.getTransform().isIdentity, `${size}: Canvas状態`);
          if (result.characterBounds) require(result.characterBounds.width === 44 && Object.values(result.characterBounds).every(Number.isInteger), `${size}: 本体寸法/整数位置`);
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const withoutFocus = w => { const copy = clone(w); copy.character.inspectFlowerId = null; return copy; };
        const support = (w, time, id = 0) => {
          const isolated = clone(w); isolated.character = null; isolated.nest = null; isolated.trees = []; isolated.bushes = [];
          const flower = render(isolated, time); isolated.flowers = isolated.flowers.filter(f => f.id !== id);
          return new Set(changes(flower, render(isolated, time)));
        };
        const gallery = (name, frames) => {
          const image = document.createElement('canvas'); image.width = 1152; image.height = Math.ceil(frames.length / 4) * 218;
          const g = image.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#edf0e5'; g.fillRect(0, 0, image.width, image.height); g.font = '12px sans-serif';
          const source = document.createElement('canvas'); source.width = canvas.width; source.height = canvas.height; const s = source.getContext('2d');
          for (const [i, frame] of frames.entries()) {
            const x = i % 4 * 288, y = Math.floor(i / 4) * 218; g.fillStyle = '#34452c'; g.fillText(frame.label, x + 4, y + 16);
            s.putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
            g.drawImage(source, worldBounds.left + Math.round((place.x + 0.5) * tile) - 48,
              worldBounds.top + Math.round((place.y + 0.7) * tile) - 48, 96, 64, x, y + 24, 288, 192);
          }
          scenes.push({ name: `${name}-${size}`, data: image.toDataURL() });
        };
        // Chrome初回の画像合成/readbackを、固定入力の厳密比較へ混ぜない。
        for (let i = 0; i < 5; i++) render(fixture());
        for (const phase of ['bud', 'bloom']) {
          const frames = [];
          for (const kind of ['tree', 'bush', 'mixed']) for (const time of [0, 1200]) {
            const w = cover(fixture(phase), kind); if (time) w.weather = 'rain';
            const label = `${size}/${phase}/${kind}/${time}`, mask = support(w, time), reference = render(withoutFocus(w), time), focused = render(w, time);
            const absent = withoutFocus(w); absent.flowers = absent.flowers.filter(f => f.id !== 0); const noFlower = render(absent, time);
            const clear = clone(w); clear.trees = []; clear.bushes = []; const unobscured = render(clear, time);
            const delta = changes(focused, reference), outside = delta.filter(p => !mask.has(p));
            const before = [...mask].filter(p => !same(reference, noFlower, p)).length, after = [...mask].filter(p => !same(focused, noFlower, p)).length;
            const error = pixels => [...mask].reduce((sum, p) => sum + [0, 1, 2].reduce((n, c) => n + Math.abs(pixels[p + c] - unobscured[p + c]), 0), 0);
            require(mask.size >= 10 && delta.length > 0 && outside.length === 0, `${label}: 実花外へ変更/補助なし (${delta.length}/${outside.length})`);
            require(after > before && error(focused) < error(reference), `${label}: 対象の寄与/元の花色が回復しない (${before}/${after})`);
            require(equal(focused, render(w, time)), `${label}: 再描画差`);
            require(equal(reference, render(withoutFocus(w), time)), `${label}: 解除後に旧画素へ戻らない`);
            const cache = memory(); require(storage.validateWorld(w).ok && storage.saveWorld(w, cache).ok, `${label}: 制御保存失敗`);
            const loaded = storage.loadWorld(cache); require(Boolean(loaded.world) && equal(focused, render(loaded.world, time)), `${label}: 保存再開差`);
            checks.push({ size, phase, kind, time, flowerPixels: mask.size, changed: delta.length, outside: outside.length, before, after });
            if (!time) frames.push({ label: `${phase}/${kind} ID=null`, pixels: reference }, { label: 'focus', pixels: focused }, { label: 'no target flower', pixels: noFlower }, { label: 'no covering plants', pixels: unobscured });
          }
          gallery(`flower-focus-${phase}`, frames);
        }
        // 状態不成立のときは、姿勢も地形も同じID=null参照と全画素一致する。
        const invalidCases = [
          ['already-visible', w => { w.trees = []; w.bushes = []; }],
          ['walking', w => { w.character.action = 'walk'; w.character.path = [{ x: 16, y: 16 }]; }],
          ['unarrived-path', w => { w.character.path = [{ x: 16, y: 16 }]; }],
          ['no-target', w => { w.character.target = null; }],
          ['target-away', w => { w.character.target = { x: 16, y: 16 }; }],
          ['other-intent', w => { w.character.intent = 'explore'; }],
          ['other-kind', w => { w.character.inspectKind = 'water'; }],
          ['missing-id', w => { w.character.inspectFlowerId = 99; }],
          ['removed', w => { w.flowers = w.flowers.filter(f => f.id !== 0); }],
          ...['sprout', 'seed', 'dormant'].map(phase => [phase, w => { w.flowers[0].phase = phase; }]),
          ['distant', w => { w.character.x = 12; w.character.previousX = 12; w.character.target.x = 12; }],
        ];
        for (const [name, change] of invalidCases) {
          const w = cover(fixture(), 'mixed'); change(w);
          require(equal(render(w, 1200), render(withoutFocus(w), 1200)), `${size}/${name}: 無効対象の旧画素差`);
        }
        const moving = cover(fixture(), 'mixed'), pose = { x: 15.5, y: 16, moving: true };
        require(equal(render(moving, 1200, pose), render(withoutFocus(moving), 1200, pose)), `${size}: 歩行補間中の補助`);
        const still = { x: 15, y: 16, moving: false };
        require(equal(render(moving, 0, still), render(moving)), `${size}: 静止poseで相違`);
        // 主役と寝床が花に重なる実画素では、花用の強度で色を変えてはいけない。
        const priorityFrames = [];
        for (const name of ['actor', 'nest', 'both', 'equal-depth']) {
          const w = cover(fixture(), 'mixed');
          if (name !== 'nest') Object.assign(w.character, { x: 18, y: 17, previousX: 18, previousY: 17, facing: 'back', target: { x: 18, y: 17 } });
          else Object.assign(w.character, { x: 18, y: 15, previousX: 18, previousY: 15, facing: 'front', target: { x: 18, y: 15 } });
          if (name !== 'actor') Object.assign(w.nest, place);
          if (name === 'equal-depth') w.trees[0].y = place.y;
          const mask = support(w, 1200), reference = render(withoutFocus(w), 1200), focused = render(w, 1200);
          const ink = document.createElement('canvas'); ink.width = canvas.width; ink.height = canvas.height; const k = ink.getContext('2d');
          drawPikarin(k, worldBounds.left + Math.round((w.character.x + .5) * tile),
            worldBounds.top + Math.round((w.character.y + .8) * tile),
            { facing: w.character.facing, action: 'inspect', inspectKind: 'flower', visualTime: 1200, wetness: 0 });
          const actorInk = k.getImageData(0, 0, ink.width, ink.height).data;
          const bare = clone(w); bare.character = null; bare.trees = []; bare.bushes = []; bare.flowers = [];
          const nestInk = render(bare, 1200); bare.nest = null; const ground = render(bare, 1200);
          const actorOverlap = [...mask].filter(p => actorInk[p + 3] === 255), nestOverlap = [...mask].filter(p => !same(nestInk, ground, p));
          const protectedPixels = [...new Set([...actorOverlap, ...nestOverlap])];
          require(protectedPixels.length > 0 && protectedPixels.every(p => same(focused, reference, p)), `${size}/${name}: 花内の主役/寝床色を変更`);
          if (name === 'actor') require(actorOverlap.length > 0, `${size}: 主役重複fixtureが空`);
          if (name === 'nest') require(nestOverlap.length > 0, `${size}: 寝床重複fixtureが空`);
          require(changes(focused, reference).every(p => mask.has(p)), `${size}/${name}: 花外の画素差`);
          priorityFrames.push({ label: `${name} ID=null`, pixels: reference }, { label: `${name} focus`, pixels: focused });
          checks.push({ size, priority: name, actorOverlap: actorOverlap.length, nestOverlap: nestOverlap.length, protectedPixels: protectedPixels.length });
        }
        gallery('flower-focus-priority', priorityFrames);
        // 花より後に描く別株/新芽を、観察対象の一部として薄くしない。
        for (const foreground of ['later-flower', 'seedling']) {
          const w = fixture(); w.flowers = [{ ...w.flowers[0], id: 18, x: 9, y: 9 }]; w.nextFlowerId = 20;
          Object.assign(w.character, { x: 6, y: 9, previousX: 6, previousY: 9, target: { x: 6, y: 9 }, inspectFlowerId: 18 });
          w.trees = [tree(0, 9, 10)]; w.bushes = [];
          if (foreground === 'later-flower') w.flowers.push({ ...w.flowers[0], id: 19, x: 10, kind: 2 });
          else w.seeds = [{ x: 9, y: 9, age: 0 }];
          const isolated = clone(w); isolated.character = null; isolated.nest = null; isolated.trees = [];
          // 対象単独の形と、後描き主体単独の形を別々の画像から採る。
          const onlyTarget = clone(isolated); onlyTarget.flowers = onlyTarget.flowers.filter(f => f.id === 18); onlyTarget.seeds = [];
          const targetMask = support(onlyTarget, 0, 18);
          isolated.flowers = isolated.flowers.filter(f => f.id !== 18);
          const laterPixels = render(isolated), empty = clone(isolated); empty.flowers = []; empty.seeds = [];
          const laterMask = new Set(changes(laterPixels, render(empty))), overlap = [...targetMask].filter(p => laterMask.has(p));
          const reference = render(withoutFocus(w)), focused = render(w), delta = changes(focused, reference);
          if (compact || foreground === 'seedling') require(overlap.length > 0, `${size}/${foreground}: 後描き主体との重複fixtureが空`);
          require(overlap.every(p => same(focused, reference, p)), `${size}/${foreground}: 後描き他株/新芽の色を変更`);
          require(delta.length > 0 && delta.every(p => targetMask.has(p) && !laterMask.has(p)), `${size}/${foreground}: 対象以外へ補助/対象も補助されない`);
          checks.push({ size, foreground, overlap: overlap.length, changed: delta.length });
        }
        const edge = cover(fixture(), 'mixed'); edge.flowers[0].x = 0; edge.flowers[0].y = 0;
        Object.assign(edge.character, { x: 3, y: 0, previousX: 3, previousY: 0, target: { x: 3, y: 0 }, facing: 'left' });
        edge.trees = [tree(0, 0, 1)]; edge.bushes = [];
        const edgeMask = support(edge, 1200), edgeReference = render(withoutFocus(edge), 1200), edgePixels = render(edge, 1200);
        require(changes(edgePixels, edgeReference).every(p => edgeMask.has(p)), `${size}: 地図端の実花外へ変更`);
        const identities = [...layers]; for (let i = 0; i < 3; i++) render(moving, i * 1200);
        require(layers.length === 2 && identities.length === 2 && layers.every((layer, i) => layer === identities[i]), `${size}: 遮蔽Canvas2枚の再利用`);
        require(invalid.length === 0, `${size}: 非整数描画 ${JSON.stringify(invalid.slice(0, 2))}`);
        checks.push({ size, renders, invalidCases: invalidCases.length + 1, layers: layers.length, invalidRectangles: invalid.length });
      }
    } finally { document.createElement = originalCreate; for (const [name, original] of Object.entries(originals)) prototype[name] = original; }
    return { failures, checks, scenes };
  });
  await mkdir(output, { recursive: true });
  for (const s of facts.scenes) await writeFile(resolve(output, `${s.name}.png`), Buffer.from(s.data.split(',')[1], 'base64'));
  const report = { ...facts, scenes: facts.scenes.map(s => s.name) };
  await writeFile(resolve(output, 'flower-focus-results.json'), `${JSON.stringify(report, null, 2)}\n`);
  assert.deepEqual(facts.failures, [], facts.failures.join('\n'));
  return { checks: facts.checks, screenshots: report.scenes };
}
