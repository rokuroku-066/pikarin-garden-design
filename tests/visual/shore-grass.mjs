import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 岸の差分だけを陸地対照から取り出し、草量と季節に対する表示を検査する。 */
export async function shoreGrassCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const failures = [], checks = [], scenes = [];
    const require = (condition, label) => { if (!condition) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const world = createWorld({ seed: 'shore-grass-controlled' });
      world.tick = 600; world.weather = 'sunny';
      world.trees = []; world.bushes = []; world.flowers = []; world.seeds = [];
      world.deadwood = []; world.abandonedNests = []; world.nest = null; world.character = null;
      for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', grass: 0.18,
        moisture: .55, fertility: .7, shade: 0, wear: 0, puddle: 0, litter: 0, twigs: 0, footprints: 0 });
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      let geometry, renders = 0, invalid = 0;
      const originalRect = ctx.fillRect.bind(ctx);
      ctx.fillRect = (...args) => {
        if (args.some(value => !Number.isInteger(value)) || args[2] <= 0 || args[3] <= 0) invalid++;
        return originalRect(...args);
      };
      const render = (time = 0) => {
        const before = JSON.stringify(world);
        geometry = renderer.render(world, time); renders++;
        require(before === JSON.stringify(world), `${size}: 描画が世界/乱数を変えた`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      // 同じ草量の陸地対照との差。水面/岸線を除いた対象の陸地セルだけを読む。
      const contribution = (x, y, direction = [1, 0], time = 0) => {
        const neighbor = world.tiles[(y + direction[1]) * world.width + x + direction[0]];
        neighbor.terrain = 'land'; const land = render(time);
        neighbor.terrain = 'water'; const shore = render(time);
        const left = geometry.worldBounds.left + x * tile, top = geometry.worldBounds.top + y * tile;
        const marks = [], colors = new Set();
        for (let yy = 0; yy < tile; yy++) for (let xx = 0; xx < tile; xx++) {
          const i = ((top + yy) * canvas.width + left + xx) * 4;
          if (shore[i] !== land[i] || shore[i + 1] !== land[i + 1] || shore[i + 2] !== land[i + 2]) {
            marks.push([xx, yy]); colors.add(`${shore[i]},${shore[i + 1]},${shore[i + 2]}`);
          }
        }
        const image = document.createElement('canvas'); image.width = tile * 3; image.height = tile * 3;
        image.getContext('2d').drawImage(canvas, left - tile, top - tile, tile * 3, tile * 3, 0, 0, tile * 3, tile * 3);
        neighbor.terrain = 'land';
        return { marks, colors: [...colors].sort(), image, pixels: shore };
      };
      let point;
      for (let x = 8; x < 18 && !point; x++) {
        const cell = world.tiles[10 * world.width + x]; cell.grass = 1;
        if (contribution(x, 10).marks.length) point = { x, y: 10 };
        cell.grass = .18;
      }
      require(!!point, `${size}: 岸草の実表示を検出できない`);
      if (!point) continue;
      const cell = world.tiles[point.y * world.width + point.x];
      const captured = [], levels = [];
      for (const amount of [0, .18, .2, .4, .7, 1]) {
        cell.grass = amount; const sample = contribution(point.x, point.y);
        levels.push({ amount, pixels: sample.marks.length });
        captured.push({ label: `grass ${amount}`, image: sample.image });
        require(amount > .18 || sample.marks.length === 0, `${size}/${amount}: 裸地へ岸草が残る`);
      }
      require(levels[2].pixels > 0 && levels[2].pixels < levels[4].pixels && levels[4].pixels <= levels[5].pixels,
        `${size}: 草量の減少/回復が岸草の表示へ反映されない`);
      const full = contribution(point.x, point.y);
      cell.grass = .2; contribution(point.x, point.y); cell.grass = 1;
      require(equal(full.pixels, contribution(point.x, point.y).pixels), `${size}: 草回復で同じ画素へ戻らない`);
      cell.wear = .3;
      require(contribution(point.x, point.y).marks.length === 0, `${size}: 通行抑制が失われた`);
      cell.wear = 0;
      const directionCounts = [];
      for (const direction of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const sample = contribution(point.x, point.y, direction);
        directionCounts.push(sample.marks.length);
        require(sample.marks.length > 0, `${size}/${direction}: 四方向の岸草が表示されない`);
        const lower = sample.marks.reduce((max, p) => Math.max(max, p[1]), -1);
        const moved = contribution(point.x, point.y, direction, 3700);
        require(lower === moved.marks.reduce((max, p) => Math.max(max, p[1]), -1), `${size}/${direction}: 揺れで根元が動いた`);
      }
      const seasonal = [];
      for (const season of ['spring', 'summer', 'autumn', 'winter']) {
        world.config.season = season; const sample = contribution(point.x, point.y);
        seasonal.push({ season, colors: sample.colors });
        captured.push({ label: season, image: sample.image });
      }
      require(new Set(seasonal.map(sample => sample.colors.join('/'))).size === 4, `${size}: 四季の岸草が同じ色`);
      world.config.season = 'spring';
      const ordinary = contribution(point.x, point.y);
      cell.moisture = .1; const dry = contribution(point.x, point.y);
      captured.push({ label: 'dry', image: dry.image });
      cell.moisture = .7; cell.shade = .8; const shaded = contribution(point.x, point.y);
      captured.push({ label: 'wet shade', image: shaded.image });
      require(ordinary.colors.join('/') !== dry.colors.join('/') && ordinary.colors.join('/') !== shaded.colors.join('/'),
        `${size}: 岸草へ乾燥/湿った日陰の色が反映されない`);
      cell.moisture = .55; cell.shade = 0;
      const restored = structuredClone(world); Object.assign(world, JSON.parse(JSON.stringify(world)));
      require(equal(full.pixels, contribution(point.x, point.y).pixels), `${size}: JSON復元で表示が変わる`);
      require(JSON.stringify(restored) === JSON.stringify(world), `${size}: 復元後の世界が変わった`);
      require(invalid === 0, `${size}: 非整数または不正寸法の描画`);
      const gallery = document.createElement('canvas'); gallery.width = 720; gallery.height = 540;
      const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
      g.fillStyle = '#edf0e5'; g.fillRect(0, 0, 720, 540); g.font = '13px sans-serif'; g.fillStyle = '#34452c';
      for (const [i, sample] of captured.entries()) {
        const x = i % 4 * 180, y = Math.floor(i / 4) * 180;
        g.fillText(`${size} / ${sample.label}`, x + 6, y + 18);
        g.drawImage(sample.image, x + 18, y + 30, 144, 144);
      }
      scenes.push({ name: `shore-grass-controlled-${size}`, data: gallery.toDataURL() });
      checks.push({ size, point, levels, directionCounts, seasonal, renders, invalid });
    }
    return { failures, checks, scenes, setup: '草量・四季・乾湿・日陰を直接設定。自然な経過とは区別する。対象陸地セルの水隣接あり/なしの実画素差を検査。' };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const report = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'shore-grass-results.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(facts.failures, [], facts.failures.join('\n'));
  return report;
}
