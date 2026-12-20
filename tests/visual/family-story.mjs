import assert from 'node:assert/strict';
import { validateWorld } from '../../src/persistence/storage.js';
import { storyGarden } from '../support/story-garden.js';
import { savedWorld } from './saved-garden.mjs';

export async function familyStoryCase(isolatedPage, screenshot, width) {
  const { world, previous } = storyGarden();
  assert.deepEqual(validateWorld(world), { ok: true });
  const compact = width < 384;
  const { context, page } = await isolatedPage({ width, height: 800 }, { world, hasTouch: compact });
  try {
    const press = locator => compact ? locator.tap() : locator.click();
    const content = page.locator('#sheet-content');
    const fits = async () => assert(await content.evaluate(el => el.scrollWidth <= el.clientWidth));
    const choose = name => press(content.getByRole('button', { name, exact: true }));
    const before = await savedWorld(page);
    await press(page.locator('#companions'));
    await press(content.locator('[data-actor="3"]'));
    await choose('家系図');
    await choose('この子の物語');
    const album = content.locator('.story-album');
    const kinds = await album.locator('article').evaluateAll(nodes => nodes.map(node => node.dataset.story));
    assert.deepEqual(kinds, ['inherit', 'flower', 'grown', 'birth']);
    const habit = album.locator('[data-story="inherit"]');
    assert.match(await habit.textContent(), /24日目に見た → 25日目に覚えた/);
    assert.equal(await album.locator('.flower-pair canvas').count(), 2);
    await habit.scrollIntoViewIfNeeded();
    await fits();
    await screenshot(page, 'family-story-' + width);
    await press(habit.getByRole('button', { name: '1号の家系図' }));
    assert.match(await content.locator('.kin-name').textContent(), /ぴかりん1号/);
    await choose('家族の物語');
    await press(content.getByRole('button', { name: /^覚えた場所/ }));
    assert(await content.isHidden());
    await press(page.locator('#memories'));
    await choose('季節の一枚');
    await content.getByText('去年の写真を読み込めません。').waitFor();
    await choose('家族の物語');
    // 通常の季節写真を生成し、隔離したDBに入れる。前年のデータを持たないときとの違いも確認。
    await page.evaluate(async previous => {
      const { createPhotographer } = await import('/src/ui/backup.js');
      const { openGardenDatabase, transact } = await import('/src/persistence/database.js');
      const db = await openGardenDatabase();
      await new Promise((resolve, reject) => {
        const capture = createPhotographer({ async savePhoto(id, blob) {
          await transact(db, ['photos'], 'readwrite', store => { store.put(blob, id); });
          resolve();
          return { ok: true };
        } }, reject);
        capture(previous, previous.records.photos[0]);
      });
      db.close();
    }, previous);
    await choose('季節の一枚');
    const pair = content.locator('.year-pair');
    await pair.waitFor();
    assert.match(await pair.textContent(), /1年目の秋.*2年目の秋/);
    const images = () => pair.locator('canvas').evaluateAll(nodes => nodes.map(canvas => ({
      width: canvas.width, height: canvas.height, data: canvas.toDataURL(),
    })));
    const full = await images();
    assert.notEqual(full[0].data, full[1].data);
    await choose('今の寝床');
    const close = await images();
    assert(close[0].width < full[0].width && close[0].width === close[1].width);
    assert(close[0].height < full[0].height && close[0].height === close[1].height);
    await choose('今を撮り直す');
    assert.deepEqual(await images(), close);
    await fits();
    await pair.scrollIntoViewIfNeeded();
    await screenshot(page, 'year-photos-' + width);
    assert.deepEqual(await savedWorld(page), before);
    return { kinds, crop: [close[0].width, close[0].height] };
  } finally { await context.close(); }
}
