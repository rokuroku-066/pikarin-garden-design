import { clamp, FLOWER_LIGHT_CAPACITY, MAX_FLOWERS, MAX_SEEDS, PREVIOUS_WIDTH, PREVIOUS_HEIGHT } from '../core/config.js';
import { distance, fixtureAt, tileAt, neighbors } from '../simulation/spatial.js';
import { MAX_FLOWER_SEEDS } from '../simulation/dispersal.js';
import { mixMaterial } from '../simulation/heritage.js';
import { recordEvent } from '../simulation/events.js';
import { ORNAMENTS, makeOrnament } from '../simulation/ornaments.js';
import { surfaceWater } from '../simulation/hydrology.js';
import { canPlant } from './lineage.js';
import { actorView, residents, carriedSeeds, distanceToHome } from '../simulation/actors.js';
import { witnessSowing } from '../character/social.js';
import { micro, post } from './economy.js';

export const TOOLS = {
  water: { label: '水を与える', cost: 2 },
  dry: { label: '乾かす', cost: 2 },
  soil: { label: '土を豊かにする', cost: 5 },
  path: { label: '道を整える', cost: 3 },
  stone: { label: '飛び石を置く', cost: 3 },
  light: { label: '光を注ぐ', cost: 2 },
  sow: { label: '種まき', cost: 0 },
  wind: { label: 'そよ風を送る', cost: 4 },
  move: { label: '実・小枝を移す', cost: 1 },
  pollinate: { label: '花粉を運ぶ', cost: 5 },
  pinwheel: { label: '風車を作る', cost: 0 },
  mobile: { label: '葉のモビールを作る', cost: 0 },
};
export const AUTOMATIC = ['water', 'dry', 'soil', 'path', 'light'];
export const failure = reason => ({ ok: false, reason });
const at = (list, point) => list.find(item => distance(item, point) === 0);
const xy = ({ x, y }) => ({ x, y });
const land = (world, point) => point && Number.isInteger(point.x) && Number.isInteger(point.y)
  && tileAt(world, point.x, point.y)?.terrain === 'land';

export function propagation(world, flower) {
  if (!flower) return [];
  const seen = new Set([flower.id]);
  const visits = [{ flower, supply: FLOWER_LIGHT_CAPACITY }];
  const result = [];
  for (let index = 0; index < visits.length; index++) {
    const { flower: plant, supply } = visits[index];
    const amount = Math.min(supply, Math.max(0, FLOWER_LIGHT_CAPACITY - plant.lightReserve));
    result.push({ id: plant.id, ...xy(plant), amount });
    if (!world.progress.powers.resonance || supply <= amount) continue;
    const adjacent = world.flowers.filter(other => !seen.has(other.id) && distance(plant, other) === 1);
    for (const other of adjacent) {
      seen.add(other.id);
      visits.push({ flower: other, supply: (supply - amount) / adjacent.length });
    }
  }
  return result;
}

function plantSeed(world, op, apply) {
  const p = world.progress;
  const item = p.seeds.find(seed => seed.id === op.id);
  if (!item) return failure('種箱にその種がありません');
  const tree = item.kind === 'tree';
  if (tree ? world.seeds.length >= MAX_SEEDS :
    world.flowerSeeds.length + carriedSeeds(world) >= MAX_FLOWER_SEEDS) {
    return failure('種がいっぱいです。着地した種を採取できます');
  }
  if (!canPlant(world, op, item.kind)) return failure('空いている陸地を選んでください');
  const target = xy(op);
  if (apply) {
    p.seeds.splice(p.seeds.indexOf(item), 1);
    const seed = { ...target, age: 0, parents: item.parents, heritage: item.heritage, plantedBy: 'player', playerCare: true };
    if (tree) world.seeds.push(seed);
    else {
      Object.assign(seed, { id: world.nextFlowerSeedId++, flight: 0, kind: item.species });
      if (!p.firstUsed) {
        p.firstUsed = true;
        p.firstSite = target;
        seed.firstGift = true;
        if (p.tutorial !== 'done') p.tutorial = 'light';
      }
      world.flowerSeeds.push(seed);
      for (const actor of residents(world)) witnessSowing(actorView(world, actor), seed);
    }
    recordEvent(world, 'sow', tree ? '果樹の種を植えた。' : '小花の種をまいた。', target);
  }
  return { ok: true, targets: [target], text: '種をまきました' };
}

function illuminate(world, point, apply, automatic, transfers) {
  const flower = at(world.flowers, point);
  const seed = world.flowerSeeds.find(item => !item.flight && !distance(item, point) && item.plantedBy);
  const subject = flower ?? seed;
  if (!subject || (subject.lightReserve ?? 0) >= FLOWER_LIGHT_CAPACITY) return false;
  if (!flower && seed.firstGift && world.flowers.length >= MAX_FLOWERS) return false;
  if (flower) {
    if (!apply && !transfers) return true;
    for (const transfer of propagation(world, flower)) {
      if (transfer.amount <= 0) continue;
      transfers?.set(transfer.id, xy(transfer));
      const receiver = world.flowers.find(item => item.id === transfer.id);
      receiver.lightReserve = Math.min(FLOWER_LIGHT_CAPACITY, receiver.lightReserve + transfer.amount);
      if (apply) {
        if (!automatic) receiver.playerCare = true;
        receiver.litAt = world.tick;
      }
    }
  } else if (!apply) return true;
  else if (seed.firstGift) {
    world.flowerSeeds.splice(world.flowerSeeds.indexOf(seed), 1);
    const sprout = {
      ...xy(seed), id: world.nextFlowerId++, kind: seed.kind, originSeedId: seed.id,
      parents: seed.parents, heritage: seed.heritage, plantedBy: seed.plantedBy, playerCare: true,
      phase: 'sprout', progress: 0, reserve: 0.65, vitality: 0.85, lightReserve: FLOWER_LIGHT_CAPACITY,
      pollination: 0, firstGift: true, early: true, litAt: world.tick,
    };
    world.flowers.push(sprout);
    world.stats.flowersSeeded++;
    if (world.progress.tutorial !== 'done') world.progress.tutorial = 'bloom';
    recordEvent(world, 'early-sprout', '初めてまいた種から小さな芽が出た。', { ...xy(seed), flowerId: sprout.id });
  } else seed.lightReserve = FLOWER_LIGHT_CAPACITY;
  return true;
}

// 操作予告と実行時の再判定に同じ変化量を使う。
export function groundChange(tile, type) {
  if (tile.terrain !== 'land') return null;
  if (type === 'water' && tile.moisture < 1) return { moisture: clamp(tile.moisture + 0.2) };
  if (type === 'dry' && (tile.puddle > 0 || tile.moisture > 0)) {
    const water = Math.min(tile.puddle, 0.2);
    return { puddle: tile.puddle - water, moisture: clamp(tile.moisture - (0.2 - water)) };
  }
  if (type === 'soil' && tile.fertility < 1) return { fertility: clamp(tile.fertility + 0.1) };
  if (type === 'path' && (tile.grass > 0 || tile.wear < 1)) {
    return { grass: clamp(tile.grass - 0.4), wear: clamp(tile.wear + 0.3) };
  }
  return null;
}

function treat(world, point, type, apply, automatic) {
  if (!land(world, point)) return false;
  if (type === 'light') return illuminate(world, point, apply, automatic);
  const tile = tileAt(world, point.x, point.y);
  const changes = groundChange(tile, type);
  if (!changes) return false;
  if (apply) Object.assign(tile, changes);
  if (apply && !automatic) {
    const flower = at(world.flowers, point);
    if (flower) flower.playerCare = true;
  }
  return true;
}

function moveObject(world, op, apply) {
  const from = xy(op);
  if (!land(world, from) || !land(world, op.to) || !distance(from, op.to)) return failure('別の陸地を選んでください');
  if (residents(world).some(({ character: c }) => (c.target && !distance(c.target, from))
    || (c.gatherTarget && !distance(c.gatherTarget, from)))) {
    return failure('ぴかりんが使う予定です');
  }
  if (op.kind === 'fruit') {
    const fruit = world.seeds.find(seed => seed.fruit && distance(seed, from) === 0);
    if (!fruit || at(world.seeds, op.to)) return failure('移せる落果と空き地を選んでください');
    if (apply) Object.assign(fruit, xy(op.to));
  } else if (op.kind === 'twig') {
    const source = tileAt(world, from.x, from.y);
    const destination = tileAt(world, op.to.x, op.to.y);
    if (source.twigs < 0.16 || destination.twigs > 0.84) return failure('小枝が足りないか、移動先がいっぱいです');
    if (apply) {
      source.twigs -= 0.16;
      mixMaterial(destination, 'twig', 0.16, destination.twigs, source.materialTraits);
      destination.twigs += 0.16;
    }
  } else return failure('落果か小枝を選んでください');
  return { ok: true, targets: [from, xy(op.to)] };
}

function specialCare(world, op, apply) {
  if (op.type === 'stone') {
    if (!land(world, op)) return failure('陸地の水たまりか浅瀬を選んでください');
    const tile = tileAt(world, op.x, op.y);
    if (tile.stone) return failure('ここにはもう飛び石があります');
    if (!surfaceWater(tile)) return failure('水たまりか浅瀬を選んでください');
    if (fixtureAt(world, op) || !distanceToHome(world, op) || at(world.abandonedNests, op)) {
      return failure('寝床や建物、飾りのない場所を選んでください');
    }
    if (apply) {
      tile.stone = true;
      delete tile.flowerGlow;
    }
    return { ok: true, targets: [xy(op)], text: '飛び石を置きました' };
  }
  if (Object.hasOwn(ORNAMENTS, op.type)) return makeOrnament(world, op, apply);
  if (op.type === 'move') return moveObject(world, op, apply);
  if (op.type === 'sow') return plantSeed(world, op, apply);
  if (op.type === 'wind') {
    const direction = ['E', 'S', 'W', 'N'].indexOf(op.direction);
    if (direction < 0 || world.progress.wind !== null) return failure('風向きを選び、次の散種を待ってください');
    if (apply) world.progress.wind = direction;
    return { ok: true, targets: [] };
  }
  if (!world.progress.unlocked.cross) return failure('2系統の花が咲くと使えます');
  const mother = world.flowers.find(flower => flower.id === op.id && flower.phase === 'bloom');
  const father = world.flowers.find(flower => flower.id === op.fatherId && flower.phase === 'bloom');
  if (!mother || !father || mother === father || mother.pollen?.manual) return failure('開花中の別々の株を選んでください');
  if (apply) {
    mother.pollen = { manual: true, id: father.id, heritage: { ...father.heritage } };
    mother.pollination = 1;
    mother.playerCare = true;
  }
  return { ok: true, targets: [xy(mother), xy(father)] };
}

export function care(world, op, apply, automatic = false) {
  const p = world.progress;
  const { type } = op;
  const tool = TOOLS[type];
  if (type === 'dry' && !p.unlocked.puddle) return failure('水たまりを調べると使えます');
  if (op.area && !p.powers.spread) return failure('広がりを解放してください');
  let result;
  const standard = AUTOMATIC.includes(type);
  if (standard) {
    const target = type === 'light' && op.id != null ? world.flowers.find(item => item.id === op.id) : op;
    if (!land(world, target)) return failure('庭の陸地を選んでください');
    const points = [xy(target)];
    if (op.area) for (const point of neighbors(world, target.x, target.y)) {
      if (op.limitToPreviousMap && (point.x >= PREVIOUS_WIDTH || point.y >= PREVIOUS_HEIGHT)) continue;
      points.push(point);
    }
    // 共鳴で次の対象が満杯になる場合は、残高の判定と予告からも外す。
    // 花の複製上でのみ蓄えを更新し、種・記録・乱数には触れない。
    const resonance = type === 'light' && p.powers.resonance;
    const draft = resonance && Object.create(world, {
      flowers: { value: world.flowers.map(flower => ({ ...flower })) },
    });
    const transfers = new Map();
    const targets = points.filter(point => resonance
      ? land(draft, point) && illuminate(draft, point, false, automatic, transfers)
      : treat(world, point, type, false, automatic));
    if (!targets.length) return failure(type === 'light' ? '光を受け取れる株か、まいた種を選んでください' : 'これ以上変化しません');
    result = { ok: true, targets, ...(resonance ? { receivers: [...transfers.values()] } : {}) };
  } else result = specialCare(world, op, false);
  if (!result.ok) return result;
  let cost = tool.cost * (standard ? result.targets.length : 1);
  if (BigInt(p.balance) < micro(cost)) return failure('光が足りません');
  if (apply) {
    if (standard) {
      // 一括注光の途中で共鳴により満杯になった株へは課金しない。
      result.targets = result.targets.filter(point => treat(world, point, type, true, automatic));
      cost = tool.cost * result.targets.length;
    } else result = specialCare(world, op, true);
    post(p, tool.label, -micro(cost));
    if (!automatic) p.successes[type] = (p.successes[type] ?? 0) + 1;
  }
  return { ...result, cost, text: result.text ?? tool.label + ' · ' + result.targets.length + 'か所' };
}
