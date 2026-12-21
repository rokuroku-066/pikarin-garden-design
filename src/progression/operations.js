import { actorView } from '../simulation/actors.js';
import { socialAction } from '../character/social.js';

const interactions = ['call', 'pet', 'play', 'gift'];
const failure = reason => ({ ok: false, reason });
const id = value => Number.isSafeInteger(value) && value >= 0;
const validName = value => typeof value === 'string' && !!value.trim() && value.length <= 32;

function operate(world, op, apply) {
  const p = world.progress;
  if (interactions.includes(op?.type)) {
    const actor = op.actorId === undefined ? world.actor ?? world.characters[0]
      : world.characters.find(a => a.id === op.actorId);
    if (!actor) return failure('その子はもう庭にいません');
    const result = socialAction(actorView(world, actor), op, apply);
    if (result.ok && apply && op.type === 'gift') p.saveTick = world.tick;
    return result;
  }
  if (op?.type === 'pin') {
    const { memories } = world.records;
    const index = memories.findIndex(event => event.id === op.id);
    const entry = world.diary.find(event => event.id === op.id) ?? memories[index];
    if (!entry || entry.important) return failure('大切な思い出はいつでも読み返せます');
    if (apply) {
      if (index < 0) memories.push({ ...entry });
      else memories.splice(index, 1);
    }
    return { ok: true };
  }
  if (op?.type === 'name') {
    const family = id(op.family) && p.families[op.family];
    if (!family || !validName(op.name)) return failure('名前を32文字以内で付けてください');
    if (apply) family.name = op.name.trim();
    return { ok: true };
  }
  return failure('操作を選んでください');
}

export function previewOperation(world, op) {
  return operate(world, op, false);
}

export function enqueueOperation(world, op) {
  const preview = previewOperation(world, op);
  if (!preview.ok) return preview;
  const p = world.progress;
  const data = { type: op.type };
  if (interactions.includes(op.type)) data.actorId = op.actorId ?? (world.actor ?? world.characters[0]).id;
  if (op.type === 'gift' || op.type === 'pin') data.id = op.id;
  if (op.type === 'name') Object.assign(data, { family: op.family, name: op.name.trim() });
  const seq = p.nextSeq++;
  p.queue.push({ seq, tick: world.tick + 1, op: data });
  return { ...preview, seq };
}

export function validQueue(world) {
  const p = world.progress;
  if (!Array.isArray(p.queue) || !id(p.nextSeq) || p.nextSeq <= p.queue.length) return false;
  return p.queue.every((item, index) => {
    if (item?.tick !== world.tick + 1 || item.seq !== p.nextSeq - p.queue.length + index) return false;
    const op = item.op;
    if (interactions.includes(op?.type)) {
      return id(op.actorId) && op.actorId > 0 && op.actorId < world.population.nextId
        && (op.type !== 'gift' || id(op.id));
    }
    if (op?.type === 'name') return id(op.family) && validName(op.name);
    return op?.type === 'pin' && id(op.id);
  });
}

export function applyOperations(world) {
  const p = world.progress;
  while (p.queue.length && p.queue[0].tick <= world.tick) {
    const { seq, op } = p.queue.shift();
    p.lastResult = { ...operate(world, op, true), seq };
  }
}
