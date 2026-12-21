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

export function drawTreasure(ctx, item, x, y, beads = item.beads) {
  const { colors, pixels } = ICONS[item.kind];
  for (let row = 0; row < pixels.length; row++) {
    for (let column = 0; column < pixels[row].length; column++) {
      const key = pixels[row][column];
      if (key === '.') continue;
      ctx.fillStyle = key === 'm' && item.kind === 'petal' ? item.color ?? colors.m : colors[key];
      ctx.fillRect(x + column - 4, y + row - 4, 1, 1);
    }
  }
  // 結んだ玉は下縁に沿わせ、手と重なる左右の外側には広げない。
  if (beads) {
    const left = x - Math.round((beads.length - 1) * 1.5);
    for (const [i, bead] of beads.entries()) {
      const top = beads.length === 3 && i !== 1 ? y + 1 : y + 2;
      paintPixels(ctx, ['ggg', 'hcc', 'oco'],
        { g: '#986032', h: '#ffffcf', c: bead.color, o: '#664328' }, left + 3 * i - 1, top);
    }
  }
}

const shelf = [' bhhhhhlllld ', 'blldllllldddb', ' bddlbddlldb ', '  bbbbbbbbb  '];
const wood = { b: '#68432e', h: '#ffe09a', l: '#da9952', d: '#a0643f' };
const positions = [-16, 16, 0];
const layers = [[0, 0], [-2, -3], [2, -3]];

// 見守る子によらず、同じ家の子たちが持ち帰った品を拾った順に台に置く。
export function shelfContents(world) {
  const owner = world.actor ?? world.characters?.[0];
  const pieces = [];
  for (const actor of world.characters ?? [world]) {
    if (actor.groupId !== owner?.groupId) continue;
    const treasures = actor === owner ? world.treasures : actor.treasures;
    for (const item of treasures?.items ?? []) {
      pieces.push({ item, id: actor.id, held: treasures.viewing?.kind === item.kind });
    }
  }
  pieces.sort((a, b) => a.item.tick - b.item.tick || a.id - b.id);
  const shelves = new Map();
  for (const piece of pieces) {
    const { kind } = piece.item;
    if (!shelves.has(kind)) shelves.set(kind, []);
    if (!piece.held) shelves.get(kind).push(piece);
  }
  const recent = ({ item }) => item.viewedAt ?? item.tick;
  return Array.from(shelves.values(), stack => stack.sort((a, b) => recent(b) - recent(a) || a.id - b.id)
    .slice(0, layers.length).map(piece => piece.item));
}

export function drawTreasureShelf(ctx, world, tile) {
  const { nest } = world;
  if (!nest) return;
  const shelves = shelfContents(world);
  const x = Math.round((nest.x + 0.5) * tile), y = Math.round((nest.y + 0.7) * tile);
  for (const [index, stack] of shelves.entries()) {
    const px = x + positions[index];
    paintPixels(ctx, shelf, wood, px - 6, y + 4);
    for (let i = stack.length - 1; i >= 0; i--) {
      const [dx, dy] = layers[i];
      drawTreasure(ctx, stack[i], px + dx, y + 1 + dy);
    }
  }
}

const viewingLift = world => Math.min(3, world.treasures.viewing.until - world.tick);

export function treasureHands(world) {
  if (!world.treasures?.viewing || world.social?.response || world.personality?.gesture || !heldTreasure(world)) return null;
  return { kind: 'treasure', lift: viewingLift(world) };
}

export function drawHeldTreasure(ctx, world, x, y, facing, wave) {
  const item = heldTreasure(world);
  if (!item) return;
  const viewing = world.treasures.viewing;
  const side = wave ? (wave.right ? -1 : 1)
    : facing === 'left' ? -1 : facing === 'right' || facing === 'back' ? 1 : 0;
  const px = Math.round(x) + 15 * side;
  const lift = viewing ? viewingLift(world) : 0;
  const py = Math.round(y) - 11 - lift;
  drawTreasure(ctx, item, px, py);
  if (viewing && Math.floor(world.tick / 3) % 2 === 0) {
    const light = px + (facing === 'left' ? 6 : -6);
    ctx.fillStyle = '#fffbd0';
    ctx.fillRect(light - 1, py - 5, 3, 1);
    ctx.fillRect(light, py - 6, 1, 3);
  }
}
