import { validateWorld } from './storage.js';
import { bindPrimary } from '../simulation/actors.js';

function imageData(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function encodeBackup(data, photos) {
  const images = await Promise.all(photos.map(async ([id, blob]) => [id, await imageData(blob)]));
  return new Blob([JSON.stringify({ ...data, photos: images })], { type: 'application/json' });
}

// 外部 URL を開かず、保存時に生成する画像だけを取り込む。
function decodeImages(values) {
  if (!Array.isArray(values)) throw new Error('写真一覧を読み込めません。');
  const images = new Map();
  for (const [id, data] of values) {
    const prefix = typeof data === 'string' && /^data:(image\/(?:png|jpeg|webp));base64,/.exec(data);
    if (!prefix || images.has(id) || !(typeof id === 'string' || Number.isSafeInteger(id))) {
      throw new Error('写真を読み込めません。');
    }
    const bytes = Uint8Array.from(atob(data.slice(prefix[0].length)), char => char.charCodeAt(0));
    images.set(id, new Blob([bytes], { type: prefix[1] }));
  }
  return images;
}

export async function decodeBackup(file) {
  const data = JSON.parse(await file.text());
  const world = data?.world ?? data;
  const validation = validateWorld(world);
  if (!validation.ok) throw new Error(validation.error);
  bindPrimary(world);
  return { world, photos: decodeImages(data.photos ?? []) };
}
