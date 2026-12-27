import { writeFile } from 'node:fs/promises';

// 完成イメージと見比べるために条件を固定する。どの場面も製品と同じ描画経路を使う。
export async function captureGardenViews(page, output) {
  const report = await page.evaluate(async () => {
    const { createGarden3D } = await import('/src/rendering/three/garden.js');
    const { createWorld, stepWorld } = await import('/src/simulation/world.js');
    const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
    const { lightSharingPose } = await import('/src/character/flower-light.js');
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
    const renderer = createGarden3D(canvas, gl);
    const results = [];
    function capture(name, world, view) {
      const before = JSON.stringify(world);
      const projection = renderer.render(world, gardenSceneLayout(world), view, 1280, 720, 1400);
      if (before !== JSON.stringify(world) || gl.getError()) throw new Error(name + ' の描画で状態が変わりました。');
      results.push([name, canvas.toDataURL().split(',')[1]]);
      return projection;
    }
    const day = createWorld();
    while (day.tick < 600 && !(day.character.action === 'gather' && day.character.actionTicks === 4)) stepWorld(day);
    if (day.character.action !== 'gather') throw new Error('朝の採取を確認できません。');
    capture('morning', day, {});

    // 同じ地面と目線で来訪者の手元と殻を比べ、水辺では岸のカエルと鳥、魚を同時に見る。
    for (const kind of ['squirrel', 'snail', 'frog']) {
      const pond = kind === 'frog';
      const world = pond ? createWorld({ season: 'summer', terrain: 'waterside' }) : createWorld();
      world.tick = 630;
      const from = pond ? { x: 18, y: 10 } : { x: 33, y: 14 };
      world.outings.guest = { kind, ...from, from, moved: 620, since: 620 };
      const tour = { shot: { key: 'guest', guestSince: 620 } };
      if (pond) {
        world.coevolution.heron = { x: 19, y: 10, since: 620 };
        world.bird = { phase: 'carry', x: 21.2, y: 10.6, target: { x: 23, y: 11 }, heritage: world.trees[0].heritage };
        capture('pond', world, { watch: true, tour, center: { x: 19.65, y: 10 }, yaw: -.04, pitch: .55, zoom: .95 });
      } else {
        Object.assign(world.character, { x: 35, y: 14, previousX: 35, previousY: 14, facing: 'left' });
        if (kind === 'squirrel') {
          world.landscape.carry = { since: 620, treeId: world.trees[0].id, heritage: world.trees[0].heritage, path: [from] };
          world.butterflies = [{ id: 1, phase: 'wander', x: 31.75, y: 14 }];
        }
        capture(kind, world, { watch: true, tour, zoom: .63, yaw: -.15, pitch: .22 });
      }
    }

    // 時刻と視点をそろえ、背景の色を差し引いて虹の外側から内側への色の順を調べる。
    const sunny = createWorld();
    sunny.tick = 440;
    function rainbowView(start) {
      sunny.seasons.rainbow = start;
      capture(start == null ? 'clear' : 'rainbow', sunny, { watch: true });
      const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return { pixels, photo: renderer.photo(sunny).toDataURL() };
    }
    const rainbow = rainbowView(400), clear = rainbowView(null);
    if (rainbow.photo !== clear.photo) throw new Error('季節写真に虹が映り込んでいます。');
    const { width, height } = canvas;
    // WebGL の原点は左下。下端の字幕付近は左右の裾も含めて変化しない。
    const delta = i => rainbow.pixels[i] - clear.pixels[i];
    for (let i = 0; i < width * Math.floor(height / 4) * 4; i++) {
      if (Math.abs(delta(i)) > 2) throw new Error('画面下部まで虹の色が残っています。');
    }
    let red = false, blue = false;
    for (let y = height - 1; y >= height * 2 / 3; y--) {
      const i = (y * width + Math.floor(width / 2)) * 4;
      if (delta(i) - delta(i + 2) > 8) red = true;
      if (red && delta(i + 2) - delta(i) > 8) blue = true;
    }
    if (!blue) throw new Error('画面上部に赤から青へ移る虹の弧が見えません。');

    const dusk = createWorld();
    dusk.tick = 1386;
    const bud = dusk.flowers.find(item => item.id === 5);
    const x = bud.x - 3, y = bud.y;
    Object.assign(dusk.character, { x, y, previousX: x, previousY: y, action: 'shareLight', intent: 'shareLight',
      actionTicks: 15, facing: 'right', target: { x, y }, path: [], light: 85,
      lightTarget: { id: bud.id, x: bud.x, y: bud.y } });
    if (!lightSharingPose(dusk)) throw new Error('光を分ける条件が成立しません。');
    capture('dusk', dusk, { watch: true });
    const night = createWorld({ season: 'summer', terrain: 'waterside' });
    night.tick = 1660;
    night.character.action = 'sleep';
    night.fireflies = [{ x: 17, y: 14, age: 100, phase: 'glow', id: 1 },
      { x: 12, y: 12, age: 110, phase: 'glow', id: 2 }];
    capture('moon', night, { center: { x: 17, y: 14 }, yaw: .09, pitch: .56, zoom: .92 });
    for (const [name, season, x, y, view] of [
      ['corner', 'spring', 0, 0, {}], ['east-edge', 'winter', 47, 18, { yaw: 0 }],
    ]) {
      const world = createWorld({ season });
      world.tick = 490;
      if (season === 'winter') world.seasons.snow = .84;
      Object.assign(world.character, { x, y, previousX: x, previousY: y });
      const projection = capture(name, world, view);
      const box = projection.characterBounds;
      const hit = projection.pick(box.left + box.width / 2, box.top + box.height / 2);
      if (hit.actorIds?.[0] !== world.characters[0].id) throw new Error(name + ' で主役を選べません。');
      const outside = projection.tileBox({ x: x === 0 ? -3 : world.width + 2, y });
      if (projection.pick((outside.left + outside.right) / 2, (outside.top + outside.bottom) / 2).tile) {
        throw new Error(name + ' で庭の外を選べてしまいます。');
      }
    }
    renderer.dispose();
    return results;
  });
  for (const [name, data] of report) {
    await writeFile(output + '/' + name + '.png', Buffer.from(data, 'base64'));
  }
}
