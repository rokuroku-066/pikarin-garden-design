import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';

export async function reflectionCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  Object.assign(world.character, { x: 25, y: 5, previousX: 25, previousY: 5 });
  world.tick = 720;
  world.weather = 'sunny';
  const compact = width < 384;
  const { page, context } = await isolatedPage({ width, height: 800 },
    { world, reducedMotion: compact ? 'reduce' : 'no-preference' });
  try {
    await screenshot(page, 'reflection-' + width);
    const facts = await page.evaluate(async ({ world, compact }) => {
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { gardenSceneLayout, gardenPoint } = await import('/src/rendering/scene-layout.js');
      const scene = gardenSceneLayout(world, { compact });
      const { offsetX, offsetY, tile, characterPoint } = scene;
      const rect = document.getElementById('garden').getBoundingClientRect();
      const scale = rect.width / scene.pixelWidth;
      const x = rect.left + (offsetX + characterPoint.x) * scale;
      const y = rect.top + (offsetY + characterPoint.y + 20) * scale;
      const caption = document.querySelector('#current-action').getBoundingClientRect();
      const hit = gardenPoint(scene, rect, x, y);
      const canvas = document.createElement('canvas'), renderer = createRenderer(canvas, { compact });
      const ctx = canvas.getContext('2d');
      const draw = (w, time = 0) => {
        const before = JSON.stringify(w);
        renderer.render(w, time);
        if (before !== JSON.stringify(w)) throw Error('描画で世界や乱数が変化');
        return new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
      };
      // 視線だけを変え、足元より手前で変わった画素を集める。余白や草地には映らない。
      const turn = (w, time, actor = w.characters[0]) => {
        const front = draw(w, time);
        actor.character.facing = 'back';
        const back = draw(w, time);
        actor.character.facing = 'front';
        const changed = [];
        for (let i = (offsetY + (actor.character.y + 1) * tile) * canvas.width; i < front.length; i++) {
          if (front[i] === back[i]) continue;
          const tx = Math.floor((i % canvas.width - offsetX) / tile);
          const ty = Math.floor((Math.floor(i / canvas.width) - offsetY) / tile);
          if (tx < 0 || tx >= w.width || w.tiles[ty * w.width + tx]?.terrain !== 'water') {
            throw Error('岸や余白に姿が映った');
          }
          changed.push(i);
        }
        return changed;
      };
      const still = draw(world);
      const here = turn(world, 0);
      const early = new Set(turn(world, 200));
      const wave = turn(world, 1200).filter(i => !early.has(i)).length;
      const away = structuredClone(world);
      away.character.x = 5;
      const dry = turn(away, 0).length;
      // 右端に池を広げ、並んだ子のどちらの向きも雨の水面に出ることを確かめる。
      const edge = structuredClone(world);
      edge.weather = 'rain';
      edge.character.x = edge.width - 1;
      for (let y = 6; y < 13; y++) for (let x = edge.width - 10; x < edge.width; x++) {
        edge.tiles[y * edge.width + x].terrain = 'water';
      }
      const child = structuredClone(edge.characters[0]);
      child.ageTicks = 0;
      child.id++;
      edge.characters.push(child);
      const pair = edge.characters.map(a => turn(edge, 1200, a).length);
      const replay = draw(structuredClone(world)).filter((p, i) => p !== still[i]).length;
      return { here: here.length, dry, wave, pair, replay, hit: hit.actor, visible: y < caption.top };
    }, { world, compact });
    assert.ok(facts.visible && !facts.hit, '字幕は水面を覆わず、映った姿にタップ判定はない');
    assert.ok(facts.here > 0 && facts.wave > 0 && facts.pair.every(n => n > 0), JSON.stringify(facts));
    assert.equal(facts.dry, 0);
    assert.equal(facts.replay, 0);
    return facts;
  } finally {
    await context.close();
  }
}
