import { DAYS_PER_SEASON, SEASONS, TICKS_PER_DAY, clamp } from '../core/config.js';
import { gardenSceneLayout } from '../rendering/scene-layout.js';
import { BUILDINGS } from '../simulation/settlements.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';
import { gardenPhoto, PHOTO_LABEL_HEIGHT } from './backup.js';
import { button, el, pos, row } from './elements.js';

const seasonTicks = DAYS_PER_SEASON * TICKS_PER_DAY;

export function previousSeasonPhoto(world) {
  const index = Math.floor(world.tick / seasonTicks);
  if (index < SEASONS.length) return;
  // 写真の日付は、撮った境界の直前に終わった季節。
  const end = (index - SEASONS.length + 1) * seasonTicks;
  return world.records.photos.findLast(photo => photo.type === 'season' && photo.tick === end);
}

export function photoCrop({ pixelWidth, pixelHeight, tile, offsetX, offsetY }, point, legacy = false) {
  const bottom = legacy ? pixelHeight - PHOTO_LABEL_HEIGHT : pixelHeight;
  if (!point) return { x: 0, y: 0, width: pixelWidth, height: bottom };
  if (offsetY + (point.y + 1) * tile > bottom) return null;
  const width = Math.min(pixelWidth, 14 * tile), height = Math.min(bottom, 11 * tile);
  const x = clamp(offsetX + (point.x + 0.5) * tile - width / 2, 0, pixelWidth - width);
  const y = clamp(offsetY + point.y * tile - height / 2, 0, bottom - height);
  return { x, y, width, height };
}

function printPhoto(world, image, tick, title, { x, y, width, height }) {
  const { year, label } = seasonInfo({ tick, config: world.config });
  const { day, phase } = dayInfo({ tick });
  const panel = el('div');
  const canvas = el('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(image, x, y, width, height, 0, 0, width, height);
  panel.append(el('strong', title + ' · ' + year + '年目の' + label), canvas, el('small', day + '日目の' + phase));
  return panel;
}

function comparison(world, entry, photo, card, focus) {
  const root = world.root ?? world;
  const layout = gardenSceneLayout(root);
  const legacy = photo.naturalHeight === layout.pixelHeight;
  if (photo.naturalWidth !== layout.pixelWidth || !legacy && photo.naturalHeight !== layout.pixelHeight + PHOTO_LABEL_HEIGHT) {
    card.textContent = '去年の写真は大きさが違うため、同じ場所を見比べられません。';
    return;
  }
  const pair = el('div', '', 'year-pair'), controls = row();
  const visit = button('', () => focus(point, '前年と見比べた場所' + pos(point)));
  const update = button('今を撮り直す', shoot);
  const title = el('h3', '去年と今年、同じ場所');
  pair.setAttribute('aria-live', 'polite');
  card.replaceChildren(title, controls, pair, row(visit, update));
  if (legacy) card.append(el('small', '去年の写真の説明欄に重なる下端を除いています。'));
  let now, tick, point, selected = '全景';

  function shoot() {
    tick = world.tick;
    now = gardenPhoto(root, { type: 'season' });
    const site = world.settlements?.find(item => item.groupId === world.actor?.groupId);
    const places = new Map([['全景', null]]);
    if (world.nest && photoCrop(layout, world.nest, legacy)) places.set('今の寝床', { x: world.nest.x, y: world.nest.y });
    if (site && photoCrop(layout, site, legacy)) places.set(BUILDINGS[site.kind], { x: site.x, y: site.y });
    controls.replaceChildren(...Array.from(places, ([label]) => button(label, () => show(label))));
    show(places.has(selected) ? selected : '全景');
    function show(label) {
      selected = label;
      point = places.get(label);
      const crop = photoCrop(layout, point, legacy);
      for (const choice of controls.children) choice.setAttribute('aria-pressed', String(choice.textContent === label));
      pair.replaceChildren(printPhoto(world, photo, entry.tick - 1, '季節の終わり', crop),
        printPhoto(world, now, tick, '今回', crop));
      visit.hidden = !point;
      if (point) visit.textContent = '場所を見る' + pos(point);
    }
  }
  shoot();
}

export function compareYear(world, content, { session, focus }) {
  const holder = el('div');
  content.append(holder);
  let current;
  async function load(entry, card) {
    const image = el('img');
    let url;
    try {
      const blob = await session.loadPhoto(entry.photoId);
      if (!card.isConnected || !blob) return;
      url = URL.createObjectURL(blob);
      image.src = url;
      await image.decode();
    } catch {
      return;
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (!image.naturalWidth) card.textContent = '去年の写真を読み込めません。';
    }
    if (card.isConnected) comparison(world, entry, image, card, focus);
  }
  function refresh() {
    const season = Math.floor(world.tick / seasonTicks);
    if (current === season) return;
    current = season;
    const entry = previousSeasonPhoto(world);
    holder.hidden = !entry;
    holder.replaceChildren();
    if (!entry) return;
    const card = el('article', '去年の写真を開いています…', 'year-photos');
    holder.append(card);
    load(entry, card);
  }
  refresh();
  return refresh;
}
