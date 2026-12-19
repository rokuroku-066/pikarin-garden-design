import { heldTreasure } from '../character/treasures.js';
import { paintPixels } from './pixels.js';

// 中心が基準の9×9ドット。手元・寝床・思い出帳で同じ形と色を使う。
const ICONS = {
  stone: {
    colors: { o: '#365364', s: '#4c839e', m: '#86d5e1', h: '#f7ffff', l: '#b1f1ef' },
    pixels: [
      '.........',
      '...ooo...',
      '..ohllo..',
      '.ohhlmmo.',
      'olllmmmso',
      'ommmmsslo',
      '.osssmso.',
      '..ooooo..',
      '.........',
    ],
  },
  leaf: {
    colors: { o: '#365537', s: '#65a245', m: '#a7d74b', h: '#f0fa8c' },
    pixels: [
      '.....oooo',
      '...oommho',
      '..omhhmso',
      '.ommhhsso',
      '.ohhhmso.',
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
      'ohmmmmmo.',
      'ommhmmso.',
      '.ommmsso.',
      '..omsoo..',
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

const shelf = [' bhhhhhlllld ', 'blldllllldddb', ' bddlbddlldb ', '  bbbbbbbbb  '];
const wood = { b: '#68432e', h: '#ffe09a', l: '#da9952', d: '#a0643f' };
const positions = [-16, 16, 0];

// 置き場所を今の寝床に結びつける。手に取った品の台は空けておく。
export function drawTreasureShelf(ctx, world, tile) {
  const { nest, treasures } = world;
  if (!treasures?.items.length) return;
  const x = Math.round((nest.x + 0.5) * tile), y = Math.round((nest.y + 0.7) * tile);
  for (let index = 0; index < treasures.items.length; index++) {
    const item = treasures.items[index], px = x + positions[index];
    paintPixels(ctx, shelf, wood, px - 6, y + 4);
    if (treasures.viewing?.kind !== item.kind) drawTreasure(ctx, item, px, y + 1);
  }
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
