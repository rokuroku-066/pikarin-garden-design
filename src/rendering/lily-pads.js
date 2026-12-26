import { tileAt } from '../simulation/spatial.js';

const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// すぐ岸のそばか、もう一つ沖まで。入り江でも一つのマスを何度も数えない。
export function lilyPad(world, x, y, hash, foliage, light) {
  const water = tileAt(world, x, y);
  if (water?.terrain !== 'water') return null;
  let shore = null, supply = 0;
  for (const [dx, dy] of directions) {
    const near = tileAt(world, x + dx, y + dy);
    const steps = near?.terrain === 'water' ? 2 : 1;
    const bank = steps === 1 ? near : tileAt(world, x + 2 * dx, y + 2 * dy);
    if (bank?.terrain !== 'land') continue;
    const growth = ((bank.grass + bank.fertility) / 2) * (1 - bank.wear) / steps;
    if (growth > supply) {
      supply = growth;
      shore = bank;
    }
  }
  const vigor = supply * foliage * (1 - water.shade) * (1 + (world.hydrology?.level ?? 0)) / 2;
  const need = hash / 0x100000000;
  if (!(vigor > need)) return null;
  const surplus = 1 - need / vigor;
  const bud = surplus > .5;
  return { size: Math.min(2, Math.floor(3 * surplus)), bud, open: surplus * light > .5, glow: shore.flowerGlow };
}
