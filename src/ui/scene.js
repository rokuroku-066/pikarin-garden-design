import { gardenPoint } from '../rendering/scene-layout.js';
import { daylight } from '../simulation/time.js';
import { propagation } from '../progression/garden.js';
import { drawSeasonLight } from '../rendering/season-light.js';
import { drawGroupMap } from '../rendering/group-map.js';
import { drawFlowerMap } from '../rendering/flower-map.js';
import { createStoryPicture } from './story-picture.js';

const clamp = (value, max) => Math.min(max - 1, Math.max(0, value));
const colors = { water: '#409abd', sun: '#ffd55e', visits: '#96432f', light: '#ffeeb0' };

function mapLayer(ctx, world, layer, layout, focus, flowerId) {
  const { tile } = layout;
  ctx.fillStyle = '#192d29';
  if (layer === 'flowers' || layer === 'groups') {
    ctx.globalAlpha = layer === 'groups' ? 0.35 : 0.46;
    ctx.fillRect(-layout.offsetX, -layout.offsetY, layout.pixelWidth, layout.pixelHeight);
    ctx.globalAlpha = 1;
    if (layer === 'groups') return drawGroupMap(ctx, world, layout);
    return drawFlowerMap(ctx, world, tile, flowerId);
  }
  ctx.globalAlpha = 0.35;
  ctx.fillRect(0, 0, world.width * tile, world.height * tile);
  const sun = daylight(world);
  const flowers = layer === 'light' ? world.flowers.filter(flower => flower.phase === 'bloom') : [];
  const source = flowers.find(flower => flower.x === focus?.x && flower.y === focus?.y) ?? flowers[0];
  const lit = source ? [source, ...propagation(world, source)] : [];
  const receivers = new Set(lit.map(point => point.x + point.y * world.width));
  for (const [i, cell] of world.tiles.entries()) {
    const strength = {
      water: cell.moisture, sun: sun * (1 - cell.shade),
      visits: Math.min(1, Math.log2(1 + cell.visits) / 5), light: receivers.has(i) ? 1 : 0,
    }[layer];
    const left = i % world.width * tile, top = Math.floor(i / world.width) * tile;
    ctx.fillStyle = colors[layer];
    ctx.globalAlpha = 0.85 * strength;
    ctx.fillRect(left, top, tile, tile);
    ctx.fillStyle = '#19372d';
    ctx.globalAlpha = 0.6;
    for (let j = 0; j < Math.round(strength * 3); j++) {
      ctx.fillRect(left + tile / 2 - 3 + 2 * j, top + tile / 2, 1, 2);
    }
  }
  ctx.globalAlpha = 1;
}

function mark(ctx, point, tile, color) {
  const left = point.x * tile, top = point.y * tile;
  ctx.fillStyle = '#423b20';
  ctx.fillRect(left - 1, top - 1, tile + 2, tile + 2);
  ctx.clearRect(left, top, tile, tile);
  ctx.fillStyle = color;
  ctx.fillRect(left, top, tile, tile);
  ctx.clearRect(left + 1, top + 1, tile - 2, tile - 2);
}

export function createScene(canvas, { tap, redraw, isQuiet, restore, dragStart }) {
  const wrap = canvas.parentElement;
  const overlay = document.getElementById('garden-overlay');
  const lesson = document.getElementById('lesson');
  const clock = document.querySelector('.garden-caption');
  const status = document.querySelector('.status-controls');
  const cameras = document.querySelector('.camera-controls');
  const caption = document.getElementById('observation-panel');
  const tools = document.getElementById('tools');
  const ctx = overlay.getContext('2d');
  const camera = { center: null, overview: false, layer: '', selection: null, flowerId: null, targets: [] };
  const picture = createStoryPicture(wrap, camera);
  let layout;
  let pointer;
  let trails = [];
  let flash = null;
  let lastTrail = -1;
  let lastMap = '';
  let overlayUsed = false;

  function positionLabels() {
    const { placement, characterBounds, dreamBounds } = layout;
    const scale = placement.width / layout.pixelWidth;
    let bottom;
    function shift(label) {
      if (camera.center || camera.overview || camera.bottom || camera.right || !label.offsetWidth) return '';
      // translate を含まない元の位置で判定し、再描画のたびに上下しないようにする。
      const left = label.offsetLeft, width = label.offsetWidth;
      const top = label.offsetTop, height = label.offsetHeight;
      const covers = (x, y, box) => box
        && placement.left + box.left * scale < x + width && placement.left + (box.left + box.width) * scale > x
        && placement.top + box.top * scale < y + height && placement.top + (box.top + box.height) * scale > y;
      const blocked = (x, y) => covers(x, y, characterBounds) || covers(x, y, dreamBounds);
      if (!blocked(left, top)) return '';
      let x = Math.round((wrap.clientWidth - width) / 2);
      const gap = 6;
      if (label === caption) {
        // 観察中は左下に字幕がある。画面下端まで来たら本人と夢の上へよける。
        const y = Math.floor(placement.top + Math.min(characterBounds?.top ?? Infinity,
          dreamBounds?.top ?? Infinity) * scale) - gap - height;
        return y >= clock.offsetTop + clock.offsetHeight + gap ? `0px ${y - top}px` : '';
      }
      if (label === clock && x + width + gap <= (status.offsetLeft || wrap.clientWidth) && !blocked(x, top)) {
        return `${x - left}px`;
      }
      // 案内を先に置き、時刻欄もよける場合はその上の空きを使う。
      const y = (bottom ?? Math.min(caption.offsetTop, tools.offsetTop || Infinity)) - height - gap;
      if (label === clock && !bottom && y < lesson.offsetTop + lesson.offsetHeight + gap) return '';
      if (y < cameras.offsetTop + cameras.offsetHeight) x = Math.min(x, cameras.offsetLeft - width - gap);
      if (y <= top + height || x < 0 || blocked(x, y)) return '';
      bottom = y;
      return `${x - left}px ${y - top}px`;
    }
    // 下端でカメラが止まるときは、操作中に道具が本人を追い続けないよう、上の空きにまとめて置く。
    function liftControls() {
      if (camera.watch || camera.center || camera.overview || camera.selection || camera.bottom || camera.right
        || !characterBounds || !tools.offsetWidth) return '';
      const boxes = [characterBounds, dreamBounds].filter(Boolean);
      const overlaps = node => {
        const top = node.offsetTop;
        const left = node.getBoundingClientRect().left;
        return boxes.some(box => placement.top + (box.top + box.height) * scale > top
          && placement.top + box.top * scale < top + node.offsetHeight
          && placement.left + box.left * scale < left + node.offsetWidth
          && placement.left + (box.left + box.width) * scale > left);
      };
      if (!overlaps(caption) && !overlaps(tools)) return '';
      const top = Math.min(caption.offsetTop, tools.offsetTop);
      const end = Math.max(caption.offsetTop + caption.offsetHeight, tools.offsetTop + tools.offsetHeight);
      const start = Math.max(...[clock, status, cameras, lesson].map(node => node.offsetTop + node.offsetHeight)) + 10;
      const limit = placement.top + Math.min(...boxes.map(box => box.top)) * scale;
      return start + end - top + 6 <= limit ? `0px ${start - top}px` : '';
    }
    const guideShift = shift(lesson), clockShift = shift(clock);
    const lift = liftControls();
    const captionShift = camera.watch ? shift(caption) : lift;
    if (tools.style.translate !== lift) tools.style.translate = lift;
    if (caption.style.translate !== captionShift) caption.style.translate = captionShift;
    if (lesson.style.translate !== guideShift) lesson.style.translate = guideShift;
    if (clock.style.translate !== clockShift) clock.style.translate = clockShift;
  }

  function draw(world, current, time, reduced) {
    layout = current;
    positionLabels();
    picture(world, layout, time, reduced);
    if (overlay.width !== canvas.width || overlay.height !== canvas.height) {
      overlay.width = canvas.width;
      overlay.height = canvas.height;
      lastMap = '';
    }
    if (world.tick !== lastTrail) {
      lastTrail = world.tick;
      trails = trails.filter(point => world.tick >= point.tick && world.tick - point.tick < 8
        && world.fireflies.some(firefly => firefly.id === point.id));
      for (const firefly of world.fireflies) {
        if (firefly.phase === 'glow') trails.push({ x: (firefly.x + 0.5) * layout.tile,
          y: (firefly.y + 0.5) * layout.tile - (layout.tile <= 8 ? 5 : 7),
          id: firefly.id, tick: world.tick });
      }
    }
    if (flash && (time - flash.start > 900 || reduced)) flash = null;
    const { selection, targets } = camera;
    const layer = isQuiet() ? '' : camera.layer;
    const key = layer && layer !== 'groups' && [layer, world.tick, selection?.x, selection?.y, camera.flowerId].join('/');
    if (key && key === lastMap && !flash) return;
    lastMap = flash ? '' : key;
    const used = Boolean(layer || selection || targets.length || flash || trails.length || world.progress?.seasonal.length);
    if (!used && !overlayUsed) return;
    overlayUsed = used;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    ctx.save();
    ctx.translate(layout.offsetX, layout.offsetY);
    const tile = layout.tile;
    if (layer) mapLayer(ctx, world, layer, layout, selection, camera.flowerId);
    if (!layer && daylight(world) === 0) drawSeasonLight(ctx, world.progress.seasonal, tile, time);
    ctx.fillStyle = '#fff9a9';
    for (const point of trails) {
      ctx.globalAlpha = (8 - (world.tick - point.tick)) / 14;
      ctx.fillRect(Math.round(point.x), Math.round(point.y), 2, 1);
    }
    ctx.globalAlpha = 1;
    if (!isQuiet()) {
      for (const target of targets) mark(ctx, target, tile, '#f7ca5b');
      if (selection) mark(ctx, selection, tile, '#fffdef');
      if (flash) {
        const spread = Math.max(0, time - flash.start) / 900;
        ctx.globalAlpha = 1 - spread;
        ctx.fillStyle = '#fffac5';
        for (let i = 0; i < 6; i++) {
          const angle = i * Math.PI / 3;
          const radius = (0.45 + spread) * tile;
          const x = Math.round((flash.x + 0.5) * tile + Math.cos(angle) * radius);
          const y = Math.round((flash.y + 0.5) * tile + Math.sin(angle) * radius - spread * tile);
          ctx.fillRect(x, y - 1, 1, 3);
          ctx.fillRect(x - 1, y, 3, 1);
        }
      }
    }
    ctx.restore();
  }

  // 庭は pointerup で操作済み。指の下に開いたパネルへ同じタップの click を送らない。
  wrap.addEventListener('touchend', event => event.preventDefault(), { passive: false });
  wrap.addEventListener('pointerdown', event => {
    if (!layout || !event.isPrimary || event.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    const point = gardenPoint(layout, rect, event.clientX, event.clientY);
    const center = gardenPoint(layout, rect, wrap.clientWidth / 2, wrap.clientHeight / 2);
    const step = layout.tile * rect.width / layout.pixelWidth;
    pointer = { id: event.pointerId, point, step, dragged: false,
      x: event.clientX, y: event.clientY, cx: center.px / layout.tile - 0.5, cy: center.py / layout.tile - 0.5 };
    wrap.setPointerCapture(event.pointerId);
  });
  wrap.addEventListener('pointermove', event => {
    if (pointer?.id !== event.pointerId || isQuiet() || camera.overview || pointer.point.actor) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (!pointer.dragged && Math.hypot(dx, dy) < 7) return;
    if (!pointer.dragged) dragStart();
    pointer.dragged = true;
    camera.center = { x: clamp(pointer.cx - dx / pointer.step, layout.width),
      y: clamp(pointer.cy - dy / pointer.step, layout.height) };
    redraw();
  });
  wrap.addEventListener('pointercancel', () => { pointer = null; });
  wrap.addEventListener('pointerup', event => {
    if (pointer?.id !== event.pointerId) return;
    const { dragged, point } = pointer;
    pointer = null;
    if (isQuiet()) return restore();
    if (dragged) return;
    const fly = trails.findLast(p => Math.hypot(point.px - p.x, point.py - p.y) <= layout.tile * 0.6);
    tap(point.tile, point.actorIds, fly?.id);
  });
  return {
    camera, draw,
    selectionBounds() {
      if (!layout || !camera.selection) return null;
      const rect = canvas.getBoundingClientRect();
      const scale = rect.width / layout.pixelWidth;
      const { tile, offsetX, offsetY } = layout;
      const x = rect.left + (offsetX + camera.selection.x * tile) * scale;
      const y = rect.top + (offsetY + camera.selection.y * tile) * scale;
      return new DOMRect(x - scale, y - scale, (tile + 2) * scale, (tile + 2) * scale);
    },
    cancelPointer() { pointer = null; },
    flash(point, start) { flash = { x: point.x, y: point.y, start }; },
  };
}
