import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 制御した庭で実際の落葉から採集・運搬・補修まで進め、表示との対応を確かめる。 */
export async function bushLitterCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { updateGarden } = await import('/src/simulation/ecology.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { describeAction } = await import('/src/ui/narrative.js');
    const { validateWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [];
    const require = (condition, label) => { if (!condition) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
    const changed = (a, b) => {
      const points = [];
      for (let p = 0; p < a.length; p += 4) if ([0, 1, 2, 3].some(c => a[p + c] !== b[p + c])) points.push(p / 4);
      return points;
    };
    function fixture() {
      const world = createWorld({ seed: 'bush-litter-save-mild', climate: 'mild', season: 'winter' });
      world.weather = 'sunny'; world.trees = []; world.flowers = []; world.seeds = [];
      for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: 0.7,
        moisture: 0.68, fertility: 1, shade: 0, wear: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
      world.bushes = [{ id: 0, x: 10, y: 10, kind: 2, shape: 0xf2345678,
        growth: 1, vitality: 1, reserve: 0.65, phase: 'dormant', progress: 0.4 }];
      world.nextBushId = 1;
      Object.assign(world.nest, { x: 7, y: 10, leaves: 0, twigs: 0, comfort: 0.18, dampExposure: 0 });
      Object.assign(world.character, { x: 7, y: 10, previousX: 7, previousY: 10, action: 'explore', intent: 'explore',
        target: null, path: [], memory: [], experiences: [], carrying: null, carryingFrom: null,
        materialKind: null, inspectKind: null, hunger: 10, energy: 95, light: 90, wetness: 0,
        actionTicks: 0, moveCooldown: 0, lastDecisionTick: 0, lastLeisureTick: 0, lastBuildTick: 0 });
      return world;
    }
    const world = fixture(), drop = { x: 11, y: 11 }, index = drop.y * world.width + drop.x;
    require(world.tiles.every(tile => tile.litter === 0), '準備前に既存の葉在庫を持ち込まない');
    const snapshots = [{ name: 'initial', label: '開始・材料なし', world: structuredClone(world) }];
    // 環境だけを先に進める制御条件。材料は直接加えず、実際の葉量減少と分解で得る。
    let gardenUpdates = 0;
    while (world.tiles[index].litter < 0.24 && gardenUpdates < 200) {
      world.tick += 20; updateGarden(world); gardenUpdates++;
    }
    require(world.tiles[index].litter >= 0.24, '実updateGardenで採集可能な落葉が残らない');
    // 34では同じ茂みから落ちた葉が隣へ移り得る。下の実運搬時に採取元を直接確認する。
    world.character.lastLeisureTick = world.tick;
    snapshots.push({ name: 'fallen', label: '南縁へ実際に落葉', world: structuredClone(world) });
    const seen = new Set();
    let elapsed = 0;
    while (world.stats.nestBuilds === 0 && elapsed < 120) {
      stepWorld(world); elapsed++;
      const c = world.character;
      const stage = c.action === 'gather' && c.actionTicks === 6 ? ['gather', '歩いて採集']
        : c.intent === 'build' && c.path.length > 0 ? ['carry', '葉を持って運ぶ']
          : c.action === 'build' && c.actionTicks === 12 ? ['build', '寝床へ組み込む'] : null;
      if (stage && !seen.has(stage[0])) {
        if (stage[0] !== 'gather') require(c.carryingFrom?.x === drop.x && c.carryingFrom?.y === drop.y,
          `${stage[0]}: 南縁の実落葉を採った持ち物ではない`);
        snapshots.push({ name: stage[0], label: stage[1], world: structuredClone(world) }); seen.add(stage[0]);
      }
    }
    snapshots.push({ name: 'completed', label: '材料が寝床に残る', world: structuredClone(world) });
    require(['gather', 'carry', 'build'].every(stage => seen.has(stage)), '採集・運搬・補修の実状態が揃わない');
    require(world.stats.materialsGathered === 1 && world.stats.nestBuilds === 1
      && world.nest.leaves === 0.16 && world.character.carrying === null, '一束だけが実際の寝床へ届かない');
    for (const sample of snapshots) require(validateWorld(sample.world).ok, `${sample.name}: 保存形式の不正なfixture`);

    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let renders = 0, worldBounds;
      const render = state => {
        const before = JSON.stringify(state); ({ worldBounds } = renderer.render(state, 0)); renders++;
        require(before === JSON.stringify(state), `${size}: 描画で世界/乱数が変化`);
        require(!ctx.imageSmoothingEnabled && ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over'
          && ctx.getTransform().isIdentity, `${size}: 描画状態が復元されない`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      for (let i = 0; i < 5; i++) render(snapshots[0].world);
      const gallery = document.createElement('canvas'); gallery.width = 864; gallery.height = 680;
      const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
      g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height); g.fillStyle = '#39442c'; g.font = '13px sans-serif';
      g.fillText(`制御した冬の庭 / ${size} / 木・既存材料なし / 庭の実更新→実歩行と採集・補修`, 6, 18);
      const pixels = {};
      for (const [i, sample] of snapshots.entries()) {
        pixels[sample.name] = render(sample.world);
        require(equal(pixels[sample.name], render(sample.world)), `${size}/${sample.name}: 再描画不一致`);
        const x = i % 3 * 288, y = 28 + Math.floor(i / 3) * 324;
        g.fillStyle = '#39442c'; g.font = '12px sans-serif';
        g.fillText(`${sample.label} / tick${sample.world.tick}`, x + 4, y + 14);
        g.fillText(`地面葉${sample.world.tiles[index].litter.toFixed(3)} 寝床葉${sample.world.nest.leaves.toFixed(3)}`, x + 4, y + 29);
        g.drawImage(canvas, worldBounds.left + 3 * tile, worldBounds.top + 4 * tile, 12 * tile, 12 * tile, x, y + 36, 288, 288);
      }
      const fallen = snapshots.find(sample => sample.name === 'fallen').world;
      const emptyGround = structuredClone(fallen); emptyGround.tiles[index].litter = 0;
      const groundPixels = changed(pixels.fallen, render(emptyGround));
      require(groundPixels.length >= 2, `${size}: 実際に落ちた葉が地面に見えない`);
      require(groundPixels.every(p => Math.floor(p / canvas.width) >= worldBounds.top + drop.y * tile
        && Math.floor(p / canvas.width) < worldBounds.top + (drop.y + 1) * tile
        && p % canvas.width >= worldBounds.left + drop.x * tile
        && p % canvas.width < worldBounds.left + (drop.x + 1) * tile), `${size}: 落葉の画素が着地点から漏れる`);
      const holdingStatePixelChanges = {};
      for (const stage of ['gather', 'carry', 'build']) {
        const sample = snapshots.find(item => item.name === stage);
        if (!sample) continue;
        const noBundle = structuredClone(sample.world); noBundle.character.carrying = null; noBundle.character.materialKind = null;
        holdingStatePixelChanges[stage] = changed(pixels[stage], render(noBundle)).length;
        // 採取前は手ぶら。組み込みは所持で姿勢も変わるため、この差を束の画素数とはしない。
        // 束そのものの形・下降・実描画位置はnest-workの独立した本体検査で確認する。
        require(stage === 'gather'
          ? sample.world.character.carrying === null && holdingStatePixelChanges[stage] === 0
          : sample.world.character.carrying === 'leaf' && holdingStatePixelChanges[stage] > 0,
        `${size}/${stage}: 実所持と表示が一致しない`);
        const expected = stage === 'gather' ? '寝床の材料を集めています'
          : stage === 'carry' ? '材料を運んで、寝床へ' : '寝床に材料を重ねています';
        require(describeAction(sample.world) === expected, `${size}/${stage}: 実行動と文言が合わない`);
      }
      const noNestLeaves = structuredClone(world); noNestLeaves.nest.leaves = 0;
      const nestPixels = changed(pixels.completed, render(noNestLeaves)).length;
      require(nestPixels > 0, `${size}: 実際に運んだ葉が寝床へ反映されない`);
      checks.push({ size, renders, gardenUpdates, elapsed, groundPixels: groundPixels.length, holdingStatePixelChanges, nestPixels,
        phases: snapshots.map(sample => ({ name: sample.name, tick: sample.world.tick, action: sample.world.character.action,
          carrying: sample.world.character.carrying, litter: sample.world.tiles[index].litter, nestLeaves: sample.world.nest.leaves })) });
      scenes.push({ name: `bush-litter-${size}`, data: gallery.toDataURL() });
    }
    return { failures, checks, scenes };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const report = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'bush-litter-results.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(facts.failures, [], '茂みの実落葉・採集・運搬・補修の描画');
  return report;
}
