import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { plantLeafGarden } from '../support/plant-leaf-fixtures.js';

/** 実在植物の四隣から12tick採葉し、実運搬/組込みまで進めた制御画像。 */
export async function plantLeafGatheringCase(page, output) {
  const initial = ['tree', 'bush'].map(source => ({ source, world: plantLeafGarden({ source }) }));
  const facts = await page.evaluate(async initial => {
    const { stepCharacter } = await import('/src/character/behavior.js');
    const advanceLeafCharacter = (world, count = 1) => { for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); } };
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    const { saveWorld, loadWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const scenes = [], failures = [], checks = [], samples = [];
    const check = (ok, label) => { if (!ok) failures.push(label); };
    for (const source of ['tree', 'bush']) for (const [facing, dx, dy] of [['front', 0, -1], ['right', -1, 0], ['back', 0, 1], ['left', 1, 0]]) {
      const world = structuredClone(initial.find(item => item.source === source).world), c = world.character;
      const plant = (source === 'tree' ? world.trees : world.bushes)[0], vitality = plant.vitality;
      Object.assign(c, { x: plant.x + dx, y: plant.y + dy, previousX: plant.x + dx, previousY: plant.y + dy,
        action: 'gather', intent: 'gather', facing, actionTicks: 0, path: [],
        target: { x: plant.x + dx, y: plant.y + dy }, gatherSource: source,
        gatherTarget: { id: plant.id, x: plant.x, y: plant.y }, materialKind: 'leaf', lastBuildTick: world.tick });
      advanceLeafCharacter(world, 6);
      check(c.action === 'gather' && c.facing === facing && c.carrying === null && plant.vitality === vitality, `${source}/${facing}: 採葉途中`);
      const stages = [{ label: 'gather', world: structuredClone(world) }];
      advanceLeafCharacter(world, 6);
      check(c.carrying === 'leaf' && plant.vitality < vitality && c.carriedTraits.leafWidth === plant.heritage.leafWidth, `${source}/${facing}: 実採取と特徴`);
      let steps = 0;
      while (steps++ < 160 && world.stats.nestBuilds === 0) {
        advanceLeafCharacter(world);
        if (c.intent === 'build' && c.path.length && !stages.some(stage => stage.label === 'carry')) stages.push({ label: 'carry', world: structuredClone(world) });
        if (c.action === 'build' && c.actionTicks === 12) stages.push({ label: 'build', world: structuredClone(world) });
      }
      check(world.stats.nestBuilds === 1 && world.nest.leaves === .16 && c.carrying === null, `${source}/${facing}: 実組込み`);
      check(world.tiles.every(tile => tile.litter === 0), `${source}/${facing}: 地上葉が発生`);
      stages.push({ label: 'done', world: structuredClone(world) });
      check(stages.length === 4, `${source}/${facing}: 全工程`);
      samples.push({ source, facing, stages });
      checks.push({ source, facing, steps, vitalityBefore: vitality, vitalityAfter: plant.vitality, leafMaterial: world.nest.leaves });
    }
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas'), renderer = createRenderer(canvas, { compact });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const sheet = document.createElement('canvas'); sheet.width = 4 * 160; sheet.height = samples.length * 180;
      const s = sheet.getContext('2d'); s.imageSmoothingEnabled = false; s.fillStyle = '#edf0e2'; s.fillRect(0, 0, sheet.width, sheet.height);
      for (const [row, sample] of samples.entries()) for (const [col, stage] of sample.stages.entries()) {
        const world = stage.world, before = JSON.stringify(world); renderer.render(world, 0);
        check(JSON.stringify(world) === before, `${size}/${sample.source}/${sample.facing}: 世界/RNG不変`);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        s.fillStyle = '#34452c'; s.font = '11px sans-serif'; s.fillText(`${sample.source} ${sample.facing} ${stage.label}`, col * 160 + 4, row * 180 + 13);
        s.drawImage(canvas, 24 + 12.5 * tile - 40, 44 + 11.5 * tile - 76, 80, 80, col * 160, row * 180 + 18, 160, 160);
        const data = new Map(), storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)) };
        const saved = saveWorld(world, storage), loaded = loadWorld(storage);
        check(saved.ok && loaded.world, `${size}/${sample.source}/${sample.facing}/${stage.label}: 保存再開`);
        if (loaded.world) {
          renderer.render(loaded.world, 0); const again = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          check(pixels.every((value, i) => value === again[i]), `${size}/${sample.source}/${sample.facing}/${stage.label}: 再開画素`);
        }
      }
      scenes.push({ name: `plant-leaf-gathering-${size}`, data: sheet.toDataURL() });
    }
    return { scenes, failures, checks };
  }, initial);
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  await writeFile(resolve(output, 'plant-leaf-gathering.json'), JSON.stringify({ failures: facts.failures, checks: facts.checks }, null, 2));
  assert.deepEqual(facts.failures, []);
  return facts.checks;
}
