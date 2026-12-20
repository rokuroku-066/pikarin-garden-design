import assert from 'node:assert/strict';
import { TICK_MS } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { stepWorld } from '../../src/simulation/world.js';
import { garden53 } from '../support/previous-garden.js';
import { gardenPoint, gardenSceneLayout } from '../../src/rendering/scene-layout.js';

// 標準のたね・乾いた庭で1号が8歩運んだ種。花の地図でも同じ開花を追う。
export const journeyBloomTick = 6040;

async function seedPixels(page, world) {
  return page.evaluate(async w => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    const renderer = createRenderer(canvas, { compact: innerWidth < 384 });
    const before = JSON.stringify(w);
    const paint = source => {
      renderer.render(source, 1000);
      return new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
    };
    const bare = structuredClone(w);
    delete bare.characters[0].travellingSeed;
    paint(w);
    const first = paint(w), clear = paint(bare), again = paint(w);
    return { pixels: first.filter((pixel, i) => pixel !== clear[i]).length,
      identical: first.every((pixel, i) => pixel === again[i]), unchanged: before === JSON.stringify(w) };
  }, world);
}

export async function seedJourneyCase(isolatedPage, screenshot, width) {
  const world = stepWorld(garden53({ climate: 'dry' }), 835);
  const seed = world.characters[0].travellingSeed;
  assert.ok(seed, '歩行中の1号の毛に種がついている');
  const compact = width < 384;
  const open = (garden = world) => isolatedPage({ width, height: 800 }, {
    world: garden, hasTouch: compact, reducedMotion: compact ? 'reduce' : 'no-preference',
  });
  const press = locator => compact ? locator.tap() : locator.click();
  const illustration = card => card.locator('canvas').evaluate(el => el.toDataURL());
  const walking = await open();
  let checks;
  try {
    const { page } = walking;
    checks = await seedPixels(page, world);
    assert.ok(checks.pixels > 0 && checks.identical && checks.unchanged, JSON.stringify(checks));
    assert.match(await page.locator('#current-action').textContent(), /毛に.*小さな種/);
    assert.match(await page.locator('#garden').getAttribute('aria-label'), /毛に.*小さな種/);
    await screenshot(page, 'journey-walk-' + width);
    await page.clock.runFor(22 * TICK_MS);
    assert.doesNotMatch(await page.locator('#current-action').textContent(), /毛に/);
    await screenshot(page, 'journey-drop-' + width);
  } finally { await walking.context.close(); }

  stepWorld(world, journeyBloomTick - 2 - world.tick);
  const past = structuredClone(world);
  stepWorld(world);
  const flower = world.flowers.find(item => item.originSeedId === seed.id);
  assert.equal(flower.phase, 'bud');
  assert.equal(world.characters[0].seedBloom, undefined);
  let drawing;
  const { page, context } = await open();
  try {
    const notice = page.locator('#seed-bloom');
    assert(await notice.isHidden());
    await page.clock.runFor(TICK_MS);
    stepWorld(world);
    assert.equal(flower.phase, 'bloom');
    assert(await notice.isVisible());
    assert.match(await notice.textContent(), /1号が運んだ種/);
    await screenshot(page, 'journey-bloom-' + width);
    await press(notice);
    const content = page.locator('#sheet-content');
    const card = content.locator('.seed-journey');
    assert.equal(await card.getAttribute('data-flower'), String(flower.id));
    assert.match(await card.textContent(), /あんず色の花.*1日目.*3日目/);
    assert(await content.evaluate(el => el.scrollWidth <= el.clientWidth));
    drawing = await illustration(card);
    await screenshot(page, 'journey-family-' + width);
    const layout = gardenSceneLayout(world, { compact });
    const checkPlace = async (name, { x, y }) => {
      await press(card.getByRole('button', { name }));
      assert(await page.locator('#sheet').isHidden());
      const rect = await page.locator('#garden').boundingBox();
      assert.deepEqual(gardenPoint(layout, { ...rect, left: rect.x, top: rect.y }, width / 2, 400).tile, { x, y });
    };
    await checkPlace('くっついた場所', seed.journey.from);
    await press(page.locator('#memories'));
    await press(content.getByRole('button', { name: '好きなもの' }));
    assert.equal(await illustration(card), drawing);
    await checkPlace('咲いた場所', flower);
    await screenshot(page, 'journey-flower-' + width);
    if (compact) await page.touchscreen.tap(width / 2, 400);
    else await page.mouse.click(width / 2, 400);
    assert.match(await content.textContent(), /1号の毛にくっついてきた種から育ちました/);
    await press(content.getByRole('button', { name: '1号の家系図' }));
    assert.equal(await illustration(card), drawing);
  } finally { await context.close(); }

  // もう一方の庭では開花の直前に光に還り、同じマスには後から別の色の株が育つ。
  past.characters[0].ageTicks = past.characters[0].lifespan - 1;
  stepWorld(past, 2);
  const record = past.population.history[0];
  assert.ok(record.seedBloom.bloomTick > record.deathTick);
  const other = past.flowers.find(item => item.id === flower.id);
  other.id = past.nextFlowerId++;
  delete other.journey;
  delete other.originSeedId;
  other.heritage.color = '#9ddfff';
  assert.deepEqual(validateWorld(past), { ok: true });
  const saved = await open(past);
  try {
    const restored = saved.page;
    assert(await restored.locator('#seed-bloom').isHidden(), '再開時に以前の開花を再通知しない');
    await press(restored.locator('#memories'));
    const content = restored.locator('#sheet-content');
    const note = content.locator('article').filter({ hasText: '毛にくっついて旅した種' });
    await press(note.getByRole('button', { name: '1号の家系図' }));
    const card = content.locator('.seed-journey');
    assert.match(await card.textContent(), /今は別の株.*光に還ったあと.*あんず色/);
    assert.equal(await illustration(card), drawing, '以前の色と運び手の絵が残る');
    await card.scrollIntoViewIfNeeded();
    await screenshot(restored, 'journey-past-' + width);
    await press(card.getByRole('button', { name: '咲いた場所' }));
    assert.match(await restored.locator('#message').textContent(), /今は別の株/);
  } finally { await saved.context.close(); }
  return { ...checks, flowerId: flower.id, ...flower.journey };
}
