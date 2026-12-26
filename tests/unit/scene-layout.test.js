import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_MARGIN, gardenPoint, gardenSceneLayout, gardenSceneViewport } from '../../src/rendering/scene-layout.js';
import { sharedFlowerLayout } from '../../src/rendering/flower-glow.js';
import { createGardenMotion } from '../../src/rendering/motion.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { TICK_MS, TICKS_PER_DAY } from '../../src/core/config.js';

const world = (x = 30, y = 8) => ({ width: 40, height: 30, character: { x, y }, rngState: 123 });

function group(...places) {
  const characters = places.map(([x, y, ageTicks], i) => ({ id: i + 1, character: { x, y }, ageTicks }));
  return { ...world(), config: { speed: 1 }, characters, character: characters[0].character };
}

const byId = scene => scene.figures.toSorted((a, b) => a.id - b.id).map(f => f.point);

// すれ違いの再現用。各日の焚火を済ませた状態にし、夕方の寄り道で経路が変わるのを防ぐ。
function walkingScene(config, tick) {
  const w = createWorld(config);
  while (w.tick < tick) {
    w.lastCampfireTick = w.tick;
    stepWorld(w, Math.min(TICKS_PER_DAY, tick - w.tick));
  }
  return w;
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
  for (const x of [0, 39]) for (const y of [0, 29]) {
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
    delete w.population.birth;
    const after = gardenSceneLayout(w, { previous: born, elapsed: 250 });
    assert.deepEqual(byId(after), points);
  }
});

test('雨宿りして向き合う二人の口元を離し、画面端や一時停止中の交代でも両方の顔を追える', () => {
  for (const x of [0, 12, 39]) {
    const w = group([x, 10], [x, 10]);
    w.weather = 'rain';
    for (const actor of w.characters) {
      Object.assign(actor.character, { action: 'shelter', intent: 'shelter', target: { x, y: 10 }, actionTicks: 48 });
      actor.personality = { flowerVisits: [{ id: 1, x: 10, y: 11, color: '#ffb6d8', visits: 1, lastTick: 8 }] };
    }
    const first = gardenSceneLayout(w);
    const next = gardenSceneLayout(w, { actorId: 2, previous: first, elapsed: 0 });
    assert.deepEqual(byId(first), byId(next));
    assert.equal(first.partnerShift, -next.partnerShift);
    for (const scene of [first, next]) {
      const focus = scene.figures.find(f => f.focused);
      const { left, right } = sharedFlowerLayout(scene, focus, scene.sharedFlower);
      assert(left.bounds.left + left.bounds.width <= right.bounds.left);
      const { visibleBounds } = gardenSceneViewport(scene, 1280, 800);
      assert(focus.bounds.left >= visibleBounds.left && focus.bounds.left + focus.bounds.width <= visibleBounds.right);
      for (const figure of [left, right]) {
        const cx = scene.offsetX + figure.point.x;
        assert(cx > visibleBounds.left && cx < visibleBounds.right);
        const rect = { left: 0, top: 0, width: scene.pixelWidth, height: scene.pixelHeight };
        assert.equal(gardenPoint(scene, rect, cx, figure.bounds.top + 15).actorIds[0], figure.id);
      }
      for (const camera of [{ center: { x: 16, y: 10 } }, { overview: true }]) {
        assert.deepEqual(gardenSceneViewport(scene, 1280, 800, camera),
          gardenSceneViewport({ ...scene, partnerShift: 0 }, 1280, 800, camera));
      }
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
  assert.deepEqual(far, gardenSceneLayout(world(30, 20)).characterPoint);
  const followed = gardenSceneLayout(w, { actorId: 4 });
  assert.deepEqual(byId(followed), byId(scene));
  assert.deepEqual(followed.characterPoint, child);
  const rect = { left: 0, top: 0, width: scene.pixelWidth, height: scene.pixelHeight };
  const hit = gardenPoint(followed, rect, followed.offsetX + child.x, followed.offsetY + child.y - 10);
  assert.equal(hit.actorIds[0], 4);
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
  for (const x of [0, 39]) {
    for (const count of [4, 16]) {
      const scene = gardenSceneLayout(group(...Array(count).fill([x, 14])));
      assert.equal(new Set(scene.figures.map(f => f.point.x)).size, count);
      for (const { bounds } of scene.figures) {
        assert(bounds.left >= 0 && bounds.left + bounds.width <= scene.pixelWidth);
      }
    }
  }
});

test('仲間の出現・移動・退出だけでは立ち位置も追従画面も動かない', () => {
  for (const x of [0, 15, 39]) {
    const w = group([x, 14]);
    const first = gardenSceneLayout(w);
    const visitor = { id: 2, character: { x, y: 14 } };
    w.characters.push(visitor);
    let previous = first;
    for (const y of [14, 15, 16, null]) {
      if (y === null) w.characters.pop();
      else visitor.character.y = y;
      const scene = gardenSceneLayout(w, { previous });
      assert.deepEqual(scene.characterPoint, first.characterPoint);
      assert.deepEqual(gardenSceneViewport(scene, 1280, 800), gardenSceneViewport(first, 1280, 800));
      if (y === 14) assert.notEqual(byId(scene)[1].x, first.characterPoint.x);
      previous = scene;
    }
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
        const { id, point, pose, depth } = f;
        const sideways = ['left', 'right'].includes(pose.facing) ? f.shiftY : f.shift;
        assert.equal(point.y, Math.round(depth * scene.tile));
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
    assert.equal(previous.characterPoint.x, byId(previous)[1].x);
  }
});

test('並んで歩く途中で片方が曲がり、もう片方が止まっても弾かれない（REQ-58）', () => {
  // 北へ並んで歩いた後、1号が観察に着き、2号は西へ曲がってから北へ進む。
  const w = walkingScene({ climate: 'dry' }, 10374);
  const control = structuredClone(w);
  const motion = createGardenMotion();
  let scene;
  const elapsed = TICK_MS / 15;
  while (w.tick < 10402) {
    stepWorld(w);
    if (w.tick === 10389) {
      assert.equal(w.character.action, 'inspect');
      assert.equal(w.characters[1].character.action, 'walk');
    }
    for (let i = 0; i < 15; i++) {
      const poses = motion.sample(w, w.tick * TICK_MS + i * elapsed);
      const previous = scene;
      scene = gardenSceneLayout(w, { poses, previous, elapsed });
      if (w.tick < 10386) continue;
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
      assert(arriving.x <= previous.characterPoint.x);
      assert.deepEqual(neighbor, resting);
      previous = scene;
    }
    assert(previous.characterPoint.x < start.x);
    assert(previous.characterPoint.x > resting.x + previous.tile);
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
  const w = walkingScene({ seed: 'sleep-7' }, 4014);
  assert.equal(w.character.action, 'sleep');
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
      assert.deepEqual(scene.characterPoint, previous.characterPoint, '寝ている1号を押さない');
      const a = previous.figures.find(f => f.id === 2), b = scene.figures.find(f => f.id === 2);
      assertForward(a, b, scene.tile);
      if (w.tick >= 4034) assert(Math.abs(b.point.x - scene.characterPoint.x) > scene.tile);
    }
  }
  assert.equal(w.characters[1].character.action, 'sleep');
});

test('仲間をよけて西へ歩き、南へ曲がって採集するときに行き過ぎて戻らない', () => {
  const w = walkingScene({ climate: 'wet', speed: 2 }, 14749);
  const motion = createGardenMotion();
  const elapsed = TICK_MS / 5 / w.config.speed;
  let scene;
  while (w.tick < 14770) {
    stepWorld(w);
    for (let i = 0; i < 5; i++) {
      const poses = motion.sample(w, (w.tick * 5 + i) * elapsed);
      const previous = scene;
      scene = gardenSceneLayout(w, { poses, previous, elapsed, actorId: 1 });
      if (!previous) continue;
      const last = previous.figures.find(f => f.focused), next = scene.figures.find(f => f.focused);
      if (last.pose.facing === 'front') assert(next.depth >= last.depth, '南へ曲がった後は引き返さない');
      assert(footDistance(last, next, scene.tile) <= scene.tile / 15 + 1e-8);
    }
  }
  const walker = scene.figures.find(f => f.focused);
  assert(!walker.pose.moving && walker.intent === 'gather' && Math.abs(walker.shift) <= 4);
});

test('経路が空でも到着マスから離れた歩行姿では、仲間をよけた足元で奥行きを決める', () => {
  const w = group([12, 10], [10, 10]);
  w.character.path = [];
  const pose = { x: 10, y: 10, facing: 'right', moving: true };
  const scene = gardenSceneLayout(w, { pose });
  const [walker, neighbor] = byId(scene);
  assert.equal(walker.x, neighbor.x);
  assert(walker.y > neighbor.y + scene.tile);
  assert(scene.figures.find(f => f.focused).depth > 11.7, '手前の木の根元を越える');
});

test('仲間の横で一歩の補間が途切れても、次の歩き出しまで足元が飛ばない', () => {
  const w = group([15, 14], [15, 14]);
  w.character.path = Array.from({ length: 6 }, (_, i) => ({ x: 16 + i, y: 14 }));
  const pose = { x: 15, y: 14, facing: 'right', moving: true };
  const first = gardenSceneLayout(w, { pose });
  assert(first.characterPoint.y > byId(first)[1].y + 20);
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
    assert(previous.characterPoint.y > byId(previous)[1].y + 20);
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
        }
        const dy = scene.characterPoint.y - next.characterPoint.y;
        assert(dy >= 0 && dy <= 1, '手前へ跳ね返らず、最後の一歩で少しずつ戻る');
        scene = next;
      }
      assert(!scene.figures.find(f => f.focused).pose.moving);
      assert.deepEqual(scene.characterPoint, gardenSceneLayout(world(16, 14)).characterPoint);
    }
  }
});

test('立ち止まった子を押し動かさず地図の内側を通り、追従・クリックと表示の足元が合う', () => {
  for (const [x, y, facing] of [
    [15, 0, 'left'], [15, 29, 'right'], [0, 14, 'front'], [39, 14, 'back'], [15, 14, 'right'],
  ]) {
    const w = group([x, y], [x, y]);
    const poses = new Map([[1, { x, y, moving: true, facing }]]);
    const scene = gardenSceneLayout(w, { poses });
    const [moving, still] = byId(scene);
    assert.deepEqual(still, gardenSceneLayout(world(x, y)).characterPoint);
    assert.deepEqual(moving, scene.characterPoint);
    assert(Math.hypot(moving.x - still.x, moving.y - still.y) >= 30);
    assert(moving.x >= 0 && moving.x <= scene.worldWidth && moving.y >= 0 && moving.y <= scene.worldHeight);
    const next = gardenSceneLayout(w, { poses, previous: scene, elapsed: 0, actorId: 2 });
    assert.deepEqual(byId(scene), byId(next));
    const rect = { left: 0, top: 0, width: scene.pixelWidth, height: scene.pixelHeight };
    const hit = gardenPoint(scene, rect, scene.offsetX + (moving.x + still.x) / 2,
      scene.offsetY + (moving.y + still.y) / 2 - 20);
    assert.deepEqual(hit.actorIds, moving.y >= still.y ? [1, 2] : [2, 1]);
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
      assert.deepEqual(scene.figures.map(f => f.id), [2, 3, 1]);
    }
    previous = scene;
  }
});

test('12 pxのマスと外縁から描画寸法と主役の位置を求める（CHECK-76）', () => {
  assert.deepEqual(WORLD_MARGIN, { left: 24, right: 24, top: 44, bottom: 6 });
  assert.equal(Object.isFrozen(WORLD_MARGIN), true);
  assert.deepEqual(gardenSceneLayout(world()), {
    width: 40, height: 30, tile: 12, viewWidth: 384, viewHeight: 288,
    worldWidth: 480, worldHeight: 360, offsetX: 24, offsetY: 44, pixelWidth: 528, pixelHeight: 410,
    worldBounds: { left: 24, top: 44, width: 480, height: 360 },
    characterPoint: { x: 366, y: 106 }, characterBounds: { left: 368, top: 107, width: 44, height: 46 },
  });
});

test('寸法は従来の有限補完・整数化・上限を保ち、tiles欠落を補完しない', () => {
  for (const value of [undefined, NaN, Infinity, -Infinity, '40']) {
    const scene = gardenSceneLayout({ width: value, height: value });
    assert.equal(scene.width, 32); assert.equal(scene.height, 24);
    assert.equal(scene.pixelWidth, 432); assert.equal(scene.pixelHeight, 338);
    assert.equal(scene.characterPoint, null); assert.equal(scene.characterBounds, null);
  }
  for (const [value, expected] of [[-5, 1], [.9, 1], [40.9, 40], [256.9, 256], [999, 256]]) {
    const scene = gardenSceneLayout({ width: value, height: value });
    assert.equal(scene.width, expected); assert.equal(scene.height, expected);
  }
  assert.equal(gardenSceneLayout(null).pixelWidth, 432);
  const missingTiles = world();
  assert.equal(gardenSceneLayout(missingTiles).pixelWidth, 528, '計算上の寸法とrendererのresize判断は分離する');
  assert.equal(Object.hasOwn(missingTiles, 'tiles'), false);
});

test('同frameの補間poseを使い、世界位置・pose・乱数を変更しない', () => {
  const w = Object.freeze({ width: 40, height: 30, character: Object.freeze({ x: 20, y: 15 }), rngState: 123 });
  const pose = Object.freeze({ x: 20.25, y: 15.5, moving: true });
  const scene = gardenSceneLayout(w, { pose });
  assert.deepEqual(scene.characterPoint, { x: 249, y: 196 });
  assert.deepEqual(scene.characterBounds, { left: 251, top: 197, width: 44, height: 46 });
  assert.deepEqual(gardenSceneLayout(w).characterPoint, { x: 246, y: 190 });
  assert.deepEqual(gardenSceneLayout(w, { pose: { x: 20.75, y: 15.5 } }).characterPoint, { x: 255, y: 196 });
  assert.deepEqual(w, { width: 40, height: 30, character: { x: 20, y: 15 }, rngState: 123 });
  assert.deepEqual(pose, { x: 20.25, y: 15.5, moving: true });
});

test('主役の有限座標を入口条件とし、無効poseを主役位置で置き換えない', () => {
  for (const character of [null, {}, { x: NaN, y: 8 }, { x: 30, y: Infinity }, { x: '30', y: 8 }]) {
    const scene = gardenSceneLayout({ width: 40, height: 30, character }, { pose: { x: 3, y: 4 } });
    assert.equal(scene.characterPoint, null); assert.equal(scene.characterBounds, null);
  }
  const scene = gardenSceneLayout(world(), { pose: { x: NaN, y: Infinity } });
  assert.ok(Number.isNaN(scene.characterPoint.x)); assert.equal(scene.characterPoint.y, Infinity);
  assert.ok(Number.isNaN(scene.characterBounds.left)); assert.equal(scene.characterBounds.top, Infinity);
});

test('既知の成熟位置から同じCSS配置と端数を保った可視矩形を返す', () => {
  assert.deepEqual(gardenSceneViewport(gardenSceneLayout(world()), 1440, 900), {
    placement: { width: 2112, height: 1640, left: -672, top: -70 },
    visibleBounds: { left: 168, top: 17.5, right: 528, bottom: 242.5 },
  });
});

test('四辺でCanvas範囲へ止まり、右端の四分の一画素も落とさない', () => {
  assert.deepEqual(gardenSceneViewport(gardenSceneLayout(world(0, 0)), 1440, 900), {
    placement: { width: 2112, height: 1640, left: 0, top: 0 },
    visibleBounds: { left: 0, top: 0, right: 360, bottom: 225 },
  });
  assert.deepEqual(gardenSceneViewport(gardenSceneLayout(world(39, 29)), 1439, 900), {
    placement: { width: 2112, height: 1640, left: -673, top: -740 },
    visibleBounds: { left: 168.25, top: 185, right: 528, bottom: 410 },
  });
  const noCharacter = gardenSceneLayout({ width: 40, height: 30 });
  assert.deepEqual(gardenSceneViewport(noCharacter, 1440, 900), {
    placement: { width: 2112, height: 1640, left: -336, top: -370 },
    visibleBounds: { left: 84, top: 92.5, right: 444, bottom: 317.5 },
  });
});

test('世界寸法の切替とresizeで現在のlayoutから計算し、古い寸法を保持しない', () => {
  const expanded = gardenSceneLayout(world(20, 15));
  const smaller = gardenSceneLayout({ ...world(20, 15), width: 32, height: 24 });
  assert.deepEqual([smaller.pixelWidth, smaller.pixelHeight], [432, 338]);
  assert.deepEqual([smaller, expanded, smaller].map(scene => gardenSceneViewport(scene, 1024, 768).placement.width),
    [1296, 1584, 1296]);
  assert.deepEqual(gardenSceneViewport(expanded, 1440, 900).visibleBounds,
    { left: 90, top: 101.5, right: 450, bottom: 326.5 });
  const before = structuredClone(expanded);
  Object.freeze(expanded.worldBounds); Object.freeze(expanded.characterPoint); Object.freeze(expanded.characterBounds); Object.freeze(expanded);
  assert.equal(gardenSceneViewport(expanded, 1024, 768).placement.width, 1584);
  assert.deepEqual(expanded, before);
});

test('幅高0・負数・非有限のviewportは全景へのfallbackを返す', () => {
  const scene = gardenSceneLayout(world());
  for (const [width, height] of [[0, 900], [1440, 0], [-1, 900], [1440, -1], [NaN, 900],
    [1440, Infinity], [undefined, 900], ['1440', 900]]) {
    assert.equal(gardenSceneViewport(scene, width, height), null);
  }
});
