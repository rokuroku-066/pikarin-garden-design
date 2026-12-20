import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** 制御した食事・最後の一歩・前景を比較する。自然な頻度は別の観測で扱う。 */
export async function mealPoseCase(page, output) {
  const facts = await page.evaluate(async () => {
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { WIDTH } = await import('/src/core/config.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites, drawPikarin } = await import('/src/rendering/pikarin.js');
    const { createCharacterMotion } = await import('/src/rendering/motion.js');
    const { mealPose } = await import('/src/character/meal-pose.js');
    const { saveWorld, loadWorld, validateWorld } = await import('/src/persistence/storage.js');
    await loadPikarinSprites();
    const failures = [], scenes = [], checks = [], precision = [];
    const check = (ok, label) => { if (!ok) failures.push(label); };
    const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const memory = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) }; };
    const resume = world => {
      const store = memory(); check(saveWorld(world, store).ok, '食事途中の保存');
      const result = loadWorld(store); check(result.world && !result.error, '食事途中の読込'); return result.world;
    };
    function fixture(x = 15, facing = 'back', covered = false) {
      const world = createWorld({ seed: '食事の向きと実の読み取り', season: 'spring' });
      world.tick = 601; world.weather = 'sunny'; world.weatherTicks = 1000;
      for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, shade: 0, puddle: 0 });
      world.bushes = []; world.flowers = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
      world.trees = covered ? world.trees.slice(0, 2) : [];
      world.trees.forEach((tree, i) => Object.assign(tree, { x, y: 14 + i, vitality: 1 }));
      check(!covered || world.trees.length === 2, '前景2本の確認が空振りしない');
      Object.assign(world.character, { x, y: 13, previousX: x, previousY: 14, facing,
        action: 'eat', intent: 'carry', target: { x, y: 13 }, path: [], actionTicks: 12,
        carrying: 'fruit', carryingFrom: { x, y: 14 }, materialKind: null,
        hunger: 60, energy: 80, light: 80, moveCooldown: 0 });
      check(validateWorld(world).ok, '制御保存が有効');
      return world;
    }
    for (const compact of [false, true]) {
      const size = compact ? 'compact' : 'normal', tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas'), renderer = createRenderer(canvas, { compact });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const frames = [];
      const rounding = { size, comparisons: 0, pixels: 0 }; precision.push(rounding);
      // 旧rendererでも初回読取時に半透明の足元影だけRGBが1違う。影の外とalphaは厳密に比較する。
      const sameScene = (a, b, world, pose = null) => {
        if (a.length !== b.length) return false;
        const position = pose ?? world.character;
        const cx = 24 + Math.round((position.x + .5) * tile), cy = 44 + Math.round((position.y + .8) * tile);
        let rounded = 0;
        for (let p = 0; p < a.length; p += 4) {
          if (a[p + 3] !== b[p + 3]) return false;
          if (a[p] === b[p] && a[p + 1] === b[p + 1] && a[p + 2] === b[p + 2]) continue;
          const x = p / 4 % canvas.width, y = Math.floor(p / 4 / canvas.width);
          if (Math.abs(x - cx) > 15 || y < cy - 4 || y > cy + 2
            || [0, 1, 2].some(channel => Math.abs(a[p + channel] - b[p + channel]) > 1)) return false;
          rounded++;
        }
        if (rounded) { rounding.comparisons++; rounding.pixels += rounded; }
        return true;
      };
      const render = (world, time = 0, pose = null) => {
        const before = JSON.stringify(world); renderer.render(world, time, pose);
        check(JSON.stringify(world) === before, `${size}: 世界/乱数不変`);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      for (const [x, facing, covered, expected] of [
        [15, 'back', false, 'right'], [25, 'back', false, 'left'],
        [0, 'back', false, 'right'], [WIDTH - 1, 'back', false, 'left'],
        [15, 'back', true, 'right'], [25, 'back', true, 'left'],
        [15, 'front', true, 'front'], [15, 'left', true, 'left'], [15, 'right', true, 'right'],
      ]) {
        const world = fixture(x, facing, covered), before = JSON.stringify(world);
        const actual = render(world), repeated = render(world);
        check(sameScene(actual, repeated, world), `${size}/${x}/${facing}/${covered}: 即時再描画`);
        const reference = structuredClone(world); reference.character.facing = expected;
        check(sameScene(actual, render(reference), world), `${size}/${x}/${facing}/${covered}: 本体と透過マスクが同じ向き`);
        const restored = resume(world);
        check(JSON.stringify(restored) === before && sameScene(actual, render(restored), world), `${size}/${x}/${facing}: 保存再開`);
        render(fixture(8, 'front'));
        check(sameScene(actual, render(world), world), `${size}/${x}/${facing}: 別世界からの復帰`);
        frames.push({ pixels: actual, x, label: `${facing} > ${expected} ${covered ? 'covered' : 'clear'}` });
        checks.push({ size, x, facing, covered, expected });
      }
      // 装飾時計だけを変えて口の開閉が読める。実を持つ位置/姿勢は変わらない。
      const eating = fixture();
      const actor = document.createElement('canvas'); actor.width = 64; actor.height = 64;
      const ac = actor.getContext('2d', { willReadFrequently: true });
      const mouth = time => {
        ac.clearRect(0, 0, 64, 64);
        drawPikarin(ac, 32, 48, { ...eating.character, ...mealPose(eating), moving: false, visualTime: time });
        return ac.getImageData(0, 0, 64, 64).data;
      };
      check(!equal(mouth(0), mouth(300)), `${size}: 地面の揺れと独立した横顔の咀嚼2相`);
      const open = render(eating, 300);
      frames.push({ pixels: open, x: 15, label: 'eat open mouth' });
      // 最後の一歩の途中は背面で運び、補間終了後だけ食事の横顔になる。
      for (const speed of [.5, 1, 2]) {
        const world = fixture(); world.config.speed = speed; world.character.y = 14;
        world.character.target = { x: 15, y: 13 }; world.character.action = 'carry';
        world.character.path = [{ x: 15, y: 13 }];
        const motion = createCharacterMotion(); motion.sample(world, 0);
        Object.assign(world.character, { y: 13, action: 'eat', path: [], actionTicks: 0, moveCooldown: 2 }); world.tick++;
        const moving = motion.sample(world, 10), halfway = motion.sample(world, 10 + 375 / speed);
        check(moving.moving && halfway.moving && halfway.facing === 'back', `${size}/${speed}: 到着前の進行方向`);
        const reference = structuredClone(world); reference.character.action = 'carry';
        check(sameScene(render(world, 300, halfway), render(reference, 300, halfway), world, halfway), `${size}/${speed}: 到着前は実運搬`);
        const arrived = motion.sample(world, 10 + 750 / speed);
        check(!arrived.moving && sameScene(render(world, 0, arrived), render(world), world), `${size}/${speed}: 到着で食事姿勢`);
        const reduced = motion.sample(world, 1100, true);
        check(!reduced.moving && sameScene(render(world, 0, reduced), render(world), world), `${size}/${speed}: 動き低減も実食事`);
      }
      // 本来の完了処理で所持が消えた直後、顔向けも解除される。
      const ending = fixture(); ending.character.actionTicks = 23;
      const meals = ending.stats.meals; stepWorld(ending);
      check(ending.stats.meals === meals + 1 && ending.character.carrying === null && mealPose(ending) === null,
        `${size}: 実食事の完了で姿勢/所持解除`);
      check(sameScene(render(ending), render(resume(ending)), ending), `${size}: 完了直後の再開`);
      const gallery = document.createElement('canvas'); gallery.width = 768; gallery.height = Math.ceil(frames.length / 4) * 190;
      const g = gallery.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#eef0e4'; g.fillRect(0, 0, gallery.width, gallery.height); g.font = '12px sans-serif';
      for (const [i, frame] of frames.entries()) {
        ctx.putImageData(new ImageData(frame.pixels, canvas.width, canvas.height), 0, 0);
        const x = i % 4 * 192, y = Math.floor(i / 4) * 190;
        g.fillStyle = '#39442c'; g.fillText(`${size} ${frame.label}`, x + 3, y + 16);
        const sx = Math.max(0, Math.min(canvas.width - 64, 24 + Math.round((frame.x + .5) * tile) - 32));
        const sy = 44 + Math.round(13.8 * tile) - 46;
        g.drawImage(canvas, sx, sy, 64, 54, x, y + 24, 192, 162);
      }
      scenes.push({ name: `meal-pose-${size}`, data: gallery.toDataURL() });
    }
    return { failures, checks, scenes, precision };
  });
  await mkdir(output, { recursive: true });
  for (const scene of facts.scenes) await writeFile(resolve(output, `${scene.name}.png`), Buffer.from(scene.data.split(',')[1], 'base64'));
  const result = { ...facts, scenes: facts.scenes.map(scene => scene.name) };
  await writeFile(resolve(output, 'meal-pose-results.json'), JSON.stringify(result, null, 2));
  assert.deepEqual(facts.failures, [], facts.failures.join('\n'));
  return result;
}
