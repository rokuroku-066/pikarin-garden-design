import { TREASURE_NAMES } from '../character/treasures.js';
import { flowerColorName } from '../core/color.js';
import { paintMemoryLandscape } from '../rendering/memory-landscape.js';
import { illustrationContext } from '../rendering/illustration.js';
import { drawPortrait, portraitScale } from '../rendering/pikarin.js';
import { drawBead, drawTreasure } from '../rendering/treasures.js';
import { actorName } from '../simulation/actors.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';
import { button, el, here, pos, row } from './elements.js';

function picture(actor, item, when, held) {
  const canvas = el('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = illustrationContext(canvas, 64, 48);
  if (!when) {
    // まだ手に取っていない品には、当時の景色や姿を描かない。
    ctx.scale(2, 2);
    drawTreasure(ctx, item, 16, 12);
    return canvas;
  }
  const scale = portraitScale(actor, when.tick);
  const foot = held ? 32 : 24;
  paintMemoryLandscape(ctx, 0, when, foot);
  drawPortrait(ctx, actor.traits, foot, 44, scale, { facing: held ? 'front' : 'right', holding: held });
  if (held) drawTreasure(ctx, item, foot, 44 - 12 * scale);
  else drawTreasure(ctx, item, foot + 19 * scale + 5, 40, null);
  return canvas;
}

function beadIcon(color) {
  const icon = el('canvas');
  icon.setAttribute('aria-hidden', 'true');
  const ctx = illustrationContext(icon, 35, 11);
  ctx.strokeStyle = '#b27b40';
  ctx.beginPath();
  ctx.moveTo(0, 4);
  ctx.quadraticCurveTo(17.5, 7, 35, 4);
  ctx.stroke();
  drawBead(ctx, color, 17.5, 5.5, 5.5);
  return icon;
}

function showBeads(world, panel, focus) {
  const decorated = world.treasures.items.filter(item => item.beads);
  panel.hidden = !decorated.length;
  if (panel.hidden) return;
  panel.replaceChildren(el('h3', '宝物に結んだ花色の玉'), el('small', '日付は花を眺めた日。玉を押すとその場所へ。'));
  for (const item of decorated) {
    const name = TREASURE_NAMES[item.kind];
    const thread = el('div', '', 'treasure-thread');
    thread.append(el('strong', name));
    for (const bead of item.beads) {
      const color = flowerColorName(bead.color);
      const { day, phase } = dayInfo({ tick: bead.seenTick });
      const date = day + '日目の' + phase;
      const place = date + 'に' + world.actor.id + '号が' + (color ? color + 'の花' : '小花') + 'を眺めた場所';
      const link = button('', () => {
        const plant = world.flowers.find(here(bead));
        const replaced = plant && plant.id !== bead.id;
        focus(bead, place + pos(bead) + (replaced ? '。今は別の株が育っています。' : ''));
      });
      link.setAttribute('aria-label', name + 'に結んだ玉。' + place + 'を訪ねる');
      link.append(beadIcon(bead.color), el('small', day + '日目 ' + phase));
      thread.append(link);
    }
    panel.append(thread);
  }
}

export function showTreasureAlbum(world, content, focus) {
  const { actor, config, treasures } = world;
  const found = button('拾った日', () => refresh(false));
  const seen = button('最後に眺めた日', () => refresh(true));
  const dates = row(found, seen);
  dates.classList.add('treasure-dates');
  const shelf = el('div', '', 'treasure-shelf');
  const beads = el('section', '', 'treasure-beads');
  const note = el('small');
  const home = button('寝床を見に行く', () => focus(world.nest, '宝物を飾った寝床'));
  content.append(el('h3', actorName(actor.id) + 'の宝物'), dates, shelf, note, beads, home);
  const slots = Object.entries(TREASURE_NAMES).map(([kind, name]) => {
    const empty = el('div', '', 'treasure-space');
    empty.append(el('span', '？'), el('small', 'まだひみつ'));
    shelf.append(empty);
    let card;
    return (held, carrying) => {
      const item = carrying?.kind === kind ? carrying : treasures.items.find(entry => entry.kind === kind);
      if (!item) return;
      const tick = held ? item.viewedAt : item.tick;
      const spot = actor.id + '号が' + name + 'を拾った場所' + pos(item);
      if (!card) {
        card = button('', () => focus(item, spot));
        empty.replaceWith(card);
      }
      const when = tick == null ? null : { tick, ...dayInfo({ tick }), ...seasonInfo({ tick, config }) };
      const date = when ? when.label + ' ' + when.day + '日目の' + when.phase
        : item === carrying ? '持ち帰り中' : 'まだ眺めていません';
      const caption = when ? (held ? '最後に眺めたのは' : '拾ったのは') + date : date;
      card.setAttribute('aria-label', spot + 'を見る。' + caption);
      card.replaceChildren(picture(actor, item, when, held), el('strong', name), el('small', date));
    };
  });

  let previous, latest = false;
  function refresh(held = latest) {
    const { items, carrying } = treasures;
    // 一人一種につき一品。拾得・持ち帰り・観賞の時だけ、ボタンのフォーカスを保って更新する。
    const key = [held, carrying?.kind, ...items.map(item => item.viewedAt)].join('/');
    if (previous === key) return;
    previous = key;
    latest = held;
    dates.hidden = !items.some(item => item.viewedAt != null);
    found.setAttribute('aria-pressed', String(!held));
    seen.setAttribute('aria-pressed', String(held));
    for (const paint of slots) paint(held, carrying);
    showBeads(world, beads, focus);
    const hint = carrying ? TREASURE_NAMES[carrying.kind] + 'を持ち帰るところです。' : '';
    note.textContent = items.length || carrying ? hint + '絵を押すと、拾った場所を訪ねられます。'
      : '草木や道ばたで見つけたものを、寝床のそばに並べます。';
    home.hidden = !items.length;
  }
  refresh();
  return refresh;
}
