import { midgeDensity } from '../simulation/coevolution.js';
import { paintPixels } from './pixels.js';

const egret = [
  '         ####    ',
  '        #wwww#   ',
  '        #wwewyoo#',
  '       #ws###    ',
  '       #ws#      ',
  '        #ww#     ',
  '         #ww#    ',
  '    ######ww#    ',
  '   #wwwwwsww#    ',
  '  #wwwwswsws#    ',
  ' #wwwswwsws#     ',
  '#wsswwsss##      ',
  ' ########        ',
  '    #  #         ',
  '    #  #         ',
  '    #  #         ',
  '    #  #         ',
];
const plumage = { '#': '#374458', w: '#fffdf1', s: '#a4cbdb', e: '#271e2a', y: '#ffd657', o: '#de8937' };

function drawHeron(ctx, x, y, right, time) {
  const bob = time && Math.sin(time / 500) > .65 ? 1 : 0;
  ctx.fillStyle = '#427997';
  ctx.fillRect(x - 6, y, 12, 2);
  paintPixels(ctx, egret, plumage, x - 8, y - egret.length + bob, !right);
  ctx.fillStyle = '#d1f3ef';
  ctx.fillRect(x - 5, y + bob, 6, 1);
  ctx.fillRect(x + 2, y + 1, 4, 1);
}

function addMidge(objects, anchor, tile, time, phase, rise) {
  const x = Math.round((anchor.x + .5) * tile + Math.sin(phase) * tile * .45);
  const y = Math.round(anchor.y * tile - rise + Math.sin(phase * 1.8) * 2);
  objects.push({ kind: 'midge', y: anchor.y + .6, index: -3, draw(ctx) {
    ctx.fillStyle = '#523a35';
    ctx.fillRect(x - 1, y, 3, 2);
    ctx.fillStyle = '#ffbf45';
    ctx.fillRect(x, y, 1, 1);
    ctx.fillStyle = '#e8fbf5';
    ctx.fillRect(x - 2, y - 1, 2, 1);
    if (Math.floor(time / 100) % 2 === 0) ctx.fillRect(x + 1, y - 1, 2, 1);
  } });
}

export function addCoevolution(objects, world, tile, time) {
  if (!(world.simulationVersion >= 64)) return;
  const heron = world.coevolution.heron;
  const frog = world.outings.guest;
  if (heron) {
    const x = Math.round((heron.x + .5) * tile), y = Math.round((heron.y + .75) * tile);
    const right = frog?.kind === 'frog' ? frog.x > heron.x : heron.x < world.width / 2;
    objects.push({ kind: 'heron', y: heron.y + .75, index: -2, draw: ctx => drawHeron(ctx, x, y, right, time) });
  }
  if (frog?.kind === 'frog' && midgeDensity(world, frog) > .1) addMidge(objects, frog, tile, time, time / 200, 9);
  for (const flower of world.flowers) {
    if (flower.phase !== 'bloom') continue;
    const density = midgeDensity(world, flower);
    if (density < .1 + (flower.id % 5) / 8) continue;
    addMidge(objects, flower, tile, time, time / 290 + flower.id, 6);
  }
}
