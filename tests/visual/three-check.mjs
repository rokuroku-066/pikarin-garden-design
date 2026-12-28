import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '../../test-results/browser/node_modules/playwright/index.mjs';
import { closeFailedContext } from '../support/close-failed-context.js';
import { waitUntil } from '../support/wait-until.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { BIRTH_TICKS, WATCH_TICKS } from '../../src/character/birth.js';
import { stepToFirstBirth } from '../support/story-garden.js';
import { captureGardenViews } from './garden-views.mjs';
import { captureDreams } from './dreams.mjs';
import { campfireGarden, checkCampfireView } from './campfire.mjs';
import { openStoragePage, readGarden, savedWorld, seedGarden } from './saved-garden.mjs';
import { resetNavigationCase, resetFailureCase } from './reset.mjs';
import { sessionCase } from './session.mjs';
import { familyHeightCase } from './family-height.mjs';
import { flowerAlbumCase } from './flower-album.mjs';
import { habitRelayCase } from './habit-relay.mjs';
import { pollenCase } from './pollen.mjs';
import { groupMapCase } from './group-map.mjs';
import { vegetationMapCase } from './vegetation-map.mjs';
import { friendshipsCase, garlandCase } from './friendships.mjs';
import { treeFamilyCase } from './tree-family.mjs';
import { storyPictureCase } from './story-picture.mjs';
import { actionLoadingCase, actionSoundCase, ambienceCase, ambienceFailureCase } from './ambience.mjs';

const port = process.env.THREE_PORT || '4192';
const origin = 'http://127.0.0.1:' + port;
const output = resolve('test-results/three-visual');
const screen = { width: 1280, height: 800 };

let server, browser;

test.before(async () => {
  await mkdir(output, { recursive: true });
  server = spawn(process.execPath, ['scripts/serve.mjs'], {
    env: { ...process.env, PORT: port }, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let ready = false;
  server.stdout.on('data', line => { if (String(line).includes(origin)) ready = true; });
  await waitUntil(() => ready, '試験サーバーが起動しません。');
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    headless: true, args: ['--enable-unsafe-swiftshader'],
  });
});

test.after(async () => {
  await browser?.close();
  server?.kill();
});

test('PC版Chromeで立体の庭を開始し、観察・交流・写真と再開を確認する', { timeout: 300000 }, async () => {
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
  assert.ok(await visible('#garden-depth'));
  assert.deepEqual(await depth.boundingBox(), { x: 0, y: 0, ...screen });
  await screenshot('preview');
  await click('#start-button');
  await page.waitForSelector('.observing #garden-depth');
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
  for (const layer of ['groups', 'flowers', 'vegetation', 'water', 'sun', 'visits']) {
    await click('[data-layer="' + layer + '"]');
    assert.ok(await page.locator('#garden').evaluate(canvas =>
      canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some(value => value)), layer);
  }
  await click('#overview');
  await page.keyboard.press('h');
  assert.equal(await visible('#controls'), false);
  await page.keyboard.press('h');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.runFor(32);
  await page.waitForFunction(() => document.querySelector('#garden').width === 1440, null, { polling: 100 });
  await page.reload();
  await page.waitForSelector('.observing #garden-depth');
  const after = await savedWorld(page);
  assert.deepEqual(after, before);
  await click('#pause');
  await page.mouse.click(720, 430);
  const { generation } = await readGarden(page);
  await page.getByRole('button', { name: 'なでる', exact: true }).evaluate(button => button.click());
  const reserved = await savedWorld(page, generation);
  assert.equal(reserved.progress.queue.at(-1).op.type, 'pet');
  await depth.evaluate(canvas => canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await page.waitForSelector('#display-failure[open]');
  await page.waitForFunction(() => document.getElementById('display-save').textContent.includes('保存しました'),
    null, { polling: 100 });
  assert.match(await page.locator('#display-save').textContent(), /保存しました/);
  await page.clock.runFor(500);
  assert.deepEqual(await savedWorld(page), reserved);
  await page.locator('#display-failure a[href="/reset"]').click();
  await page.waitForSelector('#manage-panel');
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
  await checkCampfireView(page, origin, screenshot, campfireGarden());
  // 標準の庭の初日19時。斜め隣に果樹がある場所を避け、実際に選んだ空き地を映す。
  const garden = stepWorld(createWorld(), 1300);
  assert.ok(garden.campfire);
  const { x, y } = garden.campfire;
  assert.ok([...garden.trees, ...garden.nests].every(p => Math.hypot(p.x - x, p.y - y) >= 4));
  await checkCampfireView(page, origin, screenshot, garden);
  // 朝のプレビューを経ない読み込み。光のない日中からも描けることを検証する。
  async function captureAt(tick, name) {
    while (garden.tick < tick) stepWorld(garden);
    if (name === 'shelter') assert.equal(garden.character.action, 'shelter');
    await seedGarden(page, origin, garden);
    await page.goto(origin);
    await page.waitForSelector('.observing #garden-depth');
    await click('#watch');
    await screenshot(name);
    if (name.startsWith('birth')) {
      const caption = await page.locator('#current-action').textContent();
      if (name === 'birth-awake') assert.match(caption, /ひと休み/);
      else assert.match(caption, name === 'birth-light' ? /ひかりを集め/ : /3号を見守/);
      assert.deepEqual(await savedWorld(page), garden);
    }
    const saved = await savedWorld(page);
    assert.equal(saved.tick, tick);
    assert.ok(saved.characters.length > 1);
    assert.equal(await depth.evaluate(canvas => canvas.getContext('webgl2').getError()), 0);
  }
  await captureAt(3440, 'shelter');
  const birth = stepToFirstBirth(garden).tick + BIRTH_TICKS;
  for (const [tick, name] of [[birth - 3, 'birth-light'], [birth, 'birth'], [birth + 5, 'birth-joy'],
    [birth + 16, 'birth-watch'], [birth + WATCH_TICKS, 'birth-awake'],
    [6549, 'sleep-close'], [6629, 'sleep-wide'], [7201, 'family']]) {
    await captureAt(tick, name);
    if (name.startsWith('sleep-')) {
      assert.equal(garden.character.action, 'sleep');
      assert.deepEqual(await savedWorld(page), garden);
    }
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
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : getContext.call(this, kind, ...args);
    };
  });
  await page.reload();
  await page.waitForSelector('#display-failure[open]');
  assert.ok(await page.locator('#start-button').isDisabled());
  assert.deepEqual(await savedWorld(page), garden);
  await page.goto(origin + '/reset');
  await page.waitForSelector('#manage-panel');
  assert.ok(await page.locator('#export-button').isEnabled());
  assert.deepEqual(errors, []);
  await page.close();
});

test('夢の題材としぐさ、二人の雲と目覚めを確認する', async () => {
  const page = await browser.newPage({ viewport: screen, screen });
  try {
    await openStoragePage(page, origin);
    await captureDreams(page, output);
  } finally {
    await page.close();
  }
});

test('複数タブでの排他と保存の復旧', () => sessionCase(browser, origin));
test('バックアップからの復元とリセット後の再開', () => resetNavigationCase(browser, origin, output));
test('リセット失敗時に主保存を守る', () => resetFailureCase(browser, origin));

const cases = [
  familyHeightCase, flowerAlbumCase, habitRelayCase, pollenCase, groupMapCase, vegetationMapCase,
  friendshipsCase, garlandCase, treeFamilyCase, storyPictureCase, ambienceCase, ambienceFailureCase,
  actionSoundCase, actionLoadingCase,
];

for (const run of cases) {
  test(run.name, async () => {
    const errors = [];
    async function isolatedPage(viewport, { world, initScript }) {
      const context = await browser.newContext({ viewport, screen: viewport });
      try {
        const page = await context.newPage();
        if (initScript) await page.addInitScript(initScript);
        page.on('pageerror', error => errors.push(error.stack));
        const time = new Date('2026-05-02T06:00:00+09:00');
        await page.clock.install({ time });
        await page.clock.pauseAt(new Date(+time + 1000));
        await seedGarden(page, origin, world);
        await page.goto(origin);
        await page.waitForSelector('.observing #garden-depth');
        await page.clock.runFor(32);
        return { context, page };
      } catch (error) {
        const closeError = await closeFailedContext(context);
        if (closeError) throw new AggregateError([error, closeError], '庭の準備とブラウザの終了に失敗しました。');
        throw error;
      }
    }
    await run(isolatedPage, (page, name) => page.screenshot({
      path: resolve(output, name + '.png'), animations: 'disabled',
    }), screen.width);
    assert.deepEqual(errors, []);
  });
}
