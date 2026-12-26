import { neutralHeritage } from '../../src/simulation/heritage.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bushFlowerStages } from '../../src/rendering/bush-flowers.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateBushes } from '../../src/simulation/bushes.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

const warm = { temperature: 20, growthFactor: 1 };
const cold = { temperature: 2, growthFactor: 0.2 };
const phases = ['sprout', 'bud', 'bloom', 'seed', 'dormant'];

function bush(overrides = {}) {
  return { id: 0, x: 10, y: 10, kind: 0, shape: 0xf2345678,
    heritage: neutralHeritage(), growth: 1, vitality: 1, reserve: 0.65, phase: 'bud', progress: 0.5, ...overrides };
}

function nursery(overrides = {}) {
  const world = createWorld({ seed: '茂みの花形の境界', season: 'spring' });
  world.tick = 600;
  world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.seeds = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: 0.34, fertility: 1, shade: 0, wear: 0, puddle: 0 });
  world.bushes = [bush(overrides)];
  world.nextBushId = 1;
  return world;
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}

const forms = world => world.bushes.map(plant => ({ id: plant.id, stages: bushFlowerStages(plant) }));

test('つぼみ→開花→種の境界で固定位置を失わず、実際の一更新でも輪数が飛ばない（CHECK-25）', () => {
  for (const vitality of [0, 1 / 7, 1]) {
    const plant = bush({ vitality });
    const budEnd = bushFlowerStages({ ...plant, phase: 'bud', progress: 1 });
    const bloomStart = bushFlowerStages({ ...plant, phase: 'bloom', progress: 0 });
    const bloomEnd = bushFlowerStages({ ...plant, phase: 'bloom', progress: 1 });
    const seedStart = bushFlowerStages({ ...plant, phase: 'seed', progress: 0 });
    assert.equal(budEnd.length, bloomStart.length);
    assert.equal(bloomEnd.length, seedStart.length);
    assert.deepEqual(Object.keys(budEnd), Object.keys(bloomStart), '配列添字が花の同じ位置を表す');
    assert.deepEqual(Object.keys(bloomEnd), Object.keys(seedStart));
  }
  for (const [phase, next] of [['bud', 'bloom'], ['bloom', 'seed']]) {
    const world = nursery({ phase, progress: 1 - 1e-8 });
    const plant = world.bushes[0], before = bushFlowerStages(plant);
    const rng = world.rngState, identity = [plant.id, plant.shape, plant.x, plant.y];
    updateBushes(world, 1, warm);
    assert.equal(plant.phase, next);
    assert.equal(plant.progress, 0);
    assert.equal(bushFlowerStages(plant).length, before.length);
    assert.equal(before.length, 7, '成長・健全さの変化が輪数を変えない適地で境界を分離する');
    assert.deepEqual([plant.id, plant.shape, plant.x, plant.y], identity);
    assert.equal(world.rngState, rng, '開花と種への切替は散種ではない');
  }
});

test('各固定位置は開きかけ・満開・咲き終わり・種房を順に通り、途中で若返らない', () => {
  const order = ['bud', 'swollen', 'opening', 'open', 'fading', 'spent', 'green-seed', 'ripe-seed'];
  for (const shape of [0, 0xffffffff, 0x12345678]) {
    const histories = Array.from({ length: 7 }, () => []);
    for (const phase of ['bud', 'bloom', 'seed']) {
      for (let step = 0; step <= 100; step++) {
        const stages = bushFlowerStages(bush({ shape, phase, progress: step / 100 }));
        stages.forEach((stage, index) => {
          const history = histories[index], previous = history.at(-1);
          assert.ok(order.includes(stage));
          if (previous) assert.ok(order.indexOf(stage) >= order.indexOf(previous), `${shape}/${index}: ${previous}→${stage}`);
          if (stage !== previous) history.push(stage);
        });
      }
    }
    for (const history of histories) {
      assert.deepEqual(history.slice(-6), ['opening', 'open', 'fading', 'spent', 'green-seed', 'ripe-seed']);
    }
    assert.equal(bushFlowerStages(bush({ shape, phase: 'bloom', progress: 0 }))[0], 'opening',
      '開花の記録時には最初の花が開き始めている');
  }
});

test('衰弱した0〜1輪でも段階を読み取り、成長・健全さの範囲内で最大7位置に収まる', () => {
  for (const phase of phases) {
    for (const progress of [0, 0.5, 1]) {
      assert.deepEqual(bushFlowerStages(bush({ phase, progress, vitality: 0 })), []);
      const single = bushFlowerStages(bush({ phase, progress, vitality: 1 / 7 }));
      assert.equal(single.length, ['bud', 'bloom', 'seed'].includes(phase) ? 1 : 0);
      for (const growth of [0, 0.45, 1]) for (const vitality of [0.01, 0.2, 1]) {
        const stages = bushFlowerStages(bush({ phase, progress, growth, vitality }));
        assert.ok(stages.length <= 7);
        assert.equal(stages.filter(stage => typeof stage === 'string').length, stages.length, '欠けた添字を作らない');
        if (phase === 'sprout' || phase === 'dormant') assert.deepEqual(stages, []);
      }
    }
  }
  const single = { vitality: 1 / 7, phase: 'bloom' };
  assert.deepEqual(bushFlowerStages(bush({ ...single, progress: 0 })), ['opening']);
  assert.deepEqual(bushFlowerStages(bush({ ...single, progress: 0.5 })), ['open']);
  assert.deepEqual(bushFlowerStages(bush({ ...single, progress: 1 })), ['spent']);
});

test('同じshapeの花形は固定され、凍結した世界・乱数・統計・日記や返り値を共有変更しない', () => {
  const world = nursery();
  const original = structuredClone(world);
  freeze(world);
  const expected = forms(world);
  for (let repeat = 0; repeat < 5; repeat++) assert.deepEqual(forms(world), expected);
  const independent = bushFlowerStages(world.bushes[0]);
  independent[0] = 'changed'; independent.pop();
  assert.deepEqual(forms(world), expected);
  assert.deepEqual(world, original);
  assert.deepEqual(bushFlowerStages({ ...world.bushes[0], id: 999, x: 2, y: 3 }), expected[0].stages,
    '株の移動やIDで花形の順序を再抽選しない');
  const first = bushFlowerStages(bush({ shape: 0 }));
  const second = bushFlowerStages(bush({ shape: 0xffffffff }));
  assert.notDeepEqual(first, second, '株の形による進行のばらつきは実際に現れる');
  assert.deepEqual(bushFlowerStages(bush({ shape: 0 })), first);
});

test('同じ保存から再開した花形が一致し、描画参照と途中再開を挟んでも世界の進行を変えない', () => {
  for (const phase of ['bud', 'bloom', 'seed']) {
    const world = nursery({ phase, progress: 1 - 1e-8 });
    const storage = memoryStorage();
    assert.deepEqual(validateWorld(world), { ok: true });
    assert.deepEqual(saveWorld(world, storage), { ok: true });
    let resumed = loadWorld(storage).world;
    const control = structuredClone(world);
    assert.deepEqual(resumed, world);
    assert.deepEqual(forms(resumed), forms(freeze(structuredClone(world))));
    for (let tick = 0; tick < 240; tick++) {
      forms(resumed);
      stepWorld(resumed); stepWorld(control);
      if (tick === 47) {
        const before = forms(resumed);
        assert.deepEqual(saveWorld(resumed, storage), { ok: true });
        resumed = loadWorld(storage).world;
        assert.deepEqual(forms(resumed), before);
      }
    }
    assert.notEqual(resumed.bushes.find(plant => plant.id === 0).phase, phase, '実際に段階境界をまたぐ');
    assert.deepEqual(resumed, control, `${phase}: 表示しない連続進行と一致`);
    assert.deepEqual(forms(resumed), forms(freeze(structuredClone(control))));
    assert.deepEqual(validateWorld(resumed), { ok: true });
  }
});

test('寒さや暗さで進行が止まる間は花形を先へ進めず、種段階の夜間進行は妨げない', () => {
  for (const [phase, light, season] of [['bud', 1, cold], ['bloom', 0, warm]]) {
    const world = nursery({ phase, progress: 0.3 });
    const plant = world.bushes[0], before = bushFlowerStages(plant);
    for (let update = 0; update < 20; update++) updateBushes(world, light, season);
    assert.equal(plant.phase, phase);
    assert.equal(plant.progress, 0.3);
    const stopped = bushFlowerStages(plant);
    assert.ok(stopped.length > 0);
    assert.deepEqual(stopped, before.slice(0, stopped.length),
      '寒さによる健全さと輪数の変化は許し、残る位置の開き方を先取りしない');
    if (phase === 'bud') {
      for (let update = 0; update < 80; update++) updateBushes(world, 1, warm);
      assert.equal(plant.phase, 'bloom');
      assert.ok(bushFlowerStages(plant).includes('open'), '実進行が戻れば同じ株が開く');
    }
  }
  const seedWorld = nursery({ phase: 'seed', progress: 0.1 });
  updateBushes(seedWorld, 0, warm);
  assert.ok(seedWorld.bushes[0].progress > 0.1, '種の成熟は既存規則で夜も進む');
  assert.equal(seedWorld.stats.bushesSeeded, 0, '途中の種房は定着成功を意味しない');
});
