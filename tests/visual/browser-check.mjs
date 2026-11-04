import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { SAVE_KEY } from '../../src/persistence/storage.js';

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

async function waitUntil(predicate, message, timeout = 10000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (await predicate()) return;
    await delay(40);
  }
  throw new Error(message);
}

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

async function isolatedPage(viewport, { world, reducedMotion = 'no-preference' } = {}) {
  const context = await browser.newContext({
    viewport, screen: viewport, deviceScaleFactor: 1, reducedMotion,
    ...(world ? { storageState: { cookies: [], origins: [{ origin,
      localStorage: [{ name: SAVE_KEY, value: JSON.stringify(world) }] }] } } : {}),
  });
  const page = await context.newPage();
  page.on('pageerror', error => browserErrors.push({ viewport, error: error.message }));
  page.on('console', message => {
    if (message.type() === 'error') browserErrors.push({ viewport, console: message.text() });
  });
  page.setDefaultTimeout(10000);
  await page.clock.install({ time: epoch });
  // 読み込み・素材Promiseは動かし、製品のRAFだけを明示的に進める。
  await page.clock.pauseAt(new Date(epoch.getTime() + 1000));
  await page.goto(origin, { waitUntil: 'load' });
  await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')
    || !document.getElementById('start-button').disabled), '素材と初期UIの準備が完了しません。');
  await page.clock.runFor(32);
  return { context, page };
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
    return {
      viewport: { width: innerWidth, height: innerHeight },
      canvas: box(canvas), wrap: box(document.getElementById('canvas-wrap')),
      overlay: box(document.getElementById('observation-panel')),
      diary: box(document.getElementById('diary')),
      internal: { width: canvas.width, height: canvas.height },
      pixelated: getComputedStyle(canvas).imageRendering,
      smoothing: canvas.getContext('2d').imageSmoothingEnabled,
      fullscreen: Boolean(document.fullscreenElement),
      scroll: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
      enabledInputs: [...document.getElementById('setup-form').elements].filter(e => !e.disabled).length,
      visibleControls: [...document.querySelectorAll('button, input, select, textarea, [role="button"]')]
        .filter(visible).map(e => e.id || e.tagName),
      diaryTexts: [...document.querySelectorAll('#diary li p')].map(e => e.textContent),
    };
  });
}

function assertObservationLayout(facts) {
  const { viewport: v, canvas: c, wrap, overlay, diary, internal } = facts;
  const inside = r => r.x >= -1 && r.y >= -1 && r.right <= v.width + 1 && r.bottom <= v.height + 1;
  assert(inside(c), `庭全体が画面内: ${JSON.stringify(facts)}`);
  assert(Math.abs(wrap.x) <= 1 && Math.abs(wrap.y) <= 1
    && Math.abs(wrap.width - v.width) <= 1 && Math.abs(wrap.height - v.height) <= 1,
  `観察画面はviewport全面: ${JSON.stringify(wrap)}`);
  assert(inside(overlay) && inside(diary), '日記オーバーレイが画面内');
  assert(overlay.width > 0 && overlay.height > 0 && diary.width > 0 && diary.height > 0, '日記が表示される');
  assert(facts.scroll.width <= v.width + 1 && facts.scroll.height <= v.height + 1, '観察中にページスクロールがない');
  const scale = c.width / internal.width;
  assert(scale >= 1 && Math.abs(scale - Math.round(scale)) < 0.001, 'Canvasは整数倍表示');
  assert(Math.abs(c.height / internal.height - scale) < 0.001, 'Canvasの縦横比を維持');
  assert.equal(facts.pixelated, 'pixelated');
  assert.equal(facts.smoothing, false);
  assert.equal(facts.enabledInputs, 0, '開始後は初期入力を無効化');
  assert.deepEqual(facts.visibleControls, [], '観察開始後に介入操作がない');
  assert(facts.diaryTexts.length <= 3, '日記は最大3件');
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

async function uiCase(viewport) {
  const { context, page } = await isolatedPage(viewport);
  try {
    assert.equal(await page.locator('#setup-panel').isVisible(), true);
    assert.equal(await page.locator('#observation-panel').isVisible(), false);
    await page.locator('#season').selectOption('autumn');
    assert.match(await page.locator('#world-time').textContent(), /秋/);
    await screenshot(page, `setup-${viewport.width}`);
    await page.locator('#start-button').click();
    await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')), '観察画面へ移れません。');
    await page.clock.runFor(64);
    await screenshot(page, `started-${viewport.width}`);
    const layout = await layoutFacts(page);
    assertObservationLayout(layout);
    // 数秒ぶんの実RAF/固定tick/保存経路を動かす。
    const initial = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), SAVE_KEY);
    assert.equal(initial.config.season, 'autumn', '開始前の季節選択が保存される');
    await page.clock.runFor(12000);
    const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), SAVE_KEY);
    assert(saved.tick > initial.tick, '実RAFで世界が進み自動保存される');
    // このイベントは製品の保存ハンドラを呼び、次のreloadまで時計は止まったまま。
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const beforeReload = await page.evaluate(key => localStorage.getItem(key), SAVE_KEY);
    await page.reload({ waitUntil: 'load' });
    await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')), '保存世界を再開できません。');
    const resumed = await page.evaluate(key => localStorage.getItem(key), SAVE_KEY);
    assert.equal(resumed, beforeReload, '再開直後の世界JSON・tick・乱数が保存時と同一');
    await page.clock.runFor(32);
    await screenshot(page, `resumed-${viewport.width}`);
    assertObservationLayout(await layoutFacts(page));
    return { ...layout, savedTick: saved.tick, resumedTick: JSON.parse(resumed).tick };
  } finally { await context.close(); }
}

async function sceneCase(name, world, viewport) {
  const { context, page } = await isolatedPage(viewport, { world });
  try {
    await screenshot(page, `${name}-${viewport.width}`);
    const facts = await layoutFacts(page);
    assertObservationLayout(facts);
    assert.deepEqual(facts.diaryTexts, world.diary.slice(-3).reverse().map(entry => entry.text), '最新3件の日記事実を新しい順に表示');
    return { tick: world.tick, trees: world.trees.length, stats: world.stats, layout: facts };
  } finally { await context.close(); }
}

async function diaryAvoidanceCase() {
  const world = createWorld({ seed: 'こもれび' });
  world.tick = 600;
  world.weather = 'sunny';
  Object.assign(world.character, { x: 29, y: 22, previousX: 29, previousY: 22,
    facing: 'front', action: 'rest', target: null, path: [] });
  assert.equal(world.tiles[22 * world.width + 29].terrain, 'land', '右下のfixtureは陸地');
  const original = JSON.stringify(world);
  const { context, page } = await isolatedPage({ width: 1440, height: 900 }, { world });
  try {
    assert.equal(await page.evaluate(() => document.body.classList.contains('diary-left')), true,
      '保存からの起動後、主役を避けて日記が自動で左へ移る');
    const facts = await page.evaluate(async fixture => {
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { createObservationUI } = await import('/src/ui/observation.js');
      const original = JSON.stringify(fixture), rng = fixture.rngState;
      // live mainのCanvasと日記を別世界で上書きせず、実rendererの描画範囲を使う。
      const offscreen = document.createElement('canvas');
      const { characterBounds: bounds } = createRenderer(offscreen).render(fixture, 0);
      const canvas = document.getElementById('garden');
      const garden = canvas.getBoundingClientRect(), scale = garden.width / canvas.width;
      const panel = document.getElementById('observation-panel').parentElement.getBoundingClientRect();
      const actor = { left: garden.left + bounds.left * scale, top: garden.top + bounds.top * scale,
        right: garden.left + (bounds.left + bounds.width) * scale,
        bottom: garden.top + (bounds.top + bounds.height) * scale };
      const overlaps = left => actor.left < left + panel.width && actor.right > left
        && actor.top < panel.bottom && actor.bottom > panel.top;
      const rightPosition = document.documentElement.clientWidth - panel.left - panel.width;
      const ui = createObservationUI(document);
      ui.avoidCharacter(bounds);
      ui.avoidCharacter({ left: 170, top: 100, width: 44, height: 46 });
      return { actor, panel: { left: panel.left, top: panel.top, right: panel.right, bottom: panel.bottom },
        overlapsPanel: overlaps(panel.left), wouldOverlapRight: overlaps(rightPosition),
        remainsLeft: document.body.classList.contains('diary-left'),
        worldUnchanged: original === JSON.stringify(fixture), rngUnchanged: rng === fixture.rngState };
    }, world);
    assert.equal(facts.wouldOverlapRight, true, '元の右下位置なら主役に重なるfixture');
    assert.equal(facts.overlapsPanel, false, '移動した日記は主役の描画範囲と重ならない');
    assert.equal(facts.remainsLeft, true, '主役が離れても日記は移動先を維持する');
    assert.equal(facts.worldUnchanged, true, '描画範囲取得と日記回避は世界を変更しない');
    assert.equal(facts.rngUnchanged, true, '描画範囲取得と日記回避は乱数を消費しない');
    // 固定tickを進めず、製品の保存ハンドラからlive世界も比較する。
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const saved = await page.evaluate(key => localStorage.getItem(key), SAVE_KEY);
    assert.equal(saved, original, '日記の移動前後でlive世界JSON・tick・乱数が完全一致');
    assertObservationLayout(await layoutFacts(page));
    await screenshot(page, 'diary-avoidance-1440');
    return { ...facts, tick: JSON.parse(saved).tick };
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
        world.flowers = [{ id: 0, x: 5, y: 5, kind: 0, phase: 'sprout', progress: 0.6, vitality: 0.8 }];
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
              litter: index % 7 === 0 ? 0.5 : 0, twigs: index % 7 === 1 ? 0.5 : 0 });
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
      Storage.prototype.setItem = () => { throw new DOMException('検証用の容量不足', 'QuotaExceededError'); };
    });
    await page.locator('#start-button').click();
    await page.clock.runFor(64);
    const layout = await layoutFacts(page);
    assertObservationLayout(layout);
    assert.equal(layout.fullscreen, false, '全画面API拒否時はviewport全面表示');
    assert.equal(await page.locator('#save-warning').isVisible(), true, '保存失敗を隠さない');
    assert.match(await page.locator('#save-warning').textContent(), /保存できませんでした/);
    const before = await page.locator('#world-time').textContent();
    await page.clock.runFor(2000);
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
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 375, height: 900 }]) {
    await check(`初期設定→全画面観察→保存再開 ${viewport.width}×${viewport.height}`, () => uiCase(viewport));
  }
  const day = createWorld({ seed: 'こもれび' }); stepWorld(day, 5000); day.weather = 'sunny';
  const night = createWorld({ seed: 'こもれび' }); stepWorld(night, 1600); night.weather = 'sunny';
  const rain = createWorld({ seed: '水の庭', terrain: 'waterside', climate: 'wet' }); stepWorld(rain, 5000); rain.weather = 'rain';
  const grown = createWorld({ seed: 'こもれび' }); stepWorld(grown, 2400 * 60 + 400);
  for (const [name, world] of [['day', day], ['night', night], ['rain', rain], ['grown60', grown]]) {
    await check(`${name}の実描画と日記3件`, () => sceneCase(name, world, { width: 1440, height: 900 }));
  }
  await check('成長庭の狭幅表示', () => sceneCase('grown60', grown, { width: 375, height: 900 }));
  await check('日記が主役を避けて移動し世界は不変', diaryAvoidanceCase);
  await check('世界不変・乱数不変・整数ドット・透明度', rendererCase);
  await check('四季・花の段階・寝床・雨の痕跡・新しい仕草の描画', gardenFeaturesCase);
  await check('通常設定の実RAFアニメーション', () => motionPreferenceCase('no-preference'));
  await check('動き低減の静止表示', () => motionPreferenceCase('reduce'));
  await check('全画面API拒否・保存失敗でも観察を継続', unavailableServicesCase);
  await check('ブラウザエラーなし', () => assert.deepEqual(browserErrors, []));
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
