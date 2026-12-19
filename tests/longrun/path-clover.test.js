import test from 'node:test';
import assert from 'node:assert/strict';
import { DAYS_PER_SEASON, SEASONS, TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { cloverExclusions, pathClover, PATH_WEAR } from '../../src/rendering/path-clover.js';
import { hash, seedNumber } from '../../src/rendering/renderer.js';
import { loadWorld, saveWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

const days = DAYS_PER_SEASON * SEASONS.length;

function cloverMap(world) {
  const seed = seedNumber(world.config.seed);
  const reserved = cloverExclusions(world);
  return world.tiles.map((tile, i) => reserved.has(i) ? null : pathClover(tile,
    hash(i % world.width, Math.floor(i / world.width), seed)));
}

for (const climate of ['mild', 'dry', 'wet']) {
  test(`シロツメクサが現れる場所と道に戻る場所を1年間観測する: ${climate}`, context => {
    const world = createWorld({ climate });
    const leaves = [], blooms = [], changed = [], backToPath = [];
    const sites = new Set();
    let previous = cloverMap(world);
    assert.ok(previous.every(item => item === null), '通行前の草地には生えない');
    for (let day = 1; day <= days; day++) {
      stepWorld(world, TICKS_PER_DAY);
      const before = JSON.stringify(world);
      const current = cloverMap(world);
      assert.deepEqual(cloverMap(world), current, '同じ朝の描き直しで位置や姿が変わらない');
      assert.equal(JSON.stringify(world), before, '地面の描画判定で訪問記録・世界・乱数を変えない');
      if (day % DAYS_PER_SEASON === 0) {
        const storage = memoryStorage();
        assert.deepEqual(saveWorld(world, storage), { ok: true });
        const loaded = loadWorld(storage);
        assert.equal(loaded.error, null);
        assert.deepEqual(cloverMap(loaded.world), current, '保存再開後も同じ場所に同じ姿で現れる');
      }

      // 開花中も葉のある1マス。開花だけの変化は場所の入れ替わりに含めない。
      let green = 0, white = 0, turnover = 0, trampled = 0;
      for (const [i, item] of current.entries()) {
        const tile = world.tiles[i];
        if (item) {
          assert.ok(tile.terrain === 'land' && !tile.stone && tile.grass > 0
            && tile.visits > 1 && tile.wear > 0 && tile.wear <= PATH_WEAR);
          sites.add(i);
          green++;
          if (item.bloom) white++;
        }
        if (Boolean(previous[i]) !== Boolean(item)) turnover++;
        if (previous[i] && tile.wear > PATH_WEAR) trampled++;
      }
      leaves.push(green);
      blooms.push(white);
      changed.push(turnover);
      backToPath.push(trampled);
      previous = current;
    }
    const peak = Math.max(...leaves), peakBloom = Math.max(...blooms);
    context.diagnostic(JSON.stringify({ climate, days, leaves, blooms, peak, peakBloom,
      sites: sites.size, changed, backToPath }));
    assert.ok(peakBloom > 0, '白い花が見える朝がある');
    assert.ok(sites.size > peak, '季節を通じて同じ場所に固定されない');
    assert.ok(backToPath.some(count => count > 0), '前日に葉があった場所に土の道が戻る');
  });
}
