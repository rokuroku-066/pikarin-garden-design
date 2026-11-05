import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 寄り道の実選択と歩行を通して、対象・向き・再開後の見え方を確認する。 */
export async function bushObservationCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { describeAction } = await import('/src/ui/narrative.js');
    const { saveWorld, loadWorld, validateWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], checks = [], scenes = [], finalStates = new Map();
    const require = (condition, label) => { if (!condition && failures.length < 40) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
    const samePixel = (a, b, p) => [0, 1, 2, 3].every(channel => a[p + channel] === b[p + channel]);
    const memoryStorage = () => {
      const values = new Map();
      return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    };
    const directions = [
      { name: 'east', label: '東側', from: { x: 20, y: 17 }, to: { x: 21, y: 16 }, facing: 'left' },
      { name: 'west', label: '西側', from: { x: 16, y: 17 }, to: { x: 15, y: 16 }, facing: 'right' },
      { name: 'north', label: '北側', from: { x: 18, y: 12 }, to: { x: 18, y: 13 }, facing: 'front' },
    ];
    function fixture(direction) {
      const world = createWorld({ seed: '咲く茂みのそばで', terrain: 'meadow', climate: 'mild', season: 'spring' });
      world.tick = 601; world.weather = 'sunny';
      world.trees = []; world.flowers = []; world.seeds = []; world.abandonedNests = [];
      world.bushes = [{ id: 0, x: 18, y: 16, shape: 4281, kind: 1, growth: 1, vitality: 0.9,
        reserve: 1, phase: 'bloom', progress: 0.4 }];
      world.nextBushId = 1;
      Object.assign(world.nest, { x: 4, y: 4, leaves: 0.8, twigs: 0.8, comfort: 0.8, dampExposure: 0 });
      for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, moisture: 0.6,
        fertility: 0.6, grass: 0.25, wear: 0, visits: 0, shade: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
      Object.assign(world.character, direction.from, { facing: 'front', action: 'explore', intent: 'explore',
        target: { ...direction.from }, path: [], actionTicks: 12, moveCooldown: 0, hunger: 20, energy: 90, light: 90,
        wetness: 0, carrying: null, carryingFrom: null, materialKind: null, inspectKind: null,
        lastLeisureTick: 0, lastBuildTick: 601, lastDecisionTick: 601, memory: [] });
      return world;
    }
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let renders = 0, worldBounds;
      const render = (world, time = 0, pose = null) => {
        const before = JSON.stringify(world), beforePose = JSON.stringify(pose);
        worldBounds = renderer.render(world, time, pose).worldBounds; renders++;
        require(worldBounds?.left === 24 && worldBounds?.top === 44
          && worldBounds.width === world.width * tile && worldBounds.height === world.height * tile, `${size}: 世界の描画原点/寸法`);
        require(before === JSON.stringify(world) && beforePose === JSON.stringify(pose), `${size}: 描画で世界/乱数/poseが変化`);
        require(!ctx.imageSmoothingEnabled && ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over'
          && ctx.getTransform().isIdentity, `${size}: Canvas状態が復元されない`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      for (const direction of directions) {
        const world = fixture(direction), label = `${size}/${direction.name}`;
        require(validateWorld(world).ok, `${label}: 初期fixtureが保存形式に適合しない`);
        for (let i = 0; i < 5; i++) render(world);
        const gallery = document.createElement('canvas'); gallery.width = 1200; gallery.height = 284;
        const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
        g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height); g.fillStyle = '#39442c'; g.font = '12px sans-serif';
        g.fillText(`制御した晴天の庭 / ${direction.label}から茂みを観察 / ${size} / 選択と歩行は実進行`, 7, 15);
        let column = 0;
        const sample = text => {
          g.fillStyle = '#39442c'; g.fillText(text, column * 240 + 5, 32);
          const x = worldBounds.left + Math.round(18.5 * tile), y = worldBounds.top + Math.round(16.7 * tile);
          g.drawImage(canvas, x - 60, y - 96, 120, 120, column * 240, 44, 240, 240); column++;
        };
        const initialInspections = world.stats.inspections;
        stepWorld(world);
        require(world.character.action === 'walk' && world.character.intent === 'inspect'
          && world.character.inspectKind === 'bush', `${label}: 茂みへの実寄り道を開始しない`);
        require(JSON.stringify(world.character.target) === JSON.stringify(direction.to), `${label}: 葉塊の外の立ち位置を選ばない`);
        require(describeAction(world) === '花の茂みのそばへ寄り道', `${label}: 歩行文言が一致しない`);
        render(world); sample('寄り道を開始');

        // 歩行中の保存を実APIへ通し、同じ実進行と描画を再開する。
        const walkingStorage = memoryStorage();
        const walkingSaved = saveWorld(world, walkingStorage);
        require(walkingSaved.ok, `${label}: 歩行中の保存失敗 ${walkingSaved.error ?? ''}`);
        const walkingLoaded = loadWorld(walkingStorage);
        require(Boolean(walkingLoaded.world), `${label}: 歩行中の再開失敗 ${walkingLoaded.error ?? ''}`);
        if (!walkingLoaded.world) continue;
        const walkingResumed = walkingLoaded.world;
        require(JSON.stringify(world) === JSON.stringify(walkingResumed), `${label}: 歩行中の保存再開で状態差`);
        let walkedTicks = 0;
        while (world.character.action === 'walk' && walkedTicks < 40) {
          stepWorld(world); stepWorld(walkingResumed); walkedTicks++;
          require(!(world.character.x === 18 && world.character.y === 16), `${label}: 観察の経路が茂み中心を踏む`);
        }
        require(JSON.stringify(world) === JSON.stringify(walkingResumed), `${label}: 歩行再開後の進行差`);
        require(world.character.action === 'inspect' && world.character.x === direction.to.x
          && world.character.y === direction.to.y, `${label}: 観察地点へ到着しない`);
        require(world.tiles[direction.to.y * world.width + direction.to.x].visits > 0, `${label}: 実際の訪問が残らない`);
        render(world); sample('実際に歩いて到着');
        stepWorld(world, 8); stepWorld(walkingResumed, 8);
        require(world.character.facing === direction.facing && world.character.inspectKind === 'bush', `${label}: 実対象へ向かない`);
        require(describeAction(world) === '花の茂みを眺めています', `${label}: 到着後の文言が一致しない`);
        require(world.stats.inspections === initialInspections, `${label}: 20tick前に観察完了を加算`);
        const looking = render(world); sample('対象へ向いて観察');
        require(equal(looking, render(world)), `${label}: 再描画が一致しない`);

        const storage = memoryStorage(), saved = saveWorld(world, storage), loaded = loadWorld(storage);
        require(saved.ok && Boolean(loaded.world), `${label}: 観察中の保存再開失敗 ${saved.error ?? loaded.error ?? ''}`);
        if (!loaded.world) continue;
        const resumed = loaded.world;
        require(JSON.stringify(world) === JSON.stringify(resumed), `${label}: 観察中の再開で状態差`);
        require(describeAction(world) === describeAction(resumed) && equal(looking, render(resumed)), `${label}: 再開で文言/画素差`);
        sample('保存再開も同じ姿勢');

        // 対象と主役を除いた対照から、実際に読める画素を独立に数える。
        const noActor = structuredClone(world); noActor.character = null;
        const bushOnly = render(noActor);
        noActor.bushes = []; const ground = render(noActor);
        const noBush = structuredClone(world); noBush.bushes = []; const actorOnly = render(noBush);
        let bushPixels = 0, preservedBush = 0, actorPixels = 0, preservedActor = 0;
        for (let p = 0; p < looking.length; p += 4) {
          if (!samePixel(ground, bushOnly, p)) { bushPixels++; if (samePixel(looking, bushOnly, p)) preservedBush++; }
          if (!samePixel(ground, actorOnly, p)) { actorPixels++; if (samePixel(looking, actorOnly, p)) preservedActor++; }
        }
        // 最大まで育った株はcompactで端が少し重なる。花塊の9割以上はそのまま読める。
        require(bushPixels > 150 && preservedBush / bushPixels > 0.9, `${label}: 観察対象の1割以上が主役に隠れる`);
        require(actorPixels > 500 && preservedActor / actorPixels > 0.95, `${label}: 対象に向く主役の大半が隠れる`);

        const vanished = structuredClone(world); vanished.bushes = [];
        stepWorld(vanished);
        require(vanished.character.inspectKind !== 'bush' && !describeAction(vanished).includes('花の茂み'), `${label}: 消えた対象を観察し続ける`);
        require(vanished.stats.inspections === initialInspections, `${label}: 対象消失を観察完了へ加算`);
        render(vanished); sample('対象が消えたら中断');
        scenes.push({ name: `bush-observation-${direction.name}-${size}`, data: gallery.toDataURL() });

        const untilComplete = 20 - world.character.actionTicks;
        stepWorld(world, untilComplete); stepWorld(resumed, untilComplete);
        require(world.stats.inspections === initialInspections + 1 && world.character.inspectKind !== 'bush', `${label}: 20tickの完了と集計`);
        require(JSON.stringify(world) === JSON.stringify(resumed), `${label}: 観察再開後の実進行が一致しない`);
        require(equal(render(world), render(resumed)), `${label}: 完了後の再開描画が一致しない`);
        require(validateWorld(world).ok && validateWorld(vanished).ok, `${label}: 完了/中断後の保存状態が不正`);
        const final = JSON.stringify(world);
        if (!compact) finalStates.set(direction.name, final);
        else require(finalStates.get(direction.name) === final, `${label}: 表示サイズで世界/RNGが変わる`);
        checks.push({ size, direction: direction.name, walkedTicks, facing: direction.facing, bushPixels, preservedBush,
          actorPixels, preservedActor, completed: world.stats.inspections - initialInspections });
      }
      checks.push({ size, renders });
    }
    return { checks, scenes, failures };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const report = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'bush-observation-results.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(facts.failures, [], '茂みへの実寄り道・向き・消失・保存再開と描画不変');
  return report;
}
