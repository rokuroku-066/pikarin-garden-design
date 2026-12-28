import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_MARGIN, gardenPoint, gardenSceneLayout, gardenSceneViewport } from '../../src/rendering/scene-layout.js';
import { mapLayout, residentPositions } from '../../src/rendering/three/camera.js';
import { projectGarden } from '../support/projection.js';
import { createGardenMotion } from '../../src/rendering/motion.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { TICK_MS } from '../../src/core/config.js';

function group(...places) {
  const characters = places.map(([x, y, ageTicks], i) => ({ id: i + 1, character: { x, y }, ageTicks }));
  return { width: 48, height: 36, config: { speed: 1 }, trees: [], characters, character: characters[0].character };
}

const focusPoint = scene => scene.figures.find(f => f.focused).point;
const byId = scene => scene.figures.toSorted((a, b) => a.id - b.id).map(f => f.point);

// 前日までの行動に左右されないよう、すれ違う二人の経路を決めてから庭を進める。
function walkingPair(config) {
  const w = createWorld(config);
  w.characters.push({ ...structuredClone(w.characters[0]), id: w.population.nextId++, origin: 'visitor' });
  w.population.arrivals++;
  return w;
}

function walk(c, intent, [x, y], steps) {
  const path = steps.map(([x, y]) => ({ x, y }));
  Object.assign(c, { x, y, action: 'walk', intent, path, target: path.at(-1), actionTicks: 0, moveCooldown: 2 });
}

function footDistance(last, next, tile) {
  return Math.hypot(
    (next.position.x - last.position.x) * tile + next.shift - last.shift,
    (next.position.y - last.position.y) * tile + next.shiftY - last.shiftY,
  );
}

// 1コマの歩幅は1px未満なので、丸める前の足元で足踏みと逆行を判定する。
function assertForward(last, next, tile) {
  const dx = (next.pose.x - last.pose.x) * tile, dy = (next.pose.y - last.pose.y) * tile;
  if (dx || dy) {
    assert(dx * (dx + next.shift - last.shift) + dy * (dy + next.shiftY - last.shiftY) > 0,
      `${next.id}号が歩く方向へ進む`);
  } else assert.deepEqual(next.point, last.point, '歩いていないコマで動かない');
}

test('地図の四隅でも光と子の足元が一致し、誕生や見守りの終了で親子を押し動かさない', () => {
  for (const x of [0, 47]) for (const y of [0, 35]) {
    const w = group([x, y], [x, y]);
    w.population = { birth: { parents: [1, 2], childId: null, spot: { x, y } } };
    const light = gardenSceneLayout(w);
    w.population.birth.childId = 3;
    w.characters.push({ id: 3, character: { x, y }, ageTicks: 0 });
    const before = structuredClone(w);
    const born = gardenSceneLayout(w, { previous: light, elapsed: 250 });
    const points = byId(born);
    assert.deepEqual(w, before);
    assert.deepEqual(points.slice(0, 2), byId(light));
    assert.deepEqual(points[2], { x: light.birthPoint.x, y: light.birthPoint.y });
    assert.ok(points[2].x >= 0 && points[2].x <= born.worldWidth);
    assert.ok(points[2].y >= 0 && points[2].y <= born.worldHeight);
    assert.ok(points.slice(0, 2).every(p => Math.hypot(p.x - points[2].x, p.y - points[2].y) > 16));
    w.characters.push({ id: 4, character: { x, y } });
    const watching = gardenSceneLayout(w, { previous: born, elapsed: 250 });
    assert.deepEqual(byId(watching).slice(0, 3), points, '見守り中に仲間が来ても親子の足元を動かさない');
    w.characters.pop();
    delete w.population.birth;
    const after = gardenSceneLayout(w, { previous: watching, elapsed: 250 });
    assert.deepEqual(byId(after), points);
  }
});

test('雨宿りして向き合う二人の口元を離し、画面端や一時停止中の交代でも両方の顔を追える', () => {
  for (const x of [0, 12, 47]) {
    const w = group([x, 10], [x, 10]);
    w.weather = 'rain';
    for (const actor of w.characters) {
      Object.assign(actor.character, { action: 'shelter', intent: 'shelter', path: [], target: { x, y: 10 }, actionTicks: 48 });
      actor.personality = { flowerVisits: [{ id: 1, x: 10, y: 11, color: '#ffb6d8', visits: 1, lastTick: 8 }] };
    }
    const first = gardenSceneLayout(w);
    const next = gardenSceneLayout(w, { actorId: 2, previous: first, elapsed: 0 });
    assert.deepEqual(byId(first), byId(next));
    assert.equal(first.partnerShift, -next.partnerShift);
    for (const scene of [first, next]) {
      const view = projectGarden(w, scene);
      const [left, right] = view.figures.map(f => f.bounds);
      assert.ok(left.left + left.width < right.left);
      for (const figure of view.figures) {
        const { x, y } = figure.screen;
        assert.ok(x > 0 && x < view.pixelWidth);
        assert.deepEqual(view.pick(x, y).actorIds, [figure.id]);
      }
      const manual = projectGarden(w, scene, { center: { x: 16, y: 10 } });
      assert.deepEqual(manual.center, { x: 16.5, z: 10.5 });
    }
    w.weather = 'sunny';
    const leaving = gardenSceneLayout(w, { previous: first, elapsed: 16 });
    assert(!leaving.sharedFlower && leaving.partnerShift > 0 && leaving.partnerShift < first.partnerShift);
    assert(!gardenSceneLayout(w, { previous: leaving, elapsed: 500 }).partnerShift);
  }
});

test('寝床の両側の仲間が互いを隠さず、追従の切替で配置・世界・乱数が変わらない（REQ-58）', () => {
  // 初期設定の庭の10053 tick。1号と3号が別々の組から中央へ寄せられていた。
  const w = group([15, 13], [12, 13], [13, 13], [15, 12, 453], [30, 20]);
  w.character.action = 'build';
  const before = structuredClone(w);
  const scene = gardenSceneLayout(w);
  const [builder, left, middle, child, far] = byId(scene);
  assert(middle.x - left.x > 22 && builder.x - middle.x > 22);
  assert(child.x - builder.x > 11 && child.x - builder.x < builder.x - middle.x);
  assert.deepEqual(far, focusPoint(gardenSceneLayout(group([30, 20]))));
  const followed = gardenSceneLayout(w, { actorId: 4 });
  assert.deepEqual(byId(followed), byId(scene));
  assert.deepEqual(focusPoint(followed), child);
  const view = projectGarden(w, followed);
  const { x, y } = view.figures.find(f => f.focused).screen;
  assert.ok(view.pick(x, y).actorIds.includes(4));
  assert.deepEqual(w, before);
});

test('作業中に仲間が集まっても採葉先が背後に回らず、斧の届く位置と寝床を保つ', () => {
  const w = group([15, 13], [12, 13], [12, 13], [15, 12, 450]);
  w.character.action = 'build';
  const worker = w.characters[1].character;
  worker.action = 'gather';
  const scene = gardenSceneLayout(w);
  const [builder, picking, passer] = byId(scene);
  assert(picking.x > 11.5 * scene.tile && picking.x < 13.5 * scene.tile);
  assert(passer.x > picking.x && passer.x < builder.x);
  assert(Math.abs(builder.x - 15.5 * scene.tile) < 30);
  worker.action = 'chop';
  assert.equal(byId(gardenSceneLayout(w))[1].x, 12.5 * scene.tile);
});

test('地図の左右の端で同じマスに集まっても足元が重ならず、全員のクリック範囲が収まる', () => {
  for (const x of [0, 47]) {
    for (const count of [4, 16]) {
      const w = group(...Array(count).fill([x, 14]));
      const scene = mapLayout(w, gardenSceneLayout(w), {});
      assert.equal(new Set(scene.figures.map(f => f.point.x)).size, count);
      for (const { bounds } of scene.figures) {
        assert(bounds.left >= 0 && bounds.left + bounds.width <= scene.pixelWidth);
      }
    }
  }
});

test('仲間の出現・移動・退出だけでは立ち位置も追従画面も動かない', () => {
  for (const x of [0, 15, 47]) {
    const w = group([x, 14]);
    const first = gardenSceneLayout(w);
    const center = projectGarden(w, first).center;
    const visitor = { id: 2, character: { x, y: 14 } };
    w.characters.push(visitor);
    let previous = first;
    for (const y of [14, 15, 16, null]) {
      if (y === null) w.characters.pop();
      else visitor.character.y = y;
      const scene = gardenSceneLayout(w, { previous });
      assert.deepEqual(focusPoint(scene), focusPoint(first));
      assert.deepEqual(projectGarden(w, scene).center, center);
      if (y === 14) assert.notEqual(byId(scene)[1].x, focusPoint(first).x);
      previous = scene;
    }
  }
});

test('仲間の横で次の作業を選んでも、歩き出すまで立ち位置を保つ', () => {
  const w = group([15, 14], [15, 14]);
  const pose = { x: 15, y: 14, moving: false, facing: 'front' };
  let previous = gardenSceneLayout(w, { pose });
  const start = residentPositions(w, previous)[0];
  assert.notEqual(start.x, 15.5);
  for (const action of ['gather', 'shareLight', 'warmByFire', 'chop', 'walk']) {
    const path = action === 'walk' ? [{ x: 16, y: 14 }] : [];
    Object.assign(w.character, { action, path, intent: path.length ? 'chop' : action });
    const before = structuredClone(w);
    for (const elapsed of [0, 16, 250, 1000]) {
      previous = gardenSceneLayout(w, { pose, previous, elapsed });
      const [resident] = residentPositions(w, previous);
      assert.equal(resident.figure.pose.moving, false);
      assert.deepEqual([resident.x, resident.z], [start.x, start.z], action);
    }
    assert.deepEqual(w, before);
  }
});

test('同じ場所から並んで歩き始めても互いに引き寄せたり押し離したりしない', () => {
  const w = group([15, 14], [15, 14]);
  let previous = gardenSceneLayout(w);
  const xs = byId(previous).map(p => p.x);
  for (let i = 0; i <= 90; i++) {
    const poses = new Map([1, 2].map(id => [id, { x: 15, y: 14 + i / 45, moving: true, facing: 'front' }]));
    const scene = gardenSceneLayout(w, { poses, previous, elapsed: TICK_MS / 15 });
    assert.deepEqual(byId(scene).map(p => p.x), xs);
    previous = scene;
  }
});

test('接近・交差・離脱で横の補正が飛ばず、同じフレームの再描画では進まない', () => {
  const w = group([15, 14], [15, 13]);
  let previous;
  for (let i = 0; i <= 250; i++) {
    const pose = Object.freeze({ x: 20 - i / 25, y: 13, moving: true, facing: 'left' });
    const poses = new Map([[2, pose]]);
    const scene = gardenSceneLayout(w, { poses, previous, elapsed: 16 });
    if (previous) {
      const last = byId(previous);
      byId(scene).forEach((p, index) => assert(Math.abs(p.x - last[index].x) <= 2, '交差前後も連続'));
    }
    const redraw = gardenSceneLayout(w, { poses, previous: scene, elapsed: 0, actorId: 2 });
    assert.deepEqual(byId(redraw), byId(scene));
    previous = scene;
  }
  // 元の線に戻った後も、回り道の分だけ残った距離を加速せずに歩く。
  const walker = w.characters[1].character;
  Object.assign(walker, { x: 10, path: [] });
  const poses = new Map([[2, { x: 10, y: 13, moving: false, facing: 'left' }]]);
  for (let i = 0; i < 50; i++) {
    const scene = gardenSceneLayout(w, { poses, previous, elapsed: 16 });
    const last = previous.figures.find(f => f.id === 2), next = scene.figures.find(f => f.id === 2);
    assert(footDistance(last, next, scene.tile) <= scene.tile / 25 + 1e-8);
    assert(next.point.x <= last.point.x && next.point.y === last.point.y);
    previous = scene;
  }
  assert.deepEqual(byId(previous), byId(gardenSceneLayout(group([15, 14], [10, 13]))));
});

test('正面と直角のすれ違いで等速のまま進路を外れて元の線へ戻る（REQ-58）', () => {
  const w = group([15, 14], [15, 14]);
  const before = structuredClone(w);
  const paths = {
    right: t => ({ x: 15 + t, y: 14 }),
    left: t => ({ x: 15 - t, y: 14 }),
    front: t => ({ x: 15, y: 14 + t }),
    back: t => ({ x: 15, y: 14 - t }),
  };
  for (const directions of [
    ['right', 'left'], ['front', 'back'], ['right', 'front'], ['left', 'front'],
  ]) {
    let previous;
    // 通常の一歩は750ms。交点の前後も同じ歩幅で通る。
    for (let frame = -250; frame <= 250; frame++) {
      const poses = new Map(directions.map((facing, i) =>
        [i + 1, { ...paths[facing](frame / 50), moving: true, facing }]));
      const scene = gardenSceneLayout(w, { poses, previous, elapsed: 15 });
      const [a, b] = byId(scene);
      assert(Math.hypot(a.x - b.x, a.y - b.y) >= 28, `${directions} の ${frame} コマ目で重なった`);
      for (const f of scene.figures) {
        const { id, pose } = f;
        const sideways = ['left', 'right'].includes(pose.facing) ? f.shiftY : f.shift;
        if (Math.abs(frame) === 250) assert(Math.abs(sideways) < 1e-8, '通過前後は元の線上を歩く');
        if (!frame) assert(Math.abs(sideways) > scene.tile, '相手の脇を通る');
        if (previous) {
          const last = previous.figures.find(other => other.id === id);
          assertForward(last, f, scene.tile);
          assert(Math.abs(footDistance(last, f, scene.tile) - scene.tile / 50) < 1e-8,
            `${directions} の ${frame} コマ目で前進と横移動を合わせて通常の歩幅`);
        }
      }
      previous = scene;
    }
  }
  assert.deepEqual(w, before);
});

test('立ち止まった仲間をよける間も、コマ間隔と歩行速度に応じた距離だけ進む', () => {
  for (const speed of [0.5, 1, 2]) for (const ticks of [3, 6]) {
    const w = group([15, 14], [15, 14]);
    w.config.speed = speed;
    const duration = ticks * TICK_MS / speed;
    let previous, time = 0;
    for (let i = 0; time <= 16 * duration; i++) {
      const elapsed = [16, 32, 12][i % 3];
      time += elapsed;
      const pose = { x: 15, y: 6 + time / duration, moving: true, facing: 'front' };
      const scene = gardenSceneLayout(w, { pose, previous, elapsed });
      const [walker, still] = byId(scene);
      assert(Math.hypot(walker.x - still.x, walker.y - still.y) >= 28);
      if (previous) {
        const last = previous.figures.find(f => f.focused), next = scene.figures.find(f => f.focused);
        assertForward(last, next, scene.tile);
        assert(Math.abs(footDistance(last, next, scene.tile) - scene.tile * elapsed / duration) < 1e-8);
        assert.deepEqual(still, byId(previous)[1]);
      }
      previous = scene;
    }
    assert.equal(focusPoint(previous).x, byId(previous)[1].x);
  }
});

test('並んで歩く途中で片方が曲がり、もう片方が止まっても弾かれない（REQ-58）', () => {
  // 二人で西へ進み、1号が小花の観察に着いてから大柄な2号が北へ曲がる。
  const w = walkingPair({ climate: 'dry' });
  const [first, second] = w.characters;
  second.traits.appearance.size = 'large';
  Object.assign(w.flowers[0], { x: 10, y: 9, phase: 'bud' });
  Object.assign(first.character, { inspectKind: 'flower', inspectFlowerId: w.flowers[0].id });
  walk(first.character, 'inspect', [14, 9], [[13, 9]]);
  walk(second.character, 'explore', [14, 10], [[13, 10], [12, 10], [12, 9], [12, 8],
    [12, 7], [12, 6], [12, 5], [12, 4], [12, 3], [12, 2], [12, 1]]);
  const control = structuredClone(w);
  const motion = createGardenMotion();
  let scene;
  const elapsed = TICK_MS / 15;
  while (w.tick < 16) {
    stepWorld(w);
    if (w.tick === 3) {
      assert.equal(w.character.action, 'inspect');
      assert.equal(w.characters[1].character.action, 'walk');
      assert.equal(second.character.facing, 'left');
    }
    if (w.tick === 9) assert.equal(second.character.facing, 'back');
    for (let i = 0; i < 15; i++) {
      const poses = motion.sample(w, w.tick * TICK_MS + i * elapsed);
      const previous = scene;
      scene = gardenSceneLayout(w, { poses, previous, elapsed });
      if (!previous) continue;
      const [a, b] = byId(scene);
      assert(Math.hypot(a.x - b.x, a.y - b.y) >= 22, '曲がり角で二人の姿を残す');
      for (const f of scene.figures) {
        const last = previous.figures.find(other => other.id === f.id);
        assert(Math.hypot(f.shift - last.shift, f.shiftY - last.shiftY) <= scene.tile * 2 / 45 + 1e-8,
          'よける向きが変わっても縦横を合わせた補正が急に増えない');
        assertForward(last, f, scene.tile);
      }
    }
  }
  assert.deepEqual(w, stepWorld(control, w.tick - control.tick));
});

test('寝床への直線上で子が歩き出しても、材料を運ぶ子が脇を通ってから横に並ぶ', () => {
  for (const [direction, y] of [[1, 13], [-1, 0], [1, 35]]) {
    const start = 15 - 3 * direction, meet = start + direction;
    const w = group([start, y], [meet, y, 690]);
    walk(w.character, 'build', [start, y], [[meet, y], [15 - direction, y], [15, y]]);
    w.character.carrying = 'leaf';
    const motion = createGardenMotion();
    const elapsed = TICK_MS / 15;
    let scene, last, resting;
    for (let i = 0; i <= 270; i++) {
      w.tick = Math.floor(i / 15);
      // 一歩45コマ。二歩目の途中から幼い子も同じ向きへ一歩進む。
      if ([15, 60, 105].includes(i)) {
        w.character.x = w.character.path.shift().x;
        if (!w.character.path.length) w.character.action = 'build';
      }
      if (i === 90) Object.assign(w.characters[1].character, {
        x: meet + direction, action: 'explore', path: [], moveCooldown: 2,
      });
      const poses = motion.sample(w, i * elapsed);
      scene = gardenSceneLayout(w, { poses, previous: scene, elapsed });
      const [walker, child] = residentPositions(w, scene);
      resting ??= child.x;
      if (i <= 90) assert.equal(child.x, resting);
      assert.ok(Math.hypot(walker.x - child.x, walker.z - child.z) > .44 * (walker.size + child.size));
      if (last) {
        const step = Math.hypot(walker.x - last.x, walker.z - last.z);
        assert.ok(step <= 1 / 45 + 1e-8 && (walker.x - last.x) * direction >= 0);
        if (step && walker.figure.pose.moving) assert.ok(Math.abs(step - 1 / 45) < 1e-8);
      }
      last = walker;
    }
    assert.ok(!last.figure.pose.moving && Math.abs(last.x - 15.5) < 1);
    assert.equal(last.z, y + .5);
  }
});

test('横によけて立っていた子が同じ道を歩き出しても、追い越しから到着後まで間隔を残す', () => {
  // 水辺で1号が2号の脇を通り、2号も同じ方へ歩き出す。隣の列には3号も来る。
  for (const direction of [-1, 1]) {
    const w = group([15, 12], [15 + direction, 12], [15, 11, 690]);
    const motion = createGardenMotion(), elapsed = TICK_MS / 15;
    const actors = w.characters.map(a => a.character);
    const starts = [15, 180, 60];
    const lengths = [6, 4, 4];
    let scene = gardenSceneLayout(w), last;
    for (const [i, f] of scene.figures.entries()) f.shift = [-13, 25, 13][i] * direction;
    for (let i = 0; i <= 480; i++) {
      w.tick = Math.floor(i / 15);
      actors.forEach((c, j) => {
        if (i === starts[j]) {
          const steps = Array.from({ length: lengths[j] }, (_, n) => [c.x + direction * (n + 1), c.y]);
          walk(c, 'explore', [c.x, c.y], steps);
        }
        if (c.path?.length && (i - starts[j]) % 45 === 0) c.x = c.path.shift().x;
      });
      const poses = motion.sample(w, i * elapsed);
      scene = gardenSceneLayout(w, { poses, previous: scene, elapsed });
      const residents = residentPositions(w, scene);
      const [a, b] = residents;
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > .44 * (a.size + b.size));
      if (last) for (const [j, r] of [a, b].entries()) {
        const step = Math.hypot(r.x - last[j].x, r.z - last[j].z);
        assert.ok(step <= 1 / 45 + 1e-8);
        if (!r.figure.pose.moving && !last[j].figure.pose.moving) assert.equal(step, 0);
      }
      last = residents;
    }
    assert.ok(!last[0].figure.pose.moving && !last[1].figure.pose.moving);
    assert.ok((last[0].x - last[1].x) * direction > 1);
  }
});

test('仲間の隣で止まる最後の一歩で眠っている子を押さず、離れても引きずらない', () => {
  for (const action of ['sleep', 'inspect']) {
    const w = group([17, 14], [15, 14]);
    w.characters[1].character.action = 'sleep';
    let previous = gardenSceneLayout(w);
    const [start, resting] = byId(previous);
    Object.assign(w.character, { x: 16, path: [], action });
    for (let i = 0; i <= 45; i++) {
      const pose = { x: 17 - i / 45, y: 14, facing: 'left', moving: i < 45 };
      const scene = gardenSceneLayout(w, { pose, previous, elapsed: TICK_MS / 15 });
      const [arriving, neighbor] = byId(scene);
      assert.equal(arriving.y, neighbor.y);
      assert(arriving.x <= focusPoint(previous).x);
      assert.deepEqual(neighbor, resting);
      previous = scene;
    }
    assert(focusPoint(previous).x < start.x);
    assert(focusPoint(previous).x > resting.x + previous.tile);
    w.character.path = [{ x: 18, y: 14 }];
    w.character.action = 'walk';
    for (let i = 0; i <= 45; i++) {
      const pose = { x: 16 + i / 45, y: 14, facing: 'right', moving: true };
      previous = gardenSceneLayout(w, { pose, previous, elapsed: TICK_MS / 15 });
      assert.deepEqual(byId(previous)[1], resting);
    }
  }
});

test('寝床へ曲がって到着する間、眠っている子の足元を保ち、歩く子が逆行も足踏みもしない（REQ-58）', () => {
  // 2号が東へ曲がり、寝床で眠る1号の北隣まで歩く。
  const w = walkingPair({ seed: 'sleep-7' });
  w.tick = 4014;
  Object.assign(w.character, { x: 15, y: 14, action: 'sleep', intent: 'sleep', target: { x: 15, y: 14 } });
  w.characters[1].traits.appearance.size = 'small';
  walk(w.characters[1].character, 'sleep', [12, 10], [[12, 11], [12, 12], [12, 13], [13, 13], [14, 13], [15, 13]]);
  const motion = createGardenMotion();
  let scene;
  const elapsed = TICK_MS / 15;
  while (w.tick < 4037) {
    stepWorld(w);
    for (let i = 0; i < 15; i++) {
      const poses = motion.sample(w, w.tick * TICK_MS + i * elapsed);
      const previous = scene;
      scene = gardenSceneLayout(w, { poses, previous, elapsed });
      if (!previous) continue;
      assert.deepEqual(focusPoint(scene), focusPoint(previous), '寝ている1号を押さない');
      const a = previous.figures.find(f => f.id === 2), b = scene.figures.find(f => f.id === 2);
      assertForward(a, b, scene.tile);
      if (w.tick >= 4034) assert(Math.abs(b.point.x - focusPoint(scene).x) > scene.tile);
    }
  }
  assert.equal(w.characters[1].character.action, 'sleep');
});

test('仲間をよけて西へ歩き、南へ曲がって採集するときに行き過ぎて戻らない', () => {
  const w = walkingPair({ climate: 'wet', speed: 2 });
  const child = w.characters[1];
  child.ageTicks = 349;
  Object.assign(child.character, { x: 9, y: 7, facing: 'left', target: { x: 9, y: 7 } });
  tileAt(w, 7, 9).twigs = 1;
  Object.assign(w.character, { materialKind: 'twig', facing: 'left' });
  walk(w.character, 'gather', [10, 7], [[9, 7], [8, 7], [7, 7], [7, 8], [7, 9]]);
  const motion = createGardenMotion();
  const elapsed = TICK_MS / 5 / w.config.speed;
  let scene;
  while (w.tick < 21) {
    stepWorld(w);
    // 1号が南に曲がったら、通り道にいた子も隣のマスまで追いかける。
    if (w.tick === 12) {
      assert.equal(w.character.facing, 'front');
      assert.notEqual(scene.figures.find(f => f.focused).shiftY, 0, '西へ進む間に仲間をよけた');
      walk(child.character, 'explore', [9, 7], [[8, 7], [8, 8], [8, 9]]);
    }
    for (let i = 0; i < 5; i++) {
      const poses = motion.sample(w, (w.tick * 5 + i) * elapsed);
      const previous = scene;
      scene = gardenSceneLayout(w, { poses, previous, elapsed, actorId: 1 });
      if (!previous) continue;
      const last = previous.figures.find(f => f.focused), next = scene.figures.find(f => f.focused);
      if (last.pose.facing === 'front') assert(next.point.y >= last.point.y, '南へ曲がった後は引き返さない');
      assert(footDistance(last, next, scene.tile) <= scene.tile / 15 + 1e-8);
    }
  }
  const walker = scene.figures.find(f => f.focused);
  assert(!walker.pose.moving && walker.intent === 'gather' && Math.abs(walker.shift) <= 4);
});

test('経路が空でも到着マスから離れた歩行姿では、仲間の手前に回り込む', () => {
  const w = group([12, 10], [10, 10]);
  w.character.path = [];
  const pose = { x: 10, y: 10, facing: 'right', moving: true };
  const scene = gardenSceneLayout(w, { pose });
  const [walker, neighbor] = byId(scene);
  assert.equal(walker.x, neighbor.x);
  assert(walker.y > neighbor.y + scene.tile);
});

test('仲間の横で一歩の補間が途切れても、次の歩き出しまで足元が飛ばない', () => {
  const w = group([15, 14], [15, 14]);
  w.character.path = Array.from({ length: 6 }, (_, i) => ({ x: 16 + i, y: 14 }));
  const pose = { x: 15, y: 14, facing: 'right', moving: true };
  const first = gardenSceneLayout(w, { pose });
  assert(focusPoint(first).y > byId(first)[1].y + 20);
  let previous = first;
  for (const moving of [false, false, true]) {
    previous = gardenSceneLayout(w, { pose: { ...pose, moving }, previous, elapsed: 16 });
    assert.deepEqual(byId(previous), byId(first));
  }
  const next = gardenSceneLayout(w, { pose: { ...pose, x: 15.02 }, previous, elapsed: 15 });
  assert(Math.abs(footDistance(previous.figures.find(f => f.focused),
    next.figures.find(f => f.focused), first.tile) - 0.24) < 1e-8);
});

test('すれ違いの直後でも斧の届く位置まで加速せずに歩いて止まる', () => {
  for (const speed of [0.5, 1, 2]) {
    const w = group([15, 14], [15, 14]);
    w.config.speed = speed;
    const pose = { x: 15, y: 14, facing: 'right', moving: true };
    const previous = gardenSceneLayout(w, { pose });
    assert(focusPoint(previous).y > byId(previous)[1].y + 20);
    Object.assign(w.character, { x: 16, path: [], action: 'chop' });
    for (const ticks of [3, 6]) {
      let scene = gardenSceneLayout(w, { pose, previous, elapsed: 0 });
      const frames = ticks * 15;
      for (let i = 1; i <= 4 * frames; i++) {
        const frame = { ...pose, x: 15 + Math.min(1, i / frames), moving: i < frames };
        const next = gardenSceneLayout(w, { pose: frame, previous: scene, elapsed: TICK_MS / 15 / speed });
        const last = scene.figures.find(f => f.focused), walker = next.figures.find(f => f.focused);
        const step = footDistance(last, walker, scene.tile);
        assert(step <= scene.tile / frames + 1e-8, '最後まで通常の歩幅を超えない');
        if (walker.pose.moving) assert(Math.abs(step - scene.tile / frames) < 1e-8);
        if (i === frames) {
          assert(walker.pose.moving, '残りの距離を歩いている');
          const redraw = gardenSceneLayout(w, { pose: frame, previous: next, elapsed: 0 });
          assert.deepEqual(byId(redraw), byId(next));
          assert.equal(redraw.figures[0].pose.extraWalk, walker.pose.extraWalk);
        }
        if (i > frames && walker.pose.moving) assert.ok(walker.pose.extraWalk > last.pose.extraWalk,
          '元のマスに到着しても回り道の残りを進んだ分だけ足を運ぶ');
        const dy = focusPoint(scene).y - focusPoint(next).y;
        assert(dy >= 0 && dy <= 1, '手前へ跳ね返らず、最後の一歩で少しずつ戻る');
        scene = next;
      }
      assert(!scene.figures.find(f => f.focused).pose.moving);
      assert.deepEqual(focusPoint(scene), focusPoint(gardenSceneLayout(group([16, 14]))));
    }
  }
});

test('立ち止まった子を押し動かさず地図の内側を通り、追従・クリックと表示の足元が合う', () => {
  for (const [x, y, facing] of [
    [15, 0, 'left'], [15, 35, 'right'], [0, 14, 'front'], [47, 14, 'back'], [15, 14, 'right'],
  ]) {
    const w = group([x, y], [x, y]);
    const poses = new Map([[1, { x, y, moving: true, facing }]]);
    const scene = gardenSceneLayout(w, { poses });
    const [moving, still] = byId(scene);
    assert.deepEqual(still, focusPoint(gardenSceneLayout(group([x, y]))));
    assert.deepEqual(moving, focusPoint(scene));
    assert(Math.hypot(moving.x - still.x, moving.y - still.y) >= 30);
    assert(moving.x >= 0 && moving.x <= scene.worldWidth && moving.y >= 0 && moving.y <= scene.worldHeight);
    const next = gardenSceneLayout(w, { poses, previous: scene, elapsed: 0, actorId: 2 });
    assert.deepEqual(byId(scene), byId(next));
    const view = projectGarden(w, scene);
    const { x: cx, y: cy } = view.figures.find(f => f.focused).screen;
    assert.ok(view.pick(cx, cy).actorIds.includes(1));
  }
});

test('作業中の子を挟んですれ違う二人が、同じ側に寄らずに通り抜ける', () => {
  const w = group([15, 14], [15, 14], [15, 14]);
  w.characters[2].character.action = 'chop';
  let previous;
  for (let frame = -150; frame <= 150; frame++) {
    const poses = new Map([
      [1, { x: 15 + frame / 50, y: 14, moving: true, facing: 'right' }],
      [2, { x: 15 - frame / 50, y: 14, moving: true, facing: 'left' }],
    ]);
    const scene = gardenSceneLayout(w, { poses, previous, elapsed: 15 });
    const [a, b, worker] = byId(scene);
    assert.equal(worker.x, 15.5 * scene.tile);
    assert.equal(worker.y, Math.round(14.8 * scene.tile));
    if (previous) {
      const [lastA, lastB] = byId(previous);
      assert(a.x >= lastA.x && b.x <= lastB.x);
    }
    if (!frame) {
      assert(a.y >= worker.y + 28 && b.y <= worker.y - 28);
    }
    previous = scene;
  }
});

test('住人がいない全景と季節写真は同じ寸法で、四隅の外側は選べない', () => {
  const w = createWorld();
  w.characters.length = 0;
  w.character = null;
  const scene = gardenSceneLayout(w);
  assert.deepEqual(scene.figures, []);
  assert.equal(scene.pixelWidth, 624);
  assert.equal(scene.pixelHeight, 482);
  assert.equal(scene.offsetX, WORLD_MARGIN.left);
  assert.equal(scene.offsetY, WORLD_MARGIN.top);
  const { placement } = gardenSceneViewport(scene, 1280, 800);
  const map = mapLayout(w, scene, placement);
  const scale = placement.width / scene.pixelWidth;
  const hit = (x, y) => gardenPoint(map, placement, placement.left + (scene.offsetX + x) * scale,
    placement.top + (scene.offsetY + y) * scale);
  for (const x of [0, 47]) for (const y of [0, 35]) {
    const px = (x + .5) * scene.tile, py = (y + .5) * scene.tile;
    assert.deepEqual(hit(px, py), { tile: { x, y }, actorIds: [] });
    assert.equal(hit(x ? scene.worldWidth + .01 : -.01, py).tile, null);
    assert.equal(hit(px, y ? scene.worldHeight + .01 : -.01).tile, null);
  }
});

test('群れや花の凡例の間か下に全景を置き、広さが変わっても庭を描き換えない', () => {
  const w = createWorld();
  const before = structuredClone(w);
  const layout = gardenSceneLayout(w);
  for (const gap of [300, 950]) for (const layer of ['groups', 'flowers']) {
    const mapBounds = { top: 112, gap, below: 266, bottom: 680 };
    const { placement } = gardenSceneViewport(layout, 1280, 800, { layer, mapBounds });
    const margin = layer === 'groups' ? 0 : layout.offsetY * placement.width / layout.pixelWidth;
    assert.ok(placement.top + margin >= (gap > 500 ? mapBounds.top : mapBounds.below) - .5);
    assert.ok(placement.top + placement.height <= mapBounds.bottom + .5);
    assert.ok(Math.abs(placement.left + placement.width / 2 - 640) <= .5);
    assert.ok(Math.abs(placement.width / placement.height - layout.pixelWidth / layout.pixelHeight) < 1e-8);
  }
  assert.deepEqual(w, before);
});

test('補間の途中でも足元に合わせて追従し、位置や乱数を変更しない', () => {
  const w = group([20, 15]);
  const before = structuredClone(w);
  const pose = Object.freeze({ x: 20.25, y: 15.5, moving: true });
  const scene = gardenSceneLayout(w, { pose });
  assert.deepEqual(projectGarden(w, scene).center, { x: 20.75, z: 16 });
  assert.deepEqual(projectGarden(w, gardenSceneLayout(w)).center, { x: 20.5, z: 15.5 });
  assert.deepEqual(w, before);
});

test('幅や高さが無効なときは全景の配置を計算しない', () => {
  const scene = gardenSceneLayout(group([0, 0]));
  for (const [width, height] of [[0, 900], [1440, 0], [-1, 900], [1440, -1], [NaN, 900],
    [1440, Infinity], [undefined, 900], ['1440', 900]]) {
    assert.equal(gardenSceneViewport(scene, width, height), null);
  }
});
