import { heldTreasure } from '../character/treasures.js';

// 中心が基準の9×9ドット。手元・寝床・思い出帳で同じ形と色を使う。
const ICONS = {
  stone: {
    colors: { o: '#365364', s: '#5c8fa8', m: '#92d3e1', h: '#f7ffff' },
    pixels: [
      '.........',
      '...ooo...',
      '..ohmmo..',
      '.ohhmmmo.',
      'ohmmmmmso',
      'ommmmmsso',
      '.ossssso.',
      '..ooooo..',
      '.........',
    ],
  },
  leaf: {
    colors: { o: '#365537', s: '#65a245', m: '#a7d74b', h: '#f0fa8c' },
    pixels: [
      '.....oooo',
      '...oommho',
      '..ommhhso',
      '.ommhhsso',
      '.omhhsso.',
      '.ohhsso..',
      '.ohsoo...',
      '.oo......',
      'o........',
    ],
  },
  petal: {
    colors: { o: '#8a4961', s: '#dd7590', m: '#ffb6d8', h: '#fff9ec' },
    pixels: [
      '.oo..oo..',
      'ohhoohmo.',
      'ohmmmhmo.',
      'ommmmmmo.',
      '.ommmmso.',
      '..ommso..',
      '...omso..',
      '....oo...',
      '.........',
    ],
  },
};

export function drawTreasure(ctx, item, x, y) {
  const { colors, pixels } = ICONS[item.kind];
  for (let row = 0; row < pixels.length; row++) {
    for (let column = 0; column < pixels[row].length; column++) {
      const key = pixels[row][column];
      if (key === '.') continue;
      ctx.fillStyle = key === 'm' && item.kind === 'petal' ? item.color ?? colors.m : colors[key];
      ctx.fillRect(x + column - 4, y + row - 4, 1, 1);
    }
  }
}

// 置き場所を今の寝床に結びつける。手に取った品の台は空けておく。
export function drawTreasureShelf(ctx, world, tile) {
  const { nest, treasures } = world;
  if (!treasures?.items.length) return;
  const x = Math.round((nest.x + 0.5) * tile), y = Math.round((nest.y + 0.7) * tile);
  treasures.items.forEach((item, index) => {
    const px = x + [-16, 16, 0][index];
    ctx.fillStyle = '#69462f';
    ctx.fillRect(px - 6, y + 4, 13, 3);
    ctx.fillRect(px - 4, y + 7, 9, 1);
    ctx.fillStyle = '#d4a35c';
    ctx.fillRect(px - 5, y + 4, 11, 2);
    ctx.fillStyle = '#f6d79a';
    ctx.fillRect(px - 5, y + 4, 9, 1);
    if (treasures.viewing?.kind !== item.kind) drawTreasure(ctx, item, px, y + 1);
  });
}

export function drawHeldTreasure(ctx, world, x, y, facing) {
  const item = heldTreasure(world);
  if (!item) return;
  const viewing = world.treasures.viewing;
  const px = Math.round(x) + (facing === 'left' ? -15 : facing === 'right' || facing === 'back' ? 15 : 0);
  const lift = viewing ? Math.min(3, viewing.until - world.tick) : 0;
  const py = Math.round(y) - 11 - lift;
  drawTreasure(ctx, item, px, py);
  if (viewing && Math.floor(world.tick / 3) % 2 === 0) {
    const light = px + (facing === 'left' ? 6 : -6);
    ctx.fillStyle = '#fffbd0';
    ctx.fillRect(light - 1, py - 5, 3, 1);
    ctx.fillRect(light, py - 6, 1, 3);
  }
}
