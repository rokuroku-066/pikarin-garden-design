import { neutralHeritage } from '../../src/simulation/heritage.js';
import { flowerTraits } from '../support/garden-traits.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sharedFlower, shelterPose } from '../../src/character/shelter-pose.js';
import { actorView } from '../../src/simulation/actors.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { describeAction } from '../../src/ui/narrative.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function shelter() {
  const world = createWorld({ seed: 'shelter-pose-boundaries' });
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, puddle: 0 });
  world.flowers = []; world.bushes = [];
  world.weather = 'rain';
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    facing: 'front', action: 'shelter', intent: 'shelter', target: { x: 10, y: 10 },
    path: [], moveCooldown: 0, wetness: 0.5 });
  at(world, 12);
  return world;
}

function at(world, elapsed) {
  world.tick = 600 + elapsed;
  world.character.actionTicks = elapsed;
}

function flower(world, values = {}) {
  const item = { ...flowerTraits(), id: 0, x: 11, y: 10, kind: 0, phase: 'bloom', progress: 0.4,
    vitality: 1, reserve: 0.65, ...values };
  world.flowers.push(item);
  world.nextFlowerId = Math.max(world.nextFlowerId, item.id + 1);
  return item;
}

function bush(world, values = {}) {
  const item = { heritage: neutralHeritage(), id: 0, x: 10, y: 9, shape: 1234, kind: 1, growth: 0.8, vitality: 1,
    reserve: 0.65, phase: 'bud', progress: 0.4, ...values };
  world.bushes.push(item);
  world.nextBushId = Math.max(world.nextBushId, item.id + 1);
  return item;
}

function subject(world, kind, point, id = 0) {
  if (kind === 'flower') return flower(world, { ...point, id });
  if (kind === 'bush') return bush(world, { ...point, id });
  const tile = tileAt(world, point.x, point.y);
  if (kind === 'water') tile.terrain = 'water';
  else tile.puddle = 0.2;
  return tile;
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}

function visit(id, visits, lastTick) {
  return { id, x: 14 + id, y: 10, color: ['#9ddfff', '#ff9588', '#fff3b0'][id],
    visits, firstTick: lastTick - 30 * (visits - 1), lastTick };
}

function shelteredPair() {
  const world = shelter();
  at(world, 44);
  world.personality.flowerVisits = [visit(0, 1, 300)];
  world.characters.push({ ...structuredClone(world.characters[0]), id: world.population.nextId++, origin: 'visitor' });
  world.population.arrivals++;
  return world;
}

test('雨宿りで見回し後の休息が8 tick以上重なる間だけ、姿を消した花も思い出す（REQ-63）', () => {
  const world = shelteredPair();
  const [a, b] = world.characters;
  for (const [first, second, share] of [
    [43, 44, false], [44, 56, true], [44, 57, false], [63, 63, true], [64, 63, false],
    [72, 72, false], [124, 44, true], [143, 63, true], [144, 143, false], [204, 204, false],
  ]) {
    a.character.actionTicks = first;
    b.character.actionTicks = second;
    assert.equal(Boolean(sharedFlower(world)), share, first + ' / ' + second);
  }
  a.character.actionTicks = b.character.actionTicks = 44;
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const before = structuredClone(world);
  freeze(world);
  assert.deepEqual(sharedFlower(world), { partnerId: b.id, color: '#9ddfff', id: 0 });
  assert.deepEqual(sharedFlower(actorView(world, b)), { partnerId: a.id, color: '#9ddfff', id: 0 });
  assert.match(describeAction(actorView(world, b)), /1号.*空色/);
  assert.deepEqual(sharedFlower(loadWorld(storage).world), sharedFlower(world));
  assert.deepEqual(world, before);
});

test('近い仲間を優先し、ふたりとも何度も眺めた花、同数ならふたりとも最近眺めた花を選ぶ', () => {
  const world = shelteredPair();
  const [a, b] = world.characters;
  a.personality.flowerVisits = [visit(0, 2, 200), visit(1, 3, 300), visit(2, 8, 400)];
  b.personality.flowerVisits = [visit(2, 1, 180), visit(1, 2, 250), visit(0, 4, 550)];
  const c = { ...structuredClone(b), id: 3 };
  world.characters.push(c);
  c.personality.flowerVisits = [visit(2, 4, 300)];
  c.character.x = c.character.target.x = 11;
  assert.deepEqual(sharedFlower(world), { partnerId: b.id, color: '#ff9588', id: 1 });
  b.character.x = b.character.target.x = 9;
  assert.deepEqual(sharedFlower(world), { partnerId: c.id, color: '#fff3b0', id: 2 });
  assert.equal(sharedFlower(actorView(world, b)), null, '見守る子を切り替えても別の組に割り込まない');
  b.personality.flowerVisits = [visit(2, 4, 300)];
  assert.equal(sharedFlower(world).partnerId, b.id, '同条件なら個体ID順');
});

test('同じ場所・同じ色の別株、離れた仲間、どちらかが別のことをしている間は共有しない', () => {
  const world = shelteredPair();
  for (const change of [
    actor => { actor.personality.flowerVisits[0].id = 1; },
    actor => { delete actor.personality.flowerVisits; },
    actor => { actor.character.x = actor.character.target.x = 12; },
    actor => { actor.character.path = [{ x: 11, y: 10 }]; },
    actor => { actor.social.response = { kind: 'pet', until: world.tick + 4 }; },
    actor => { actor.character.carrying = 'fruit'; },
    actor => { actor.treasures.carrying = { kind: 'stone', x: 9, y: 10, tick: 400 }; },
    actor => { actor.treasures.viewing = { kind: 'stone', until: world.tick + 4 }; },
  ]) for (const index of [0, 1]) {
    const changed = structuredClone(world);
    change(changed.characters[index]);
    assert.equal(sharedFlower(changed), null, index + ' ' + change);
  }
});

test('雨宿りの注視・休息・身震いには時間と濡れの境界がある（CHECK-17）', () => {
  const world = shelter();
  const moments = [
    [0, 'rest'], [11, 'rest'], [12, 'look'], [43, 'look'], [44, 'rest'], [63, 'rest'],
    [64, 'shake'], [71, 'shake'], [72, 'rest'], [79, 'rest'], [80, 'rest'], [91, 'rest'],
    [92, 'look'], [123, 'look'], [124, 'rest'], [143, 'rest'], [144, 'shake'],
    [151, 'shake'], [152, 'rest'], [159, 'rest'], [160, 'rest'], [172, 'rest'],
    [180, 'rest'], [244, 'rest'],
  ];
  for (const [elapsed, kind] of moments) {
    at(world, elapsed);
    assert.equal(shelterPose(world).kind, kind, `${elapsed}tick`);
  }
  for (const elapsed of [64, 71, 144, 151]) {
    at(world, elapsed);
    for (const [wetness, kind] of [[0, 'rest'], [0.279999, 'rest'], [0.28, 'shake'], [1, 'shake']]) {
      world.character.wetness = wetness;
      assert.equal(shelterPose(world).kind, kind, `${elapsed}tick・濡れ${wetness}`);
    }
  }
});

test('現在の健全な花・成熟した茂み・水面・水たまりだけを4セル以内で見る', () => {
  const cases = [
    ['花の距離4と健全さ境界', world => flower(world, { x: 14, vitality: 0.2 }), 'flower', 'right'],
    ['つぼみ', world => flower(world, { phase: 'bud' }), 'flower', 'right'],
    ['距離5', world => flower(world, { x: 15 }), null],
    ['同じ場所', world => flower(world, { x: 10 }), null],
    ['弱い花', world => flower(world, { vitality: 0.199999 }), null],
    ...['sprout', 'seed', 'dormant'].map(phase => [phase, world => flower(world, { phase }), null]),
    ['茂みの成長と健全さ境界', world => bush(world, { y: 6, growth: 0.45, vitality: 0.2 }), 'bush', 'back'],
    ['開花中の茂み', world => bush(world, { phase: 'bloom', y: 11 }), 'bush', 'front'],
    ['小さい茂み', world => bush(world, { growth: 0.449999 }), null],
    ['弱い茂み', world => bush(world, { vitality: 0.199999 }), null],
    ['結実後の茂み', world => bush(world, { phase: 'seed' }), null],
    ['水面の斜め距離4', world => { tileAt(world, 8, 8).terrain = 'water'; }, 'water', 'left'],
    ['水面の斜め距離5', world => { tileAt(world, 8, 7).terrain = 'water'; }, null],
    ['水たまりの表示境界', world => { tileAt(world, 12, 12).puddle = 0.12; }, 'puddle', 'right'],
    ['表示未満の水たまり', world => { tileAt(world, 12, 12).puddle = 0.119999; }, null],
  ];
  for (const [label, arrange, subject, facing] of cases) {
    const world = shelter(); arrange(world);
    const pose = shelterPose(world);
    assert.equal(pose.kind, 'look', label);
    assert.equal(pose.subject, subject, label);
    if (subject) {
      assert.equal(pose.facing, facing, label);
      assert.ok(pose.target, label);
    } else assert.equal(pose.target, null, label);
  }
});

test('優先側がない時は最寄りを配列順によらず選び、消失後は見回しへ戻る', () => {
  const world = shelter();
  flower(world, { id: 0, x: 12, y: 9 });
  flower(world, { id: 1, x: 11, y: 9 });
  flower(world, { id: 2, x: 9, y: 9 });
  assert.deepEqual(shelterPose(world).target, { x: 9, y: 9 });
  world.flowers.reverse();
  assert.deepEqual(shelterPose(world).target, { x: 9, y: 9 }, '同距離は位置で固定する');
  world.flowers = world.flowers.filter(item => item.id !== 2);
  assert.deepEqual(shelterPose(world).target, { x: 11, y: 9 }, '次に近い実在株へ切り替える');
  world.flowers = [];
  const pose = shelterPose(world);
  assert.equal(pose.kind, 'look');
  assert.equal(pose.subject, null);
  assert.equal(pose.target, null);
  assert.ok(['left', 'front', 'right'].includes(pose.facing));
  assert.equal(describeAction(world), '雨宿りしながらあたりを見まわしています');
});

test('4種類とも近い北側より見えやすい南・左右を優先し、足元と距離5は除外する（CHECK-62）', () => {
  const near = { x: 10, y: 9 };
  for (const kind of ['water', 'puddle', 'flower', 'bush']) {
    for (const [label, point, preferred, facing] of [
      ['南2', { x: 10, y: 12 }, true, 'front'],
      ['左3', { x: 7, y: 10 }, true, 'left'],
      ['右3', { x: 13, y: 10 }, true, 'right'],
      ['右4', { x: 14, y: 10 }, true, 'right'],
      ['右5', { x: 15, y: 10 }, false, 'back'],
      ['右2', { x: 12, y: 10 }, false, 'back'],
      ['足元', { x: 10, y: 10 }, false, 'back'],
    ]) {
      const world = shelter();
      subject(world, kind, near, 0); subject(world, kind, point, 1);
      const pose = shelterPose(world);
      assert.equal(pose.subject, kind, kind + label);
      assert.deepEqual(pose.target, preferred ? point : near, kind + label);
      assert.equal(pose.facing, facing, kind + label);
    }
    const world = shelter();
    subject(world, kind, near, 0); subject(world, kind, { x: 10, y: 11 }, 1);
    assert.deepEqual(shelterPose(world).target, ['water', 'puddle'].includes(kind)
      ? { x: 10, y: 11 } : near, '南1は水面と水たまりだけの優先側');
  }
});

test('優先側の中では最寄り、同距離はy/x順で固定し、配列の順序に依存しない', () => {
  for (const kind of ['water', 'puddle', 'flower', 'bush']) {
    const world = shelter();
    subject(world, kind, { x: 10, y: 9 }, 0);
    subject(world, kind, { x: 13, y: 10 }, 1);
    subject(world, kind, { x: 10, y: 13 }, 2);
    subject(world, kind, { x: 7, y: 10 }, 3);
    assert.deepEqual(shelterPose(world).target, { x: 7, y: 10 }, kind + ': 同距離はy/x順');
    world.flowers.reverse(); world.bushes.reverse();
    assert.deepEqual(shelterPose(world).target, { x: 7, y: 10 }, kind + ': 順序逆転');
    subject(world, kind, { x: 10, y: 12 }, 4);
    assert.deepEqual(shelterPose(world).target, { x: 10, y: 12 }, kind + ': 優先側の最寄り');
  }
});

test('優先側が消失・不適格になれば有効な北側へ戻り、実対象を補充しない', () => {
  const cases = [
    ['water', item => { item.terrain = 'land'; }],
    ['puddle', item => { item.puddle = 0.119999; }],
    ['flower', item => { item.vitality = 0.199999; }],
    ['flower', item => { item.phase = 'seed'; }],
    ['bush', item => { item.growth = 0.449999; }],
    ['bush', item => { item.vitality = 0.199999; }],
    ['bush', item => { item.phase = 'seed'; }],
  ];
  for (const [kind, invalidate] of cases) {
    const world = shelter(), near = { x: 10, y: 9 }, far = { x: 10, y: 12 };
    subject(world, kind, near, 0);
    const preferred = subject(world, kind, far, 1);
    assert.deepEqual(shelterPose(world).target, far, kind);
    invalidate(preferred);
    assert.deepEqual(shelterPose(world).target, near, kind + ': 不適格なら北側の対象');
    if (kind === 'flower') world.flowers = [];
    else if (kind === 'bush') world.bushes = [];
    else {
      tileAt(world, near.x, near.y).terrain = 'land';
      tileAt(world, near.x, near.y).puddle = 0;
    }
    assert.equal(shelterPose(world).subject, null, kind + ': 対象補充なし');
    assert.equal(shelterPose(world).target, null, kind + ': 対象補充なし');
  }
});

test('複数種類は1回目と2回目で切り替わり、一つの注視中は同じ対象を見る', () => {
  const world = shelter();
  flower(world); bush(world);
  tileAt(world, 9, 10).terrain = 'water';
  tileAt(world, 10, 11).puddle = 0.2;
  at(world, 12); const first = shelterPose(world);
  at(world, 43); assert.deepEqual(shelterPose(world), first);
  at(world, 92); const second = shelterPose(world);
  at(world, 123); assert.deepEqual(shelterPose(world), second);
  assert.notEqual(second.subject, first.subject);
  assert.notDeepEqual(second.target, first.target);
  for (const pose of [first, second]) assert.ok(['flower', 'bush', 'water', 'puddle'].includes(pose.subject));
});

test('晴天・歩行・他目的・未到着では雨宿りの姿勢を作らない', () => {
  for (const arrange of [
    world => { world.weather = 'sunny'; },
    world => { world.weather = 'cloudy'; },
    world => { world.character.action = 'walk'; },
    world => { world.character.intent = 'inspect'; },
    world => { world.character.path = [{ x: 11, y: 10 }]; },
    world => { world.character.target = { x: 11, y: 10 }; },
    world => { world.character.target = null; },
  ]) {
    const world = shelter(); arrange(world);
    assert.equal(shelterPose(world), null, String(arrange));
  }
  assert.equal(shelterPose(null), null);
  assert.equal(shelterPose({ weather: 'rain' }), null);
});

test('姿勢と文言の参照は凍結した世界・向き・乱数・統計・日記を変更しない', () => {
  for (const elapsed of [0, 12, 64, 92, 144, 160]) {
    const world = shelter(); flower(world, { y: 12 }); bush(world, { y: 12 }); at(world, elapsed);
    const before = structuredClone(world);
    freeze(world);
    const pose = shelterPose(world), description = describeAction(world);
    for (let count = 0; count < 3; count++) {
      assert.deepEqual(shelterPose(world), pose);
      assert.equal(describeAction(world), description);
    }
    if (pose.target) pose.target.x = -100;
    assert.deepEqual(world, before, '返した対象座標も世界の座標を参照共有しない');
  }
});

test('途中の保存再開でも同tickの姿勢と実在対象を示す文言が一致する', () => {
  const cases = [
    [0, () => {}, 'rest', '雨宿りしながらひと休みしています'],
    [12, world => { flower(world); flower(world, { id: 1, y: 12 }); }, 'look', '雨宿りしながら花を眺めています'],
    [92, world => bush(world), 'look', '雨宿りしながら花の茂みを眺めています'],
    [12, world => { tileAt(world, 9, 10).terrain = 'water'; }, 'look', '雨宿りしながら水面を眺めています'],
    [92, world => { tileAt(world, 10, 11).puddle = 0.2; }, 'look', '雨宿りしながら水たまりを眺めています'],
    [12, () => {}, 'look', '雨宿りしながらあたりを見まわしています'],
    [64, () => {}, 'shake', '雨宿りしながら身震いしています'],
    [144, () => {}, 'shake', '雨宿りしながら身震いしています'],
  ];
  for (const [elapsed, arrange, kind, description] of cases) {
    const world = shelter(); arrange(world); at(world, elapsed);
    assert.deepEqual(validateWorld(world), { ok: true });
    const pose = shelterPose(world);
    assert.equal(pose.kind, kind);
    assert.equal(describeAction(world), description);
    const storage = memoryStorage();
    assert.deepEqual(saveWorld(world, storage), { ok: true });
    const restored = loadWorld(storage).world;
    assert.deepEqual(restored, world);
    assert.deepEqual(shelterPose(restored), pose);
    assert.equal(describeAction(restored), description);
  }
});

test('濡れて外出しない実世界400tickの雨宿りで、仕草の参照は生活計算を変えない', () => {
  const world = createWorld({ seed: 'shelter-living-1', climate: 'wet' });
  const tree = world.trees[0];
  // 400 tick目の天候抽選を雨に固定し、次の抽選の直前まで見届ける。
  world.tick = 399;
  world.rngState = 0;
  Object.assign(world.character, { x: tree.x, y: tree.y, previousX: tree.x, previousY: tree.y,
    action: 'shelter', intent: 'shelter', target: { x: tree.x, y: tree.y }, path: [],
    hunger: 15, energy: 70, light: 90, wetness: 0.7, actionTicks: 0 });
  const control = structuredClone(world), kinds = new Set(), descriptions = new Set();
  for (let elapsed = 0; elapsed < 400; elapsed++) {
    stepWorld(world); stepWorld(control);
    assert.equal(world.character.action, 'shelter', '生活上の雨宿りを続ける');
    const pose = shelterPose(world);
    assert.ok(pose);
    kinds.add(pose.kind); descriptions.add(describeAction(world));
    assert.deepEqual(world, control, `${elapsed + 1}tick: 表示の参照をしない対照と一致`);
  }
  assert.deepEqual([...kinds].sort(), ['look', 'rest', 'shake']);
  assert.ok(descriptions.size >= 3);
  assert.equal(world.stats.rainShelteredTicks, 400);
  assert.equal(world.stats.shakes, control.stats.shakes, '見た目の身震いを水滴払いの成功として数えない');
  assert.ok(world.character.energy > 70, '既存の雨宿りの回復が続く');
  assert.ok(world.character.wetness > 0.7, '見た目の身震いで濡れを勝手に減らさない');
  assert.deepEqual(validateWorld(world), { ok: true });
});
