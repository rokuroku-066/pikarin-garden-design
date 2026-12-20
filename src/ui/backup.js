import { createRenderer } from '../rendering/renderer.js';
import { gardenSceneLayout } from '../rendering/scene-layout.js';
import { drawSeasonLight } from '../rendering/season-light.js';
import { daylight } from '../simulation/time.js';

export function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export async function exportGarden(session, world) {
  const file = await session.exportBackup(world);
  download(file, 'ぴかりんの箱庭-' + new Date().toISOString().slice(0, 10) + '.json');
}

export function manageGarden(session, loaded) {
  const byId = id => document.getElementById(id);
  document.body.classList.add('managing');
  const panel = byId('manage-panel');
  const file = byId('import-file');
  const error = byId('manage-error');
  panel.hidden = false;
  if (loaded.error) error.textContent = loaded.error;
  const locked = session.readOnly;
  if (locked) byId('manage-info').textContent = 'ほかのタブで庭を開いています。そちらを閉じてから、もう一度開いてください。';
  file.disabled = byId('delete-button').disabled = locked;

  function confirm(action) {
    byId('delete-button').hidden = action === 'delete';
    byId('delete-confirm').hidden = action !== 'delete';
    byId('import-confirm').hidden = action !== 'import';
    if (action !== 'import') file.value = '';
  }
  async function update(action) {
    panel.inert = true;
    try {
      const result = await action();
      if (result.ok) {
        location.replace('/');
        return;
      }
      error.textContent = result.error;
    } catch (cause) {
      error.textContent = cause.message;
    }
    panel.inert = false;
    confirm(null);
  }
  byId('export-button').onclick = () => exportGarden(session).catch(cause => { error.textContent = cause.message; });
  byId('delete-button').onclick = () => confirm('delete');
  byId('cancel-delete').onclick = byId('cancel-import').onclick = () => confirm(null);
  byId('confirm-delete').onclick = () => update(() => session.reset());
  file.onchange = () => confirm(file.files.length ? 'import' : null);
  byId('confirm-import').onclick = () => update(() => session.importBackup(file.files[0]));
}

export const PHOTO_LABEL_HEIGHT = 26;

// 季節の一枚と見比べ用の現在の庭を、カメラや操作パネルに関係なく同じ倍率で描く。
export function gardenPhoto(world, entry) {
  const canvas = document.createElement('canvas');
  createRenderer(canvas).render(world, 0);
  if (entry.type === 'season' || !daylight(world)) {
    const ctx = canvas.getContext('2d');
    const layout = gardenSceneLayout(world);
    ctx.save();
    ctx.translate(layout.offsetX, layout.offsetY);
    drawSeasonLight(ctx, entry.areas ?? world.progress.seasonal, layout.tile, 0);
    ctx.restore();
  }
  return canvas;
}

export function createPhotographer(session, notify) {
  let stopped = false;
  return function capture(world, entry) {
    if (!entry.photoId || stopped || session.readOnly) return;
    // 写真を撮らない時間に、全景と合成用Canvas、地形データを保持しない。
    let canvas = gardenPhoto(world, entry);
    if (entry.type === 'season') {
      const garden = canvas;
      canvas = document.createElement('canvas');
      canvas.width = garden.width;
      canvas.height = garden.height + PHOTO_LABEL_HEIGHT;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(garden, 0, 0);
      garden.width = 0;
      ctx.fillStyle = entry.color;
      ctx.fillRect(0, canvas.height - PHOTO_LABEL_HEIGHT, canvas.width, PHOTO_LABEL_HEIGHT);
      ctx.fillStyle = '#203a2d';
      ctx.font = '13px sans-serif';
      ctx.fillText(entry.text, 10, canvas.height - 9);
    }
    canvas.toBlob(async blob => {
      if (stopped || !blob) return;
      try {
        const result = await session.savePhoto(entry.photoId, blob);
        if (result.ok) return;
        if (result.error) notify(result.error);
      } catch (error) {
        notify(error.message);
      }
      stopped = true;
    }, 'image/png');
    // toBlobは呼び出し時の画素を取得する。保存待ちの間も描画面を残さない。
    canvas.width = 0;
  };
}
