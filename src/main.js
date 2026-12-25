import { TICK_MS, clamp } from './core/config.js';
import { FixedClock } from './core/clock.js';
import { createWorld, stepWorld } from './simulation/world.js';
import { createRenderer } from './rendering/renderer.js';
import { createGardenMotion } from './rendering/motion.js';
import { gardenSceneLayout, gardenSceneViewport } from './rendering/scene-layout.js';
import { loadPikarinSprites } from './rendering/pikarin.js';
import { createGardenSession } from './persistence/session.js';
import { createObservationUI } from './ui/observation.js';
import { highlightCenter } from './ui/visit.js';
import { createGameUI } from './ui/game.js';
import { createPhotographer, manageGarden, setPhotoRenderer } from './ui/backup.js';
import { sceneOverlay } from './rendering/three/overlay.js';

const form = document.getElementById('setup-form');
const canvas = document.getElementById('garden');
const overlay = document.getElementById('garden-overlay');
const container = document.getElementById('canvas-wrap');
const ui = createObservationUI(document);
const startButton = document.getElementById('start-button');
const manage = ['/reset', '/reset/'].includes(window.location.pathname);
const session = createGardenSession({
  onNotice: ui.notice,
  onReadOnly(value) { document.getElementById('readonly').hidden = !value; },
});
const capture = createPhotographer(session, ui.notice);
const depth = document.createElement('canvas');
depth.id = 'garden-depth';
depth.setAttribute('aria-hidden', 'true');
depth.hidden = true;
canvas.before(depth);
let garden3D, renderer, foreground;
const clock = new FixedClock(TICK_MS);
const motion = createGardenMotion();
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
let started = false;
let world;
let game;
let suspended = false;
let lastSave = 0;
let lastDisplayTick = -1;
let lastDisplayMoving = false;
let lastActorId;
let lastHighlight;
let viewportWidth = 0;
let viewportHeight = 0;
let lastVisualTime = 0;
let lastPoses;
let lastLayout;

function flatGarden() {
  if (renderer) return;
  setPhotoRenderer(null);
  try { garden3D?.dispose(); }
  catch (error) { console.warn('立体表示の解放に失敗しました。', error); }
  garden3D = undefined;
  depth.hidden = true;
  container.classList.remove('spatial');
  canvas.style.left = canvas.style.top = '';
  renderer = createRenderer(canvas);
  document.getElementById('garden-heading').textContent = 'はじまりの風景 · 平面表示';
}

function resumeFlatGarden() {
  flatGarden();
  if (!started) renderer.render(world, 0);
  sizeCanvas();
}

async function prepareDisplay() {
  try {
    const context = depth.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!context) return flatGarden();
    const { createGarden3D } = await import('./rendering/three/garden.js');
    garden3D = createGarden3D(depth, context);
    foreground = canvas.getContext('2d');
    container.classList.add('spatial');
    depth.hidden = false;
    setPhotoRenderer(garden3D.photo);
    depth.addEventListener('webglcontextlost', resumeFlatGarden, { once: true });
  } catch (error) {
    console.warn('立体の庭を開始できませんでした。', error);
    flatGarden();
  }
}

function paint3D(layout, camera, time, highlight) {
  if (!viewportWidth || !viewportHeight) return;
  const map = camera.overview && gardenSceneViewport(layout, viewportWidth, viewportHeight, camera);
  const placement = map ? map.placement : { width: viewportWidth, height: viewportHeight, left: 0, top: 0 };
  const { width, height } = placement;
  let projected;
  try {
    projected = garden3D.render(world, layout, { ...camera, reduced: motionPreference.matches },
      width, height, time);
  } catch (error) {
    console.warn('立体の庭を描けないため平面表示に切り替えます。', error);
    return resumeFlatGarden();
  }
  const w = projected ? width : layout.pixelWidth, h = projected ? height : layout.pixelHeight;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  for (const el of [canvas, depth, overlay]) {
    for (const [key, value] of Object.entries(placement)) {
      if (el.style[key] !== value + 'px') el.style[key] = value + 'px';
    }
  }
  if (!started) return;
  if (projected) sceneOverlay(foreground, game.view(), projected, camera, time, highlight);
  else foreground.clearRect(0, 0, w, h);
  const current = projected ?? garden3D.mapLayout(world, layout, placement);
  game.draw(world, current, time, motionPreference.matches);
}

function readConfig() {
  const data = Object.fromEntries(new FormData(form));
  return { ...data, speed: Number(data.speed) };
}

function sizeCanvas() {
  if (started) container.style.height = '';
  viewportWidth = container.clientWidth;
  viewportHeight = container.clientHeight;
  if (started) return game.fit();
  if (garden3D) return paintScene(lastVisualTime);
  const scale = Math.max(1, Math.floor(viewportWidth / renderer.viewWidth), Math.ceil(viewportWidth / canvas.width));
  container.style.height = renderer.viewHeight * scale + 'px';
  canvas.style.width = canvas.width * scale + 'px';
  canvas.style.height = canvas.height * scale + 'px';
  // 中央揃えのプレビューを、枠からはみ出している分だけ主役の方へ寄せる。
  const bounds = gardenSceneLayout(world).characterBounds;
  const shift = (length, frame, center) => {
    const room = Math.max(0, Math.floor((length * scale - frame) / 2));
    return clamp((length / 2 - center) * scale, -room, room);
  };
  const dx = shift(canvas.width, viewportWidth, bounds.left + bounds.width / 2);
  const dy = shift(canvas.height, container.clientHeight, bounds.top + bounds.height / 2);
  canvas.style.translate = `${dx}px ${dy}px`;
}

function paintScene(visualTime, poses) {
  const elapsed = visualTime - lastVisualTime;
  lastVisualTime = visualTime;
  lastPoses = poses;
  if (!started) {
    if (garden3D) return paint3D(gardenSceneLayout(world), { preview: true,
      right: document.getElementById('setup-panel').parentElement.offsetWidth }, visualTime);
    return renderer.render(world, visualTime);
  }
  const { actorId } = game.camera;
  const highlight = game.camera.tour?.shot;
  const layout = gardenSceneLayout(world, { poses, actorId, previous: lastLayout,
    elapsed: motionPreference.matches ? undefined : elapsed });
  const focus = layout.figures?.find(f => f.focused);
  const pose = focus?.pose;
  const humming = focus?.humming;
  const previousSong = lastLayout?.figures?.find(f => f.focused)?.humming;
  if (world.tick !== lastDisplayTick || actorId !== lastActorId || pose?.moving !== lastDisplayMoving
    || lastHighlight !== highlight?.caption || humming?.partnerId !== previousSong?.partnerId
    || humming?.duet !== previousSong?.duet) {
    ui.update(game.view(), true, pose, highlight?.caption, humming);
    lastHighlight = highlight?.caption;
    lastDisplayTick = world.tick;
    lastActorId = actorId;
    lastDisplayMoving = pose?.moving;
  }
  lastLayout = layout;
  const camera = game.camera.tour ? { ...game.camera,
    center: highlightCenter(world, layout, highlight, viewportWidth, viewportHeight),
    elapsed, reduced: motionPreference.matches } : game.camera;
  if (garden3D) return paint3D(layout, camera, visualTime, highlight);
  const view = gardenSceneViewport(layout, viewportWidth, viewportHeight, camera);
  if (!view) return;
  const duet = Boolean(layout.dreamNeighborId && !camera.center && !camera.overview && !camera.right);
  const bounds = view.visibleBounds;
  document.body.classList.toggle('low-dream', duet && layout.characterBounds.top > (bounds.top + bounds.bottom) / 2);
  const { dreamBounds } = renderer.render(world, visualTime, pose, { layout, visibleBounds: view.visibleBounds, highlight });
  for (const [property, value] of Object.entries(view.placement)) {
    const pixels = value + 'px';
    if (canvas.style[property] !== pixels) canvas.style[property] = pixels;
    if (overlay.style[property] !== pixels) overlay.style[property] = pixels;
  }
  game.draw(world, { ...layout, placement: view.placement, dreamBounds }, visualTime, motionPreference.matches);
}

function preview() {
  if (started) return;
  world = createWorld(readConfig());
  document.getElementById('speed-description').textContent = '箱庭の1日 ≈ 現実の' + 10 / world.config.speed + '分';
  ui.update(world, false);
  renderer?.render(world, 0);
  sizeCanvas();
}

async function persist(away = false) {
  if (!started || session.readOnly) return;
  lastSave = performance.now();
  const result = await session.save(world, { away });
  if (!session.readOnly) ui.saved(result, new Date());
}

function begin(loaded) {
  world = loaded.world;
  clock.reset();
  motion.reset();
  lastVisualTime = 0;
  lastPoses = undefined;
  lastLayout = undefined;
  lastDisplayTick = -1;
  lastSave = performance.now();
  game ??= createGameUI(canvas, {
    session, persist,
    getWorld: () => world,
    redraw: () => paintScene(lastVisualTime, lastPoses),
    resetClock: () => { clock.reset(); motion.reset(); },
  });
  started = true;
  canvas.style.translate = '';
  ui.start(world);
  if (loaded.saveError) ui.saved({ ok: false, error: loaded.saveError }, new Date());
  overlay.hidden = false;
  game.start();
  sizeCanvas();
}

function advance(count) {
  let important = false;
  for (let index = 0; index < count; index++) {
    const photos = world.records.photos;
    const first = photos.length;
    const result = world.progress.lastResult;
    stepWorld(world);
    if (world.progress.lastResult !== result) game.result(world.progress.lastResult);
    for (let i = first; i < photos.length; i++) capture(world, photos[i]);
    if (world.progress.saveTick === world.tick || first !== photos.length) important = true;
  }
  if (important) persist();
}

function frame(now) {
  if (!document.hidden && !suspended) {
    const running = started && !game.paused && !session.readOnly;
    // 一時停止していた時間を、回り道の残りを歩く時間に含めない。
    if (running && clock.previous === null) lastVisualTime = now;
    if (running) advance(clock.advance(now, world.config.speed));
    if (started && !session.readOnly && now - lastSave >= 10000) persist();
    if (running && world.tick !== lastDisplayTick) game.update();
    if (running || !started) paintScene(motionPreference.matches ? 0 : now,
      started ? motion.sample(world, now, motionPreference.matches) : undefined);
  }
  requestAnimationFrame(frame);
}

function leave() {
  if (!started || suspended) return;
  suspended = true;
  persist(true);
}

async function resume() {
  if (!started || !suspended) return;
  const loaded = await session.resume(world);
  if (!loaded.world) {
    started = false;
    location.reload();
    return;
  }
  if (loaded.error) ui.notice(loaded.error);
  suspended = false;
  begin(loaded);
  if (document.hidden) leave();
}

async function openGarden(loaded) {
  try {
    await loadPikarinSprites();
  } catch (error) {
    ui.notice(error.message + ' ページを再読み込みしてください。');
    return;
  }
  await prepareDisplay();
  if (loaded.world) begin(loaded);
  else {
    preview();
    if (loaded.error || loaded.readOnly) {
      ui.notice(loaded.error || 'ほかのタブで庭を開いています。');
    }
  }
  form.addEventListener('input', preview);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (started || loaded.error || session.readOnly) return;
    begin({ world: createWorld(readConfig()) });
    persist();
    document.documentElement.requestFullscreen?.().catch(() => {});
  });
  motionPreference.addEventListener('change', () => motion.reset());
  new ResizeObserver(sizeCanvas).observe(container);
  document.addEventListener('fullscreenchange', sizeCanvas);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leave();
    else resume();
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    started = false;
    location.reload();
  });
  if (document.hidden) leave();
  requestAnimationFrame(frame);
  if (!started && !loaded.error && !session.readOnly) startButton.disabled = false;
}

if (manage) document.body.classList.add('managing');
const loaded = await session.open({ manage });
window.addEventListener('pagehide', () => {
  if (started) leave();
  else session.close();
});
if (manage) manageGarden(session, loaded);
else await openGarden(loaded);
