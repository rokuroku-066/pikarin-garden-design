import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { distance, tileAt, tileIndex } from '../../src/simulation/spatial.js';
import { vegetationMap } from '../../src/simulation/vegetation.js';
import { inheritHeritage } from '../../src/simulation/heritage.js';
import { updateGarden } from '../../src/simulation/ecology.js';
import { treeAppearance } from '../../src/rendering/tree-appearance.js';
import { seasonInfo } from '../../src/simulation/time.js';
import { restoreWorld } from '../../src/persistence/storage.js';

const forms = {
  shore: ['willow', 'zelkova'], grove: ['oak', 'yew'], meadow: ['apple'], dry: ['birch', 'rowan'],
};

test('池の形に沿った水辺と、境界をまたいで続く林・花原・乾いた草地を同じたねから再現する', () => {
  for (const seed of ['ぴかりんの庭', '池を一周', '森の小道']) {
    const garden = terrain => createWorld({ terrain, seed });
    const w = garden('meadow'), sites = vegetationMap(w);
    const forest = garden('grove'), waterside = garden('waterside');
    const area = (world, zone) => vegetationMap(world).filter(s => s.zone === zone).length;
    assert.ok(area(forest, 'grove') > area(w, 'grove'));
    assert.ok(area(waterside, 'shore') > area(w, 'shore'));
    assert.deepEqual(vegetationMap(garden('meadow')), sites);
    for (const zone of Object.keys(forms)) {
      const members = sites.flatMap((s, i) => s.zone === zone ? [i] : []);
      assert.ok(members.length > 0);
      const connected = members.filter(i => {
        const x = i % w.width;
        return [i - w.width, i + w.width, x ? i - 1 : -1, x < w.width - 1 ? i + 1 : -1]
          .filter(j => sites[j]?.zone === zone).length >= 2;
      });
      assert.ok(connected.length > members.length * .9, zone + ' が孤立せず面で続く');
    }
    for (const [i, tile] of w.tiles.entries()) {
      assert.equal(sites[i].zone === 'water', tile.terrain === 'water');
      if (tile.shore) assert.equal(sites[i].zone, 'shore');
    }
  }
});

test('初めの木は林に、茂みは木立の縁に、小花は同じ適性の株の近くに多く育つ', () => {
  for (const terrain of ['meadow', 'grove', 'waterside']) for (const climate of ['mild', 'dry', 'wet']) {
    const w = createWorld({ terrain, climate, seed: '植生-' + climate });
    const sites = vegetationMap(w);
    const zone = p => sites[tileIndex(w, p.x, p.y)].zone;
    const form = tree => treeAppearance(tree, seasonInfo(w)).kind;
    assert.ok(w.trees.filter(t => zone(t) === 'grove').length >= w.trees.length * .4);
    assert.ok(w.trees.some(t => zone(t) === 'shore'));
    for (const tree of w.trees) {
      assert.ok(forms[zone(tree)].includes(form(tree)));
      assert.ok(w.trees.every(other => tree === other || distance(tree, other) >= 4));
      const child = { x: 0, y: 0, heritage: inheritHeritage(w, tree) };
      assert.equal(form(child), form(tree), '別の土地へ移った種も親の系統を保つ');
    }
    assert.ok(w.bushes.every(b => w.trees.some(t => [3, 4].includes(distance(t, b)))));
    for (const p of [...w.bushes, ...w.flowers]) {
      const { moisture } = tileAt(w, p.x, p.y);
      const gaps = [.34, .52, .68].map(value => Math.abs(value - moisture));
      assert.equal(gaps[p.kind], Math.min(...gaps));
    }
    const grouped = w.flowers.filter(f => w.flowers.some(other => other !== f
      && other.kind === f.kind && distance(f, other) <= 3));
    assert.ok(grouped.length > w.flowers.length * .7);
  }
});

test('天気が変わっても土地の乾湿の差が残り、地図の表示と途中再開で位置や乱数を変えない', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const w = createWorld({ seed: '雨と草木', climate });
    const before = structuredClone(w);
    const sites = vegetationMap(w);
    assert.deepEqual(w, before);
    stepWorld(w, 820);
    const moisture = zone => {
      const tiles = w.tiles.filter((_, i) => sites[i].zone === zone);
      return tiles.reduce((sum, t) => sum + t.moisture, 0) / tiles.length;
    };
    assert.ok(moisture('shore') > moisture('grove'));
    assert.ok(moisture('grove') > moisture('meadow'));
    assert.ok(moisture('meadow') > moisture('dry'));
    const { world, error } = restoreWorld(JSON.parse(JSON.stringify(w)));
    assert.equal(error, null);
    assert.deepEqual(vegetationMap(world), sites);
    assert.deepEqual(stepWorld(world, 180), stepWorld(w, 180));
  }
});

test('雨の多い庭で乾いた草地の水が引き、踏み固められた場所では残る', () => {
  const w = createWorld({ climate: 'wet' });
  const sites = vegetationMap(w);
  const dry = sites.findIndex(s => s.zone === 'dry');
  const shore = w.tiles.findIndex(t => t.shore);
  w.trees = [];
  w.weather = 'cloudy';
  for (const tile of w.tiles) Object.assign(tile, { puddle: .6, shade: 0 });
  const path = structuredClone(w);
  path.tiles[dry].wear = 1;
  updateGarden(w);
  updateGarden(path);
  assert.ok(w.tiles[dry].puddle < w.tiles[shore].puddle);
  assert.ok(w.tiles[dry].puddle < path.tiles[dry].puddle);
  assert.deepEqual(w.hydrology, path.hydrology);
});
