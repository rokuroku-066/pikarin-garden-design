import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { waitUntil } from '../support/wait-until.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { captureGardenViews } from './garden-views.mjs';
import { campfireGarden, checkCampfireView } from './campfire.mjs';
import { openStoragePage, readGarden, savedWorld, seedGarden } from './saved-garden.mjs';
import { chromium } from '../../test-results/browser/node_modules/playwright/index.mjs';

const port = process.env.THREE_PORT || '4192';
const origin = 'http://127.0.0.1:' + port;
const output = resolve('test-results/three-visual');
const screen = { width: 1280, height: 800 };

test('PC版Chromeで立体の庭を開始し、観察・交流・写真と再開を確認する', { timeout: 300000 }, async t => {
  await mkdir(output, { recursive: true });
  const server = spawn(process.execPath, ['scripts/serve.mjs'], {
    env: { ...process.env, PORT: port }, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => server.kill());
  let ready = false;
  server.stdout.on('data', line => { if (String(line).includes(origin)) ready = true; });
  await waitUntil(() => ready, '試験サーバーが起動しません。');
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    headless: true, args: ['--enable-unsafe-swiftshader'],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: screen, screen });
  const errors = [];
  page.on('pageerror', error => errors.push(error.stack));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  const screenshot = name => page.screenshot({ path: resolve(output, name + '.png') });
  const click = selector => page.locator(selector).evaluate(element => element.click());
  const visible = selector => page.locator(selector).isVisible();
  const epoch = new Date('2026-05-02T06:00:00+09:00');
  await page.clock.install({ time: epoch });
  await page.clock.pauseAt(new Date(+epoch + 1000));
  await page.goto(origin);
  await page.waitForSelector('#start-button:enabled');
  const depth = page.locator('#garden-depth');
  assert.ok(await visible('.spatial #garden-depth'));
  assert.deepEqual(await depth.boundingBox(), { x: 0, y: 0, ...screen });
  await screenshot('preview');
  await click('#start-button');
  await page.waitForSelector('.observing .spatial');
  await page.clock.runFor(18);
  await screenshot('day');
  await click('#pause');
  const before = await savedWorld(page);
  await page.mouse.move(640, 384);
  await page.mouse.wheel(0, -120);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(746, 400);
  await page.mouse.up({ button: 'right' });
  assert.ok(await visible('#follow'));
  await page.mouse.click(640, 384);
  assert.ok(await visible('#sheet'));
  assert.match(await page.locator('#sheet-title').textContent(), /ぴかりん/);
  await click('#close-sheet');
  await page.mouse.move(530, 440);
  await page.mouse.down();
  await page.mouse.move(381, 414);
  await page.mouse.up();
  await page.mouse.click(610, 550);
  assert.match(await page.locator('#sheet-title').textContent(), /土地と植物/);
  await click('#close-sheet');
  await click('#follow');
  await click('#watch');
  assert.ok(await visible('.quiet #observation-panel'));
  await screenshot('watch');
  await page.keyboard.press('Escape');
  await click('#overview');
  await screenshot('map');
  for (const layer of ['groups', 'flowers', 'water', 'sun', 'visits']) {
    await click('[data-layer="' + layer + '"]');
    assert.ok(await visible('#garden-overlay'));
  }
  await click('#overview');
  await page.keyboard.press('h');
  assert.equal(await visible('#controls'), false);
  await page.keyboard.press('h');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.runFor(32);
  await page.waitForFunction(() => document.querySelector('#garden').width === 1440, null, { polling: 100 });
  await page.reload();
  await page.waitForSelector('.observing .spatial');
  const after = await savedWorld(page);
  assert.deepEqual(after, before);
  await click('#pause');
  await page.mouse.click(720, 430);
  const { generation } = await readGarden(page);
  await page.getByRole('button', { name: 'なでる', exact: true }).evaluate(button => button.click());
  const reserved = await savedWorld(page, generation);
  assert.equal(reserved.progress.queue.at(-1).op.type, 'pet');
  await depth.evaluate(canvas => canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await page.waitForFunction(() => !document.querySelector('.spatial') && document.querySelector('#garden-depth').hidden,
    null, { polling: 100 });
  assert.ok(await visible('#garden'));
  await click('#overview');
  assert.ok(await visible('[data-layer="flowers"]'));
  assert.deepEqual(await savedWorld(page), reserved);
  await openStoragePage(page, origin);
  const report = await page.evaluate(async () => {
    const { createGarden3D } = await import('/src/rendering/three/garden.js');
    const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
    const { createWorld } = await import('/src/simulation/world.js');
    const canvas = document.createElement('canvas');
    document.body.style.margin = '0';
    document.body.append(canvas);
    const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
    const renderer = createGarden3D(canvas, gl);
    const samples = [];
    const cases = [
      ['spring', 'meadow', 0, 'sunny'], ['summer', 'waterside', 1660, 'sunny'],
      ['autumn', 'grove', 800, 'rain'], ['winter', 'meadow', 600, 'rain'],
    ];
    for (const [season, terrain, tick, weather] of cases) {
      const world = createWorld({ season, terrain });
      world.tick = tick;
      world.weather = weather;
      if (season === 'winter') world.seasons.snow = .91;
      if (season === 'summer') {
        world.character.action = 'sleep';
        world.fireflies = [{ x: 16, y: 14, age: 100, phase: 'glow', id: 1 }];
      }
      const state = JSON.stringify(world);
      const layout = gardenSceneLayout(world);
      const view = renderer.render(world, layout, { watch: true }, 720, 450, 1250);
      const label = view.characterBounds;
      const picked = view.pick(label.left + label.width / 2, label.top + label.height / 2);
      if (picked.actorIds?.[0] !== world.characters[0].id) throw new Error('追従先のクリックがずれました。');
      const photo = renderer.photo(world);
      const data = photo.getContext('2d').getImageData(0, 0, photo.width, photo.height).data;
      const colors = new Set(new Uint32Array(data.buffer));
      samples.push({ season, colors: colors.size, same: state === JSON.stringify(world),
        size: photo.width === layout.pixelWidth && photo.height === layout.pixelHeight, error: gl.getError() });
      const copy = document.createElement('canvas');
      copy.width = 720;
      copy.height = 450;
      copy.getContext('2d').drawImage(canvas, 0, 0);
      document.body.append(copy);
    }
    renderer.dispose();
    canvas.remove();
    return samples;
  });
  await screenshot('seasons');
  await captureGardenViews(page, output);
  for (const item of report) {
    assert.ok(item.same && item.size && item.colors > 500 && !item.error, JSON.stringify(item));
  }
  const fire = campfireGarden();
  await seedGarden(page, origin, fire);
  await page.goto(origin);
  await page.waitForSelector('.observing .spatial');
  await checkCampfireView(page, screenshot, fire);
  assert.equal(await depth.evaluate(canvas => canvas.getContext('webgl2').getError()), 0);
  // 朝のプレビューを経ない読み込み。光のない日中からも描けることを検証する。
  const garden = createWorld();
  const birth = 2 * TICKS_PER_DAY;
  for (const [tick, name] of [[2791, 'shelter'], [birth - 3, 'birth-light'], [birth, 'birth'],
    [birth + 5, 'birth-joy'], [birth + 16, 'birth-watch'], [7201, 'family']]) {
    while (garden.tick < tick) stepWorld(garden);
    await seedGarden(page, origin, garden);
    await page.goto(origin);
    await page.waitForSelector('.observing .spatial');
    await click('#watch');
    await screenshot(name);
    if (name.startsWith('birth')) {
      assert.match(await page.locator('#current-action').textContent(),
        tick < birth ? /ひかりを集め/ : /3号を見守/);
      assert.deepEqual(await savedWorld(page), garden);
    }
    const saved = await savedWorld(page);
    assert.equal(saved.tick, tick);
    assert.ok(saved.characters.length > 1);
    assert.equal(await depth.evaluate(canvas => canvas.getContext('webgl2').getError()), 0);
  }
  // ふたりの夢の長い字幕が、仲間を開いたときも最後まで見える。
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.clock.runFor(32);
  const caption = page.locator('#observation-panel');
  const original = await caption.boundingBox();
  await click('#companions');
  const panel = await page.locator('#sheet').boundingBox();
  const label = await caption.boundingBox();
  assert.ok(label.x >= 0 && label.x + label.width <= panel.x);
  await click('#close-sheet');
  assert.deepEqual(await caption.boundingBox(), original);
  assert.deepEqual(await savedWorld(page), garden);
  assert.deepEqual(errors, []);
});
