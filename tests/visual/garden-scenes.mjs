import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { savedWorld } from './saved-garden.mjs';

export async function gardenScenesCase(isolatedPage, screenshot, width) {
  const world = stepWorld(createWorld(), 75);
  assert.ok(world.outings.guest);
  const { page, context } = await isolatedPage({ width, height: 800 }, { world });
  try {
    const current = page.locator('#current-action');
    await page.locator('#pause').click();
    const initial = await current.textContent();
    await page.locator('#settings').click();
    await page.getByRole('button', { name: '自動観察', exact: true }).click();
    await page.clock.runFor(40);
    assert.equal(await page.locator('body.quiet').count(), 1);
    assert.match(await current.textContent(), /リス|カエル|葉っぱ/);
    await screenshot(page, 'tour-' + width);
    await page.keyboard.press('Escape');
    assert.equal(await current.textContent(), initial);
    assert.equal(await page.locator('body.quiet').count(), 0);
    assert.deepEqual(await savedWorld(page), world);
    // ブラウザ内の独立した庭を同じ描画器に渡す。通常・狭幅とも右下と左上を含む。
    const result = await page.evaluate(async compact => {
      const { createWorld } = await import('/src/simulation/world.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
      const canvas = document.createElement('canvas');
      const renderer = createRenderer(canvas, { compact });
      const sheet = document.createElement('canvas');
      sheet.width = 192 * 3; sheet.height = 144 * 3;
      const context = sheet.getContext('2d');
      context.imageSmoothingEnabled = false;
      const states = [];
      for (const [i, kind] of ['rain', 'rainbow', 'snow', 'autumn', 'festival', 'tag', 'wave', 'wind', 'guest'].entries()) {
        const w = createWorld({ season: kind === 'snow' ? 'winter' : kind === 'autumn' ? 'autumn' : 'spring' });
        w.tick = i >= 4 && i <= 6 ? 1412 : 500;
        const c = w.character;
        const other = structuredClone(w.characters[0]);
        other.id = 2;
        other.character.x += 4;
        w.characters.push(other);
        Object.assign(c, { intent: 'explore', action: 'explore', target: { x: c.x, y: c.y }, actionTicks: 1 });
        if (kind === 'rain') {
          w.weather = 'rain';
          for (const a of w.characters) Object.assign(a.character, { path: [{ x: a.character.x + 1, y: c.y }], action: 'walk' });
        } else if (kind === 'rainbow') {
          w.seasons.rainbow = 470;
          Object.assign(w.trees[0], { x: c.x - 4, y: c.y - 1, giant: 1 });
        } else if (kind === 'snow') {
          w.weather = 'rain';
          w.seasons.snow = 1;
          Object.assign(c, { x: 0, y: 0 });
          for (let p = 1; p <= 6; p++) w.tiles[p].snowStep = w.tick - p * 5;
        } else if (kind === 'autumn') {
          for (const cell of w.tiles) cell.leafCover = .9;
          w.settlements = ['arch', 'lodge', 'lookout'].map((name, j) => ({ kind: name, groupId: 1,
            x: 10 + j * 5, y: 10, home: w.nest, parts: [{}, {}, {}, {}], materialTraits: { leafWidth: .5, branchSpread: .5 } }));
        } else if (kind === 'festival' || kind === 'tag') {
          w.friends.game = { ids: [1, 2], kind, turn: 0, phase: kind === 'festival' ? 'launch' : 'go', since: 1394 };
        } else if (kind === 'wave') w.friends.wave = [{ id: 1, tick: 1406 }, { id: 2, tick: 1411 }];
        else if (kind === 'wind') w.outings.trips = [{ kind, id: 1, since: 495, from: { x: 10, y: c.y }, to: c }];
        else {
          Object.assign(c, { x: w.width - 1, y: w.height - 1 });
          w.outings.guest = { x: c.x, y: c.y - 2, kind: 'squirrel', from: c, moved: 490, since: 468 };
        }
        const before = JSON.stringify(w);
        const scene = gardenSceneLayout(w, { compact });
        const point = scene.characterPoint;
        const x = Math.max(0, Math.min(scene.pixelWidth - 192, scene.offsetX + point.x - 88));
        const y = Math.max(0, Math.min(scene.pixelHeight - 144, scene.offsetY + point.y - 94));
        const bounds = { left: x, right: x + 192, top: y, bottom: y + 144 };
        const highlight = kind === 'guest' ? { key: 1, guestSince: 468 } : null;
        const paint = (visibleBounds = bounds) => renderer.render(w, 540, null, { layout: scene, visibleBounds, highlight });
        paint();
        const first = canvas.toDataURL();
        paint();
        if (JSON.stringify(w) !== before || canvas.toDataURL() !== first) throw Error(kind + 'の描画が変化');
        if (kind === 'guest') {
          const cx = scene.offsetX + point.x, cy = scene.offsetY + point.y;
          const data = canvas.getContext('2d').getImageData(Math.round(cx) - 44, Math.round(cy) - 37, 63, 38).data;
          let fur = 0;
          for (let j = 0; j < data.length; j += 4) {
            if (data[j] !== 219 || data[j + 1] !== 116 || data[j + 2] !== 66) continue;
            if (j / 4 % 63 > 26) throw Error('リスが主役の顔に重なっています');
            fur++;
          }
          if (fur < 10) throw Error('地図端でリスを見失いました');
        }
        states.push(kind);
        context.drawImage(canvas, x, y, 192, 144, i % 3 * 192, Math.floor(i / 3) * 144, 192, 144);
        if (kind === 'rainbow') {
          // どの視点からも見える大樹の幹の列で、虹の位置と重なりを比べる。
          const { tile } = scene;
          const trunkX = scene.offsetX + (w.trees[0].x + .5) * tile;
          const column = () => new Uint32Array(canvas.getContext('2d').getImageData(trunkX, y + tile, 1, 144 - tile).data.buffer);
          const rainbow = column();
          paint({ left: x + tile, right: bounds.right + tile, top: y + tile, bottom: bounds.bottom + tile });
          if (column().some((pixel, row) => pixel !== rainbow[row])) throw Error('視点移動で虹がずれています');
          paint(null);
          if (column().some((pixel, row) => pixel !== rainbow[row])) throw Error('全景で虹がずれています');
          w.seasons.rainbow = null;
          paint();
          const clear = column();
          if (rainbow.filter((pixel, row) => pixel !== clear[row]).length < 7) throw Error('大樹の幹で虹が途切れています');
        }
      }
      sheet.style.cssText = 'position:fixed;inset:0;z-index:10000;width:100vw;height:100vh;object-fit:contain;background:#223e34;image-rendering:pixelated';
      document.body.append(sheet);
      return states;
    }, width < 384);
    await screenshot(page, 'garden-scenes-' + width);
    return result;
  } finally { await context.close(); }
}
