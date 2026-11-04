import test from 'node:test';
import assert from 'node:assert/strict';
import { sunbathPose } from '../../src/character/sunbath-pose.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { daylight, dayInfo } from '../../src/simulation/time.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { describeAction } from '../../src/ui/narrative.js';
import { saveWorld, loadWorld, validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../integration/memory-storage.js';

const descriptions = { sunny: 'ひかりを集めています', cloudy: '薄明かりを少しずつ集めています',
  rain: '雨空のひかりを少しずつ集めています' };

function sunbath(weather = 'sunny', season = 'spring') {
  const world = createWorld({ seed: 'sunbath-pose-boundaries', season });
  world.tick = 600; world.weather = weather;
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, shade: 0 });
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = [];
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    facing: 'front', action: 'sunbathe', intent: 'sunbathe', target: { x: 10, y: 10 },
    path: [], moveCooldown: 0, hunger: 10, energy: 70, light: 40, wetness: 0,
    memory: [], experiences: [], carrying: null, carryingFrom: null, materialKind: null,
    inspectKind: null, actionTicks: 0, sunbathGain: 0, sunbathRecorded: false });
  return world;
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}

// 時計・環境を変えず、同じ現在条件で既存の身体更新が作る増分と照合する。
function actualBodyGain(world) {
  const probe = structuredClone(world), before = probe.character.light;
  stepCharacter(probe);
  return probe.character.light - before;
}

test('晴れ・曇り・雨の正味回復と強さは実際の身体更新に一致し、文言も分かれる（CHECK-22）', () => {
  const strengths = [];
  for (const [weather, unshadedGain] of [['sunny', 0.312], ['cloudy', 0.168], ['rain', 0.0624]]) {
    const world = sunbath(weather), pose = sunbathPose(world);
    assert.equal(pose.weather, weather);
    assert.equal(pose.gain, actualBodyGain(world), '回復式の演算順まで身体更新と一致する');
    assert.ok(Math.abs(pose.gain - unshadedGain) < 1e-12);
    assert.ok(pose.strength > 0 && pose.strength <= 1);
    assert.equal(describeAction(world), descriptions[weather]);
    strengths.push(pose.strength);
    tileAt(world, 10, 10).shade = 0.5;
    const shaded = sunbathPose(world);
    assert.equal(shaded.gain, actualBodyGain(world));
    assert.ok(shaded.gain < pose.gain && shaded.strength < pose.strength);
  }
  assert.ok(strengths[0] > strengths[1] && strengths[1] > strengths[2]);
});

test('深い日陰と純増の丸め境界では取得表示を止め、微小でも実際に増える場合を区別する', () => {
  for (const [shade, collecting] of [[0.9749, true], [0.975, false], [0.9751, false], [1, false]]) {
    const world = sunbath(); tileAt(world, 10, 10).shade = shade;
    const gain = actualBodyGain(world), pose = sunbathPose(world);
    assert.equal(pose !== null, collecting, `日陰${shade}`);
    if (collecting) assert.equal(pose.gain, gain);
    else {
      assert.ok(gain <= 0);
      assert.equal(describeAction(world), 'ひと休みしています');
    }
  }
  const rounded = sunbath(); tileAt(rounded, 10, 10).shade = 0.975;
  assert.ok((1 - 0.975) * 0.32 - 0.008 > 0, '二進小数ではごく小さい正の差が残る');
  assert.equal(actualBodyGain(rounded), 0, '光40へ加えた時点で増分は丸められる');
  assert.equal(sunbathPose(rounded), null);
  rounded.character.light = 0;
  const tiny = sunbathPose(rounded);
  assert.ok(tiny.gain > 0 && tiny.gain < 1e-12);
  assert.equal(tiny.gain, actualBodyGain(rounded), '独自の誤差閾値で実回復を消さない');
});

test('日光浴の終了閾値88と容量100を混同せず、上限までの実増分だけを表示する', () => {
  for (const light of [0, 87.999, 88, 99.99]) {
    const world = sunbath(); world.character.light = light;
    const pose = sunbathPose(world);
    assert.ok(pose, `光${light}の現在条件にはまだ正の増分がある`);
    assert.equal(pose.gain, actualBodyGain(world));
    assert.ok(pose.gain <= 100 - light);
    if (light === 99.99) assert.ok(Math.abs(pose.gain - 0.01) < 1e-12);
  }
  const ending = sunbath(); ending.character.light = 88;
  stepWorld(ending);
  assert.notEqual(ending.character.action, 'sunbathe', '既存の行動終了判断は88のまま');
  assert.equal(sunbathPose(ending), null);
  const full = sunbath(); full.character.light = 100;
  assert.equal(actualBodyGain(full), 0);
  assert.equal(sunbathPose(full), null);
  assert.equal(describeAction(full), 'ひと休みしています');
});

test('夜の時刻区分ではなく季節の日照で判定し、冬の朝でも暗ければ休む', () => {
  const summer = sunbath('cloudy', 'summer'); summer.tick = 1410;
  assert.equal(dayInfo(summer).phase, '夜');
  assert.ok(daylight(summer) > 0, '夏の20時台にはまだ日照が残る');
  assert.equal(sunbathPose(summer).gain, actualBodyGain(summer));
  assert.equal(describeAction(summer), descriptions.cloudy);
  const winter = sunbath('sunny', 'winter'); winter.tick = 0;
  assert.equal(dayInfo(winter).phase, '朝');
  assert.equal(daylight(winter), 0);
  const midnight = sunbath('rain'); midnight.tick = 1800;
  for (const world of [winter, midnight]) {
    assert.ok(actualBodyGain(world) < 0);
    assert.equal(sunbathPose(world), null);
    assert.equal(describeAction(world), 'ひと休みしています');
  }
});

test('歩行・別目的・未到着は対象外で、到着0tickから現在条件の受光状態を導く', () => {
  for (const arrange of [
    world => { world.character.action = 'walk'; },
    world => { world.character.action = 'sleep'; },
    world => { world.character.intent = 'explore'; },
    world => { world.character.path = [{ x: 11, y: 10 }]; },
    world => { world.character.target = { x: 11, y: 10 }; },
    world => { world.character.target = null; },
  ]) {
    const world = sunbath(); arrange(world);
    assert.equal(sunbathPose(world), null, String(arrange));
  }
  assert.equal(sunbathPose(null), null);
  assert.equal(sunbathPose({}), null);
  const arriving = sunbath('cloudy');
  Object.assign(arriving.character, { action: 'walk', target: { x: 11, y: 10 }, path: [{ x: 11, y: 10 }] });
  assert.equal(sunbathPose(arriving), null);
  assert.equal(describeAction(arriving), '日当たりを探して歩いています');
  const before = arriving.character.light;
  stepWorld(arriving);
  assert.equal(arriving.character.actionTicks, 0);
  assert.equal(arriving.character.action, 'sunbathe');
  assert.ok(arriving.character.light < before, '到着tickの身体更新はまだ歩行として計算される');
  const pose = sunbathPose(arriving);
  assert.ok(pose, '過去の回復イベントではなく、到着した現在条件を示す');
  const atArrival = arriving.character.light;
  stepWorld(arriving);
  assert.equal(arriving.character.light - atArrival, pose.gain);
});

test('学習済みで累計が止まった後も、現在の正味回復を表示し続ける', () => {
  const world = sunbath('cloudy'); world.character.light = 20;
  stepWorld(world, 60);
  assert.equal(world.character.sunbathRecorded, true);
  const accumulated = world.character.sunbathGain, light = world.character.light;
  stepWorld(world, 20);
  assert.equal(world.character.sunbathGain, accumulated, '経験を記録した後の累計は増えない');
  assert.ok(world.character.light > light);
  const pose = sunbathPose(world);
  assert.ok(pose);
  for (const elapsed of [0, 1, 80, 200]) {
    world.character.actionTicks = elapsed;
    assert.deepEqual(sunbathPose(world), pose, '経過tickも回復イベントの代理にしない');
  }
});

test('表示と文言は凍結した世界・向き・乱数・統計・日記を変更しない', () => {
  for (const weather of ['sunny', 'cloudy', 'rain']) {
    const world = sunbath(weather); world.character.sunbathRecorded = true;
    const before = structuredClone(world);
    freeze(world);
    const pose = sunbathPose(world), description = describeAction(world);
    for (let i = 0; i < 5; i++) {
      assert.deepEqual(sunbathPose(world), pose);
      assert.equal(describeAction(world), description);
    }
    pose.gain = 0; pose.weather = 'changed';
    assert.deepEqual(world, before, '返り値も世界の状態を参照共有しない');
    assert.ok(sunbathPose(world).gain > 0);
  }
});

test('同tickの保存再開で姿勢と文言が一致し、表示参照を挟んでも世界の進行は同じ', () => {
  const cases = [
    ['sunny', () => {}], ['cloudy', () => {}], ['rain', () => {}],
    ['learned', world => { world.character.sunbathRecorded = true; world.character.sunbathGain = 8; }],
    ['shade', world => { tileAt(world, 10, 10).shade = 1; }],
    ['full', world => { world.character.light = 100; }],
    ['night', world => { world.tick = 1800; }],
    ['walking', world => Object.assign(world.character, { action: 'walk', target: { x: 11, y: 10 }, path: [{ x: 11, y: 10 }] })],
  ];
  for (const [label, arrange] of cases) {
    const world = sunbath(['sunny', 'cloudy', 'rain'].includes(label) ? label : 'cloudy');
    arrange(world);
    assert.deepEqual(validateWorld(world), { ok: true }, label);
    const control = structuredClone(world), storage = memoryStorage();
    assert.deepEqual(saveWorld(world, storage), { ok: true });
    let resumed = loadWorld(storage).world;
    assert.deepEqual(resumed, world);
    assert.deepEqual(sunbathPose(resumed), sunbathPose(world), label);
    assert.equal(describeAction(resumed), describeAction(world), label);
    for (let elapsed = 0; elapsed < 240; elapsed++) {
      sunbathPose(resumed); describeAction(resumed);
      stepWorld(resumed); stepWorld(control);
      if (elapsed === 52) {
        assert.deepEqual(saveWorld(resumed, storage), { ok: true });
        const loaded = loadWorld(storage).world;
        assert.deepEqual(sunbathPose(loaded), sunbathPose(resumed));
        assert.equal(describeAction(loaded), describeAction(resumed));
        resumed = loaded;
      }
    }
    assert.deepEqual(resumed, control, `${label}: 表示しない連続進行と一致`);
    assert.deepEqual(validateWorld(resumed), { ok: true }, label);
  }
});
