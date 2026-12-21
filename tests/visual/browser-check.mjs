import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { waitUntil } from '../support/wait-until.js';
import { closeFailedContext } from '../support/close-failed-context.js';
import { WIDTH, HEIGHT } from '../../src/core/config.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { seedGarden, savedWorld } from './saved-garden.mjs';
import { gardenToolsCase, playerGardenCase } from './player-garden.mjs';
import { gardenWalksCase } from './garden-walks.mjs';
import { personalityCase } from './personality.mjs';
import { appearanceCase, sizeInheritanceCase } from './appearance.mjs';
import { pettingCase } from './petting.mjs';
import { treasureShelfCase } from './treasure-shelf.mjs';
import { treasureAlbumCase } from './treasure-album.mjs';
import { parentApproachCase } from './parent-approach.mjs';
import { gardenScenesCase } from './garden-scenes.mjs';
import { familyStoryCase } from './family-story.mjs';
import { friendshipsCase, garlandCase } from './friendships.mjs';
import { strollMoonCase } from './stroll-moon.mjs';
import { storyPictureCase } from './story-picture.mjs';
import { lessonVisibilityCase } from './lesson-visibility.mjs';
import { habitRelayCase } from './habit-relay.mjs';
import { flowerMemoryCase } from './flower-memory.mjs';
import { seedJourneyCase } from './seed-journey.mjs';
import { flowerMapCase, flowerRelativesCase } from './flower-map.mjs';
import { dreamPairCase } from './dream-pair.mjs';
import { shelterFlowerCase } from './shelter-flower.mjs';
import { pathCloverCase } from './path-clover.mjs';
import { pondAndPollenCase } from './pond-and-pollen.mjs';
import { reflectionCase } from './reflection.mjs';
import { roofFlowersCase } from './roof-flowers.mjs';
import { trailAndPetalsCase } from './trail-and-petals.mjs';
import { treeFamilyCase } from './tree-family.mjs';
import { pollenCase } from './pollen.mjs';
import { greetingCase } from './greeting.mjs';
import { familySunbathCase } from './family-sunbath.mjs';
import { familyHeightCase } from './family-height.mjs';
import { rainRipplesCase } from './rain-ripples.mjs';
import { orchardCase } from './orchard.mjs';
import { seedDriftCase } from './seed-drift.mjs';
import { flowerAlbumCase } from './flower-album.mjs';
import { meadowWindCase } from './meadow-wind.mjs';
import { gardenColorsCase } from './garden-colors.mjs';
import { familyHabitsCase } from './family-habits.mjs';
import { habitMomentsCase } from './habit-moments.mjs';
import { householdCase, overlapCase } from './household.mjs';
import { groupMapCase } from './group-map.mjs';
import { nestRelocationCase } from './nest-relocation.mjs';
import { nestVisibilityCase } from './nest-visibility.mjs';
import { bushObservationCase } from './bush-observation.mjs';
import { sunbathExpressionCase } from './sunbath-expression.mjs';
import { gardenClearingsCase } from './garden-clearings.mjs';
import { plantLeafGatheringCase } from './plant-leaf-gathering.mjs';
import { puddlePathsCase } from './puddle-paths.mjs';
import { puddleReadabilityCase } from './puddle-readability.mjs';
import { bushGrowthCase } from './bush-growth.mjs';
import { deadwoodCase } from './deadwood.mjs';
import { treeDeclineCase } from './tree-decline.mjs';
import { rainInspectionCase } from './rain-inspection.mjs';
import { restVarietyCase, nightMealCase, restingTourCase } from './rest-variety.mjs';
import { flowerViewCase } from './flower-view.mjs';
import { flowerFocusCase } from './flower-focus.mjs';
import { nestEnrichmentCase } from './nest-enrichment.mjs';
import { worldEdgeCase } from './world-edge.mjs';
import { nestWorkCase } from './nest-work.mjs';
import { woodcuttingCase } from './woodcutting.mjs';
import { treeBranchVisibilityCase } from './tree-branch-visibility.mjs';
import { mealPoseCase } from './meal-pose.mjs';
import { flowerLightCase } from './flower-light.mjs';
import { treeFruitCase } from './tree-fruit.mjs';
import { shoreGrassCase } from './shore-grass.mjs';
import { visibleGroundCase } from './visible-ground.mjs';
import { generationsCase } from './generations.mjs';
import { nestFurnishingCase } from './nest-furnishing.mjs';
import { nestRoofCase } from './nest-roof.mjs';
import { resetNavigationCase, resetFailureCase } from './reset.mjs';
import { sessionCase } from './session.mjs';
import { emergenceCase } from './emergence.mjs';
import { butterflyVisitorsCase } from './butterfly-visitors.mjs';
import { firefliesCase } from './fireflies.mjs';

// 製品依存を増やさず、隔離したChromeで実UIと実描画を確認する。
const root = fileURLToPath(new URL('../../', import.meta.url));
const output = resolve(root, 'test-results/visual');
const port = Number(process.env.VISUAL_PORT || 4186);
const origin = `http://127.0.0.1:${port}`;
const epoch = new Date('2026-11-04T06:00:00+09:00');
const results = [];
const browserErrors = [];
let browser;
let server;

async function check(name, task) {
  if (process.env.VISUAL_FILTER && !name.includes(process.env.VISUAL_FILTER)) return;
  const started = performance.now();
  try {
    const detail = await task();
    results.push({ name, ok: true, ms: Math.round(performance.now() - started), detail });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: error.stack || String(error) });
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

async function loadBrowser() {
  let playwright;
  try {
    playwright = await import(pathToFileURL(resolve(root, 'test-results/browser/node_modules/playwright/index.mjs')));
  } catch {
    throw new Error('検証用Playwrightがありません。リポジトリ直下で npm.cmd install --prefix test-results/browser --no-save playwright を実行してください。');
  }
  const candidates = [process.env.CHROME_PATH,
    process.env.PROGRAMFILES && resolve(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && resolve(process.env['PROGRAMFILES(X86)'], 'Google/Chrome/Application/chrome.exe'),
    process.env.LOCALAPPDATA && resolve(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  ].filter(Boolean);
  for (const executablePath of candidates) {
    try { await access(executablePath); }
    catch { continue; }
    return playwright.chromium.launch({ executablePath, headless: true });
  }
  try { return await playwright.chromium.launch({ channel: 'chrome', headless: true }); }
  catch {
    throw new Error('Google Chromeが見つかりません。Chromeをインストールするか、CHROME_PATHにChrome実行ファイルの絶対パスを指定してください。');
  }
}

async function startServer() {
  assert(Number.isInteger(port) && port >= 1024 && port <= 65535, 'VISUAL_PORTは1024〜65535の整数');
  server = spawn(process.execPath, [resolve(root, 'scripts/serve.mjs')], {
    cwd: root, env: { ...process.env, PORT: String(port) },
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let ready = false;
  let message = '';
  let failure;
  server.stdout.on('data', data => { message += data; if (String(data).includes(origin)) ready = true; });
  server.stderr.on('data', data => { message += data; });
  server.on('error', error => { failure = error; });
  await waitUntil(() => {
    if (failure) throw failure;
    if (server.exitCode !== null) throw new Error(`検証用サーバーを起動できません: ${message.trim()}`);
    return ready;
  }, '検証用サーバーの起動がタイムアウトしました。');
}

async function isolatedPage(viewport, { world, reducedMotion = 'no-preference', hasTouch = false } = {}) {
  const context = await browser.newContext({
    viewport, screen: viewport, deviceScaleFactor: 1, reducedMotion, hasTouch,
  });
  try {
    const page = await context.newPage();
    page.on('pageerror', error => browserErrors.push({ viewport, error: error.message }));
    page.on('console', message => {
      if (message.type() === 'error') browserErrors.push({ viewport, url: message.location().url, console: message.text() });
    });
    page.setDefaultTimeout(10000);
    await page.clock.install({ time: epoch });
    // 読み込み・素材Promiseは動かし、製品のRAFだけを明示的に進める。
    await page.clock.pauseAt(new Date(epoch.getTime() + 1000));
    if (world) await seedGarden(page, origin, world);
    await page.goto(origin, { waitUntil: 'load' });
    await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')
      || !document.getElementById('start-button').disabled), '素材と初期UIの準備が完了しません。');
    await page.clock.runFor(32);
    return { context, page };
  } catch (error) {
    // 呼出元に返せないcontextも終了を試み、元の準備エラーを保つ。
    const cleanupError = await closeFailedContext(context);
    if (cleanupError) {
      const name = `初期化失敗後のcontext終了 ${viewport.width}×${viewport.height}`;
      results.push({ name, ok: false, error: cleanupError.stack || String(cleanupError) });
      console.error(`FAIL ${name}: ${cleanupError.message}`);
    }
    throw error;
  }
}

async function screenshot(page, name) {
  await page.screenshot({ path: resolve(output, `${name}.png`), animations: 'disabled' });
}

async function layoutFacts(page) {
  return page.evaluate(() => {
    const box = element => {
      const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    };
    const canvas = document.getElementById('garden');
    const visible = element => element.getClientRects().length > 0
      && getComputedStyle(element).visibility !== 'hidden';
    const decorations = selector => [...document.querySelectorAll(selector)].filter(visible).map(element => {
      const style = getComputedStyle(element);
      return { selector: element.id || element.className, background: style.backgroundColor,
        borders: ['Top', 'Right', 'Bottom', 'Left'].map(side => Number.parseFloat(style[`border${side}Width`])),
        shadow: style.boxShadow, backdrop: style.backdropFilter };
    });
    const textStyle = id => {
      const element = document.getElementById(id), style = getComputedStyle(element);
      let opacity = 1;
      for (let node = element; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
      const values = style.color.match(/[\d.]+/g)?.map(Number) ?? [];
      return { color: style.color, opacity: opacity * (values.length > 3 ? values[3] : 1),
        weight: Number(style.fontWeight), text: element.textContent };
    };
    const visibleTexts = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode, element = node.parentElement;
      if (!node.textContent.trim() || !visible(element)) continue;
      const range = document.createRange(); range.selectNode(node);
      if (![...range.getClientRects()].some(rect => rect.width > 0 && rect.height > 0)) continue;
      visibleTexts.push({ text: node.textContent.trim(), source: element.closest('#world-time, #current-action, #notice, #save-warning')?.id ?? null });
    }
    return {
      viewport: { width: innerWidth, height: innerHeight },
      canvas: box(canvas), wrap: box(document.getElementById('canvas-wrap')),
      overlay: box(document.getElementById('observation-panel')),
      time: box(document.getElementById('world-time')),
      action: box(document.getElementById('current-action')),
      textStyles: [textStyle('world-time'), textStyle('current-action')],
      decorations: decorations('.garden-caption, #observation-panel, .notice-stack, #notice, #save-warning'),
      visibleTexts,
      internal: { width: canvas.width, height: canvas.height },
      pixelated: getComputedStyle(canvas).imageRendering,
      smoothing: canvas.getContext('2d').imageSmoothingEnabled,
      fullscreen: Boolean(document.fullscreenElement),
      scroll: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
      enabledInputs: [...document.getElementById('setup-form').elements].filter(e => !e.disabled).length,
      visibleControls: [...document.querySelectorAll('button, input, select, textarea, [role="button"]')]
        .filter(visible).map(e => e.id || e.tagName),
    };
  });
}

function assertObservationLayout(facts, { quiet = false, allowNotices = false } = {}) {
  const { viewport: v, canvas: c, wrap, overlay, time, action, internal } = facts;
  const inside = r => r.x >= -1 && r.y >= -1 && r.right <= v.width + 1 && r.bottom <= v.height + 1;
  assert(c.x <= 1 && c.y <= 1 && c.right >= v.width - 1 && c.bottom >= v.height - 1,
    `庭が画面の四辺まで覆い余白がない: ${JSON.stringify(facts)}`);
  assert(Math.abs(wrap.x) <= 1 && Math.abs(wrap.y) <= 1
    && Math.abs(wrap.width - v.width) <= 1 && Math.abs(wrap.height - v.height) <= 1,
  `観察画面はviewport全面: ${JSON.stringify(wrap)}`);
  assert(inside(overlay) && inside(time) && inside(action), '時刻と行動文が画面内');
  assert(time.width > 0 && time.height > 0 && action.width > 0 && action.height > 0, '時刻と行動文が表示される');
  assert(facts.scroll.width <= v.width + 1 && facts.scroll.height <= v.height + 1, '観察中にページスクロールがない');
  const scale = c.width / internal.width;
  assert(scale >= 1 && Math.abs(scale - Math.round(scale)) < 0.001, 'Canvasは整数倍表示');
  assert(Math.abs(c.height / internal.height - scale) < 0.001, 'Canvasの縦横比を維持');
  assert.equal(facts.pixelated, 'pixelated');
  assert.equal(facts.smoothing, false);
  assert.equal(facts.enabledInputs, 0, '開始後は初期入力を無効化');
  if (!quiet) {
    for (const id of ['balance', 'speed', 'pause', 'care', 'seed-box', 'power', 'memories', 'watch', 'overview', 'hide-ui']) {
      assert(facts.visibleControls.includes(id), '庭の操作が表示される ' + id);
    }
    return;
  }
  assert.deepEqual(facts.visibleControls, [], '観察モードでは操作を隠す');
  const allowed = ['world-time', 'current-action', ...(allowNotices ? ['notice', 'save-warning'] : [])];
  assert(facts.visibleTexts.every(entry => allowed.includes(entry.source)),
    `通常表示は時刻と行動のテキストだけ: ${JSON.stringify(facts.visibleTexts)}`);
  assert(facts.visibleTexts.some(entry => entry.source === 'world-time')
    && facts.visibleTexts.some(entry => entry.source === 'current-action'), '両方のテキストが見える');
  for (const style of facts.textStyles) {
    assert(style.opacity > 0 && style.opacity < 1, `文字を薄く重ねる: ${JSON.stringify(style)}`);
    assert(style.weight <= 400, '文字を太字にしない');
  }
  for (const decoration of facts.decorations) {
    assert.match(decoration.background, /^(transparent|rgba\([^)]*,\s*0\))$/, `背景パネルなし: ${JSON.stringify(decoration)}`);
    assert(decoration.borders.every(width => width === 0), `テキストの枠線なし: ${JSON.stringify(decoration)}`);
    assert.equal(decoration.shadow, 'none', 'パネルの影なし');
    assert.equal(decoration.backdrop, 'none', '背景ぼかしなし');
  }
}

async function pixelHash(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('garden');
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let hash = 2166136261;
    for (const byte of pixels) hash = Math.imul(hash ^ byte, 16777619);
    return hash >>> 0;
  });
}

async function assertActorVisible(page, world) {
  const facts = await page.evaluate(async fixture => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const liveCanvas = document.getElementById('garden');
    const offscreen = document.createElement('canvas');
    const before = JSON.stringify(fixture);
    const { characterBounds: bounds } = createRenderer(offscreen, { compact: (liveCanvas.width - 48) / fixture.width === 8 }).render(fixture, 0);
    const canvas = liveCanvas.getBoundingClientRect(), scale = canvas.width / liveCanvas.width;
    // 端でも押し戻さず、仕草用の範囲を含めた全身が入ることを要求する。
    return { actor: { left: canvas.left + bounds.left * scale,
      top: canvas.top + bounds.top * scale,
      right: canvas.left + (bounds.left + bounds.width) * scale,
      bottom: canvas.top + (bounds.top + bounds.height) * scale },
    viewport: { width: innerWidth, height: innerHeight }, unchanged: before === JSON.stringify(fixture) };
  }, world);
  assert.equal(facts.unchanged, true, '主役の描画範囲取得は世界を変えない');
  const { actor, viewport } = facts;
  assert(actor.left >= -1 && actor.top >= -1 && actor.right <= viewport.width + 1 && actor.bottom <= viewport.height + 1,
    `切り抜き後も主役の全身が画面内: ${JSON.stringify(facts)}`);
  return facts.actor;
}

async function uiCase(viewport) {
  const { context, page } = await isolatedPage(viewport);
  try {
    assert.equal(await page.locator('#setup-panel').isVisible(), true);
    assert.equal(await page.locator('#observation-panel').isVisible(), false);
    await page.locator('#season').selectOption('autumn');
    assert.match(await page.locator('#world-time').textContent(), /秋/);
    const preview = await page.evaluate(() => {
      const canvas = document.getElementById('garden'), frame = document.getElementById('canvas-wrap');
      const box = canvas.getBoundingClientRect(), viewport = frame.getBoundingClientRect(), compact = frame.clientWidth < 384;
      const viewWidth = compact ? 256 : 384, viewHeight = compact ? 192 : 288;
      return { internal: { width: canvas.width, height: canvas.height }, compact,
        left: box.left - viewport.left, top: box.top - viewport.top,
        frameWidth: frame.clientWidth, frameHeight: frame.clientHeight,
        inlineHeight: Number.parseFloat(frame.style.height), minHeight: Number.parseFloat(getComputedStyle(frame).minHeight) || 0,
        displayedWidth: box.width, displayedHeight: box.height, viewWidth, viewHeight,
        overflow: getComputedStyle(frame).overflow,
        scale: Math.max(1, Math.floor(frame.clientWidth / viewWidth), Math.ceil(frame.clientWidth / canvas.width)) };
    });
    const tile = preview.compact ? 8 : 12;
    assert.equal(preview.internal.width, WIDTH * tile + 48, '設定画面も外縁を含む世界Canvas');
    assert.equal(preview.internal.height, HEIGHT * tile + 50);
    assert.equal(preview.displayedWidth, preview.internal.width * preview.scale, '設定画面の横幅を整数ドットで満たす');
    assert(preview.displayedWidth >= preview.frameWidth, '設定画面の両端に余白がない');
    assert.equal(preview.displayedHeight, preview.internal.height * preview.scale);
    assert.equal(preview.inlineHeight, preview.viewHeight * preview.scale, '設定画面の高さ指定は従来の表示基準');
    assert.equal(preview.frameHeight, Math.max(preview.minHeight, preview.viewHeight * preview.scale), '設定画面の表示範囲を保つ');
    assert.equal(preview.overflow, 'hidden', '広い庭のプレビューが枠外へはみ出さない');
    const bounds = gardenSceneLayout(createWorld({ season: 'autumn' }), { compact: preview.compact }).characterBounds;
    for (const [start, frame, length, center] of [
      [preview.left, preview.frameWidth, preview.displayedWidth, bounds.left + bounds.width / 2],
      [preview.top, preview.frameHeight, preview.displayedHeight, bounds.top + bounds.height / 2],
    ]) {
      assert(start <= 1 && start + length >= frame - 1, 'プレビューの端に余白がない');
      assert(Math.abs(start + center * preview.scale - frame / 2) <= 1 || Math.abs(start) <= 1,
        'ぴかりんを中央に寄せ、庭の端で止める');
    }
    await screenshot(page, `setup-${viewport.width}`);
    await page.locator('#start-button').click();
    await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')), '観察画面へ移れません。');
    await page.clock.runFor(64);
    await screenshot(page, `started-${viewport.width}`);
    const layout = await layoutFacts(page);
    assertObservationLayout(layout);
    // 数秒ぶんの実RAF/固定tick/保存経路を動かす。
    const initial = await savedWorld(page);
    assert.equal(initial.config.season, 'autumn', '開始前の季節選択が保存される');
    await assertActorVisible(page, initial);
    assert.equal(layout.fullscreen, true, '開始クリックで全画面APIを要求する');
    await page.evaluate(() => document.exitFullscreen());
    await page.clock.runFor(32);
    const exited = await layoutFacts(page);
    assert.equal(exited.fullscreen, false, 'ブラウザ全画面を解除できる');
    assertObservationLayout(exited);
    await assertActorVisible(page, initial);
    await page.clock.runFor(12000);
    const saved = await savedWorld(page);
    assert(saved.tick > initial.tick, '実RAFで世界が進み自動保存される');
    // このイベントは製品の保存ハンドラを呼び、次のreloadまで時計は止まったまま。
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const beforeReload = await savedWorld(page, { away: true });
    await page.reload({ waitUntil: 'load' });
    await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')), '保存世界を再開できません。');
    const resumed = await savedWorld(page);
    assert.deepEqual(resumed, beforeReload, '再開直後の世界JSON・tick・乱数が保存時と同一');
    await page.clock.runFor(32);
    await screenshot(page, `resumed-${viewport.width}`);
    assertObservationLayout(await layoutFacts(page));
    await assertActorVisible(page, resumed);
    return { ...layout, preview, savedTick: saved.tick, resumedTick: resumed.tick };
  } finally { await context.close(); }
}

// main未取得の間もHTMLだけで送信を防ぎ、準備完了後だけ開始できることを実操作で確認。
async function startupGateCase(mode) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const errors = [];
  let detail, failure;
  try {
    // evaluateや画像準備も含むケース全体の期限。未完APIを無限に待たない。
    await waitUntil(async () => {
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/src/main.js', async route => {
        if (mode === 'abort') return route.abort('failed');
        await gate;
        await route.continue();
      });
      await page.goto(origin, { waitUntil: 'commit' });
      const button = page.locator('#start-button');
      await button.waitFor({ state: 'visible' });
      assert.equal(await button.isDisabled(), true, 'main未取得の開始ボタンは無効');
      const originalUrl = page.url();
      await page.locator('#seed').press('Enter');
      const box = await button.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      assert.equal(page.url(), originalUrl, 'Enterとマウスで未初期化のフォームを送信しない');
      assert.equal(await button.isDisabled(), true, '未準備中は無効を保持');
      assert.deepEqual(await page.evaluate(() => indexedDB.databases()), [], '開始前の保存を作らない');
      if (mode === 'delay') {
        release();
        await page.waitForFunction(() => !document.getElementById('start-button').disabled);
        await button.click();
        await page.waitForFunction(() => document.body.classList.contains('observing'));
        assert.equal(page.url(), originalUrl, '準備後は通常送信せず観察へ移る');
        const saved = await savedWorld(page);
        const validation = validateWorld(saved);
        assert.equal(validation.ok, true, validation.error);
        assert.equal(saved.config.seed, 'ぴかりんの庭', '開始した世界を正しく保存');
      }
      assert.deepEqual(errors, [], '想定した通信失敗以外の製品例外なし');
      detail = { mode, readyAfterRelease: mode === 'delay', pageErrors: errors };
      return true;
    }, `起動前の送信防止 ${mode} が20000ms以内に完了しません。`, 20000);
  } catch (error) { failure = error; }
  finally {
    release();
    try {
      await waitUntil(async () => { await context.close(); return true; }, '起動前検査のcontext終了が5000ms以内に完了しません。', 5000);
    } catch (error) {
      if (failure) results.push({ name: `起動前検査 ${mode} のcontext終了`, ok: false, error: error.stack });
      else failure = error;
    }
  }
  if (failure) throw failure;
  return detail;
}

async function uiToggleCase(width) {
  const world = createWorld(), hasTouch = width === 375;
  const { context, page } = await isolatedPage({ width, height: 800 }, { world, hasTouch });
  try {
    const press = selector => hasTouch ? page.locator(selector).tap() : page.locator(selector).click();
    // 半透明色の丸めに依存せず、選択枠や色分けを描いた範囲を比較する。
    const overlayPixels = () => page.locator('#garden-overlay').evaluate(canvas => {
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]) count++;
      return count;
    });
    await press('#pause');
    await press('#hide-ui');
    await page.clock.runFor(500);
    const hidden = await layoutFacts(page);
    assert.deepEqual(hidden.visibleControls, [], '操作ボタンを隠す');
    assert.deepEqual(hidden.visibleTexts, [], '時刻・天候・行動字幕・一時停止メッセージも隠す');
    const actor = await assertActorVisible(page, world);
    await screenshot(page, `ui-hidden-${width}`);
    const x = (actor.left + actor.right) / 2, y = (actor.top + actor.bottom) / 2;
    if (hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    assertObservationLayout(await layoutFacts(page));
    assert.equal(await page.locator('#sheet').isVisible(), false, '復帰時にぴかりんの操作を開かない');

    await press('#guide');
    const selection = await overlayPixels();
    assert(selection > 0);
    await page.keyboard.press('Shift+h');
    assert.equal(await page.locator('#confirm-action').isVisible(), true, '修飾キーと同時なら切り替えない');
    await page.keyboard.down('h');
    await page.keyboard.down('h');
    await page.keyboard.up('h');
    assert.equal(await page.locator('#sheet').isVisible(), false, '長押しでも一度だけ切り替える');
    assert.equal(await overlayPixels(), 0, '選択枠を隠す');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#confirm-action').isVisible(), true, '種まきの確認に戻る');
    assert.equal(await overlayPixels(), selection, '選択枠を戻す');
    await press('#close-sheet');
    const center = await page.locator('#garden').boundingBox();
    await page.keyboard.press('h');
    await page.keyboard.press('h');
    assert.deepEqual(await page.locator('#garden').boundingBox(), center, '選んだ場所に視点を保つ');
    assert.equal(await page.locator('#follow').isVisible(), true);

    await press('#overview');
    const view = await page.locator('#garden').boundingBox();
    await press('[data-layer="water"]');
    const water = await overlayPixels();
    assert(water > 0);
    await press('#hide-ui');
    assert.deepEqual(await page.locator('#garden').boundingBox(), view, '全景の視点を保つ');
    assert.equal(await overlayPixels(), 0, '全景の色分けを隠す');
    await page.keyboard.press('h');
    assert.equal(await page.locator('[data-layer="water"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await overlayPixels(), water, '水分の色分けを再描画する');
    assert.equal(await page.locator('#pause').getAttribute('aria-label'), '再開');
    await press('#overview');

    // 全景に収めた庭の四隅を実際に押し、拡張した土地まで同じマスを調べられるか確かめる。
    const layout = gardenSceneLayout(world, { compact: width < 384 });
    for (const x of [0, world.width - 1]) for (const y of [0, world.height - 1]) {
      await press('#overview');
      const rect = await page.locator('#garden').boundingBox();
      const px = rect.x + (layout.offsetX + (x + .5) * layout.tile) * rect.width / layout.pixelWidth;
      const py = rect.y + (layout.offsetY + (y + .5) * layout.tile) * rect.height / layout.pixelHeight;
      if (hasTouch) await page.touchscreen.tap(px, py);
      else await page.mouse.click(px, py);
      assert.equal(await page.locator('#sheet-title').textContent(), `土地と植物（${x + 1}, ${y + 1}）`);
      await press('#close-sheet');
    }
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const saved = await savedWorld(page, { away: true });
    assert.equal(JSON.stringify(saved), JSON.stringify(world), '停止中の世界・予約・乱数が一致');
    return { width, hasTouch, actor, tick: saved.tick };
  } finally { await context.close(); }
}

async function sceneCase(name, world, viewport) {
  const { context, page } = await isolatedPage(viewport, { world });
  try {
    await page.locator('#watch').click();
    await screenshot(page, `${name}-${viewport.width}`);
    const facts = await layoutFacts(page);
    assertObservationLayout(facts, { quiet: true });
    const actor = await assertActorVisible(page, world);
    return { tick: world.tick, trees: world.trees.length, stats: world.stats, layout: facts, actor };
  } finally { await context.close(); }
}

async function cameraResizeCase() {
  const cases = [];
  const sizes = [{ width: 1440, height: 900 }, { width: 375, height: 900 },
    { width: 900, height: 375 }, { width: 2560, height: 720 }, { width: 320, height: 568 }];
  const initial = createWorld({ seed: 'こもれび' });
  const right = initial.width - 1, bottom = initial.height - 1;
  for (const [x, y] of [[0, 0], [right, 0], [0, bottom], [right, bottom]]) {
    const world = createWorld({ seed: 'こもれび' });
    world.tick = 600; world.weather = 'sunny';
    Object.assign(world.character, { x, y, previousX: x, previousY: y,
      facing: 'front', action: 'rest', target: null, path: [] });
    world.tiles[y * world.width + x].terrain = 'land';
    const original = JSON.stringify(world);
    const { context, page } = await isolatedPage(sizes[0], { world, reducedMotion: 'reduce' });
    try {
      for (const viewport of sizes) {
        await page.setViewportSize(viewport);
        await page.clock.runFor(32);
        // CDPのviewport変更とネイティブResizeObserverの配送は別タスク。
        // 仮想時計を進めず、実サイズに対応した整数倍率が反映されるまで待つ。
        await waitUntil(() => page.evaluate(({ expected, worldWidth }) => {
          const canvas = document.getElementById('garden');
          const wrap = document.getElementById('canvas-wrap').getBoundingClientRect();
          const box = canvas.getBoundingClientRect();
          const compact = (canvas.width - 48) / worldWidth === 8;
          const scale = Math.max(1, Math.ceil(Math.max(expected.width / (compact ? 256 : 384), expected.height / (compact ? 192 : 288))));
          return innerWidth === expected.width && innerHeight === expected.height
            && Math.abs(wrap.width - expected.width) <= 1 && Math.abs(wrap.height - expected.height) <= 1
            && Math.abs(box.width - canvas.width * scale) <= 1
            && Math.abs(box.height - canvas.height * scale) <= 1;
        }, { expected: viewport, worldWidth: world.width }), 'リサイズ後のCanvas倍率が表示領域へ追従しません。');
        const layout = await layoutFacts(page);
        assertObservationLayout(layout);
        const actor = await assertActorVisible(page, world);
        await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
        const saved = JSON.stringify(await savedWorld(page, { away: true }));
        assert.equal(saved, original, 'リサイズ・カメラ移動前後で世界JSON・tick・乱数が完全一致');
        cases.push({ x, y, viewport, canvas: layout.canvas, actor });
        if (x === right && y === bottom) await screenshot(page, `camera-edge-${viewport.width}x${viewport.height}`);
      }
    } finally { await context.close(); }
  }
  return { checks: cases.length, cases };
}

async function widerMapCase() {
  const { context, page } = await isolatedPage({ width: 1440, height: 900 });
  try {
    const facts = await page.evaluate(async () => {
      const { createWorld } = await import('/src/simulation/world.js');
      const { WIDTH, HEIGHT, INITIAL_WIDTH, INITIAL_HEIGHT } = await import('/src/core/config.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { gardenViewport } = await import('/src/rendering/viewport.js');
      const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
      await loadPikarinSprites();
      const failures = [], checks = [], scenes = [];
      const require = (condition, message) => { if (!condition && failures.length < 30) failures.push(message); };
      const input = { seed: '広がる庭の比較', climate: 'mild' };
      // 同じ庭から初期領域だけを切り出し、地図の大きさによる描画の差を調べる。
      const wideWorld = createWorld(input), oldWorld = structuredClone(wideWorld);
      oldWorld.tiles = oldWorld.tiles.filter((_, i) =>
        i % wideWorld.width < INITIAL_WIDTH && Math.floor(i / wideWorld.width) < INITIAL_HEIGHT);
      oldWorld.width = INITIAL_WIDTH;
      oldWorld.height = INITIAL_HEIGHT;
      require(oldWorld.width === 32 && oldWorld.height === 24 && wideWorld.width === WIDTH && wideWorld.height === HEIGHT,
        '初期領域と庭の寸法');
      for (const world of [oldWorld, wideWorld]) {
        world.tick = 600; world.weather = 'sunny';
        Object.assign(world.character, { x: 15, y: 14, previousX: 15, previousY: 14,
          facing: 'front', action: 'rest', intent: 'rest', path: [], target: null });
        Object.assign(world.trees[0], { x: 15, y: 15, growth: 1, vitality: 1, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) });
        Object.assign(world.bushes[0], { x: 16, y: 15, growth: 1, vitality: 1, phase: 'bloom' });
      }
      const viewports = [{ width: 1440, height: 900 }, { width: 1920, height: 1080 },
        { width: 375, height: 900 }, { width: 900, height: 375 }, { width: 2560, height: 720 }];
      let recording = false, layers = [];
      const originalCreate = document.createElement.bind(document);
      document.createElement = (...args) => {
        const element = originalCreate(...args);
        if (recording && args[0] === 'canvas') layers.push(element);
        return element;
      };
      try {
        for (const compact of [false, true]) {
          const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
          const renderer = createRenderer(canvas, { compact });
          const reference = { width: compact ? 256 : 384, height: compact ? 192 : 288 };
          require(renderer.viewWidth === reference.width && renderer.viewHeight === reference.height, `${size}: 表示基準が変化`);
          layers = [];
          const render = world => {
            const before = JSON.stringify(world);
            let result;
            recording = true;
            try { result = renderer.render(world, 520); } finally { recording = false; }
            require(before === JSON.stringify(world), `${size}: 描画で世界・乱数が変化`);
            require(canvas.width === world.width * tile + 48 && canvas.height === world.height * tile + 50
              && renderer.width === canvas.width && renderer.height === canvas.height, `${size}: 世界Canvasの寸法`);
            require(result.worldBounds.left === 24 && result.worldBounds.top === 44
              && result.worldBounds.width === world.width * tile && result.worldBounds.height === world.height * tile,
            `${size}: 世界原点と実地図の寸法`);
            require(layers.length === 2, `${size}: 合成Canvasが${layers.length}枚`);
            require(layers[0].width === layers[1].width && layers[0].height === layers[1].height
              && layers[0].width * layers[0].height < canvas.width * canvas.height / 2,
            `${size}: 主役周辺に合成範囲を限定`);
            for (const layer of [canvas, ...layers]) {
              const c = layer.getContext('2d');
              require(!c.imageSmoothingEnabled
                && c.globalAlpha === 1 && c.globalCompositeOperation === 'source-over' && c.getTransform().isIdentity,
              `${size}: サイズ切替後の合成Canvas状態`);
            }
            return { bounds: result.characterBounds, pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
          };
          const viewport = compact ? { width: 375, height: 900 } : viewports[0];
          const ratio = compact ? 1 : 0.5;
          const gallery = document.createElement('canvas');
          gallery.width = viewport.width * ratio * 2; gallery.height = viewport.height * ratio + 24;
          const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
          g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height); g.font = '12px sans-serif';
          let oldPixels, oldBounds, newPixels, newBounds, reusedLayers;
          const sizes = [];
          for (const [index, world] of [oldWorld, wideWorld, oldWorld].entries()) {
            let frame;
            for (let pass = 0; pass < 5; pass++) frame = render(world);
            sizes.push([renderer.width, renderer.height]);
            if (index === 0) { oldPixels = frame.pixels; oldBounds = frame.bounds; reusedLayers = [...layers]; }
            else require(layers.every((layer, i) => layer === reusedLayers[i]), `${size}: サイズ変更で合成Canvasを作り直す`);
            if (index === 1) { newPixels = frame.pixels; newBounds = frame.bounds; }
            if (index === 2) require(frame.pixels.every((value, p) => value === oldPixels[p]), `${size}: 初期領域へ戻した時に旧描画が変わる`);
            if (index < 2) {
              const placement = gardenViewport(canvas.width, canvas.height, viewport.width, viewport.height, frame.bounds, reference);
              const image = document.createElement('canvas'); image.width = viewport.width; image.height = viewport.height;
              const c = image.getContext('2d'); c.imageSmoothingEnabled = false;
              c.drawImage(canvas, placement.left, placement.top, placement.width, placement.height);
              g.fillStyle = '#39442c'; g.fillText(`${world.width} x ${world.height}: same dot scale / visible cells`, index * viewport.width * ratio + 4, 16);
              g.drawImage(image, index * viewport.width * ratio, 24, viewport.width * ratio, viewport.height * ratio);
            }
          }
          let changedInterior = 0;
          const [[oldWidth, oldHeight], [newWidth, newHeight]] = sizes;
          for (let y = tile; y < (oldWorld.height - 1) * tile; y++) for (let x = tile; x < (oldWorld.width - 1) * tile; x++) {
            const a = ((y + 44) * oldWidth + x + 24) * 4;
            const b = ((y + 44) * newWidth + x + 24) * 4;
            if ([0, 1, 2, 3].some(channel => oldPixels[a + channel] !== newPixels[b + channel])) changedInterior++;
          }
          require(changedInterior === 0, `${size}: 旧領域内の描画${changedInterior}画素が変化`);
          const comparisons = [];
          for (const viewport of viewports) {
            const old = gardenViewport(oldWidth, oldHeight, viewport.width, viewport.height, oldBounds, reference);
            const next = gardenViewport(newWidth, newHeight, viewport.width, viewport.height, newBounds, reference);
            const oldScale = old.width / oldWidth, newScale = next.width / newWidth;
            require(oldScale === newScale && Number.isInteger(newScale), `${size}: 同画面のドット倍率が変わる`);
            require(viewport.width / (oldScale * tile) === viewport.width / (newScale * tile)
              && viewport.height / (oldScale * tile) === viewport.height / (newScale * tile), `${size}: 表示セル範囲が変わる`);
            comparisons.push({ viewport, scale: newScale, visibleCells: [viewport.width / (newScale * tile), viewport.height / (newScale * tile)] });
          }
          const corners = [];
          const right = wideWorld.width - 1, bottom = wideWorld.height - 1;
          for (const [x, y] of [[0, 0], [right, 0], [0, bottom], [right, bottom]]) {
            const corner = structuredClone(wideWorld);
            Object.assign(corner.character, { x, y, previousX: x, previousY: y });
            const frame = render(corner);
            for (const viewport of viewports) {
              const p = gardenViewport(canvas.width, canvas.height, viewport.width, viewport.height, frame.bounds, reference);
              const scale = p.width / canvas.width, b = frame.bounds;
              require(p.left <= 0 && p.top <= 0 && p.left + p.width >= viewport.width && p.top + p.height >= viewport.height,
                `${size}/${x},${y}: 四隅に余白`);
              require(p.left + b.left * scale >= -1 && p.top + b.top * scale >= -1
                && p.left + (b.left + b.width) * scale <= viewport.width + 1
                && p.top + (b.top + b.height) * scale <= viewport.height + 1,
              `${size}/${x},${y}: 主役が画面外`);
              corners.push({ x, y, viewport, scale });
            }
            if (x === right && y === bottom) scenes.push({ name: `wider-map-southeast-${size}`, data: canvas.toDataURL() });
          }
          scenes.push({ name: `wider-map-comparison-${size}`, data: gallery.toDataURL() });
          checks.push({ size, sizes, layers: layers.length, changedInterior, comparisons, corners: corners.length });
        }
      } finally { document.createElement = originalCreate; }
      return { failures, checks, scenes };
    });
    for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
    await writeFile(resolve(output, 'wider-map-results.json'), JSON.stringify({ ...facts, scenes: facts.scenes.map(scene => scene.name) }, null, 2));
    assert.deepEqual(facts.failures, [], '世界拡張後の倍率・旧領域・四隅・Canvas再利用');
    return { checks: facts.checks, images: facts.scenes.map(scene => scene.name) };
  } finally { await context.close(); }
}

async function rendererCase() {
  const { context, page } = await isolatedPage({ width: 1440, height: 900 });
  try {
    const facts = await page.evaluate(async () => {
      const { createWorld, stepWorld } = await import('/src/simulation/world.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { loadPikarinSprites, drawPikarin } = await import('/src/rendering/pikarin.js');
      const { createCharacterMotion } = await import('/src/rendering/motion.js');
      await loadPikarinSprites();
      const world = createWorld({ seed: '視覚検証', terrain: 'waterside', climate: 'wet' });
      stepWorld(world, 2400 * 30);
      const original = JSON.stringify(world), random = world.rngState;
      const invalidCoordinates = [], alphas = new Set(), spriteAlphas = new Set();
      let draws = 0;
      for (const compact of [false, true]) {
        const canvas = document.createElement('canvas');
        const renderer = createRenderer(canvas, { compact });
        const ctx = canvas.getContext('2d');
        for (const name of ['fillRect', 'drawImage', 'translate']) {
          const originalMethod = ctx[name].bind(ctx);
          ctx[name] = (...args) => {
            const numbers = name === 'drawImage' ? args.slice(1) : args;
            if (numbers.some(value => !Number.isInteger(value)) && invalidCoordinates.length < 10) invalidCoordinates.push({ name, numbers });
            draws++;
            return originalMethod(...args);
          };
        }
        for (const time of [0, 520, 1900, 4630]) renderer.render(world, time);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 3; i < pixels.length; i += 4) alphas.add(pixels[i]);
        if (ctx.imageSmoothingEnabled) throw new Error('Canvas補間が有効');
      }
      const sprite = document.createElement('canvas'); sprite.width = 44; sprite.height = 44;
      const ctx = sprite.getContext('2d'); ctx.imageSmoothingEnabled = false;
      for (const facing of ['front', 'back', 'left', 'right']) {
        for (const [action, visualTime] of [['explore', 0], ['explore', 4600], ['sleep', 0], ['eat', 0]]) {
          ctx.clearRect(0, 0, 44, 44);
          drawPikarin(ctx, 22, 42, { facing, action, visualTime, moving: false });
          const pixels = ctx.getImageData(0, 0, 44, 44).data;
          for (let i = 3; i < pixels.length; i += 4) spriteAlphas.add(pixels[i]);
        }
      }
      const motion = createCharacterMotion();
      const reduced = motion.sample(world, 1000, true);
      return { unchanged: original === JSON.stringify(world), rngUnchanged: random === world.rngState,
        invalidCoordinates, alphas: [...alphas], spriteAlphas: [...spriteAlphas].sort((a, b) => a - b), draws,
        reduced: { exact: reduced.x === world.character.x && reduced.y === world.character.y, moving: reduced.moving } };
    });
    assert.equal(facts.unchanged, true, '描画で世界JSONを変更しない');
    assert.equal(facts.rngUnchanged, true, '描画で世界乱数を消費しない');
    assert.deepEqual(facts.invalidCoordinates, [], '描画先は整数ドット');
    assert.deepEqual(facts.alphas, [255], '世界Canvasは全面不透明');
    assert.deepEqual(facts.spriteAlphas, [0, 255], '全方向・表情の透明度は0/255');
    assert.deepEqual(facts.reduced, { exact: true, moving: false }, '動き低減では位置補間しない');
    return facts;
  } finally { await context.close(); }
}

async function gardenFeaturesCase() {
  const { context, page } = await isolatedPage({ width: 1440, height: 900 });
  try {
    const facts = await page.evaluate(async () => {
      const { createWorld } = await import('/src/simulation/world.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { drawPikarin } = await import('/src/rendering/pikarin.js');
      const scenes = [], invalid = [], seasons = [], stages = [], nests = [];
      let checks = 0;
      const hash = ctx => {
        let value = 2166136261;
        for (const byte of ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data) value = Math.imul(value ^ byte, 16777619);
        return value >>> 0;
      };
      for (const compact of [false, true]) {
        const canvas = document.createElement('canvas');
        const renderer = createRenderer(canvas, { compact });
        const ctx = canvas.getContext('2d');
        for (const name of ['fillRect', 'drawImage', 'translate']) {
          const original = ctx[name].bind(ctx);
          ctx[name] = (...args) => {
            const values = name === 'drawImage' ? args.slice(1) : args;
            if (values.some(value => !Number.isInteger(value))) invalid.push({ name, values });
            if (name === 'fillRect' && (values[2] <= 0 || values[3] <= 0)) invalid.push({ name, values });
            return original(...args);
          };
        }
        const render = world => {
          const before = JSON.stringify(world);
          renderer.render(world, 520);
          if (before !== JSON.stringify(world)) throw new Error('新機能の描画で世界が変化した');
          checks++;
          return hash(ctx);
        };
        for (const season of ['spring', 'summer', 'autumn', 'winter']) {
          const world = createWorld({ seed: '季節の比較', season });
          world.tick = 600;
          const value = render(world);
          if (!compact) seasons.push(value);
          scenes.push({ name: `season-${season}-${compact ? 'compact' : 'normal'}`, data: canvas.toDataURL() });
        }
        const world = createWorld({ seed: '変化の比較' });
        world.tick = 600;
        world.trees = [];
        world.flowers = [{ id: 0, x: 5, y: 5, kind: 0, phase: 'sprout', progress: 0.6, vitality: 0.8, lightReserve: 0 }];
        world.nextFlowerId = 1;
        for (const phase of ['sprout', 'bud', 'bloom', 'seed', 'dormant']) {
          world.flowers[0].phase = phase;
          const value = render(world);
          if (!compact) stages.push(value);
        }
        for (const amount of [0, 0.5, 1]) {
          Object.assign(world.nest, { leaves: amount, twigs: amount, comfort: amount });
          const value = render(world);
          if (!compact) nests.push(value);
        }
        const dry = render(world);
        for (let index = 0; index < world.tiles.length; index++) {
          if (world.tiles[index].terrain === 'land') Object.assign(world.tiles[index],
            { puddle: index % 5 === 0 ? 0.75 : 0, footprints: index % 5 === 1 ? 0.8 : 0,
              litter: 0, twigs: index % 7 === 1 ? 0.5 : 0 });
        }
        if (render(world) === dry) throw new Error('雨の痕跡と材料が描画に反映されない');
        scenes.push({ name: `rain-traces-${compact ? 'compact' : 'normal'}`, data: canvas.toDataURL() });
      }
      const gallery = document.createElement('canvas'); gallery.width = 440; gallery.height = 240;
      const ctx = gallery.getContext('2d'); ctx.fillStyle = '#dbe5cd'; ctx.fillRect(0, 0, 440, 240);
      const actions = ['inspect', 'shake', 'gather', 'build'];
      for (let row = 0; row < 4; row++) {
        ctx.fillStyle = '#39442c'; ctx.font = '12px sans-serif'; ctx.fillText(actions[row], 2, row * 60 + 13);
        for (let col = 0; col < 4; col++) {
          drawPikarin(ctx, 100 + col * 80, row * 60 + 55, { action: actions[row],
            facing: ['front', 'right', 'left', 'back'][col], visualTime: 520, moving: false,
            carrying: row === 3 ? (col % 2 ? 'twig' : 'leaf') : null, inspectKind: 'flower', wetness: 0.8 });
        }
      }
      scenes.push({ name: 'garden-actions', data: gallery.toDataURL() });
      return { scenes, invalid: invalid.slice(0, 10), checks, seasons, stages, nests };
    });
    for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
    assert.deepEqual(facts.invalid, [], '追加描画も整数座標・正の矩形');
    assert.equal(new Set(facts.seasons).size, 4, '4季節の景色が異なる');
    assert.equal(new Set(facts.stages).size, 5, '花の5段階を描き分ける');
    assert.equal(new Set(facts.nests).size, 3, '材料量で寝床の形が変わる');
    return { checks: facts.checks, seasons: facts.seasons, stages: facts.stages, nests: facts.nests, images: facts.scenes.map(scene => scene.name) };
  } finally { await context.close(); }
}

async function flowerRenewalCase() {
  const world = createWorld({ seed: 'ぴかりんの庭' });
  stepWorld(world, 600);
  const samples = [{ day: 0, world: structuredClone(world) }];
  for (const day of [24, 120, 240]) {
    stepWorld(world, day * 2400 + 600 - world.tick);
    samples.push({ day, world: structuredClone(world) });
  }
  const earlier = samples[2].world, later = samples[3].world;
  // 満席で同じ株が咲き続ける庭も描画対象。更新/満席安定の厳密な判定は
  // tests/longrun/renewal.test.jsで後半の全環境更新を観測して行う。
  for (const { day, world: sample } of samples) {
    assert.equal(validateWorld(sample).ok, true, `${day}日の保存状態が有効`);
    assert.ok(sample.flowers.length > 0, `${day}日に花の群落が残る`);
  }
  assert.ok(later.stats.flowersBloomed > earlier.stats.flowersBloomed, '後半にも開花が続く');
  const { context, page } = await isolatedPage({ width: 1440, height: 900 });
  try {
    const facts = await page.evaluate(async samples => {
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const images = [];
      for (const compact of [false, true]) {
        const canvas = document.createElement('canvas');
        const renderer = createRenderer(canvas, { compact });
        for (const { day, world } of samples) {
          const before = JSON.stringify(world);
          renderer.render(world, 520);
          if (JSON.stringify(world) !== before) throw new Error('花の長期描画で世界が変化');
          images.push({ name: `flower-renewal-${day}-${compact ? 'compact' : 'normal'}`, data: canvas.toDataURL() });
        }
      }
      return images;
    }, samples);
    for (const scene of facts) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
    return { images: facts.map(scene => scene.name), samples: samples.map(({ day, world }) => ({
      day, count: world.flowers.length, seeded: world.stats.flowersSeeded,
      withered: world.stats.flowersWithered, blooming: world.flowers.filter(f => f.phase === 'bloom').length,
    })) };
  } finally { await context.close(); }
}

async function rainShelterCase() {
  const { context, page } = await isolatedPage({ width: 1440, height: 900 });
  let facts;
  try {
    facts = await page.evaluate(async () => {
      const { createWorld } = await import('/src/simulation/world.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { drawPikarin, loadPikarinSprites } = await import('/src/rendering/pikarin.js');
      const { shelterPose } = await import('/src/character/shelter-pose.js');
      const { describeAction } = await import('/src/ui/narrative.js');
      await loadPikarinSprites();
      const failures = [], invalid = [], scenes = [], checks = [];
      const require = (condition, message) => { if (!condition && failures.length < 30) failures.push(message); };
      const same = (a, b, p) => a[p] === b[p] && a[p + 1] === b[p + 1] && a[p + 2] === b[p + 2] && a[p + 3] === b[p + 3];
      const base = createWorld({ seed: '雨宿りの仕草', speed: 0.5 });
      const tree = { ...base.trees[0], x: 15, y: 14, growth: 1, vitality: 1, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) };
      const flower = { ...base.flowers[0], x: 18, y: 13, phase: 'bloom', vitality: 1 };
      const bush = { ...base.bushes[0], x: 12, y: 13, phase: 'bloom', growth: 0.7, vitality: 1 };
      base.trees = [tree]; base.seeds = []; base.flowers = [flower]; base.bushes = [bush];
      base.tick = 600; base.weather = 'rain';
      Object.assign(base.character, { x: 15, y: 13, previousX: 15, previousY: 13,
        facing: 'front', action: 'shelter', intent: 'shelter', target: { x: 15, y: 13 },
        path: [], moveCooldown: 0, actionTicks: 0, lastDecisionTick: 600, wetness: 0.8 });
      for (const cell of base.tiles) Object.assign(cell, { terrain: 'land', shore: false,
        grass: 0.5, moisture: 0.6, fertility: 0.6, wear: 0, visits: 0, shade: 0,
        puddle: 0, footprints: 0, litter: 0, twigs: 0 });
      base.tiles[13 * base.width + 15].shade = 0.8;
      const setSources = (world, subject = 'all') => {
        world.flowers = subject === 'all' || subject === 'flower' ? [structuredClone(flower)] : [];
        world.bushes = subject === 'all' || subject === 'bush' ? [structuredClone(bush)] : [];
        Object.assign(world.tiles[10 * world.width + 15], {
          terrain: subject === 'all' || subject === 'water' ? 'water' : 'land', grass: 0,
        });
        world.tiles[16 * world.width + 15].puddle = subject === 'all' || subject === 'puddle' ? 0.7 : 0;
      };
      // 注視だけの配置診断。近い北1セルと、身体から離れる南2セルの同種を用意する。
      const nearSubject = { x: 15, y: 12 }, visibleSubject = { x: 15, y: 15 };
      const setRankedSources = (world, subject) => {
        world.flowers = []; world.bushes = [];
        Object.assign(world.nest, { x: 25, y: 25 });
        for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false, puddle: 0 });
        if (subject === 'flower') {
          world.flowers = [nearSubject, visibleSubject].map((point, id) => ({ ...flower, ...point, id }));
          world.nextFlowerId = Math.max(world.nextFlowerId, 2);
        } else if (subject === 'bush') {
          world.bushes = [nearSubject, visibleSubject].map((point, id) => ({ ...bush, ...point, id }));
          world.nextBushId = Math.max(world.nextBushId, 2);
        } else for (const point of [nearSubject, visibleSubject]) {
          const cell = world.tiles[point.y * world.width + point.x];
          if (subject === 'water') Object.assign(cell, { terrain: 'water', grass: 0 });
          else cell.puddle = 0.7;
        }
      };
      const removeVisibleSubject = (world, subject) => {
        if (subject === 'flower') world.flowers = world.flowers.filter(f => f.x !== visibleSubject.x || f.y !== visibleSubject.y);
        else if (subject === 'bush') world.bushes = world.bushes.filter(b => b.x !== visibleSubject.x || b.y !== visibleSubject.y);
        else Object.assign(world.tiles[visibleSubject.y * world.width + visibleSubject.x], { terrain: 'land', puddle: 0 });
      };
      const fixtures = [
        ...[0, 20, 50, 66, 80, 100, 130, 146].map(elapsed => ({ name: `${elapsed} ticks`, elapsed })),
        ...['flower', 'bush', 'water', 'puddle'].map(subject => ({ name: subject, elapsed: 20, subject })),
        { name: 'look around', elapsed: 100, subject: 'none' },
        { name: 'dry, no shake', elapsed: 66, wetness: 0.1 },
        { name: 'reduced look', elapsed: 20, time: 0, subject: 'flower' },
        { name: 'reduced shake', elapsed: 66, time: 0 },
        ...['flower', 'bush', 'water', 'puddle'].map(subject => ({ name: `visible ${subject}`, elapsed: 20, subject, ranked: true })),
      ];
      let recording = false;
      const prototype = CanvasRenderingContext2D.prototype, originals = {}, contexts = new Set();
      for (const name of ['fillRect', 'clearRect', 'drawImage', 'translate']) {
        originals[name] = prototype[name];
        prototype[name] = function (...args) {
          if (recording) {
            contexts.add(this);
            const values = name === 'drawImage' ? args.slice(1) : args;
            if (values.some(value => !Number.isInteger(value))
              || name === 'fillRect' && (values[2] <= 0 || values[3] <= 0)) invalid.push({ name, values });
          }
          return originals[name].apply(this, args);
        };
      }
      try {
        for (const compact of [false, true]) {
          const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
          const canvas = document.createElement('canvas');
          const renderer = createRenderer(canvas, { compact });
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          const render = (world, time = 700, pose = null) => {
            const before = JSON.stringify(world);
            recording = true;
            try { renderer.render(world, time, pose); } finally { recording = false; }
            require(before === JSON.stringify(world), `${size}: 描画で世界・乱数を変更`);
            for (const c of contexts) require(c.globalAlpha === 1 && c.globalCompositeOperation === 'source-over'
              && c.getTransform().isIdentity, `${size}: 合成状態の漏れ`);
            return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          };
          for (let pass = 0; pass < 5; pass++) render(base);
          const gallery = document.createElement('canvas'); gallery.width = 768; gallery.height = Math.ceil(fixtures.length / 4) * 192;
          const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
          g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height); g.font = '12px sans-serif';
          const moments = [];
          for (const [index, fixture] of fixtures.entries()) {
            const world = structuredClone(base);
            setSources(world, fixture.subject);
            if (fixture.ranked) setRankedSources(world, fixture.subject);
            world.tick = 600 + fixture.elapsed; world.character.actionTicks = fixture.elapsed;
            world.character.wetness = fixture.wetness ?? 0.8;
            const beforeSelection = JSON.stringify(world);
            const moment = shelterPose(world), text = describeAction(world), time = fixture.time ?? 700;
            require(beforeSelection === JSON.stringify(world), `${size}/${fixture.name}: 注視選択と文言で世界・乱数を変更`);
            const pixels = render(world, time), repeated = render(world, time);
            require(pixels.every((value, p) => value === repeated[p]), `${size}/${fixture.name}: 再描画不一致`);
            const reference = structuredClone(world);
            Object.assign(reference.character, { action: moment.kind === 'look' ? 'inspect' : moment.kind === 'shake' ? 'shake' : 'rest',
              facing: moment.facing, inspectKind: moment.subject });
            const expected = render(reference, time);
            require(pixels.every((value, p) => value === expected[p]), `${size}/${fixture.name}: 姿勢が共有導出と違う`);
            const restored = JSON.parse(JSON.stringify(world));
            require(JSON.stringify(shelterPose(restored)) === JSON.stringify(moment)
              && describeAction(restored) === text, `${size}/${fixture.name}: 保存再開で姿勢・文言が変化`);
            let subjectVisibility;
            if (fixture.ranked) {
              require(moment.kind === 'look' && moment.subject === fixture.subject && moment.facing === 'front'
                && moment.target?.x === visibleSubject.x && moment.target?.y === visibleSubject.y,
              `${size}/${fixture.name}: 近い北側より本体から離れた同種を見る`);
              // 位置・対象・時刻を補正せず、同じ姿勢から対象だけを除いて実画素の寄与を調べる。
              const absentSubject = structuredClone(reference); removeVisibleSubject(absentSubject, fixture.subject);
              const absentPixels = render(absentSubject, time);
              const subjectMask = document.createElement('canvas'); subjectMask.width = canvas.width; subjectMask.height = canvas.height;
              const maskContext = subjectMask.getContext('2d');
              drawPikarin(maskContext, 24 + Math.round(15.5 * tile), 44 + Math.round(13.8 * tile), { ...reference.character, visualTime: time });
              const actorPixels = maskContext.getImageData(0, 0, canvas.width, canvas.height).data;
              let visiblePixels = 0;
              for (let p = 0; p < pixels.length; p += 4) if (actorPixels[p + 3] === 0
                && Math.max(...[0, 1, 2].map(c => Math.abs(pixels[p + c] - absentPixels[p + c]))) > 1) visiblePixels++;
              require(visiblePixels > 4, `${size}/${fixture.name}: 注視対象の実画素が本体外に残る (${visiblePixels})`);
              const fallback = structuredClone(world); removeVisibleSubject(fallback, fixture.subject);
              const rawFallback = JSON.stringify(fallback), fallbackPose = shelterPose(fallback);
              require(fallbackPose.kind === 'look' && fallbackPose.subject === fixture.subject && fallbackPose.facing === 'back'
                && fallbackPose.target?.x === nearSubject.x && fallbackPose.target?.y === nearSubject.y
                && rawFallback === JSON.stringify(fallback), `${size}/${fixture.name}: 見える側がなければ旧対象を保ち世界不変`);
              subjectVisibility = { visiblePixels, fallbackPose };
            }
            render(world, time);
            const x = index % 4 * 192, y = Math.floor(index / 4) * 192;
            g.fillStyle = '#39442c'; g.fillText(`${fixture.name}: ${moment.kind}/${moment.facing}`, x + 4, y + 16);
            g.fillText(text, x + 4, y + 32, 184);
            g.drawImage(canvas, 24 + Math.round(15.5 * tile) - 48, 44 + Math.round(13.8 * tile) - 58, 96, 76, x, y + 38, 192, 152);
            moments.push({ name: fixture.name, moment, text, ...(subjectVisibility ? { subjectVisibility } : {}) });
            // 遮蔽の基準にも、描画専用の向き・仕草を使う。実際の世界は変えない。
            if (['look', 'shake'].includes(moment.kind)) {
              const absent = structuredClone(world); absent.character = null;
              render(absent, time); const backdrop = render(absent, time);
              // 候補の茂みを除いても注視先を再選択させない、同じ姿勢の比較画像。
              const plain = structuredClone(reference); plain.trees = []; plain.bushes = [];
              const actorOnly = render(plain, time);
              plain.character = null; const ground = render(plain, time);
              const withoutNest = structuredClone(plain); withoutNest.nest = null;
              const bareGround = render(withoutNest, time);
              const nearNest = world.nest && Math.abs(world.character.x - world.nest.x)
                + Math.abs(world.character.y - world.nest.y) < 3;
              const maskCanvas = document.createElement('canvas'); maskCanvas.width = canvas.width; maskCanvas.height = canvas.height;
              const m = maskCanvas.getContext('2d');
              drawPikarin(m, 24 + Math.round(15.5 * tile), 44 + Math.round(13.8 * tile), { ...reference.character, visualTime: time });
              const mask = m.getImageData(0, 0, canvas.width, canvas.height).data;
              let outsideChanged = 0, retentionFailures = 0, outsideRounding = 0;
              for (let p = 0; p < pixels.length; p += 4) {
                // 近くの現役寝床にも遮蔽補助がある。実際の寝床画素以外は従来どおり厳密に保つ。
                if (mask[p + 3] === 0 && same(actorOnly, ground, p) && (!nearNest || same(ground, bareGround, p))
                  && !same(pixels, backdrop, p)) {
                  // 雨の半透明色を直接/別Canvasへ重ねる際のRGB丸めは1階調まで許す。
                  const delta = Math.max(...[0, 1, 2].map(c => Math.abs(pixels[p + c] - backdrop[p + c])));
                  if (delta > 1) outsideChanged++;
                  else outsideRounding++;
                }
                if (mask[p + 3] === 255) for (let c = 0; c < 3; c++) {
                  if (pixels[p + c] < actorOnly[p + c] * 0.68 - 3
                    || pixels[p + c] > actorOnly[p + c] * 0.68 + 255 * 0.32 + 3) retentionFailures++;
                }
              }
              require(outsideChanged === 0 && retentionFailures === 0,
                `${size}/${fixture.name}: 仕草中の遮蔽 外側${outsideChanged}/保持${retentionFailures}`);
              moments.at(-1).occlusion = { outsideChanged, retentionFailures, outsideRounding };
            }
          }
          const moving = structuredClone(base); moving.tick = 620; moving.character.actionTicks = 20;
          const pose = { x: 15.25, y: 13, moving: true };
          const motionPixels = render(moving, 700, pose);
          const walking = structuredClone(moving); walking.character.action = 'walk';
          const walkingPixels = render(walking, 700, pose);
          require(motionPixels.every((value, p) => value === walkingPixels[p]), `${size}: 歩行補間中も仕草を表示`);
          const reduced = structuredClone(base); setSources(reduced, 'flower');
          reduced.character.actionTicks = 20;
          const reducedLook = render(reduced, 0), fixedAgain = render(reduced, 0);
          require(reducedLook.every((value, p) => value === fixedAgain[p]), `${size}: 動き低減で微動が変わる`);
          reduced.character.actionTicks = 66;
          require(render(reduced, 0).some((value, p) => value !== reducedLook[p]), `${size}: 動き低減で実tickの切替まで消える`);
          scenes.push({ name: `rain-shelter-sequence-${size}`, data: gallery.toDataURL() });
          checks.push({ size, moments });
        }
      } finally { for (const [name, method] of Object.entries(originals)) prototype[name] = method; }
      const resumeWorld = structuredClone(base); setSources(resumeWorld, 'flower');
      resumeWorld.tick = 620; resumeWorld.character.actionTicks = 20;
      return { scenes, failures, invalid: invalid.slice(0, 10), checks, resumeWorld };
    });
    for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
    assert.deepEqual(facts.invalid, [], '雨宿り仕草・遮蔽は整数ドット');
    assert.deepEqual(facts.failures, [], '雨宿りの姿勢・文言・世界不変・動き低減・遮蔽');
  } finally { await context.close(); }
  const resumes = [];
  for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 900 }]) {
    const session = await isolatedPage(viewport, { world: facts.resumeWorld, reducedMotion: 'reduce' });
    try {
      const before = await session.page.evaluate(async world => {
        const { shelterPose } = await import('/src/character/shelter-pose.js');
        const { describeAction } = await import('/src/ui/narrative.js');
        return { world, moment: shelterPose(world), expectedText: describeAction(world), text: document.getElementById('current-action').textContent };
      }, await savedWorld(session.page));
      assert.equal(before.text, before.expectedText, '実ブラウザの行動文が同じ姿勢から導かれる');
      assert.deepEqual(before.world, facts.resumeWorld, '再開直後の保存を変更しない');
      const initialHash = await pixelHash(session.page);
      await session.page.reload({ waitUntil: 'load' });
      await waitUntil(() => session.page.evaluate(() => document.body.classList.contains('observing')), '雨宿り再開待ち');
      await session.page.clock.runFor(32);
      assert.equal(await pixelHash(session.page), initialHash, '雨宿り再読込後の静止姿勢が一致');
      assert.equal(await session.page.locator('#current-action').textContent(), before.expectedText, '再開後の行動文が一致');
      await session.page.clock.runFor(200);
      assert.equal(await pixelHash(session.page), initialHash, '実tickの間は動き低減で静止');
      await screenshot(session.page, `rain-shelter-resumed-${viewport.width}`);
      await session.page.clock.runFor(12500);
      const restingText = await session.page.locator('#current-action').textContent();
      assert.equal(restingText, '雨宿りしながらひと休みしています', '動き低減でも実tickに従って注視から休息へ戻る');
      resumes.push({ viewport, moment: before.moment, text: before.text, restingText });
    } finally { await session.context.close(); }
  }
  const report = { checks: facts.checks, resumes, images: facts.scenes.map(scene => scene.name), failures: facts.failures, invalid: facts.invalid };
  await writeFile(resolve(output, 'rain-shelter-results.json'), JSON.stringify(report, null, 2));
  return report;
}

async function bushesCase() {
  const { context, page } = await isolatedPage({ width: 1440, height: 900 });
  try {
    const facts = await page.evaluate(async () => {
      const { createWorld } = await import('/src/simulation/world.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { drawPikarin, loadPikarinSprites } = await import('/src/rendering/pikarin.js');
      await loadPikarinSprites();
      const scenes = [], checks = [], invalid = [], failures = [], contexts = new Set();
      const require = (condition, message) => { if (!condition && failures.length < 20) failures.push(message); };
      const same = (a, b, p) => a[p] === b[p] && a[p + 1] === b[p + 1] && a[p + 2] === b[p + 2] && a[p + 3] === b[p + 3];
      const hash = pixels => { let value = 2166136261; for (const byte of pixels) value = Math.imul(value ^ byte, 16777619); return value >>> 0; };
      let recording = false, layerCount = 0;
      const prototype = CanvasRenderingContext2D.prototype, originals = {};
      const originalCreate = document.createElement.bind(document);
      document.createElement = (...args) => { if (recording && args[0] === 'canvas') layerCount++; return originalCreate(...args); };
      for (const name of ['fillRect', 'clearRect', 'drawImage', 'translate']) {
        originals[name] = prototype[name];
        prototype[name] = function (...args) {
          if (recording) {
            contexts.add(this);
            const values = name === 'drawImage' ? args.slice(1) : args;
            if (values.some(value => !Number.isInteger(value))
              || (name === 'fillRect' && (values[2] <= 0 || values[3] <= 0))) invalid.push({ name, values });
          }
          return originals[name].apply(this, args);
        };
      }
      try {
        for (const compact of [false, true]) {
          const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
          const renderer = createRenderer(canvas, { compact });
          const world = createWorld({ seed: '大きな花の茂み' });
          world.tick = 600; world.weather = 'sunny'; world.trees = []; world.bushes = [];
          world.flowers = []; world.seeds = []; world.nest = null;
          const actor = world.character; world.character = null;
          for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false,
            moisture: 0.55, shade: 0, grass: 0.6, fertility: 0.6, wear: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
          const bush = { id: 0, x: 15, y: 13, shape: 5417, kind: 1,
            growth: 1, vitality: 1, reserve: 1, phase: 'bloom', progress: 0.5 };
          const render = () => {
            const before = JSON.stringify(world);
            recording = true;
            try { renderer.render(world, 520); } finally { recording = false; }
            require(before === JSON.stringify(world), `${size}: 描画で世界・乱数が変化`);
            for (const context of contexts) require(context.globalAlpha === 1
              && context.globalCompositeOperation === 'source-over' && context.getTransform().isIdentity,
            `${size}: 合成状態が漏れる`);
            return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          };
          layerCount = 0;
          for (let pass = 0; pass < 5; pass++) render();
          const ground = render();
          const fixtures = [
            { name: 'young', growth: 0.05, phase: 'sprout' },
            { name: 'growing', growth: 0.35, phase: 'bud' },
            { name: 'bud', phase: 'bud', progress: 0.8 },
            { name: 'bloom', phase: 'bloom' },
            { name: 'seed', phase: 'seed' },
            { name: 'dormant', phase: 'dormant' },
            { name: 'weak', vitality: 0.18, phase: 'dormant' },
            { name: 'recovering', growth: 0.65, vitality: 0.7, phase: 'sprout' },
            ...['spring', 'summer', 'autumn', 'winter'].map(season => ({ name: season, season })),
            { name: 'exhausted', growth: 0, vitality: 0.001, reserve: 0.04, phase: 'dormant' },
            { name: 'cream', kind: 0 },
            { name: 'lavender', kind: 2 },
            { name: 'other-shape', shape: 1187 },
            { name: 'bloom-opening', phase: 'bloom', progress: 0 },
            { name: 'bloom-fading', phase: 'bloom', progress: 0.82 },
            { name: 'bloom-spent', phase: 'bloom', progress: 1 },
            { name: 'seed-green', phase: 'seed', progress: 0 },
            { name: 'seed-ripe', phase: 'seed', progress: 1 },
            ...['bud', 'bloom', 'seed'].map(phase => ({ name: `single-${phase}`, phase, vitality: 0.17 })),
          ];
          const gallery = document.createElement('canvas'); gallery.width = 640; gallery.height = Math.ceil(fixtures.length / 4) * 144;
          const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
          g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height); g.font = '12px sans-serif';
          const areas = {}, stages = [], seasonal = [], bloomProgress = [], seedProgress = [], singleStages = [];
          let exhaustedRoot = null;
          for (const [index, fixture] of fixtures.entries()) {
            world.config.season = fixture.season ?? 'spring';
            world.bushes = [{ ...bush, ...fixture }];
            const pixels = render(), repeated = render();
            require(pixels.every((value, p) => value === repeated[p]), `${size}/${fixture.name}: 再描画不一致`);
            const value = hash(pixels);
            if (!fixture.season) {
              let area = 0;
              for (let p = 0; p < pixels.length; p += 4) if (!same(pixels, ground, p)) area++;
              areas[fixture.name] = area;
              if (fixture.name === 'exhausted') {
                const rootX = 24 + Math.round((bush.x + 0.5) * tile), rootY = 44 + Math.round((bush.y + 0.7) * tile);
                const points = [];
                for (let p = 0; p < pixels.length; p += 4) if (!same(pixels, ground, p)) points.push(p / 4);
                exhaustedRoot = { area, atRoot: !same(pixels, ground, (rootY * canvas.width + rootX) * 4),
                  left: Math.min(...points.map(p => p % canvas.width)) - rootX,
                  right: Math.max(...points.map(p => p % canvas.width)) - rootX,
                  top: Math.min(...points.map(p => Math.floor(p / canvas.width))) - rootY,
                  bottom: Math.max(...points.map(p => Math.floor(p / canvas.width))) - rootY };
              }
            }
            if (['bud', 'bloom', 'seed', 'dormant', 'young'].includes(fixture.name)) stages.push(value);
            if (fixture.name === 'bloom' || fixture.name.startsWith('bloom-')) bloomProgress.push(value);
            if (fixture.name.startsWith('seed-')) seedProgress.push(value);
            if (fixture.name.startsWith('single-')) singleStages.push(value);
            if (fixture.season) seasonal.push(value);
            const x = index % 4 * 160, y = Math.floor(index / 4) * 144;
            g.fillStyle = '#39442c'; g.fillText(`${size}: ${fixture.name}`, x + 4, y + 16);
            g.drawImage(canvas, 24 + Math.round((bush.x + 0.5) * tile) - 40, 44 + Math.round((bush.y + 0.7) * tile) - 48,
              80, 60, x, y + 22, 160, 120);
          }
          require(areas.young < areas.bloom * 0.5 && areas.growing < areas.bloom, `${size}: 成長の大きさが区別できない`);
          require(areas.weak < areas.bloom * 0.7, `${size}: 衰弱で葉量が減らない`);
          // 若株も根元だけの段階を持つため、その面積比では葉塊の有無を判定できない。
          // 地面との差から、影を含めても半セル内の低い根元だけが実在することを確認する。
          require(exhaustedRoot?.atRoot && exhaustedRoot.area <= 24
            && exhaustedRoot.right - exhaustedRoot.left + 1 <= Math.ceil(tile / 2)
            && exhaustedRoot.bottom - exhaustedRoot.top + 1 <= Math.ceil(tile / 2)
            && exhaustedRoot.top >= -2 && exhaustedRoot.bottom <= 3,
          `${size}: 極弱の休眠株が低い根元にならない`);
          require(new Set(stages).size === 5 && new Set(seasonal).size === 4, `${size}: 段階・季節の描き分け不足`);
          require(new Set(bloomProgress).size === 4, `${size}: 開きかけ・満開・咲き終わり・花後の形が区別できない`);
          require(new Set(seedProgress).size === 2, `${size}: 種房の成熟が読めない`);
          require(new Set(singleStages).size === 3, `${size}: 1輪でもつぼみ・花・種房を区別できる`);
          scenes.push({ name: `bushes-stages-${size}`, data: gallery.toDataURL() });
          world.config.season = 'spring';
          const overlappingBushes = [bush, { ...bush, id: 1, x: 16, shape: 1187, kind: 0 }];
          const tree = { id: 0, x: 14, y: 13, growth: 1, vitality: 1, shape: 5387, fruit: 2, branches: [4, 0].map(direction => ({ parent: -1, direction, length: 1 })) };
          const overlapGallery = document.createElement('canvas'); overlapGallery.width = 640; overlapGallery.height = 180;
          const og = overlapGallery.getContext('2d'); og.imageSmoothingEnabled = false;
          og.fillStyle = '#eef0e4'; og.fillRect(0, 0, 640, 180); og.font = '12px sans-serif';
          for (const [index, facing] of ['front', 'right', 'left', 'back'].entries()) {
            Object.assign(actor, { x: 15, y: 12, facing, action: 'explore', carrying: null, wetness: 0 });
            const point = { x: 24 + Math.round(15.5 * tile), y: 44 + Math.round(12.8 * tile) };
            const maskCanvas = document.createElement('canvas'); maskCanvas.width = canvas.width; maskCanvas.height = canvas.height;
            const m = maskCanvas.getContext('2d'); drawPikarin(m, point.x, point.y, { ...actor, visualTime: 520 });
            const mask = m.getImageData(0, 0, canvas.width, canvas.height).data;
            world.character = null; world.bushes = []; world.trees = [];
            const plain = render();
            world.character = actor;
            const actorOnly = render();
            world.character = null; world.bushes = overlappingBushes; world.trees = [tree];
            render(); const absent = render();
            world.character = actor;
            const combined = render(), repeated = render();
            require(combined.every((value, p) => value === repeated[p]), `${size}/${facing}: 遮蔽再描画不一致`);
            let outsideChanged = 0, bodyChanged = 0, retentionFailures = 0;
            for (let p = 0; p < combined.length; p += 4) {
              if (mask[p + 3] === 0 && same(actorOnly, plain, p) && !same(combined, absent, p)) outsideChanged++;
              if (mask[p + 3] === 255) {
                if (!same(combined, actorOnly, p)) bodyChanged++;
                for (let c = 0; c < 3; c++) if (combined[p + c] < actorOnly[p + c] * 0.68 - 3
                  || combined[p + c] > actorOnly[p + c] * 0.68 + 255 * 0.32 + 3) retentionFailures++;
              }
            }
            require(outsideChanged === 0 && retentionFailures === 0 && bodyChanged >= 8,
              `${size}/${facing}: 木と茂みの多重遮蔽 外側${outsideChanged}/保持${retentionFailures}/重なり${bodyChanged}`);
            og.fillStyle = '#39442c'; og.fillText(`${size}: ${facing}`, index * 160 + 4, 16);
            og.drawImage(canvas, point.x - 40, point.y - 55, 80, 76, index * 160, 24, 160, 152);
            world.character = null;
            require(render().every((value, p) => value === absent[p]), `${size}/${facing}: 主役消失後に透過が残る`);
          }
          Object.assign(actor, { x: 15, y: 14, facing: 'front' });
          world.character = actor; world.bushes = overlappingBushes; world.trees = [tree];
          const behindObjects = render();
          world.bushes = []; world.trees = [];
          const actorInFront = render();
          const frontMaskCanvas = document.createElement('canvas');
          frontMaskCanvas.width = canvas.width; frontMaskCanvas.height = canvas.height;
          const fm = frontMaskCanvas.getContext('2d');
          drawPikarin(fm, 24 + Math.round(15.5 * tile), 44 + Math.round(14.8 * tile), { ...actor, visualTime: 520 });
          const frontMask = fm.getImageData(0, 0, canvas.width, canvas.height).data;
          let behindChangedBody = 0;
          for (let p = 0; p < frontMask.length; p += 4) {
            if (frontMask[p + 3] === 255 && !same(behindObjects, actorInFront, p)) behindChangedBody++;
          }
          require(behindChangedBody === 0, `${size}: 背後の木と茂みが本体を覆う`);
          require(layerCount <= 2, `${size}: 合成Canvasが${layerCount}枚に増殖`);
          scenes.push({ name: `bushes-overlap-${size}`, data: overlapGallery.toDataURL() });
          world.character = { ...actor, x: 16, y: 13, facing: 'front' };
          world.trees = [{ ...tree, x: 22, y: 13 }];
          world.bushes = [{ ...bush, x: 10 }, { ...bush, id: 1, x: 5, y: 10, kind: 2, shape: 2157, growth: 0.3, phase: 'bud' }];
          world.flowers = [{ id: 0, x: 14, y: 14, kind: 1, phase: 'bloom', progress: 0.5, vitality: 1, lightReserve: 0 }];
          render(); scenes.push({ name: `bushes-comparison-${size}`, data: canvas.toDataURL() });
          checks.push({ size, areas, exhaustedRoot, stages, seasonal, layerCount });
        }
      } finally {
        for (const [name, method] of Object.entries(originals)) prototype[name] = method;
        document.createElement = originalCreate;
      }
      return { scenes, checks, failures, invalid: invalid.slice(0, 10) };
    });
    for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
    await writeFile(resolve(output, 'bushes-results.json'), JSON.stringify({ ...facts, scenes: facts.scenes.map(scene => scene.name) }, null, 2));
    assert.deepEqual(facts.invalid, [], '茂みと合成レイヤーは整数ドット');
    assert.deepEqual(facts.failures, [], '茂みの成長・段階・季節・世界不変・木との多重遮蔽');
    return { checks: facts.checks, images: facts.scenes.map(scene => scene.name) };
  } finally { await context.close(); }
}

async function canopyVisibilityCase() {
  const { context, page } = await isolatedPage({ width: 1440, height: 900 });
  try {
    const facts = await page.evaluate(async () => {
      const { createWorld } = await import('/src/simulation/world.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { drawPikarin, loadPikarinSprites } = await import('/src/rendering/pikarin.js');
      await loadPikarinSprites();
      const scenes = [], checks = [], failures = [], invalid = [], warmupChanges = [], contexts = new Set();
      const require = (condition, message) => { if (!condition && failures.length < 20) failures.push(message); };
      const samePixel = (a, b, offset) => a[offset] === b[offset] && a[offset + 1] === b[offset + 1]
        && a[offset + 2] === b[offset + 2] && a[offset + 3] === b[offset + 3];
      const cases = [
        { name: 'front-spring', facing: 'front', season: 'spring', offsetX: 2 },
        { name: 'right-summer-three', facing: 'right', season: 'summer', count: 3, carrying: 'twig', action: 'carry' },
        { name: 'left-autumn-walk', facing: 'left', season: 'autumn', action: 'walk', offsetX: 2,
          pose: { x: 15.3, y: 12.2, moving: true } },
        { name: 'back-winter-sleep', facing: 'back', season: 'winter', action: 'sleep', time: 2700 },
        { name: 'front-spring-sapling', facing: 'front', season: 'spring', growth: 0.15 },
        { name: 'front-autumn-weak', facing: 'front', season: 'autumn', vitality: 0.18 },
        { name: 'front-summer-behind', facing: 'front', season: 'summer', behind: true },
        { name: 'left-spring-shake', facing: 'left', season: 'spring', action: 'shake', wetness: 0.8 },
        { name: 'front-spring-equal-depth', facing: 'front', season: 'spring',
          pose: { x: 15, y: (13 + 0.7) - 0.8, moving: true } },
      ];
      // 最終画面だけでなく、透過レイヤー内も整数ドットと状態復元を調べる。
      let recording = false, layerCount = 0;
      const prototype = CanvasRenderingContext2D.prototype, originals = {};
      const originalCreate = document.createElement.bind(document);
      document.createElement = (...args) => {
        if (recording && args[0] === 'canvas') layerCount++;
        return originalCreate(...args);
      };
      for (const name of ['fillRect', 'clearRect', 'drawImage', 'translate']) {
        originals[name] = prototype[name];
        prototype[name] = function (...args) {
          if (recording) {
            contexts.add(this);
            const values = name === 'drawImage' ? args.slice(1) : args;
            if (values.some(value => !Number.isInteger(value))
              || (name === 'fillRect' && (values[2] <= 0 || values[3] <= 0))) invalid.push({ name, values });
          }
          return originals[name].apply(this, args);
        };
      }
      const recorded = operation => {
        recording = true;
        try { return operation(); } finally { recording = false; }
      };
      try {
        for (const compact of [false, true]) {
          const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
          layerCount = 0;
          const renderer = recorded(() => createRenderer(canvas, { compact }));
          const gallery = document.createElement('canvas'); gallery.width = 576; gallery.height = cases.length * 190;
          const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false;
          g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height);
          g.font = '11px sans-serif';
          for (const [index, fixture] of cases.entries()) {
            const label = `${size}/${fixture.name}`;
            const world = createWorld({ seed: '樹冠の画素保持', season: fixture.season });
            world.tick = 600; world.weather = 'sunny'; world.flowers = []; world.seeds = []; world.nest = null; world.bushes = [];
            for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false, shade: 0,
              grass: 0.5, moisture: 0.55, wear: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
            Object.assign(world.character, { x: 15, y: 12, facing: fixture.facing,
              action: fixture.action ?? 'explore', carrying: fixture.carrying ?? null,
              wetness: fixture.wetness ?? 0, materialKind: null });
            world.trees = Array.from({ length: fixture.count ?? 1 }, (_, i) => ({ id: i,
              // 幅44pxの主役に全樹冠が隠れないよう、単木の外側保持ケースは2セルずらす。
              x: fixture.count ? 14 + i : 15 + (fixture.offsetX ?? 0), y: fixture.behind ? 11 : 13,
              growth: fixture.growth ?? 1, vitality: fixture.vitality ?? 1, exhaustion: 0,
              shape: 5417 + i * 881, fruit: 3, branches: [4, 0].map(direction => ({ parent: -1, direction, length: fixture.growth ?? 1 })) }));
            const character = world.character, trees = world.trees, time = fixture.time ?? 520;
            const position = fixture.pose ?? character;
            const point = { x: 24 + Math.round((position.x + 0.5) * tile), y: 44 + Math.round((position.y + 0.8) * tile) };
            const maskCanvas = document.createElement('canvas');
            maskCanvas.width = world.width * tile + 48; maskCanvas.height = world.height * tile + 50;
            // 寝息で肩を1px縮めるときも、比較先と同じ描画条件で輪郭を取る。
            const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
            drawPikarin(maskCtx, point.x, point.y, { ...character, visualTime: time, moving: fixture.pose?.moving });
            const mask = maskCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
            const render = (actor, forest) => {
              world.character = actor; world.trees = forest;
              const before = JSON.stringify(world), poseBefore = JSON.stringify(fixture.pose);
              const result = recorded(() => renderer.render(world, time, actor ? fixture.pose ?? null : null));
              require(before === JSON.stringify(world) && poseBefore === JSON.stringify(fixture.pose), `${label}: 世界・乱数・poseが変化`);
              require(Boolean(result.characterBounds) === Boolean(actor), `${label}: 主役不在の境界情報`);
              for (const context of contexts) require(context.globalAlpha === 1
                && context.globalCompositeOperation === 'source-over' && context.getTransform().isIdentity,
              `${label}: Canvas合成状態が漏れる`);
              return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            };
            if (index === 0) {
              // Chromeは最初の読取数回で影の丸めが切り替わることがある。
              // マスク未使用の不在画面だけを反復し、比較用のCanvasを先に安定させる。
              let previous = render(null, trees);
              const changes = [];
              for (let pass = 0; pass < 5; pass++) {
                const next = render(null, trees);
                let changed = 0;
                for (let p = 0; p < next.length; p += 4) if (!samePixel(previous, next, p)) changed++;
                changes.push(changed); previous = next;
              }
              require(changes.at(-1) === 0, `${label}: 主役不在の連続描画が安定しない`);
              render(character, []);
              const afterPlainActor = render(null, trees);
              let afterActorChanges = 0, maximumChannelChange = 0;
              for (let p = 0; p < previous.length; p += 4) if (!samePixel(previous, afterPlainActor, p)) {
                afterActorChanges++;
                for (let c = 0; c < 3; c++) maximumChannelChange = Math.max(maximumChannelChange,
                  Math.abs(previous[p + c] - afterPlainActor[p + c]));
              }
              warmupChanges.push({ size, changes, afterActorChanges, maximumChannelChange });
            }
            const ground = render(null, []), absent = render(null, trees);
            const crop = column => {
              const x = column * 192, y = index * 190;
              g.fillStyle = '#39442c'; g.fillText(`${fixture.name}: ${['tree', 'actor', 'together'][column]}`, x + 3, y + 14);
              g.drawImage(canvas, point.x - 48, point.y - 65, 96, 84, x, y + 20, 192, 168);
            };
            crop(0);
            const actorOnly = render(character, []); crop(1);
            const combined = render(character, trees); crop(2);
            const repeated = render(character, trees);
            require(combined.every((value, p) => value === repeated[p]), `${label}: 再描画不一致`);
            const absentAfter = render(null, trees);
            const sampleDifferences = [];
            for (let p = 0; p < absent.length && sampleDifferences.length < 4; p += 4) {
              if (!samePixel(absent, absentAfter, p)) sampleDifferences.push({
                x: p / 4 % canvas.width, y: Math.floor(p / 4 / canvas.width),
                before: [...absent.slice(p, p + 4)], after: [...absentAfter.slice(p, p + 4)],
              });
            }
            require(sampleDifferences.length === 0, `${label}: 主役消失後の差分${JSON.stringify(sampleDifferences)}`);
            let outsideTreePixels = 0, outsideChanged = 0, overlappingPixels = 0, bodyChanged = 0;
            let retentionFailures = 0, darkFacePixels = 0;
            for (let p = 0; p < canvas.width * canvas.height; p++) {
              const offset = p * 4, y = Math.floor(p / canvas.width);
              const onTree = !samePixel(absent, ground, offset);
              if (mask[offset + 3] === 0) {
                // 主役の地面影は変わるため、同背景の対照でその差分だけを除く。
                if (samePixel(actorOnly, ground, offset)) {
                  if (onTree && y < point.y - 5) outsideTreePixels++;
                  if (!samePixel(combined, absent, offset)) outsideChanged++;
                }
                continue;
              }
              require(mask[offset + 3] === 255, `${label}: 主役マスクの中間alpha`);
              if (onTree) overlappingPixels++;
              if (!samePixel(combined, actorOnly, offset)) bodyChanged++;
              if (fixture.behind) {
                if (!samePixel(combined, actorOnly, offset)) retentionFailures++;
              } else {
                // 木の色に依存せず、一本では68%、三本重なる時も少なくとも78%本人の色を保つ。
                const minimum = fixture.name === 'right-summer-three' ? .78 : .68;
                for (let c = 0; c < 3; c++) if (combined[offset + c] < actorOnly[offset + c] * minimum - 3
                  || combined[offset + c] > actorOnly[offset + c] * minimum + 255 * (1 - minimum) + 3) retentionFailures++;
              }
              if (fixture.facing !== 'back' && y > point.y - 34 && y < point.y - 16
                && mask[offset] < 130 && mask[offset + 1] < 100 && combined[offset + 1] < 155) darkFacePixels++;
            }
            require(outsideChanged === 0, `${label}: 本体外${outsideChanged}画素まで木が薄くなった`);
            require(retentionFailures === 0, `${label}: 前後/本体色の保持違反${retentionFailures}画素`);
            require(overlappingPixels >= 8, `${label}: 主役と木が重ならず検証が空振り`);
            if (!fixture.behind) require(bodyChanged >= 8, `${label}: 主役の前の木が完全に消えた`);
            if (['front-spring', 'right-summer-three', 'left-autumn-walk'].includes(fixture.name)) require(outsideTreePixels >= 8,
              `${label}: 主役外の樹冠保持を検証できない`);
            if (fixture.facing !== 'back') require(darkFacePixels >= 4, `${label}: 顔の暗い輪郭を読み取れない`);
            checks.push({ size, fixture: fixture.name, outsideTreePixels, overlappingPixels, bodyChanged, darkFacePixels });
          }
          require(layerCount <= 2, `${size}: 再利用用Canvasが${layerCount}枚に増殖`);
          scenes.push({ name: `canopy-visibility-${size}`, data: gallery.toDataURL() });
        }
      } finally {
        for (const [name, method] of Object.entries(originals)) prototype[name] = method;
        document.createElement = originalCreate;
      }
      return { scenes, checks, warmupChanges, failures, invalid: invalid.slice(0, 10) };
    });
    for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
    await writeFile(resolve(output, 'canopy-results.json'), JSON.stringify({ ...facts, scenes: facts.scenes.map(scene => scene.name) }, null, 2));
    assert.deepEqual(facts.invalid, [], '本画面・遮蔽レイヤーとも整数座標・正の矩形');
    assert.deepEqual(facts.failures, [], '本体外の樹冠保持・多重遮蔽・前後・再描画の回帰');
    return { checks: facts.checks, warmupChanges: facts.warmupChanges, images: facts.scenes.map(scene => scene.name) };
  } finally { await context.close(); }
}

async function groundMaterialsCase() {
  const { context, page } = await isolatedPage({ width: 1440, height: 900 });
  try {
    const facts = await page.evaluate(async () => {
      const { createWorld } = await import('/src/simulation/world.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const scenes = [], checks = [], invalid = [];
      const amounts = [0, 0.03, 0.08, 0.16, 0.4, 0.7, 1];
      for (const compact of [false, true]) {
        const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const renderer = createRenderer(canvas, { compact });
        for (const name of ['fillRect', 'drawImage', 'translate']) {
          const original = ctx[name].bind(ctx);
          ctx[name] = (...args) => {
            const values = name === 'drawImage' ? args.slice(1) : args;
            if (values.some(value => !Number.isInteger(value))
              || (name === 'fillRect' && (values[2] <= 0 || values[3] <= 0))) invalid.push({ name, values });
            return original(...args);
          };
        }
        const world = createWorld({ seed: '落材の読み取り' });
        world.tick = 600; world.weather = 'cloudy';
        world.trees = []; world.bushes = []; world.flowers = []; world.seeds = []; world.nest = null; world.character = null;
        for (const cell of world.tiles) Object.assign(cell, { terrain: 'land', shore: false,
          moisture: 0.55, fertility: 0.6, shade: 0, grass: 0.6, wear: 0,
          puddle: 0, footprints: 0, litter: 0, twigs: 0 });
        const render = () => {
          const before = JSON.stringify(world);
          renderer.render(world, 520);
          if (before !== JSON.stringify(world)) throw new Error('落材の描画で世界または乱数が変化');
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        render();
        for (const season of ['spring', 'summer', 'autumn', 'winter']) {
          world.config.season = season;
          for (const cell of world.tiles) cell.twigs = 0;
          const baseline = render();
          let fullMask, lightMask, lightPixels;
          const totals = [], frames = [];
          for (const amount of amounts) {
            for (const cell of world.tiles) cell.twigs = amount;
            const pixels = render(), repeated = render();
            if (pixels.some((value, index) => value !== repeated[index])) throw new Error('落材の再描画が不一致');
            const mask = new Uint8Array(canvas.width * canvas.height);
            const perCell = new Uint16Array(world.width * world.height);
            for (let p = 0; p < mask.length; p++) {
              const offset = p * 4;
              if (pixels[offset] === baseline[offset] && pixels[offset + 1] === baseline[offset + 1]
                && pixels[offset + 2] === baseline[offset + 2]) continue;
              mask[p] = 1;
              const x = Math.floor(((p % canvas.width) - 24) / tile);
              const y = Math.floor((Math.floor(p / canvas.width) - 44) / tile);
              if (x < 0 || y < 0 || x >= world.width || y >= world.height) throw new Error('外縁へ採集材料が描かれた');
              perCell[y * world.width + x]++;
            }
            const total = perCell.reduce((sum, count) => sum + count, 0);
            if (amount === 0 && total !== 0) throw new Error('材料ゼロなのに描画が残る');
            if (amount >= 0.16 && perCell.some(count => count === 0)) throw new Error('採集できる材料が地面に表示されない');
            if (Math.max(...perCell) > tile * tile / 3) throw new Error('落材がセルの三分の一以上を覆う');
            totals.push(total);
            if (amount === 0.16) { lightMask = mask; lightPixels = pixels; }
            if (amount === 1) fullMask = mask;
            if (season === 'spring') {
              const frame = document.createElement('canvas'); frame.width = canvas.width; frame.height = canvas.height;
              frame.getContext('2d').drawImage(canvas, 0, 0); frames.push(frame);
            }
          }
          if (totals.some((count, index) => index && count < totals[index - 1])) throw new Error('量の増加で材料の表示面積が減る');
          if (totals.at(-1) <= totals[amounts.indexOf(0.4)]) throw new Error('積もった小枝の量が形に現れない');
          if (lightMask.some((value, index) => value && !fullMask[index])) throw new Error('蓄積で小枝の位置が変化した');
          for (const cell of world.tiles) cell.twigs = 0.16;
          if (render().some((value, index) => value !== lightPixels[index])) throw new Error('量を戻しても同じ材料配置に戻らない');
          for (const cell of world.tiles) cell.twigs = 0;
          if (render().some((value, index) => value !== baseline[index])) throw new Error('材料消失後の地面が復元しない');
          checks.push({ size, season, kind: 'twigs', totals });
          if (season === 'spring') {
            const gallery = document.createElement('canvas'); gallery.width = canvas.width * 4; gallery.height = (canvas.height + 22) * 2;
            const g = gallery.getContext('2d'); g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height);
            g.font = '12px sans-serif'; g.fillStyle = '#39442c';
            frames.forEach((frame, index) => {
              const x = index % 4 * canvas.width, y = Math.floor(index / 4) * (canvas.height + 22);
              g.fillText(`twigs ${amounts[index]}`, x + 4, y + 15); g.drawImage(frame, x, y + 22);
            });
            scenes.push({ name: `ground-material-twigs-${size}`, data: gallery.toDataURL() });
          }

          for (const cell of world.tiles) cell.twigs = 0.7;
          render(); scenes.push({ name: `ground-material-${season}-${size}`, data: canvas.toDataURL() });
        }
      }
      return { scenes, checks, invalid: invalid.slice(0, 10) };
    });
    for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
    assert.deepEqual(facts.invalid, [], '落材は整数座標と正の矩形で描く');
    assert.equal(facts.checks.length, 8);
    return { checks: facts.checks, images: facts.scenes.map(scene => scene.name) };
  } finally { await context.close(); }
}

async function rainGroundCase(naturalWorld) {
  const { context, page } = await isolatedPage({ width: 1440, height: 900 });
  try {
    const facts = await page.evaluate(async natural => {
      const { createWorld } = await import('/src/simulation/world.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const scenes = [], checks = [], invalid = [];
      const hash = pixels => {
        let value = 2166136261;
        for (const byte of pixels) value = Math.imul(value ^ byte, 16777619);
        return value >>> 0;
      };
      const differs = (a, b, offset) => a[offset] !== b[offset] || a[offset + 1] !== b[offset + 1]
        || a[offset + 2] !== b[offset + 2];
      const colorAt = (pixels, offset) => (pixels[offset] << 16) | (pixels[offset + 1] << 8) | pixels[offset + 2];
      const mode = values => {
        const counts = new Map();
        for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
        return [...counts].sort((a, b) => b[1] - a[1])[0][0];
      };
      for (const compact of [false, true]) {
        const size = compact ? 'compact' : 'normal';
        const canvas = document.createElement('canvas');
        // 繰り返す画素読取の途中でChromeがGPU→CPU描画へ切り替えると、
        // 同じ半透明合成でもRGBが1段階変わる。比較用Canvasは最初から読取向けに固定する。
        const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        const renderer = createRenderer(canvas, { compact });
        for (const name of ['fillRect', 'drawImage', 'translate']) {
          const original = ctx[name].bind(ctx);
          ctx[name] = (...args) => {
            const values = name === 'drawImage' ? args.slice(1) : args;
            if (values.some(value => !Number.isInteger(value))
              || (name === 'fillRect' && (values[2] <= 0 || values[3] <= 0))) {
              if (invalid.length < 10) invalid.push({ size, name, values });
            }
            return original(...args);
          };
        }
        const render = (world, time = 520) => {
          const before = JSON.stringify(world), random = world.rngState;
          renderer.render(world, time);
          if (before !== JSON.stringify(world) || random !== world.rngState) {
            throw new Error('雨の地面描画で世界JSON・乱数が変化した');
          }
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        // 画像を含む合成経路も先に初期化し、以降は同じCanvasの条件で厳密比較する。
        render(natural, 0);
        const capture = name => {
          const image = document.createElement('canvas'); image.width = canvas.width; image.height = canvas.height;
          image.getContext('2d').drawImage(canvas, 0, 0);
          scenes.push({ name: `rain-ground-${name}-${size}`, data: canvas.toDataURL() });
          return image;
        };
        const world = createWorld({ seed: '雨の地面比較', season: 'spring' });
        // 地面だけを比較するfixture。雨粒・波紋・時刻変化を除き、保存puddle量だけを変える。
        world.tick = 600; world.weather = 'cloudy';
        world.trees = []; world.bushes = []; world.flowers = []; world.seeds = []; world.nest = null; world.character = null;
        for (let index = 0; index < world.tiles.length; index++) {
          const x = index % world.width, y = Math.floor(index / world.width);
          Object.assign(world.tiles[index], { terrain: 'land', moisture: 0.55, fertility: 0.6, shade: 0,
            grass: y < 9 ? 0.18 : 0.75, wear: y === 11 || (x === 18 && y > 11) ? 0.85 : 0.1,
            puddle: 0, footprints: 0, litter: 0, twigs: 0 });
        }
        const frames = [];
        for (const [name, amount] of [['dry', 0], ['light', 0.08], ['middle', 0.45], ['long', 1],
          ['receding', 0.2], ['dried', 0]]) {
          for (const cell of world.tiles) cell.puddle = amount;
          const pixels = render(world), value = hash(pixels);
          const repeat = hash(render(world));
          if (repeat !== value) throw new Error(`${size}/${name}: 同じ世界と時刻の再描画が一致しない`);
          frames.push({ name, amount, pixels, hash: value, image: capture(name) });
        }
        const [dry, light, middle, long, receding, dried] = frames;
        let longChanges = 0, recedingChanges = 0, driftPixels = 0;
        for (let offset = 0; offset < dry.pixels.length; offset += 4) {
          const wet = differs(dry.pixels, long.pixels, offset), fading = differs(dry.pixels, receding.pixels, offset);
          if (wet) longChanges++;
          if (fading) recedingChanges++;
          if (fading && !wet) driftPixels++;
        }
        // 色コードを固定せず、均一な草地でセル内の模様を比較する。
        // 旧描画のように全セル中央へ同じ水玉を置くと、ほぼ全パターンが一致する。
        const tile = (canvas.width - 48) / world.width, patterns = new Map();
        let patternedCells = 0;
        for (let y = 1; y < 8; y++) {
          for (let x = 1; x < world.width - 1; x++) {
            const offsets = [];
            for (let sy = 0; sy < tile; sy++) for (let sx = 0; sx < tile; sx++) {
              offsets.push(((44 + y * tile + sy) * canvas.width + 24 + x * tile + sx) * 4);
            }
            const base = mode(offsets.map(offset => colorAt(dry.pixels, offset)));
            const wetBase = mode(offsets.map(offset => colorAt(long.pixels, offset)));
            const pattern = offsets.map(offset => colorAt(dry.pixels, offset) === base
              && colorAt(long.pixels, offset) !== wetBase ? '1' : '0').join('');
            if (!pattern.includes('1')) continue;
            patternedCells++;
            patterns.set(pattern, (patterns.get(pattern) ?? 0) + 1);
          }
        }
        const mostRepeated = Math.max(0, ...patterns.values());
        const gallery = document.createElement('canvas');
        gallery.width = canvas.width * 3; gallery.height = (canvas.height + 22) * 2;
        const galleryCtx = gallery.getContext('2d');
        galleryCtx.fillStyle = '#f0f0e6'; galleryCtx.fillRect(0, 0, gallery.width, gallery.height);
        galleryCtx.font = '12px sans-serif'; galleryCtx.fillStyle = '#39442c';
        for (const [index, frame] of frames.entries()) {
          const x = index % 3 * canvas.width, y = Math.floor(index / 3) * (canvas.height + 22);
          galleryCtx.fillText(`${frame.name} / puddle ${frame.amount}`, x + 4, y + 15);
          galleryCtx.drawImage(frame.image, x, y + 22);
        }
        scenes.push({ name: `rain-ground-comparison-${size}`, data: gallery.toDataURL() });
        for (const cell of world.tiles) cell.puddle = 0.8;
        for (const season of ['spring', 'summer', 'autumn', 'winter']) {
          world.config.season = season;
          render(world);
          capture(`season-${season}`);
        }
        // 実際に進めた既存の雨世界は地形・草木・足跡を保持して確認する。
        for (const time of [0, 800, 1600]) {
          const pixels = render(natural, time);
          const repeated = render(natural, time);
          if (hash(repeated) !== hash(pixels)) throw new Error(`${size}/${time}: 自然な雨世界の再描画が一致しない`);
          capture(`natural-${time}`);
        }
        checks.push({ size, hashes: frames.map(({ name, hash }) => ({ name, hash })),
          lightChanged: light.hash !== dry.hash, amountsDiffer: new Set([light.hash, middle.hash, long.hash]).size === 3,
          driedRestored: dried.hash === dry.hash, longChanges, recedingChanges, driftPixels,
          patternedCells, uniquePatterns: patterns.size, mostRepeated });
      }
      return { scenes, checks, invalid };
    }, naturalWorld);
    for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
    assert.deepEqual(facts.invalid, [], '雨地面も有限な整数座標・正の矩形で描く');
    for (const check of facts.checks) {
      assert.equal(check.lightChanged, true, `${check.size}: 少量の雨でも濡れた地面が見える`);
      assert.equal(check.amountsDiffer, true, `${check.size}: 小雨・中程度・長雨の蓄積を描き分ける`);
      assert.equal(check.driedRestored, true, `${check.size}: 水がなくなると元の地面へ戻る`);
      assert(check.longChanges > 0 && check.recedingChanges > 0, `${check.size}: 雨上がりにも濡れが残る`);
      assert.equal(check.driftPixels, 0, `${check.size}: 乾燥で濡れた場所を再抽選しない`);
      assert(check.patternedCells > 0 && check.uniquePatterns > 1
        && check.mostRepeated / check.patternedCells < 0.8,
      `${check.size}: 全セル中央の同じ水玉を繰り返さない: ${JSON.stringify(check)}`);
    }
    return { checks: facts.checks, images: facts.scenes.map(scene => scene.name) };
  } finally { await context.close(); }
}

async function motionPreferenceCase(reducedMotion) {
  const { context, page } = await isolatedPage({ width: 1440, height: 900 }, { reducedMotion });
  try {
    const before = await pixelHash(page);
    await page.clock.runFor(1600);
    const after = await pixelHash(page);
    // 開始前の世界は不変。差分は装飾時間だけから生まれる。
    if (reducedMotion === 'reduce') assert.equal(after, before, '動き低減で装飾が静止');
    else {
      assert.notEqual(after, before, '通常設定では実RAFで庭の装飾が動く');
      await changeMotionPreference(page, 'reduce');
      const paused = await pixelHash(page);
      await page.clock.runFor(1600);
      assert.equal(await pixelHash(page), paused, 'OS設定を途中で変更しても装飾が静止');
      await changeMotionPreference(page, 'no-preference');
      await page.clock.runFor(1600);
      assert.notEqual(await pixelHash(page), paused, 'OS設定を戻すと装飾が再開');
    }
    return { before, after, ...(reducedMotion === 'no-preference' ? { preferenceChanges: true } : {}) };
  } finally { await context.close(); }
}

async function changeMotionPreference(page, reducedMotion) {
  // CDP設定の応答とMediaQueryListのchange配送は別のタスク。
  // 製品にテスト用APIを追加せず、同じ通知を隔離ページ内で待つ。
  await page.evaluate(() => {
    window.__visualMotionChanged = false;
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => {
      window.__visualMotionChanged = true;
    }, { once: true });
  });
  await page.emulateMedia({ reducedMotion });
  await waitUntil(async () => {
    await page.clock.runFor(32);
    return page.evaluate(() => window.__visualMotionChanged);
  }, 'OSの動き設定変更が通知されません。');
  await page.clock.runFor(32);
}

async function unavailableServicesCase() {
  const { context, page } = await isolatedPage({ width: 375, height: 900 });
  try {
    await page.evaluate(() => {
      document.documentElement.requestFullscreen = () => Promise.reject(new Error('検証用の全画面拒否'));
      IDBObjectStore.prototype.put = () => { throw new DOMException('検証用の容量不足', 'QuotaExceededError'); };
    });
    await page.locator('#start-button').click();
    await page.clock.runFor(64);
    await waitUntil(() => page.locator('#save-warning').isVisible(), '保存失敗の表示待ち');
    const layout = await layoutFacts(page);
    assertObservationLayout(layout, { allowNotices: true });
    assert.equal(layout.fullscreen, false, '全画面API拒否時はviewport全面表示');
    assert.equal(await page.locator('#save-warning').isVisible(), true, '保存失敗を隠さない');
    assert.match(await page.locator('#save-warning').textContent(), /保存できませんでした/);
    const before = await page.locator('#world-time').textContent();
    await page.locator('#hide-ui').click();
    await page.clock.runFor(2000);
    assert.equal(await page.locator('#save-warning').isVisible(), true, 'UI非表示でも保存失敗を伝える');
    await page.keyboard.press('h');
    assert.notEqual(await page.locator('#world-time').textContent(), before, '保存失敗しても観察は継続');
    await screenshot(page, 'save-failure-375');
    return { layout, warning: await page.locator('#save-warning').textContent() };
  } finally { await context.close(); }
}

async function cleanup() {
  if (browser) { await browser.close().catch(() => {}); browser = null; }
  // このスクリプトがspawnしたNodeサーバーだけを停止する。
  if (server && server.exitCode === null) {
    server.kill();
    await waitUntil(() => server.exitCode !== null || server.signalCode !== null, '検証用サーバーの停止待ち', 5000).catch(() => {});
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  cleanup().finally(() => process.exit(signal === 'SIGINT' ? 130 : 143));
});

try {
  await mkdir(output, { recursive: true });
  browser = await loadBrowser();
  await startServer();
  for (const width of [1280, 375]) {
    await check('休息から地図端の水たまりへの寄り道 ' + width, () => restVarietyCase(isolatedPage, screenshot, width));
    await check('初夜の眠りから等速で採食へ ' + width, () => nightMealCase(isolatedPage, screenshot, width));
    await check('自動観察で雨の池から寝床に戻る ' + width, () => restingTourCase(isolatedPage, screenshot, width));
    await check('庭の見どころと自動観察 ' + width, () => gardenScenesCase(isolatedPage, screenshot, width));
    await check('建物の完成と親子のしぐさの小窓 ' + width, () => storyPictureCase(isolatedPage, screenshot, width));
    await check('家族の物語・前年と今年の写真 ' + width, () => familyStoryCase(isolatedPage, screenshot, width));
    await check('仲間の記録とふたりの花飾り ' + width, () => friendshipsCase(isolatedPage, screenshot, width));
    await check('見守る子の花飾りの小窓 ' + width, () => garlandCase(isolatedPage, screenshot, width));
    await check('散歩の地図と月の満ち欠け ' + width, () => strollMoonCase(isolatedPage, screenshot, width));
    await check('花色の帯・種箱と観察の倍率 ' + width, () => gardenColorsCase(isolatedPage, screenshot, width));
    await check('癖・表情・宝物・夢 ' + width, () => personalityCase(isolatedPage, output, width));
    await check('なでたときに頬に手を寄せる ' + width, () => pettingCase(isolatedPage, output, width));
    await check('みんなの宝物台と見守る子の切替 ' + width, () => treasureShelfCase(isolatedPage, output, width));
    await check('群れの見比べと地図の印 ' + width, () => groupMapCase(isolatedPage, screenshot, width));
    await check('宝物を拾った日と眺めた日 ' + width, () => treasureAlbumCase(isolatedPage, screenshot, width));
    await check('親のそばで、ばんざい ' + width, () => parentApproachCase(isolatedPage, screenshot, width));
    await check('最初の案内と夢の雲 ' + width, () => lessonVisibilityCase(isolatedPage, screenshot, width));
    await check('家系図・しぐさが伝わった日 ' + width, () => habitRelayCase(isolatedPage, screenshot, width));
    await check('仲間と手を振り合う ' + width, () => greetingCase(isolatedPage, screenshot, width));
    await check('親子のひなたぼっこ ' + width, () => familySunbathCase(isolatedPage, screenshot, width));
    await check('家系図・親子の背くらべ ' + width, () => familyHeightCase(isolatedPage, screenshot, width));
    await check('家系図・同じ花を眺めた日 ' + width, () => flowerAlbumCase(isolatedPage, screenshot, width));
    await check('となりの夢・二人の雲と字幕と保存再開 ' + width, () => dreamPairCase(isolatedPage, screenshot, width));
    await check('花あかり・花との再会・思い出帳と家系図 ' + width, () => flowerMemoryCase(isolatedPage, screenshot, width));
    await check('旅した種・毛の綿毛と開花の案内と二つの場所 ' + width, () => seedJourneyCase(isolatedPage, screenshot, width));
    await check('花の地図・運んだ株と開花後の選択と世界の保持 ' + width, () => flowerMapCase(isolatedPage, screenshot, width));
    await check('雨宿り・ふたりの花と追従の切替 ' + width, () => shelterFlowerCase(isolatedPage, screenshot, width));
    await check('シロツメクサ・道と草地の移り変わり ' + width, () => pathCloverCase(isolatedPage, screenshot, width));
    await check('池の浮き葉と蝶が運ぶ花色 ' + width, () => pondAndPollenCase(isolatedPage, output, width));
    await check('池に映るぴかりん ' + width, () => reflectionCase(isolatedPage, screenshot, width));
    await check('屋根の花色・光に還った子の家系図 ' + width, () => roofFlowersCase(isolatedPage, screenshot, width));
    await check('果樹の親子・訪問と消失 ' + width, () => treeFamilyCase(isolatedPage, screenshot, width));
    await check('花粉の届け先・花粉親の訪問と消失 ' + width, () => pollenCase(isolatedPage, screenshot, width));
    await check('親を見て覚える癖・仲間の続柄と家系図 ' + width, () => familyHabitsCase(isolatedPage, screenshot, width));
    await check('体内光と小さな癖・覚えた日の一場面 ' + width, () => habitMomentsCase(isolatedPage, screenshot, width));
    await check('UIの表示切替・復帰操作と世界の保持 ' + width, () => uiToggleCase(width));
    await check('飛び石・散歩・庭の飾り・小鳥 ' + width, () => gardenWalksCase(browser, origin, output, width));
  }
  await check('宝物を拾った日と眺めた日 320', () => treasureAlbumCase(isolatedPage, screenshot, 320));
  await check('花の地図・親株と子株の往復・形質なし・横向き', () => flowerRelativesCase(isolatedPage));
  await check('手入れの予約・初花・写真・全景・観察と復帰', () => playerGardenCase(browser, origin, output));
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 },
    { width: 375, height: 900 }, { width: 900, height: 375 }, { width: 2560, height: 720 }]) {
    await check(`初期設定→余白なし観察→全画面解除→保存再開 ${viewport.width}×${viewport.height}`, () => uiCase(viewport));
  }
  // 絞り込み時は必要な庭だけを進める。60日分の世代交代は通常幅と狭幅で共有する。
  const scenes = new Map();
  function sceneWorld(name) {
    if (!scenes.has(name)) {
      const world = createWorld(name === 'rain'
        ? { seed: '水の庭', terrain: 'waterside', climate: 'wet' } : { seed: 'こもれび' });
      stepWorld(world, { day: 5000, night: 1600, rain: 5000, grown60: 2400 * 60 + 400 }[name]);
      if (name !== 'grown60') world.weather = name === 'rain' ? 'rain' : 'sunny';
      scenes.set(name, world);
    }
    return scenes.get(name);
  }
  for (const name of ['day', 'night', 'rain', 'grown60']) {
    await check(`${name}の実描画と時刻・行動だけの薄い表示`, () => sceneCase(name, sceneWorld(name), { width: 1440, height: 900 }));
  }
  await check('成長庭の狭幅表示', () => sceneCase('grown60', sceneWorld('grown60'), { width: 375, height: 900 }));
  await check('世界の四隅と縦横リサイズでも余白なし・主役が見える・世界不変', cameraResizeCase);
  await check('マップ拡張の新旧倍率・四隅・描画保持・合成Canvas再利用', widerMapCase);
  await check('世界不変・乱数不変・整数ドット・透明度', rendererCase);
  for (const [name, inspect] of [['雨粒の波紋', rainRipplesCase], ['通り道を渡る綿毛', seedDriftCase],
    ['日差しで開く花と夜の蛍の色', trailAndPetalsCase],
    ['木ごとに色づく果樹', orchardCase], ['草原を渡る風', meadowWindCase]]) {
    await check(name, async () => {
      const { context, page } = await isolatedPage({ width: 1280, height: 800 });
      try { return await inspect(page, output); }
      finally { await context.close(); }
    });
  }
  await check('四季・花の段階・寝床・雨の痕跡・新しい仕草の描画', gardenFeaturesCase);
  await check('花の群落の初期・24・120・240日と描画不変', flowerRenewalCase);
  await check('大きな花の茂みの成長・段階・季節・木との多重遮蔽', bushesCase);
  await check('若い茂みの小葉・根元・成長境界・四季・再開・遮蔽', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await bushGrowthCase(page, output); }
    finally { await context.close(); }
  });
  await check('雨宿りの時間列・文言・保存再開・遮蔽・動き低減', rainShelterCase);
  await check('寝床の移転・旧居の材料と風化・描画不変', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await nestRelocationCase(page, output); }
    finally { await context.close(); }
  });
  await check('近くの寝床の可読性・前後関係・植物の画素保持', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await nestVisibilityCase(page, output); }
    finally { await context.close(); }
  });
  await check('花の茂みへの実歩行・観察・保存再開・主役と株の可読性', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await bushObservationCase(page, output); }
    finally { await context.close(); }
  });
  await check('曇雨の日光浴・受光姿勢と文言・実回復条件・遮蔽と再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await sunbathExpressionCase(page, output); }
    finally { await context.close(); }
  });
  await check('木の輪郭差・地上葉の廃止・採葉姿勢と保存再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await gardenClearingsCase(page, output); }
    finally { await context.close(); }
  });
  await check('小枝の量・採集可能地点・固定配置・四季の描画', groundMaterialsCase);
  await check('木と茂みの四方向から実採葉・運搬・寝床への組込み', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await plantLeafGatheringCase(page, output); }
    finally { await context.close(); }
  });
  await check('見える水たまりを回る実歩行・道の変化・乾燥と保存再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await puddlePathsCase(page, output); }
    finally { await context.close(); }
  });
  await check('孤立・細い列の深い水面と乾燥・岸・固定模様の復元', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await puddleReadabilityCase(page, output); }
    finally { await context.close(); }
  });
  await check('樹冠の画素保持・多重遮蔽・四方向・四季・前後の描画', canopyVisibilityCase);
  await check('雨地面の蓄積・乾燥・不規則な形・再描画不変', () => rainGroundCase(sceneWorld('rain')));
  await check('通常設定の実RAFアニメーション', () => motionPreferenceCase('no-preference'));
  await check('動き低減の静止表示', () => motionPreferenceCase('reduce'));
  await check('全画面API拒否・保存失敗でも観察を継続', unavailableServicesCase);
  await check('倒木の固定形・風化・岸と端・新芽と主役の重なり', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await deadwoodCase(page, output); }
    finally { await context.close(); }
  });
  await check('木の衰弱・回復・残果の接続と四季・多重遮蔽', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await treeDeclineCase(page, output); }
    finally { await context.close(); }
  });
  await check('雨宿りからの観察・木陰の経路・実歩行と再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await rainInspectionCase(page, output); }
    finally { await context.close(); }
  });
  await check('小花へ実歩行・対象IDと向き・花頭部の可読性と再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await flowerViewCase(page, output); }
    finally { await context.close(); }
  });
  await check('観察中の小花の局所透過・他株と主役と寝床の保持', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await flowerFocusCase(page, output); }
    finally { await context.close(); }
  });
  await check('寝床に蓄えた材料・厚みと編み込み・睡眠と保存再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await nestEnrichmentCase(page, output); }
    finally { await context.close(); }
  });
  await check('寝床の部位・手入れ・実工程と保存再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await nestFurnishingCase(page, output); }
    finally { await context.close(); }
  });
  await check('寝床の屋根・実工程・雨宿りと保存再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await nestRoofCase(page, output); }
    finally { await context.close(); }
  });
  await check('地図端の実本体画素・足元・寝床・補間と外縁', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await worldEdgeCase(page, output); }
    finally { await context.close(); }
  });
  await check('寝床用の実採取・組み込み姿勢・実所持と中断再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await nestWorkCase(page, output); }
    finally { await context.close(); }
  });
  await check('木の実伐採・斧の姿勢・実運搬と中断再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await woodcuttingCase(page, output); }
    finally { await context.close(); }
  });
  await check('微小枝でも本体・寝床・観察花の多重透過が変わらない', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await treeBranchVisibilityCase(page, output); }
    finally { await context.close(); }
  });
  await check('食事の横顔・実所持・到着補間と遮蔽・再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await mealPoseCase(page, output); }
    finally { await context.close(); }
  });
  await check('小花へ分ける光・実対象・到着補間と前景遮蔽・再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await flowerLightCase(page, output); }
    finally { await context.close(); }
  });
  await check('水際の草量・四季・乾湿・通行抑制と回復', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await shoreGrassCase(page, output); }
    finally { await context.close(); }
  });
  await check('木の未熟実・完熟整数・採取後の再結実と遮蔽再開', async () => {
    const { context, page } = await isolatedPage({ width: 1000, height: 750 });
    try { return await treeFruitCase(page, output); }
    finally { await context.close(); }
  });
  await check('世代の植生・材料・寝床の形と保存再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await generationsCase(page, output); }
    finally { await context.close(); }
  });
  await check('創発の風種・蝶・食料・浅瀬と積雪・保存再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await emergenceCase(page, output); }
    finally { await context.close(); }
  });
  await check('創発の蝶が訪れて徘徊し花を巡って去る', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await butterflyVisitorsCase(page, output); }
    finally { await context.close(); }
  });
  await check('夜の蛍の明滅・移動・消灯と深度・保存再開', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await firefliesCase(page, output); }
    finally { await context.close(); }
  });
  await check('可視地表の画素・端数と再入場・全景復元', async () => {
    const { context, page } = await isolatedPage({ width: 1440, height: 900 });
    try { return await visibleGroundCase(page, output); }
    finally { await context.close(); }
  });
  await check('親子の黄色・頬・体格・初代の姿・幼体と寝姿', () => appearanceCase(isolatedPage, output));
  await check('体格の突然変異と孫への継承', () => sizeInheritanceCase(isolatedPage, output));
  await check('仲間の重なり・地図端と親子の描画とタップ', () => overlapCase(isolatedPage, output));
  await check('仲間の切替・家系図・群れの表示・無人の庭', () => householdCase(isolatedPage, screenshot));
  await check('ブラウザエラーなし', () => assert.deepEqual(browserErrors, []));
  await check('起動前の送信防止・main読込保留から開始と保存', () => startupGateCase('delay'));
  await check('起動前の送信防止・main読込失敗', () => startupGateCase('abort'));
  await check('リセット・初期設定・新規開始と再開・戻る・保存の境界', () => resetNavigationCase(browser, origin, output));
  await check('リセット・保存領域と削除の失敗時に開始を止める', () => resetFailureCase(browser, origin));
  await check('IndexedDBの新規開始・2タブ・不在報酬・中断・写真・復元', () => sessionCase(browser, origin));
  await check('見守りの設定・全景から株の保護・光遊びへの誘い', () => gardenToolsCase(browser, origin, output));
} catch (error) {
  results.push({ name: '検証環境', ok: false, error: error.stack || String(error) });
  console.error(error.message);
} finally {
  await cleanup();
  await writeFile(resolve(output, 'results.json'), `${JSON.stringify({ results, browserErrors }, null, 2)}\n`).catch(() => {});
}

const failures = results.filter(result => !result.ok).length;
console.log(`視覚検証: ${results.length - failures}件成功 / ${failures}件失敗。PNG・結果: test-results/visual/`);
process.exitCode = failures ? 1 : 0;
