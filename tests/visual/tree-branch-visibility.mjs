import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 木の実画素が同じ微小枝で、別の木の透過率まで変わった6配置の回帰。 */
export async function treeBranchVisibilityCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { validateWorld, saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    const { leaveDeadwood } = await import('/src/simulation/deadwood.js');
    await loadPikarinSprites();
    const failures = [], checks = [], frameChecks = [], deadwoodChecks = [], scenes = [];
    const require = (condition, label) => { if (!condition) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
    const differences = (a, b) => {
      let count = 0;
      for (let p = 0; p < a.length; p += 4) if ([0, 1, 2, 3].some(c => a[p + c] !== b[p + c])) count++;
      return count;
    };
    // 実際に起きた境界木の配置。式やprivateなrough判定を検査へ複写しない。
    const positions = {
      normal: { character: [16, 21, 1424598865], nest: [16, 16, 5417], flower: [17, 16, 5417] },
      compact: { character: [14, 17, 5417], nest: [15, 16, 5417], flower: [17, 16, 5417] },
    };
    function fixture(kind, size, childLength) {
      const w = createWorld({ seed: 'tiny-occlusion', season: 'summer' });
      w.tick = 600; w.weather = 'sunny'; w.bushes = []; w.flowers = []; w.seeds = []; w.deadwood = []; w.abandonedNests = [];
      for (const cell of w.tiles) Object.assign(cell, { terrain: 'land', shore: false, grass: .15, moisture: .6,
        fertility: .6, shade: 0, wear: 0, visits: 0, litter: 0, twigs: 0, puddle: 0, footprints: 0 });
      Object.assign(w.nest, { x: 3, y: 3, leaves: 1.6, twigs: 1.6, comfort: 1, repairs: 0, dampExposure: 0 });
      Object.assign(w.character, { x: 20, y: 16, previousX: 20, previousY: 16, facing: 'front', action: 'explore',
        intent: 'explore', target: null, path: [], actionTicks: 0, moveCooldown: 0, hunger: 15, energy: 90, light: 90,
        wetness: 0, carrying: null, carryingFrom: null, materialKind: null, inspectKind: null, inspectFlowerId: null,
        cutTarget: null, gatherSource: null, memory: [], experiences: [] });
      if (kind === 'nest') { Object.assign(w.nest, { x: 20, y: 16 }); Object.assign(w.character, { x: 18, previousX: 18 }); }
      if (kind === 'flower') {
        w.flowers = [{ id: 0, x: 20, y: 16, kind: 0, phase: 'bloom', progress: .4, vitality: 1, reserve: .65, lightReserve: 0 }];
        w.nextFlowerId = 1;
        Object.assign(w.character, { x: 17, previousX: 17, facing: 'right', action: 'inspect', intent: 'inspect',
          inspectKind: 'flower', inspectFlowerId: 0, target: { x: 17, y: 16 } });
      }
      const [edgeX, edgeY, shape] = positions[size][kind];
      const tree = (id, x, y) => ({ id, x, y, shape, growth: 1, vitality: 1, exhaustion: 0, fruit: 3,
        branches: [{ parent: -1, direction: 4, length: 1 }, { parent: -1, direction: 0, length: 1 },
          ...(childLength > 0 ? [{ parent: 0, direction: 5, length: childLength }, { parent: 1, direction: 7, length: childLength }] : [])] });
      w.trees = [tree(0, 20, 18), tree(1, edgeX, edgeY)]; w.nextTreeId = 2;
      return w;
    }
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      const render = (world, label, time = 0) => {
        const raw = JSON.stringify(world); let previous, pixels;
        for (let pass = 0; pass < 6; pass++) {
          renderer.render(world, time); previous = pixels;
          pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          require(JSON.stringify(world) === raw, `${label}: 描画で世界/RNGが変化`);
        }
        require(equal(previous, pixels), `${label}: 描画末尾が不安定`);
        return pixels;
      };
      for (const kind of ['character', 'nest', 'flower']) {
        const label = `${size}/${kind}`, neutral = fixture(kind, size, 0), tiny = fixture(kind, size, 1e-6);
        require(validateWorld(neutral).ok && validateWorld(tiny).ok, `${label}: 構築時点の保存形式`);
        const before = render(neutral, label), after = render(tiny, label);
        const changedPixels = differences(before, after);
        require(changedPixels === 0, `${label}: 微小枝で別の木の透過が変化 (${changedPixels}px)`);
        require(equal(before, render(neutral, label)), `${label}: 中立への描画復元差`);
        // 主体が表示されていない配置を、単なる全画素一致で成功にしない。
        const absent = structuredClone(neutral);
        if (kind === 'character') absent.character = null;
        else if (kind === 'nest') absent.nest = null;
        else absent.flowers = [];
        const subjectPixels = differences(before, render(absent, label));
        require(subjectPixels > 0, `${label}: 検査対象が表示されていない`);
        checks.push({ size, kind, changedPixels, subjectPixels, stableTail: true, worldUnchanged: true });
      }
      // 同tick・同じ木でも枝や天候は変わる。前フレームの形を持ち越さない。
      const changing = fixture('character', size, 1), tree = changing.trees[0], original = structuredClone(tree);
      const branches = tree.branches;
      const frames = [
        ['initial', () => {}, 0],
        ['branch', () => { branches[2].length = .2; }, 0],
        ['vitality', () => { tree.vitality = .2; }, 0],
        ['rain', () => { changing.weather = 'rain'; }, 520],
        ['shape', () => { tree.shape = (original.shape ^ 0x4000) >>> 0; }, 520],
        ['position', () => { tree.x -= 1; }, 520],
        ['season', () => { changing.config.season = 'winter'; }, 520],
        ['restored', () => {
          tree.x = original.x; tree.shape = original.shape; tree.vitality = original.vitality;
          branches[2].length = original.branches[2].length;
          changing.weather = 'sunny'; changing.config.season = 'summer';
        }, 0],
        ['visual-time', () => {}, 3600],
      ];
      for (const [phase, change, time] of frames) {
        change(); const label = `${size}/same-world/${phase}`;
        require(validateWorld(changing).ok, `${label}: 保存形式`);
        const reused = render(changing, label, time), freshCanvas = document.createElement('canvas');
        const freshContext = freshCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const fresh = createRenderer(freshCanvas, { compact });
        for (let pass = 0; pass < 6; pass++) fresh.render(changing, time);
        const expected = freshContext.getImageData(0, 0, freshCanvas.width, freshCanvas.height).data;
        const changedPixels = differences(reused, expected);
        require(changedPixels === 0, `${label}: 前の描画から形が残る (${changedPixels}px)`);
        require(tree === changing.trees[0] && tree.branches === branches, `${label}: 検査で対象を作り直した`);
        frameChecks.push({ size, phase, changedPixels });
      }
      const tile = compact ? 8 : 12;
      const sheet = document.createElement('canvas'); sheet.width = 4*180; sheet.height = 3*110;
      const sheetContext = sheet.getContext('2d'); sheetContext.imageSmoothingEnabled = false;
      sheetContext.fillStyle = '#eef0e1'; sheetContext.fillRect(0, 0, sheet.width, sheet.height);
      function fallen(childLength, shape, remaining, directions = [5, 7]) {
        const world = fixture('character', size, childLength), tree = world.trees[0];
        Object.assign(tree, { x: 18, y: 16, shape });
        if (childLength > 0) tree.branches.slice(2).forEach((branch, i) => { branch.direction = directions[i]; });
        const wood = leaveDeadwood(world, tree, .16);
        wood.remaining = remaining; world.trees = [];
        Object.assign(world.character, { x: 3, y: 3, previousX: 3, previousY: 3 });
        return world;
      }
      for (const shape of [0, 1, 5417]) for (const [row, remaining] of [1, .64, .12].entries()) {
        const label = `${size}/deadwood/${shape}/${remaining}`;
        const neutral = fallen(0, shape, remaining), tiny = fallen(1e-6, shape, remaining);
        require(validateWorld(neutral).ok && validateWorld(tiny).ok, `${label}: 保存形式`);
        const before = render(neutral, label), after = render(tiny, label);
        require(equal(before, after), `${label}: 微小枝だけで倒木が変化`);
        const north = fallen(1, shape, remaining), south = fallen(1, shape, remaining, [3, 1]);
        const northPixels = render(north, label), southPixels = render(south, label);
        const branchesVisible = differences(before, northPixels);
        const directionDifference = differences(northPixels, southPixels);
        const values = new Map(), storage = { getItem: key => values.get(key) ?? null,
          setItem: (key, value) => values.set(key, value) };
        require(saveWorld(north, storage).ok, `${label}: 保存`);
        const resumed = loadWorld(storage).world;
        require(JSON.stringify(resumed) === JSON.stringify(north), `${label}: 保存状態`);
        require(equal(northPixels, render(resumed, label)), `${label}: 再開画素`);
        deadwoodChecks.push({ size, shape, remaining, tinyPixels: differences(before, after), branchesVisible, directionDifference });
        if (shape === 0) for (const [column, world] of [neutral, tiny, north, south].entries()) {
          render(world, label);
          sheetContext.fillStyle = '#384d39'; sheetContext.font = '10px sans-serif';
          sheetContext.fillText(`${['neutral', 'tiny', 'north', 'south'][column]} / ${remaining}`, column*180 + 5, row*110 + 15);
          sheetContext.drawImage(canvas, 24 + 18.5*tile - 28, 44 + 16.7*tile - 17, 56, 27,
            column*180 + 5, row*110 + 24, 168, 81);
        }
      }
      const full = deadwoodChecks.filter(check => check.size === size && check.remaining === 1);
      require(full.some(check => check.branchesVisible > 0), `${size}: 成長済みの倒木枝が見えない`);
      require(full.some(check => check.directionDifference > 0), `${size}: 倒木の方向差が見えない`);
      scenes.push({ size, url: sheet.toDataURL('image/png') });
    }
    return { checks, frameChecks, deadwoodChecks, scenes, failures };
  });
  for (const scene of facts.scenes) await writeFile(resolve(output, `tree-branches-deadwood-${scene.size}.png`),
    Buffer.from(scene.url.split(',')[1], 'base64'));
  delete facts.scenes;
  await writeFile(resolve(output, 'tree-branch-visibility-results.json'), `${JSON.stringify(facts, null, 2)}\n`);
  assert.deepEqual(facts.failures, [], facts.failures.join('\n'));
  assert.equal(facts.checks.length, 6);
  assert.equal(facts.frameChecks.length, 18);
  assert.equal(facts.deadwoodChecks.length, 18);
  return facts;
}
