import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { findPath } from '../../src/simulation/spatial.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { gardenPoint, gardenSceneLayout } from '../../src/rendering/scene-layout.js';

// 日付が変わる夜に2輪の間を往復する。観察先を指定し、記憶と足あとは実際の行動から作る。
function reunion() {
  const world = createWorld();
  world.progress.tutorial = 'done';
  world.tick = 1750;
  const [edge, other] = world.flowers;
  Object.assign(edge, { x: world.width - 1, y: 20, phase: 'bloom', progress: 0 });
  Object.assign(other, { x: edge.x - 18, y: edge.y, phase: 'bloom', progress: 0 });
  const c = world.character;
  Object.assign(c, { x: edge.x - 3, y: edge.y, previousX: edge.x - 3, previousY: edge.y, energy: 100 });
  for (const flower of [edge, other, edge]) {
    const target = { x: flower.x + (flower === edge ? -3 : 3), y: flower.y };
    const path = findPath(world, c, target);
    Object.assign(c, { path, target, intent: 'inspect', action: path.length ? 'walk' : 'inspect',
      actionTicks: 0, inspectKind: 'flower', inspectFlowerId: flower.id });
    for (let i = 0; c.path.length && i < 50; i++) stepWorld(world);
    stepWorld(world, 3);
    assert.equal(c.action, 'inspect');
    assert.equal(c.inspectFlowerId, flower.id);
  }
  const [older, recent] = world.personality.flowerVisits;
  assert.equal(older.id, other.id);
  assert.equal(recent.id, edge.id);
  assert.equal(recent.visits, 2);
  assert(world.personality.flowerGlow > 0);
  // 以前の場所に色違いの別株が生えても、カードには当時の花を残す。
  other.id = world.nextFlowerId++;
  other.heritage.color = edge.heritage.color;
  const actor = world.characters[0];
  actor.ageTicks = actor.lifespan - 1;
  assert.deepEqual(validateWorld(world), { ok: true });
  return { world, older, recent };
}

async function trailPixels(page, world) {
  return page.evaluate(async w => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const canvas = document.createElement('canvas');
    // 読み戻し回数によって途中で描画方式が変わらないようにする。
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    const renderer = createRenderer(canvas, { compact: innerWidth < 384 });
    const before = JSON.stringify(w);
    const paint = source => {
      renderer.render(source, 1000);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return new Uint32Array(data.data.buffer);
    };
    // 最初の読み戻しで生じる半透明の木陰の丸め差を、初期化後の比較から除く。
    paint(w);
    const lit = paint(w);
    const bare = structuredClone(w);
    for (const tile of bare.tiles) delete tile.flowerGlow;
    const plain = paint(bare), again = paint(w);
    return { changed: lit.reduce((n, pixel, i) => n + Number(pixel !== plain[i]), 0),
      difference: lit.reduce((n, pixel, i) => n + Number(pixel !== again[i]), 0),
      same: before === JSON.stringify(w) };
  }, world);
}

export async function flowerMemoryCase(isolatedPage, screenshot, width) {
  const { world, older, recent } = reunion();
  const compact = width < 384;
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, hasTouch: compact });
  try {
    const press = locator => compact ? locator.tap() : locator.click();
    const tab = name => press(page.getByRole('button', { name, exact: true }));
    const content = page.locator('#sheet-content');
    const favorite = content.locator('.kin-tree article .flower-memory');
    const checks = await trailPixels(page, world);
    assert(checks.same, '再描画で世界・乱数を変えない');
    assert.equal(checks.difference, 0, '同時刻の描画は同じ画素になる ' + JSON.stringify(checks));
    assert(checks.changed > 0, '歩いた場所に花あかりが見える');
    const layout = gardenSceneLayout(world, { compact });
    const canvas = page.locator('#garden');
    const box = await canvas.boundingBox();
    const scale = box.width / layout.pixelWidth;
    assert(box.x + layout.characterBounds.left * scale >= 0
      && box.x + (layout.offsetX + (recent.x + 1) * layout.tile) * scale <= width,
    '地図端で主役から見ている花まで画面に収まる');
    assert.match(await page.locator('#current-action').textContent(), /また会えた/);
    await screenshot(page, 'flower-reunion-' + width);

    await press(page.locator('#memories'));
    await tab('好きなもの');
    const cards = content.locator('.flower-memory');
    assert.deepEqual(await cards.evaluateAll(list => list.map(card => Number(card.dataset.flower))), [recent.id, older.id]);
    assert.match(await cards.first().textContent(), /2回.*1日目.*2日目/);
    assert.match(await cards.last().textContent(), /今は別の株/);
    const icon = cards.last().locator('canvas');
    assert.match(await cards.last().textContent(), /桃色の花/);
    assert(await icon.evaluate((canvas, color) => {
      const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const rgb = parseInt(color.slice(1), 16);
      return rgba.some((value, i) => i % 4 === 0 && ((value << 16) | (rgba[i + 1] << 8) | rgba[i + 2]) === rgb);
    }, older.color), '同じ場所に別の株が育っても、花びらは覚えた色で描く');
    assert(await content.evaluate(el => el.scrollWidth <= el.clientWidth));
    await cards.last().scrollIntoViewIfNeeded();
    await screenshot(page, 'flower-memories-' + width);
    await press(cards.last());
    assert(await page.locator('#sheet').isHidden());
    assert(await page.locator('#follow').isVisible());
    const rect = await canvas.evaluate(el => el.getBoundingClientRect().toJSON());
    const center = gardenPoint(layout, rect, width / 2, page.viewportSize().height / 2);
    assert.deepEqual(center.tile, { x: older.x, y: older.y });
    assert((await page.locator('#message').textContent()).includes('（' + (older.x + 1) + ', ' + (older.y + 1) + '）'));
    await screenshot(page, 'flower-place-' + width);
    await press(page.locator('#follow'));
    await press(page.locator('#memories'));
    await tab('家系図');
    assert.equal(await favorite.getAttribute('data-flower'), String(recent.id));
    await press(page.locator('#close-sheet'));
    await page.clock.runFor(500);
    await press(page.locator('#overview'));
    await press(page.locator('#memories'));
    await tab('家系図');
    assert.match(await content.locator('.kin-tree article').textContent(), /光に還った/);
    assert.equal(await favorite.getAttribute('data-flower'), String(recent.id));
    assert(await content.evaluate(el => el.scrollWidth <= el.clientWidth));
    await favorite.scrollIntoViewIfNeeded();
    await screenshot(page, 'flower-family-' + width);
    return { ...checks, tiles: world.tiles.filter(tile => tile.flowerGlow).length };
  } finally { await context.close(); }
}
