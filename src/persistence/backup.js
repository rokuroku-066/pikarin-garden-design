import { SAVE_VERSION, SIMULATION_VERSION } from '../core/config.js';
import { initializeProgression } from '../progression/garden.js';
import { neutralHeritage } from '../simulation/heritage.js';
import { upgradeGarden, validateLegacyWorld, validateWorld } from './storage.js';

export function migrateWorld(legacy) {
  const validation = validateLegacyWorld(legacy);
  if (!validation.ok) throw new Error(validation.error);
  const world = structuredClone(legacy);
  world.version = SAVE_VERSION;
  world.simulationVersion = SIMULATION_VERSION;
  // v1 で自由に追加できた値を、新設された残高や交流履歴として扱わない。
  delete world.progress;
  delete world.social;
  delete world.records;
  delete world.character.shortcut;
  for (const tile of world.tiles) delete tile.stone;
  for (const flower of world.flowers) flower.heritage ??= neutralHeritage();
  initializeProgression(world, { migrated: true });
  const migrated = validateWorld(world);
  if (!migrated.ok) throw new Error(migrated.error);
  return world;
}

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
  const original = data?.world ?? data;
  const world = original?.version === 1 ? migrateWorld(original) : upgradeGarden(original);
  const validation = validateWorld(world);
  if (!validation.ok) throw new Error(validation.error);
  return { world, photos: decodeImages(data.photos ?? []) };
}
