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
      renderer.render(world, gardenSceneLayout(world), view, 1280, 720, 1400);
      if (before !== JSON.stringify(world) || gl.getError()) throw new Error(name + ' の描画で状態が変わりました。');
      results.push([name, canvas.toDataURL().split(',')[1]]);
    }
    const day = createWorld();
    while (day.tick < 180) stepWorld(day);
    capture('morning', day, {});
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
    renderer.dispose();
    return results;
  });
  for (const [name, data] of report) {
    await writeFile(output + '/' + name + '.png', Buffer.from(data, 'base64'));
  }
}
