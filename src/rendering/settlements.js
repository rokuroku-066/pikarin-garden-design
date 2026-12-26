import { renovationMaker } from '../simulation/settlements.js';
import { CHEEK_COLORS } from './coat.js';
import { groupMarks } from './group-map.js';
import { floret, illustrationContext, oval, sparkle } from './illustration.js';

export function paintRoof(canvas, world, entries) {
  const ctx = illustrationContext(canvas, 224, 64);
  for (const [i, { id, flower }] of entries.entries()) {
    const x = 112 + 35 * (i - (entries.length - 1) / 2);
    const former = !world.characters.some(a => a.id === id);
    for (const side of [-1, 1]) {
      oval(ctx, side < 0 ? '#538558' : '#71a151', x + side * 7, 28, 11, 25, -side * .29);
    }
    ctx.fillStyle = flower.color;
    ctx.strokeStyle = former ? '#ffd063' : '#f6f6db';
    ctx.lineWidth = former ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x, 10);
    ctx.lineTo(x + 12, 26);
    ctx.lineTo(x, 42);
    ctx.lineTo(x - 12, 26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (former) oval(ctx, flower.color, x, 51, 4, 8);
  }
}

export function paintSettlement(canvas, world, site, detail) {
  const ctx = illustrationContext(canvas, 112, 104);
  const flag = groupMarks(world.groups).get(site.groupId).color;
  const stage = site.parts.length;
  const lodge = site.kind === 'lodge', tower = site.kind === 'lookout';
  const beam = (x, y, width, height, color = '#98603a') => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 2.5);
    ctx.fill();
  };
  const leaves = y => {
    for (let i = -4; i <= 4; i++) oval(ctx, i % 2 ? '#779e41' : '#5d8741', 56 + i * 9, y, 6, 10, -.27);
  };
  oval(ctx, '#76592c39', 56, 89, 51, 8);
  const top = stage < 3 ? 68 : tower ? 25 : 42;
  for (const x of [22, 90]) {
    beam(x - 4, top, 8, 90 - top);
    if (stage >= 2) oval(ctx, '#74974b', x - 4, 81, 4, 9, -.6);
  }
  if (stage >= 3) {
    if (lodge) {
      for (let i = 0; i < 8; i++) beam(19, 42 + 6 * i, 74, 6, i % 2 ? '#c88750' : '#af7042');
      beam(30, 57, 24, 33, '#663e2b');
      beam(64, 56, 18, 18, '#ffcf68');
      if (stage === 4) {
        ctx.fillStyle = '#57844a';
        ctx.beginPath();
        ctx.moveTo(8, 42);
        ctx.lineTo(56, 19);
        ctx.lineTo(104, 42);
        ctx.fill();
        leaves(41);
      }
    } else if (tower) {
      beam(16, 24, 80, 6);
      beam(15, 48, 82, 7, '#c48547');
      for (let i = 0; i < 6; i++) beam(41 - i, 55 + 6 * i, 30 + 2 * i, 5, '#b27a46');
    } else {
      ctx.strokeStyle = '#98603a';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.ellipse(56, 42, 34, 25, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      if (stage === 4) for (let i = 0; i <= 10; i++) {
        floret(ctx, 56 + 34 * Math.cos(i * Math.PI / 10), 42 - 25 * Math.sin(i * Math.PI / 10),
          [flag, '#ff987d', '#fffbdb'][i % 3]);
      }
    }
    if (stage === 4 && (tower || lodge)) {
      beam(55, 4, 3, 22);
      beam(58, 5, 15, 9, flag);
    }
  }
  const use = site.usage?.kind;
  if (use === 'shelter') beam(15, 48, 82, 8, '#469a95');
  if (use === 'store') {
    beam(59, 70, 26, 19, '#78452f');
    beam(58, 70, 28, 6, '#e39855');
    beam(69, 73, 6, 6, '#ffcd59');
  }
  if (use === 'meeting') for (const x of [22, 90]) oval(ctx, '#ffd38a', x, 59, 5, 7);
  for (const { slot, id } of site.renovations) {
    const maker = renovationMaker(world, id);
    if (slot === 0) beam(10, 85, 92, 9, '#b97a43');
    if (slot === 1) leaves(50);
    const color = CHEEK_COLORS[maker.traits.appearance.cheek] ?? '#ffbd91';
    for (const x of [22, 90]) {
      const y = [89, 50, 68][slot];
      oval(ctx, ['#289e9d', '#9a66b0', '#cc4c64'][maker.generation % 3], x, y, 5.5);
      floret(ctx, x, y, color);
    }
  }
  if (detail) {
    const y = [89, 50, 68][detail.slot] ?? top;
    for (const x of [12, 100]) sparkle(ctx, x, y, 6 + 2 * Math.sin(detail.time / 350));
  }
}
