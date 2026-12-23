import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { actorName } from '../../src/simulation/actors.js';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { savedWorld } from './saved-garden.mjs';
import { waitUntil } from '../support/wait-until.js';

export async function overlapCase(isolatedPage, output) {
  // 昼の開けた庭で、左端の同じマスに成体4匹、寝床で成体2匹の間に幼体を置く。
  const world = createWorld();
  world.tick = 600;
  world.trees = [];
  world.bushes = [];
  world.character.x = 0;
  for (const x of [0, 0, 0, world.nest.x - 1, world.nest.x + 1, world.nest.x]) {
    const actor = structuredClone(world.characters[0]);
    actor.id = world.population.nextId++;
    actor.character.x = x;
    world.characters.push(actor);
  }
  world.characters.at(-1).ageTicks = 0;
  const checks = [];
  {
    const width = 1280;
    const { page, context } = await isolatedPage({ width, height: 800 });
    try {
      const { image, ...result } = await page.evaluate(async w => {
        const { gardenSceneLayout, gardenPoint } = await import('/src/rendering/scene-layout.js');
        const { createRenderer } = await import('/src/rendering/renderer.js');
        const before = JSON.stringify(w);
        const layout = gardenSceneLayout(w);
        const canvas = document.createElement('canvas');
        const renderer = createRenderer(canvas);
        const ctx = canvas.getContext('2d');
        const pixels = (source, scene = layout) => {
          renderer.render(source, 0, null, { layout: scene });
          return new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
        };
        const base = pixels(w), image = canvas.toDataURL();
        const rect = { left: 0, top: 0, width: canvas.width, height: canvas.height };
        // 1匹ずつ体色だけを変え、実際に見えているその子の画素をクリックできるか確かめる。
        const visible = w.characters.map(({ id }, i) => {
          const variant = structuredClone(w);
          variant.characters[i].traits.hue = 1;
          const tinted = pixels(variant);
          let count = 0;
          for (let p = 0; p < base.length; p++) {
            if (base[p] === tinted[p]) continue;
            const x = p % canvas.width, y = Math.floor(p / canvas.width);
            if (gardenPoint(layout, rect, x + 0.5, y + 0.5).actorIds?.includes(id)) count++;
          }
          return count;
        });
        // 主役のすぐ下で別々の高さにいる2匹。IDを交換しても足元順と描画結果は変わらない。
        const crossing = structuredClone(w);
        crossing.characters.length = 3;
        crossing.characters.forEach(({ character, traits }, i) => {
          Object.assign(character, { x: 10 + i, y: [10, 12, 11][i], action: 'gather' });
          traits.hue = i / 2;
        });
        const drawCrossing = () => pixels(crossing, gardenSceneLayout(crossing));
        const first = drawCrossing();
        const [, front, back] = crossing.characters;
        [front.id, back.id] = [back.id, front.id];
        const second = drawCrossing();
        // 右端から中央へ追従を変えても、左端と中央の重なり方は同じ。
        const poses = new Map([[1, { x: 8, y: 8 }], [2, { x: 5, y: 9 }], [3, { x: 7, y: 10 }]]);
        for (const actor of crossing.characters) actor.character.action = 'idle';
        const right = gardenSceneLayout(crossing, { poses, actorId: 1 });
        const middle = gardenSceneLayout(crossing, { poses, actorId: 3 });
        const a = pixels(crossing, right), b = pixels(crossing, middle);
        const chain = a.every((v, i) => i % canvas.width >= right.characterBounds.left || v === b[i]);

        // 体色を変えて仲間の実画素を取り出し、地物単独の画素と重なるところだけを比べる。
        const pair = structuredClone(w);
        pair.characters.length = 2;
        pair.flowers = [];
        const [watcher, walker] = pair.characters;
        Object.assign(watcher.character, { x: 10, y: 10 });
        const empty = { ...pair, character: null, characters: [], social: null };
        const landscape = gardenSceneLayout(empty);
        const ground = pixels(empty, landscape);
        const depth = {};
        function checkDepth(label, x, y, objects, walkerInFront, moving = false) {
          const poses = new Map([[walker.id, { x, y, moving, facing: 'right' }]]);
          const scene = gardenSceneLayout(pair, { poses });
          walker.traits.hue = 1;
          const tinted = pixels(pair, scene);
          walker.traits.hue = 0;
          const actors = pixels(pair, scene);
          const terrain = pixels({ ...empty, ...objects }, landscape);
          const together = pixels({ ...pair, ...objects }, scene);
          const expected = walkerInFront ? actors : terrain;
          let overlap = 0, wrong = 0;
          for (let p = 0; p < actors.length; p++) {
            if (actors[p] === tinted[p] || terrain[p] === ground[p] || actors[p] === terrain[p]) continue;
            overlap++;
            if (together[p] !== expected[p]) wrong++;
          }
          depth[label] = { overlap, wrong };
        }
        checkDepth('主役と仲間の間の木', 10, 12, { trees: [{ x: 11, y: 11, shape: 5417, growth: 1 }] }, true);
        checkDepth('主役をよけて木の手前へ', 10, 10, { trees: [{ x: 10, y: 11, shape: 5417, growth: 1 }] }, true, true);
        const bloom = { flowers: [{ id: 1, x: 12, y: 12, phase: 'bloom', progress: .5 }] };
        checkDepth('小花の奥', 12, 11.8, bloom, false);
        checkDepth('小花の手前', 12, 12.2, bloom, true);

        // 木と茂みの両方がかかる仲間の体色を、追従の切り替え前後で比べる。
        Object.assign(walker.character, { x: 4, y: 10 });
        const trees = [{ x: 4, y: 13, shape: 5417, growth: 1 }];
        const bushes = [{ x: 4, y: 11, growth: 1, vitality: 1 }];
        const tree = pixels({ ...empty, trees }, landscape), bush = pixels({ ...empty, bushes }, landscape);
        const scene = gardenSceneLayout(pair);
        const shaded = { ...pair, trees, bushes };
        walker.traits.hue = 0;
        const clear = pixels(pair, scene), under = pixels(shaded, scene);
        const followed = pixels(shaded, gardenSceneLayout(pair, { actorId: walker.id }));
        walker.traits.hue = 1;
        const tinted = pixels(pair, scene), underTinted = pixels(shaded, scene);
        const blue = pixel => (pixel >>> 16) & 255;
        let overlap = 0, wrong = 0;
        for (let p = 0; p < clear.length; p++) {
          const difference = blue(tinted[p]) - blue(clear[p]);
          if (difference < 40 || tree[p] === ground[p] || bush[p] === ground[p]) continue;
          overlap++;
          const retained = (blue(underTinted[p]) - blue(under[p])) / difference;
          if (retained < .6 || retained >= 1 || under[p] !== followed[p]) wrong++;
        }
        depth['木と茂みの奥の仲間の体色と追従切り替え'] = { overlap, wrong };
        return { image, visible, chain, depth, sameDepth: first.every((v, i) => v === second[i]),
          unchanged: JSON.stringify(w) === before };
      }, world);
      await writeFile(resolve(output, `overlap-${width}.png`), Buffer.from(image.split(',')[1], 'base64'));
      checks.push({ width, ...result });
    } finally { await context.close(); }
  }
  const failures = checks.flatMap(({ width, depth }) => Object.entries(depth)
    .filter(([, { overlap, wrong }]) => !overlap || wrong)
    .map(([label, { overlap, wrong }]) => `${width}px ${label}で前後が違う画素 ${wrong}/${overlap}`));
  assert.deepEqual(failures, [], '仲間と地物の足元順');
  for (const { width, visible, chain, sameDepth, unchanged } of checks) {
    assert(unchanged, `${width}pxの描画で世界・乱数を変更しない`);
    assert(sameDepth, `${width}pxで仲間の前後関係を足元の高さで決める`);
    assert(chain, `${width}pxで3匹が連なっても仲間の前後を逆転させない`);
    assert(visible.every(count => count > 0), `${width}pxで各自の体色が見え、クリックできること ${visible}`);
  }
  return checks;
}

async function splitCase(isolatedPage, screenshot) {
  const world = createWorld();
  // 標準の庭で二人が材料を運び終え、最初に独立した瞬間を表示する。
  while (world.groups.length < 2 && world.tick < 6 * TICKS_PER_DAY) stepWorld(world);
  assert.equal(world.nests.length, 2);
  assert.equal(world.characters.length, 4);
  assert.deepEqual(validateWorld(world), { ok: true });
  const { page, context } = await isolatedPage({ width: 1280, height: 800 }, { world, reducedMotion: 'reduce' });
  try {
    await page.locator('#companions').click();
    assert.equal(await page.locator('.group-title').count(), 2);
    await page.locator('#close-sheet').click();
    await page.locator('#overview').click();
    await page.locator('[data-layer="groups"]').click();
    assert.match(await page.locator('#group-key').textContent(), /2群れ · 4匹/);
    await screenshot(page, 'split-map-1280');
    const target = world.characters.find(a => a.groupId === world.groups[1].id);
    const point = await page.evaluate(async ({ world, id }) => {
      const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
      const layout = gardenSceneLayout(world);
      const box = document.getElementById('garden').getBoundingClientRect();
      const { point, scale } = layout.figures.find(actor => actor.id === id);
      return { x: box.x + (layout.offsetX + point.x) * box.width / layout.pixelWidth,
        y: box.y + (layout.offsetY + point.y - 20 * scale) * box.height / layout.pixelHeight };
    }, { world, id: target.id });
    await page.mouse.click(point.x, point.y);
    if (await page.locator('.companion').count()) await page.locator('[data-actor="' + target.id + '"]').click();
    assert.equal(await page.locator('#sheet-title').textContent(), actorName(target.id));
    assert.match(await page.locator('#sheet-content').textContent(), /群れ 2/);
    await screenshot(page, 'split-child-1280');
  } finally { await context.close(); }
}

export async function householdCase(isolatedPage, screenshot) {
  const world = createWorld();
  for (let day = 0; day < 7 && world.characters.length < 3; day++) stepWorld(world, TICKS_PER_DAY);
  const child = world.characters.find(actor => actor.parents.length === 2);
  assert(child, '親子のいる庭');
  // 誕生の朝、親子が寝床のすぐそばでひなたぼっこしているところ。
  stepWorld(world, 24);
  assert.deepEqual(validateWorld(world), { ok: true });
  const checks = [];
  {
    const width = 1280;
    const { page, context } = await isolatedPage({ width, height: 800 }, { world, reducedMotion: 'reduce' });
    try {
      const click = selector => page.locator(selector).click();
      await click('#pause');
      const saved = await savedWorld(page);
      const figures = await page.evaluate(async ({ w, id }) => {
        const { gardenSceneLayout, gardenPoint } = await import('/src/rendering/scene-layout.js');
        const { createRenderer } = await import('/src/rendering/renderer.js');
        const { drawPikarin, loadPikarinSprites } = await import('/src/rendering/pikarin.js');
        await loadPikarinSprites();
        const portrait = hue => {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 48;
          const ctx = canvas.getContext('2d');
          drawPikarin(ctx, 24, 44, { hue });
          return ctx.getImageData(0, 0, 48, 48).data;
        };
        const honey = portrait(0), lemon = portrait(1);
        let coat = 0;
        for (let i = 0; i < honey.length; i += 4) {
          if (honey[i + 3] !== lemon[i + 3]) throw new Error('体色でシルエットが変わる');
          if (honey[i + 1] !== lemon[i + 1] && honey[i + 3] === 255) coat++;
        }
        if (coat < 100) throw new Error('遺伝した黄色の違いが体に表れない');
        const before = JSON.stringify(w);
        const canvas = document.createElement('canvas');
        const renderer = createRenderer(canvas);
        const layout = gardenSceneLayout(w, { actorId: id });
        renderer.render(w, 1000, null, { layout });
        const actual = canvas.toDataURL();
        for (const resident of w.characters.slice(1)) {
          const copy = structuredClone(w);
          copy.characters.find(a => a.id === resident.id).traits.appearance.cheek = 'peach';
          renderer.render(copy, 1000, null, { layout });
          if (canvas.toDataURL() === actual) throw new Error(resident.id + '号の頬色が庭に表れない');
        }
        renderer.render(w, 1000, null, { layout });
        if (canvas.toDataURL() !== actual) throw new Error('親子の姿が再描画で変わる');
        const actor = layout.figures.find(item => item.focused);
        const point = gardenPoint(layout, { left: 0, top: 0, width: canvas.width, height: canvas.height },
          actor.point.x + layout.offsetX, actor.point.y + layout.offsetY - 10);
        return { unchanged: JSON.stringify(w) === before, scale: actor.scale,
          selected: point.actorIds[0], count: layout.figures.length };
      }, { w: saved, id: child.id });
      assert(figures.unchanged && figures.scale < 1 && figures.selected === child.id, JSON.stringify({ width, ...figures }));
      assert.equal(figures.count, world.characters.length);
      await click('#companions');
      assert.equal(await page.locator('.companion').count(), world.characters.length);
      await screenshot(page, 'companions-' + width);
      await click('[data-actor="' + child.id + '"]');
      assert.equal(await page.locator('#sheet-title').textContent(), actorName(child.id));
      assert((await page.locator('#current-action').textContent()).includes(actorName(child.id)));
      assert((await page.locator('#garden').getAttribute('aria-label')).includes(actorName(child.id) + 'は'));
      await page.getByRole('button', { name: '家系図', exact: true }).click();
      for (const parentId of child.parents) {
        assert((await page.locator('.kin-tree').textContent()).includes(actorName(parentId)));
      }
      await screenshot(page, 'family-tree-' + width);
      const tree = page.locator('.kin-tree');
      await tree.getByText('生まれ持った特徴').click();
      assert.deepEqual((await tree.locator('.traits dd').allTextContents()).slice(0, 3),
        ['たんぽぽ色', 'さんご色（2号ゆずり）', '標準（1号ゆずり）']);
      assert.equal(await tree.locator('.coat-color').evaluate(el => getComputedStyle(el).backgroundColor),
        'rgb(255, 222, 105)');
      await click('#close-sheet');
      await click('#overview');
      await click('[data-layer="groups"]');
      assert(await page.locator('#group-key').isVisible());
      const key = await page.locator('#group-key').boundingBox();
      const message = await page.locator('#message').boundingBox();
      assert(!message || message.y >= key.y + key.height, '凡例に停止中のメッセージが重ならない');
      await screenshot(page, 'group-map-' + width);
      await click('#overview');
      await click('#companions');
      await click('[data-actor="' + child.id + '"]');
      await page.getByRole('button', { name: 'なでる', exact: true }).click();
      await waitUntil(async () => (await savedWorld(page)).progress.queue.length === 1, '対象付きの予約を保存');
      const after = await savedWorld(page);
      assert.equal(after.progress.queue[0].op.actorId, child.id);
      for (const key of ['rngState', 'characters', 'groups', 'nests', 'population', 'tick']) {
        assert.deepEqual(after[key], saved[key], '停止中の選択と閲覧で変更しない ' + key);
      }
      checks.push({ width, ...figures });
    } finally { await context.close(); }
  }
  await splitCase(isolatedPage, screenshot);
  const lastDay = structuredClone(world);
  const oldest = lastDay.characters[0];
  oldest.ageTicks = oldest.lifespan - 1;
  const active = await isolatedPage({ width: 1280, height: 800 }, { world: lastDay });
  try {
    await active.page.clock.runFor(500);
    const caption = await active.page.locator('#current-action').textContent();
    assert(caption.includes(actorName(child.id)), '観察していた親の死後は家族の子へ追従');
    await screenshot(active.page, 'follow-after-farewell');
  } finally { await active.context.close(); }
  for (const actor of world.characters) actor.ageTicks = actor.lifespan - 1;
  stepWorld(world);
  assert.equal(world.characters.length, 0);
  assert.deepEqual(validateWorld(world), { ok: true });
  const { page, context } = await isolatedPage({ width: 1280, height: 800 }, { world });
  try {
    assert(await page.locator('#map-layers').isVisible());
    await page.locator('#overview').click();
    assert(await page.locator('#home').isDisabled(), '住人がいない間は寝床を選べない');
    await page.locator('#memories').click();
    await page.getByRole('button', { name: '家系図', exact: true }).click();
    assert.match(await page.locator('.kin-tree').textContent(), /光に還った/);
    await screenshot(page, 'empty-garden');
  } finally { await context.close(); }
  return checks;
}
