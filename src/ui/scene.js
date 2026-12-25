import { gardenPoint } from '../rendering/scene-layout.js';
import { daylight } from '../simulation/time.js';
import { fireflyPoint } from '../rendering/fireflies.js';
import { drawGroupMap } from '../rendering/group-map.js';
import { drawFlowerMap } from '../rendering/flower-map.js';
import { createStoryPicture } from './story-picture.js';

const clamp = (value, max) => Math.min(max - 1, Math.max(0, value));
const colors = { water: '#409abd', sun: '#ffd55e', visits: '#96432f' };

function mapLayer(ctx, world, layer, layout, flowerId) {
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
  for (const [i, cell] of world.tiles.entries()) {
    const strength = {
      water: cell.moisture, sun: sun * (1 - cell.shade),
      visits: Math.min(1, Math.log2(1 + cell.visits) / 5),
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

export function createScene(canvas, { selectPoint, redraw, isQuiet, restore, dragStart }) {
  const wrap = canvas.parentElement;
  const overlay = document.getElementById('garden-overlay');
  const clock = document.querySelector('.garden-caption');
  const status = document.querySelector('.status-controls');
  const cameras = document.querySelector('.camera-controls');
  const caption = document.getElementById('observation-panel');
  const tools = document.getElementById('tools');
  const ctx = overlay.getContext('2d');
  const camera = { center: null, overview: false, layer: '', selection: null, flowerId: null };
  const picture = createStoryPicture(wrap, camera);
  let layout;
  let pointer;
  let trails = [];
  let lastTrail = -1;
  let lastMap = '';
  let overlayUsed = false;

  function positionLabels() {
    const { placement, characterBounds, dreamBounds } = layout;
    const scale = placement.width / layout.pixelWidth;
    function shift(label) {
      if (camera.center || camera.overview || camera.right || !label.offsetWidth) return '';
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
      if (x + width + gap <= (status.offsetLeft || wrap.clientWidth) && !blocked(x, top)) {
        return `${x - left}px`;
      }
      const y = Math.min(caption.offsetTop, tools.offsetTop || Infinity) - height - gap;
      if (y < cameras.offsetTop + cameras.offsetHeight) x = Math.min(x, cameras.offsetLeft - width - gap);
      if (y <= top + height || x < 0 || blocked(x, y)) return '';
      return `${x - left}px ${y - top}px`;
    }
    // 下端でカメラが止まるときは、操作中にメニューが本人を追い続けないよう、上の空きにまとめて置く。
    function liftControls() {
      if (camera.watch || camera.center || camera.overview || camera.selection || camera.right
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
      const start = Math.max(...[clock, status, cameras].map(node => node.offsetTop + node.offsetHeight)) + 10;
      const limit = placement.top + Math.min(...boxes.map(box => box.top)) * scale;
      return start + end - top + 6 <= limit ? `0px ${start - top}px` : '';
    }
    const clockShift = shift(clock);
    const lift = liftControls();
    const captionShift = camera.watch ? shift(caption) : lift;
    if (tools.style.translate !== lift) tools.style.translate = lift;
    if (caption.style.translate !== captionShift) caption.style.translate = captionShift;
    if (clock.style.translate !== clockShift) clock.style.translate = clockShift;
  }

  function draw(world, current, time, reduced) {
    layout = current;
    positionLabels();
    picture(world, layout, time, reduced);
    if (layout.pick) {
      overlay.hidden = true;
      lastMap = '';
      return;
    }
    overlay.hidden = false;
    if (overlay.width !== canvas.width || overlay.height !== canvas.height) {
      overlay.width = canvas.width;
      overlay.height = canvas.height;
      lastMap = '';
    }
    if (!layout.overhead && world.tick !== lastTrail) {
      lastTrail = world.tick;
      trails = trails.filter(point => world.tick >= point.tick && world.tick - point.tick < 8
        && world.fireflies.some(firefly => firefly.id === point.id));
      for (const firefly of world.fireflies) {
        if (firefly.phase === 'glow') {
          trails.push({ ...fireflyPoint(firefly, layout.tile), id: firefly.id, tick: world.tick });
        }
      }
    }
    const { selection } = camera;
    const layer = isQuiet() ? '' : camera.layer;
    const key = layer && layer !== 'groups' && [layer, world.tick, selection?.x, selection?.y, camera.flowerId].join('/');
    if (key && key === lastMap) return;
    lastMap = key;
    const used = Boolean(layer || selection || trails.length);
    if (!used && !overlayUsed) return;
    overlayUsed = used;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    ctx.save();
    ctx.translate(layout.offsetX, layout.offsetY);
    const tile = layout.tile;
    if (layer) mapLayer(ctx, world, layer, layout, camera.flowerId);
    ctx.fillStyle = '#fff9a9';
    for (const point of trails) {
      ctx.globalAlpha = (8 - (world.tick - point.tick)) / 14;
      ctx.fillRect(point.x, point.y, 2, 1);
    }
    ctx.globalAlpha = 1;
    if (!isQuiet() && selection) mark(ctx, selection, tile, '#fffdef');
    ctx.restore();
  }

  wrap.addEventListener('contextmenu', event => {
    if (layout?.pick) event.preventDefault();
  });
  wrap.addEventListener('wheel', event => {
    if (!layout?.pick || isQuiet() || event.ctrlKey) return;
    event.preventDefault();
    const delta = Math.sign(event.deltaY) * .115;
    camera.zoom = Math.min(2.1, Math.max(.43, (camera.zoom ?? 1) * Math.exp(delta)));
    document.getElementById('follow').hidden = false;
    redraw();
  }, { passive: false });
  wrap.addEventListener('pointerdown', event => {
    if (!layout || !event.isPrimary || (event.button !== 0 && !(layout.pick && event.button === 2))) return;
    const rect = canvas.getBoundingClientRect();
    if (layout.pick) {
      const point = layout.pick(event.clientX - rect.left, event.clientY - rect.top);
      pointer = { id: event.pointerId, point, x: event.clientX, y: event.clientY, dragged: false,
        turn: event.button === 2, pan: layout.pan, pitch: layout.pitch, yaw: layout.yaw };
      wrap.setPointerCapture(event.pointerId);
      return;
    }
    const point = gardenPoint(layout, rect, event.clientX, event.clientY);
    const center = gardenPoint(layout, rect, wrap.clientWidth / 2, wrap.clientHeight / 2);
    const step = layout.tile * rect.width / layout.pixelWidth;
    pointer = { id: event.pointerId, point, step, dragged: false,
      x: event.clientX, y: event.clientY, cx: center.px / layout.tile - 0.5, cy: center.py / layout.tile - 0.5 };
    wrap.setPointerCapture(event.pointerId);
  });
  wrap.addEventListener('pointermove', event => {
    if (pointer?.id !== event.pointerId || isQuiet() || camera.overview || (!pointer.pan && pointer.point.actor)) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (!pointer.dragged && Math.hypot(dx, dy) < 7) return;
    if (!pointer.dragged) dragStart();
    pointer.dragged = true;
    if (pointer.turn) {
      camera.yaw = pointer.yaw - dx * .007;
      camera.pitch = Math.max(.22, Math.min(1.35, pointer.pitch + dy * .005));
    } else if (pointer.pan) camera.center = pointer.pan(dx, dy);
    else camera.center = { x: clamp(pointer.cx - dx / pointer.step, layout.width),
      y: clamp(pointer.cy - dy / pointer.step, layout.height) };
    redraw();
  });
  wrap.addEventListener('pointercancel', () => { pointer = null; });
  wrap.addEventListener('pointerup', event => {
    if (pointer?.id !== event.pointerId) return;
    const { dragged, point, turn } = pointer;
    pointer = null;
    if (turn) return;
    if (isQuiet()) return restore();
    if (dragged) return;
    selectPoint(point.tile, point.actorIds);
  });
  return {
    camera, draw,
    selectionBounds() {
      if (!layout || !camera.selection) return null;
      if (layout.tileBox) return layout.tileBox(camera.selection);
      const rect = canvas.getBoundingClientRect();
      const scale = rect.width / layout.pixelWidth;
      const { tile, offsetX, offsetY } = layout;
      const x = rect.left + (offsetX + camera.selection.x * tile) * scale;
      const y = rect.top + (offsetY + camera.selection.y * tile) * scale;
      return new DOMRect(x - scale, y - scale, (tile + 2) * scale, (tile + 2) * scale);
    },
    cancelPointer() { pointer = null; },
  };
}
