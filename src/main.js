import { TICK_MS } from './core/config.js';
import { FixedClock } from './core/clock.js';
import { createWorld, stepWorld } from './simulation/world.js';
import { createRenderer } from './rendering/renderer.js';
import { loadPikarinSprites } from './rendering/pikarin.js';
import { saveWorld, loadWorld } from './persistence/storage.js';
import { createObservationUI } from './ui/observation.js';

const form = document.getElementById('setup-form');
const canvas = document.getElementById('garden');
const container = document.getElementById('canvas-wrap');
const ui = createObservationUI(document);
const startButton = document.getElementById('start-button');
startButton.disabled = true;
try {
  await loadPikarinSprites();
  startButton.disabled = false;
} catch (error) {
  ui.notice(`${error.message} ページを再読み込みしてください。`);
  throw error;
}
const compact = container.clientWidth < 384;
const renderer = createRenderer(canvas, { compact });
const clock = new FixedClock(TICK_MS);
let started = false;
let world;
let storage;
let lastSave = 0;
let lastDisplayTick = -1;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function readConfig() {
  const data = new FormData(form);
  return { seed: String(data.get('seed')).trim() || 'こもれび', terrain: data.get('terrain'), climate: data.get('climate'), richness: data.get('richness'), personality: data.get('personality'), speed: Number(data.get('speed')) };
}

function sizeCanvas() {
  const scale = Math.max(1, Math.floor(container.clientWidth / canvas.width));
  canvas.style.width = `${canvas.width * scale}px`;
  canvas.style.height = `${canvas.height * scale}px`;
}

function preview() {
  if (started) return;
  world = createWorld(readConfig());
  document.getElementById('speed-description').textContent = `箱庭の1日 ≈ 現実の${10 / world.config.speed}分`;
  ui.update(world, false);
  renderer.render(world, 0);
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
  ui.start(world);
  persist();
}

try {
  storage = window.localStorage;
} catch {
  ui.notice('ブラウザの保存領域を利用できません。このまま観察できますが、ページを閉じると続きは保存されません。');
}

const loaded = storage ? loadWorld(storage) : { world: null, error: null };
if (loaded.world) {
  begin(loaded.world);
  if (loaded.error || loaded.source === 'backup') ui.notice(`前回の予備保存から再開しました。${loaded.error || ''}`);
} else {
  preview();
  if (loaded.error) {
    ui.notice(`保存データを読み込めませんでした。既存のデータを保護するため、新しい世界の開始を止めています。${loaded.error}`);
    document.getElementById('start-button').disabled = true;
  }
}

form.addEventListener('input', preview);
form.addEventListener('submit', event => {
  event.preventDefault();
  if (started || loaded.error) return;
  begin(createWorld(readConfig()));
});

new ResizeObserver(sizeCanvas).observe(container);
sizeCanvas();
document.addEventListener('visibilitychange', () => {
  clock.reset();
  if (document.hidden) persist();
});
window.addEventListener('pagehide', persist);

function frame(now) {
  if (!document.hidden) {
    if (started) {
      const count = clock.advance(now, world.config.speed);
      if (count) stepWorld(world, count);
      if (world.tick !== lastDisplayTick) {
        ui.update(world, true);
        lastDisplayTick = world.tick;
      }
      if (now - lastSave >= 10000) persist();
    }
    renderer.render(world, reducedMotion ? 0 : now);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
