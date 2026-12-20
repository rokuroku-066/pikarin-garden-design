import test from 'node:test';
import assert from 'node:assert/strict';
import { inheritAppearance } from '../../src/simulation/appearance.js';

const parent = appearance => ({ traits: { appearance } });

test('頬と模様は別々の親、体格はどちらかに似て、一つだけ突然変異した特徴も孫に伝わる', () => {
  const inherited = new Set(), sizes = new Set(), passedOn = new Set();
  for (let i = 0; i < 256; i++) {
    const seed = '家族' + i;
    const first = inheritAppearance(seed, 1), visitor = inheritAppearance(seed, 2);
    assert.deepEqual(first, { cheek: 'apricot', mark: 'plain', size: 'medium' });
    assert.ok(['peach', 'coral', 'honey'].includes(visitor.cheek));
    assert.ok(['dots', 'leaves', 'star'].includes(visitor.mark));
    assert.ok(['small', 'large'].includes(visitor.size));
    const parents = [parent(first), parent(visitor)];
    const child = inheritAppearance(seed, 3, parents);
    const mutations = ['cheek', 'mark', 'size'].filter(key => child[key] !== first[key] && child[key] !== visitor[key]);
    if (!mutations.includes('size')) sizes.add(child.size);
    if (!mutations.length) {
      assert.notEqual(child.cheek === first.cheek, child.mark === first.mark);
      inherited.add(child.cheek === first.cheek ? 'cheek' : 'mark');
    } else {
      assert.equal(mutations.length, 1);
      const key = mutations[0];
      const grandchild = inheritAppearance(seed, 4, [parent(child), parent(first)]);
      if (grandchild[key] === child[key]) passedOn.add(key);
    }
  }
  assert.deepEqual(inherited, new Set(['cheek', 'mark']));
  assert.deepEqual(sizes, new Set(['small', 'medium', 'large']));
  assert.deepEqual(passedOn, new Set(['cheek', 'mark', 'size']));
});
