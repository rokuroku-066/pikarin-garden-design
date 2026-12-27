import { writeFile } from 'node:fs/promises';

export async function captureDreams(page, output) {
  const image = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { sceneOverlay } = await import('/src/rendering/three/overlay.js');
    const world = createWorld();
    world.tick = 1800;
    Object.assign(world.character, { action: 'sleep', intent: 'sleep', actionTicks: 12 });
    const canvas = document.createElement('canvas');
    canvas.width = 1440;
    canvas.height = 900;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const box = left => ({ left, top: 430, width: 120, height: 100 });
    const focus = { id: world.characters[0].id, focused: true, bounds: box(660) };
    const layout = { pixelWidth: canvas.width, pixelHeight: canvas.height,
      figures: [focus], characterBounds: focus.bounds };
    function draw(time = 0) {
      const before = JSON.stringify(world);
      sceneOverlay(ctx, world, layout, {}, time);
      if (before !== JSON.stringify(world)) throw new Error('夢の描画で庭の状態が変わりました。');
      return layout.dreamBounds;
    }

    // 動きを減らしたときの絵を、題材ごとに左から物語の順に並べる。
    const kinds = ['butterfly', 'play', 'fruit', 'flower'];
    const sheet = document.createElement('canvas');
    const grid = sheet.getContext('2d');
    const cell = document.createElement('canvas');
    const frames = new Set();
    for (const [row, kind] of kinds.entries()) for (let col = 0; col < 8; col++) {
      world.personality.dream = kind;
      world.character.actionTicks = 12 + 136 * col;
      const { left, top, width, height } = draw();
      if (!frames.size) {
        cell.width = Math.ceil(width) + 16;
        cell.height = Math.ceil(height) + 16;
        sheet.width = 8 * cell.width;
        sheet.height = kinds.length * cell.height;
        grid.fillStyle = '#21344c';
        grid.fillRect(0, 0, sheet.width, sheet.height);
      }
      const tile = cell.getContext('2d');
      tile.clearRect(0, 0, cell.width, cell.height);
      const w = cell.width - 16, h = cell.height - 16;
      tile.drawImage(canvas, Math.floor(left), Math.floor(top), w, h, 8, 8, w, h);
      grid.drawImage(cell, col * cell.width, row * cell.height);
      const frame = cell.toDataURL();
      if (frames.has(frame)) throw new Error(kind + ' の場面 ' + col + ' がほかの絵と同じです。');
      frames.add(frame);
    }

    const child = structuredClone(world.characters[0]);
    child.id = 2;
    child.ageTicks = 300;
    child.personality.flowerDreamColor = '#9ddfff';
    world.characters.push(child);
    layout.dreamNeighborId = child.id;
    layout.figures.push({ id: child.id, bounds: box(800) });
    function pair() {
      const { left, top, width, height } = draw();
      // 二人の色を混ぜた中央のハートを除き、各自の花の色としぐさだけを比べる。
      return [0, .6].map(offset => ctx.getImageData(left + width * offset, top, width * .4, height).data);
    }
    const [left, right] = pair();
    child.personality.flowerDreamColor = '#ff9588';
    const [, otherColor] = pair();
    if (right.every((v, i) => v === otherColor[i])) throw new Error('夢の花に見た色が反映されません。');
    child.personality.flowerDreamColor = '#9ddfff';
    child.character.actionTicks = 148;
    const [nextLeft, nextRight] = pair();
    if (left.some((v, i) => v !== nextLeft[i]) || right.every((v, i) => v === nextRight[i])) {
      throw new Error('右の子の入眠時刻を変えたときに、左右の夢を描き分けられませんでした。');
    }
    draw(1200);
    const motion = canvas.toDataURL();
    draw(1200);
    if (canvas.toDataURL() !== motion) throw new Error('同じ表示時刻で夢が変わりました。');
    world.character.action = 'explore';
    if (draw() || ctx.getImageData(0, 0, canvas.width, canvas.height).data.some(v => v)) {
      throw new Error('目覚めた後に夢が残っています。');
    }
    return sheet.toDataURL().split(',')[1];
  });
  await writeFile(output + '/dreams.png', Buffer.from(image, 'base64'));
}
