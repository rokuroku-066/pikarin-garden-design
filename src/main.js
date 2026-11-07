import { TICK_MS } from './core/config.js';
import { FixedClock } from './core/clock.js';
import { createWorld, stepWorld } from './simulation/world.js';
import { createRenderer } from './rendering/renderer.js';
import { createCharacterMotion } from './rendering/motion.js';
import { gardenSceneLayout, gardenSceneViewport } from './rendering/scene-layout.js';
import { loadPikarinSprites } from './rendering/pikarin.js';
import { saveWorld, loadWorld, resetWorld } from './persistence/storage.js';
import { createObservationUI } from './ui/observation.js';

const form = document.getElementById('setup-form');
const canvas = document.getElementById('garden');
const container = document.getElementById('canvas-wrap');
const ui = createObservationUI(document);
const startButton = document.getElementById('start-button');
startButton.disabled = true;
let storage;
let resetError = null;
const resetRequested = ['/reset', '/reset/'].includes(window.location.pathname);
try {
  storage = window.localStorage;
} catch {
  ui.notice('ブラウザの保存領域を利用できません。このまま観察できますが、ページを閉じると続きは保存されません。');
}
if (resetRequested) {
  const result = resetWorld(storage);
  if (result.ok) window.history.replaceState(null, '', '/');
  else {
    resetError = result.error;
    ui.notice(resetError);
  }
}
try {
  await loadPikarinSprites();
} catch (error) {
  ui.notice(`${error.message} ページを再読み込みしてください。`);
  throw error;
}
const compact = container.clientWidth < 384;
const renderer = createRenderer(canvas, { compact });
const clock = new FixedClock(TICK_MS);
const motion = createCharacterMotion();
let started = false;
let world;
let lastSave = 0;
let lastDisplayTick = -1;
let lastDisplayMoving = false;
let viewportWidth = 0;
let viewportHeight = 0;
let lastVisualTime = 0;
let lastPose = null;
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
let reducedMotion = motionPreference.matches;
motionPreference.addEventListener('change', event => {
  reducedMotion = event.matches;
  motion.reset();
});

function readConfig() {
  const data = new FormData(form);
  return { seed: String(data.get('seed')).trim() || 'こもれび', terrain: data.get('terrain'), climate: data.get('climate'), richness: data.get('richness'), personality: data.get('personality'), season: data.get('season'), speed: Number(data.get('speed')) };
}

function sizeCanvas() {
  if (started) container.style.height = '';
  viewportWidth = container.clientWidth;
  viewportHeight = container.clientHeight;
  // 新しく露出する地表を、配置を変える前に同じ時刻/姿勢で描く。
  if (started) return paintScene(lastVisualTime, lastPose);
  const scale = Math.max(1, Math.floor(viewportWidth / renderer.viewWidth));
  container.style.height = `${renderer.viewHeight * scale}px`;
  canvas.style.width = `${canvas.width * scale}px`;
  canvas.style.height = `${canvas.height * scale}px`;
}

function positionCanvas(placement) {
  for (const [property, value] of Object.entries(placement)) {
    const pixels = `${value}px`;
    if (canvas.style[property] !== pixels) canvas.style[property] = pixels;
  }
}

function paintScene(visualTime, pose) {
  lastVisualTime = visualTime;
  lastPose = pose;
  const view = started ? gardenSceneViewport(gardenSceneLayout(world, { compact, pose }), viewportWidth, viewportHeight) : null;
  renderer.render(world, visualTime, pose, view ? { visibleBounds: view.visibleBounds } : undefined);
  if (view) positionCanvas(view.placement);
}

function preview() {
  if (started) return;
  world = createWorld(readConfig());
  document.getElementById('speed-description').textContent = `箱庭の1日 ≈ 現実の${10 / world.config.speed}分`;
  ui.update(world, false);
  renderer.render(world, 0);
  sizeCanvas();
}

function persist() {
  if (!started) return;
  const result = storage ? saveWorld(world, storage) : { ok: false, error: 'ブラウザの保存領域を利用できません。' };
  ui.saved(result, new Date());
  lastSave = performance.now();
}

function begin(nextWorld) {
  world = nextWorld;
  started = true;
  clock.reset();
  motion.reset();
  ui.start(world);
  lastVisualTime = 0;
  lastPose = null;
  renderer.render(world, 0);
  sizeCanvas();
  persist();
}

const loaded = resetError ? { world: null, error: resetError }
  : storage ? loadWorld(storage) : { world: null, error: null };
if (loaded.world) {
  begin(loaded.world);
  const notices = [];
  if (loaded.error || loaded.source === 'backup') notices.push(`前回の予備保存から再開しました。${loaded.error || ''}`);
  if (notices.length) ui.notice(notices.join(' '));
} else {
  preview();
  if (loaded.error) {
    ui.notice(resetError || `保存データを読み込めませんでした。既存のデータを保護するため、新しい世界の開始を止めています。${loaded.error}`);
    document.getElementById('start-button').disabled = true;
  }
}

form.addEventListener('input', preview);
form.addEventListener('submit', event => {
  event.preventDefault();
  if (started || loaded.error) return;
  begin(createWorld(readConfig()));
  // 全画面APIが拒否されても、表示領域全体での観察は継続できる。
  document.documentElement.requestFullscreen?.().catch(() => {});
});

new ResizeObserver(sizeCanvas).observe(container);
document.addEventListener('fullscreenchange', sizeCanvas);
sizeCanvas();
document.addEventListener('visibilitychange', () => {
  clock.reset();
  motion.reset();
  if (document.hidden) persist();
});
window.addEventListener('pagehide', persist);
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  // 戻る操作で古い世界を再保存せず、リセット後を含む最新の保存先から再開する。
  started = false;
  window.location.reload();
});

function frame(now) {
  if (!document.hidden) {
    if (started) {
      const count = clock.advance(now, world.config.speed);
      if (count) stepWorld(world, count);
      if (now - lastSave >= 10000) persist();
    }
    const pose = motion.sample(world, now, reducedMotion);
    // tickが止まったまま補間だけが終わる時も、描画と同時に到着後の文へ切り替える。
    if (started && (world.tick !== lastDisplayTick || pose.moving !== lastDisplayMoving)) {
      ui.update(world, true, pose);
      lastDisplayTick = world.tick;
      lastDisplayMoving = pose.moving;
    }
    paintScene(reducedMotion ? 0 : now, pose);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// 初期描画・保存確認・イベント登録が全て終わるまで開始を許可しない。
if (!started && !loaded.error) startButton.disabled = false;
