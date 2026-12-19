import { MAX_DIARY } from '../core/config.js';

// 旧版の日記と、複数地点をまとめた記録には場所を付けない。
export function recordEventAt(world, type, text, point, { treeId, flowerId } = {}) {
  if (world.simulationVersion < 44 || !point) return recordEvent(world, type, text);
  const details = { x: point.x, y: point.y };
  if (treeId != null) details.treeId = treeId;
  if (flowerId != null) details.flowerId = flowerId;
  return recordEvent(world, type, text, details);
}

export function recordEvent(world, type, text, details = {}) {
  const entry = { ...details, tick: world.tick, type, text };
  if (world.actor) entry.actorId = world.actor.id;
  const records = world.records;
  if (records && world.simulationVersion >= 44) {
    entry.id = records.nextId++;
    if (entry.photo) {
      entry.photoId = world.id + '-' + entry.id;
      records.photos.push({ ...entry });
    }
    if (entry.important) records.memories.push({ ...entry });
    if (['growth', 'light-gift', 'meal', 'joint-repair', 'firefly'].includes(type)) {
      records.pending.push(entry);
    }
  }
  world.diary.push(entry);
  if (world.diary.length > MAX_DIARY) world.diary.splice(0, world.diary.length - MAX_DIARY);
  return entry;
}

// 個体ごとの結果をまとめて日記にした場合も、各個体には1件の事実を残す。
export function recordFact(world, type, details) {
  if (!world.records) return;
  world.records.pending.push({ ...details, type, id: world.records.nextId++, tick: world.tick });
}
