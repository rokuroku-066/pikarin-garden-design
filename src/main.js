import { TICK_MS } from './core/config.js';
import { FixedClock } from './core/clock.js';
import { createWorld, stepWorld } from './simulation/world.js';
import { createGardenMotion } from './rendering/motion.js';
import { gardenSceneLayout, gardenSceneViewport } from './rendering/scene-layout.js';
import { createGardenSession } from './persistence/session.js';
import { createObservationUI } from './ui/observation.js';
import { createGameUI } from './ui/game.js';
import { createPhotographer, manageGarden } from './ui/backup.js';
import { sceneOverlay } from './rendering/three/overlay.js';

const form = document.getElementById('setup-form');
const canvas = document.getElementById('garden');
const container = document.getElementById('canvas-wrap');
const ui = createObservationUI(document);
const startButton = document.getElementById('start-button');
const manage = ['/reset', '/reset/'].includes(window.location.pathname);
const session = createGardenSession({
  onNotice: ui.notice,
  onReadOnly(value) { document.getElementById('readonly').hidden = !value; },
});
const depth = document.getElementById('garden-depth');
const failure = document.getElementById('display-failure');
let garden, foreground, capture;
const clock = new FixedClock(TICK_MS);
const motion = createGardenMotion();
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
let started = false;
let world;
let game;
let leaving;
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

async function stopDisplay(error) {
  if (failure.open) return;
  game?.stopAudio();
  console.warn('庭の描画が停止しました。', error);
  startButton.disabled = true;
  failure.addEventListener('cancel', event => event.preventDefault());
  failure.showModal();
  const status = document.getElementById('display-save');
  if (started && !session.readOnly) {
    status.textContent = '庭を保存しています…';
    const result = await leave();
    status.textContent = result?.ok ? '停止した時点の庭を保存しました。' : result?.error ?? '';
  }
  await session.close();
}

function drawGarden(layout, camera, time, highlight) {
  if (failure.open || !viewportWidth || !viewportHeight) return;
  const map = camera.overview && gardenSceneViewport(layout, viewportWidth, viewportHeight, camera);
  const placement = map ? map.placement : { width: viewportWidth, height: viewportHeight, left: 0, top: 0 };
  const { width, height } = placement;
  let projected;
  try {
    projected = garden.render(world, layout, { ...camera, reduced: motionPreference.matches,
      fraction: motionPreference.matches ? 0 : clock.accumulated / TICK_MS },
      width, height, time);
  } catch (error) {
    return stopDisplay(error);
  }
  const w = projected ? width : layout.pixelWidth, h = projected ? height : layout.pixelHeight;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  for (const el of [canvas, depth]) {
    for (const [key, value] of Object.entries(placement)) {
      if (el.style[key] !== value + 'px') el.style[key] = value + 'px';
    }
  }
  if (!started) return;
  if (projected) sceneOverlay(foreground, game.view(), projected, camera, time, highlight);
  const current = projected ?? garden.mapLayout(world, layout, placement);
  game.draw(world, current, time, motionPreference.matches);
}

function readConfig() {
  const data = Object.fromEntries(new FormData(form));
  return { ...data, speed: Number(data.speed) };
}

function sizeCanvas() {
  if (failure.open) return;
  viewportWidth = container.clientWidth;
  viewportHeight = container.clientHeight;
  if (started) return game.fit();
  paintScene(lastVisualTime);
}

function paintScene(visualTime, poses) {
  const elapsed = visualTime - lastVisualTime;
  lastVisualTime = visualTime;
  lastPoses = poses;
  if (!started) {
    return drawGarden(gardenSceneLayout(world), { preview: true,
      right: document.getElementById('setup-panel').parentElement.offsetWidth }, visualTime);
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
  const camera = game.camera.tour ? { ...game.camera, elapsed } : game.camera;
  drawGarden(layout, camera, visualTime, highlight);
}

function preview() {
  if (started) return;
  world = createWorld(readConfig());
  document.getElementById('speed-description').textContent = '箱庭の1日 ≈ 現実の' + 10 / world.config.speed + '分';
  ui.update(world, false);
  sizeCanvas();
}

async function persist(away = false) {
  if (!started || session.readOnly) return;
  lastSave = performance.now();
  const result = await session.save(world, { away });
  if (!session.readOnly) ui.saved(result, new Date());
  return result;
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
    session, persist, photo: garden.photo,
    getWorld: () => world,
    redraw: () => paintScene(lastVisualTime, lastPoses),
    resumeClock: () => clock.resume(performance.now()),
  });
  started = true;
  ui.start(world);
  if (loaded.saveError) ui.saved({ ok: false, error: loaded.saveError }, new Date());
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
  if (failure.open) return;
  if (!document.hidden && !leaving) {
    const running = started && !game.paused && !session.readOnly;
    if (running) advance(clock.advance(now, world.config.speed));
    if (started && !session.readOnly && now - lastSave >= 10000) persist();
    if (running && world.tick !== lastDisplayTick) game.update();
    if (running || !started) {
      const time = started ? clock.visualTime : now;
      paintScene(motionPreference.matches ? 0 : time,
        started ? motion.sample(world, time, motionPreference.matches) : undefined);
    }
  }
  requestAnimationFrame(frame);
}

function leave() {
  game?.stopAudio();
  // 非表示への移行と描画の停止が重なっても、同じ保存が終わるまで待つ。
  if (started) return leaving ??= persist(true);
}

async function resume() {
  if (failure.open || !started || !leaving) return;
  const loaded = await session.resume(world);
  if (failure.open) return;
  if (!loaded.world) {
    started = false;
    location.reload();
    return;
  }
  if (loaded.error) ui.notice(loaded.error);
  leaving = undefined;
  begin(loaded);
  if (document.hidden) leave();
}

async function openGarden(loaded) {
  try {
    const context = depth.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!context) throw new Error('WebGL 2 を利用できません。');
    depth.addEventListener('webglcontextlost', stopDisplay, { once: true });
    const { createGarden3D } = await import('./rendering/three/garden.js');
    if (failure.open) return;
    garden = createGarden3D(depth, context);
    foreground = canvas.getContext('2d');
    capture = createPhotographer(session, ui.notice, garden.photo);
  } catch (error) {
    return stopDisplay(error);
  }
  if (loaded.world) begin(loaded);
  else {
    preview();
    if (loaded.error || loaded.readOnly) {
      ui.notice(loaded.error || 'ほかのタブで庭を開いています。');
    }
  }
  if (failure.open) return;
  form.addEventListener('input', preview);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (failure.open || started || loaded.error || session.readOnly) return;
    begin({ world: createWorld(readConfig()) });
    if (failure.open) return;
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
