import { NEST_MATERIAL_CAPACITY } from '../core/config.js';
import { daylight, dayInfo } from '../simulation/time.js';
import { tileAt, tileIndex } from '../simulation/spatial.js';
import { treeForm, vegetationMap } from '../simulation/vegetation.js';
import { vegetationZones } from '../rendering/vegetation-map.js';
import { ADDITIONS, BUILDINGS, constructionProgress, renovationMaker } from '../simulation/settlements.js';
import { surfaceWater } from '../simulation/hydrology.js';
import { el, button, row, pos, traits, phases, percent, familyName, here } from './elements.js';
import { showPollen } from './pollen.js';
import { showTreeFamily } from './tree-family.js';
import { blossomName, paintBlossom } from '../rendering/wildflowers.js';
import { flowerColorName } from '../core/color.js';
import { roofFlowers } from '../records/roof-flowers.js';
import { paintRoof, paintSettlement } from '../rendering/settlements.js';
import { homeLights } from '../rendering/home-lights.js';
import { USES } from '../simulation/gatherings.js';
import { isWarming } from '../simulation/campfire.js';
import { GLOWING } from '../simulation/living-light.js';
import { coevolutionDetail } from '../simulation/coevolution.js';
import { landscapeDetail } from '../simulation/landscape.js';
import { ripePlume } from '../simulation/plumes.js';

function colorSample({ color }) {
  const icon = el('canvas', '', 'flower-sample');
  icon.setAttribute('role', 'img');
  icon.setAttribute('aria-label', flowerColorName(color) ?? color);
  paintBlossom(icon, color);
  return icon;
}

function workshop(world, content, open) {
  const panel = el('div');
  content.append(panel);
  let previous, job, latest, lastUse;
  return site => {
    panel.hidden = !site?.renovations || site.parts.length < 4;
    if (panel.hidden) return;
    if (previous === site && job === site.renovator && latest === site.renovations.at(-1)
      && lastUse === site.usage?.kind) return;
    lastUse = site.usage?.kind;
    previous = site;
    job = site.renovator;
    latest = site.renovations.at(-1);
    const drawing = el('canvas');
    drawing.style.width = '112px';
    drawing.style.margin = '0 auto';
    drawing.setAttribute('role', 'img');
    drawing.setAttribute('aria-label', BUILDINGS[site.kind] + '　' + site.renovations.map(r => ADDITIONS[r.slot]).join('・'));
    paintSettlement(drawing, world, site);
    panel.replaceChildren(drawing, el('small', latest ? '作り手のほっぺの色と世代の柄。名前を押すと家系図を開きます。'
      : '近くで足を止めた子が、枝先や葉先で縁台を作ります。'));
    if (lastUse) {
      panel.append(el('h3', '今の使い道　' + USES[lastUse]));
      for (const use of site.usage.history) panel.append(el('small', dayInfo(use).day + '日目から ' + USES[use.kind]));
    }
    for (const part of site.renovations) {
      const actor = renovationMaker(world, part.id);
      const link = button(part.id + '号 · 第' + (actor.generation + 1) + '世代', () => open('memories', { kin: part.id }));
      const detail = dayInfo(part).day + '日目　' + ADDITIONS[part.slot] + (part.remade ? 'を模様替え' : 'を増築');
      panel.append(row(link, el('small', detail)));
    }
  };
}

export function home(world, content, { focus, open }) {
  const { nest, social } = world;
  const comfort = el('p');
  content.append(button('寝床を見る' + pos(nest), () => focus(nest, 'ぴかりんの寝床')), comfort);
  const meters = [];
  for (const [key, label] of [['leaves', '葉っぱ'], ['twigs', '小枝']]) {
    const meter = Object.assign(el('meter'), { max: NEST_MATERIAL_CAPACITY });
    const value = el('span');
    content.append(row(el('span', label), meter, value));
    meters.push({ key, meter, value });
  }
  if (social.decoration) {
    const flower = world.progress.families[social.decoration.family];
    content.append(el('p', 'お気に入りの飾り　' + (flower?.name ?? 'もらった花飾り')));
  }
  const colors = el('article', '', 'roof-flowers');
  const project = el('article');
  const visit = button('', () => {
    const site = world.settlements.find(s => s.groupId === nest.id);
    if (site) focus(site, BUILDINGS[site.kind]);
  });
  const progress = el('small');
  project.append(visit, progress);
  const updateWorkshop = workshop(world, project, open);
  const roof = el('canvas');
  roof.setAttribute('aria-hidden', 'true');
  const lights = el('div'), order = el('small');
  lights.append(order, el('small', '夜、家に近づくと花やほっぺの色で光ります。'));
  content.append(lights, project, colors);
  let last, tick;
  function refresh() {
    // 引っ越し・独立・合流後は、訪問先や旧居の一覧も新しい寝床に合わせる。
    if (nest !== world.nest) return open('home');
    if (tick === world.tick) return;
    tick = world.tick;
    const site = world.settlements.find(s => s.groupId === nest.id);
    project.hidden = !site;
    if (site) {
      visit.textContent = BUILDINGS[site.kind] + pos(site);
      progress.textContent = constructionProgress(site);
      updateWorkshop(site);
    }
    comfort.textContent = '居心地 ' + percent(nest.comfort);
    for (const { key, meter, value } of meters) {
      meter.value = nest[key];
      value.textContent = percent(nest[key] / NEST_MATERIAL_CAPACITY);
    }
    const lamps = homeLights(world, nest);
    lights.hidden = !lamps.length;
    const label = 'おかえりの灯り　' + (lamps.length > 1 ? '左から' : '') + lamps.map(lamp => lamp.id + '号').join('・');
    if (order.textContent !== label) order.textContent = label;
    const entries = roofFlowers(world, nest);
    const former = entries.some(e => !world.characters.some(a => a.id === e.id));
    const key = former + '/' + entries.map(e => e.id + '/' + e.flower.id).join(',');
    if (last === key) return;
    last = key;
    colors.hidden = !entries.length;
    colors.replaceChildren();
    if (!entries.length) return;
    paintRoof(roof, world, entries);
    const links = row();
    for (const { id, flower } of entries) {
      const link = button(id + '号', () => open('memories', { kin: id }));
      link.prepend(colorSample(flower));
      link.setAttribute('aria-label', id + '号の家系図を開く　' + (flowerColorName(flower.color) ?? flower.color));
      links.append(link);
    }
    colors.append(el('h3', '屋根の花色'), roof,
      el('small', 'この群れの子たちのお気に入り。' + (former ? '金の房は光に還った子の花色です。' : '')
        + '色を押すと家系図を開きます。'), links);
  }
  refresh();
  for (const old of world.abandonedNests) {
    content.append(button('旧居' + pos(old), () => focus(old, '前の寝床')));
  }
  return refresh;
}

function seedCarrier(content, { open }, { actorId }, sprouted) {
  const label = actorId + '号の毛にくっついてきた種';
  content.append(el('p', sprouted ? label + 'から育ちました。' : label + 'が落ちています。'),
    button(actorId + '号の家系図', () => open('memories', { kin: actorId })));
}

const treeNames = { apple: 'リンゴ', zelkova: 'ケヤキ', birch: 'シラカバ', willow: 'シダレヤナギ',
  yew: 'イチイ', oak: 'ナラ', rowan: 'ナナカマド' };
const preferredSoil = ['乾いた土', 'ほどよく湿った土', '湿った土'];

function plantDetails(world, content, actions, plant, kind) {
  const flower = kind === 'flower';
  const name = flower ? familyName(world, plant) : kind === 'tree' ? '果樹' : '花の茂み';
  const stage = phases[plant.phase];
  const title = stage ? name + '　' + stage : name;
  const item = el('article');
  let refresh;
  item.append(el('h3', title + '　株 ' + plant.id));
  const feature = kind === 'tree' ? treeNames[treeForm(plant)] + 'の樹形' : preferredSoil[plant.kind] + 'を好みます';
  item.append(el('p', '第' + plant.heritage.generation + '世代　' + feature));
  if (plant.parents?.length) item.append(el('small', '親株 ' + plant.parents.join('・')));
  if (flower) {
    if (plant.journey) seedCarrier(item, actions, plant.journey, true);
    const seed = world.flowerSeeds.some(item => item.parents?.includes(plant.id))
      || world.characters.some(a => a.travellingSeed?.parents?.includes(plant.id));
    item.append(el('p', '光を分けた回数 ' + (plant.lightGifts ?? 0) + '回　' + (seed || plant.phase === 'seed' ? '種あり' : '種なし')));
    refresh = showPollen(world, item, plant, actions.open);
  }
  if (kind === 'tree') {
    const fruit = el('small');
    item.append(fruit);
    const family = showTreeFamily(world, item, plant, actions.open);
    refresh = () => {
      family();
      fruit.hidden = !world.trees.includes(plant) || plant.growth < .8;
      if (fruit.hidden) return;
      const progress = Math.floor((plant.fruit % 1) * 100);
      const next = plant.fruit % 1 ? '　次の実 ' + progress + '％' : '';
      fruit.textContent = '熟した実 ' + Math.floor(plant.fruit) + '個' + next;
    };
  }
  const details = el('details');
  details.append(el('summary', '特徴を見る'), traits(plant.heritage));
  if (flower) details.append(el('small', '花の形　' + blossomName(plant.heritage) + '（枝の広がりから）'));
  item.append(details);
  content.append(item);
  return refresh;
}

export function inspect(world, content, actions, point) {
  const { open } = actions;
  const tile = tileAt(world, point.x, point.y);
  const at = here(point);
  const nest = world.nests.some(at);
  const site = world.settlements.find(at);
  const updates = [];
  const details = el('article');
  content.append(details);
  const describe = () => {
    const place = world.squares.find(at);
    const fire = world.campfire && at(world.campfire);
    const warming = fire && world.characters.filter(a => isWarming(world, a.character));
    const mark = world.invention.marks.find(at);
    const glow = tile.legacyGlow, p = tile.plume;
    const text = [
      fire && (warming.length ? warming.map(a => a.id + '号').join('、') + 'が焚火で暖まっています' : '焚火が燃えています'),
      place && place.founders.join('号と') + '号の待ち合わせ場所' + (place.open ? 'から生まれた広場' : ''),
      mark && mark.id + '号が小枝を' + (mark.shape === 'line' ? '並べた' : '組んだ') + '目印',
      glow && glow.id + '号の好きだった' + (flowerColorName(glow.color) ?? '花') + 'の光が残る土',
      tile.lightGrass?.strength >= GLOWING && '夜も光る草が根づいています',
      p && (p.kind === 'gold' ? '金の穂' : '銀の穂') +
        (ripePlume(p) ? 'が熟しています' : p.age < 7 ? 'が育っています' : 'が枯れかけています'),
      landscapeDetail(world, point), coevolutionDetail(world, point, blossomName),
    ].filter(Boolean).join('。');
    if (details.textContent !== text) details.textContent = text;
    details.hidden = !text;
  };
  describe();
  updates.push(describe);
  if (tile.terrain === 'land') {
    const { zone } = vegetationMap(world)[tileIndex(world, point.x, point.y)];
    const { name, hint } = vegetationZones[zone];
    content.append(el('h3', '植生　' + name), el('small', hint));
  }
  if (site || world.foodCaches?.some(at)) {
    const info = el('article');
    const title = el('h3'), detail = el('p');
    info.append(title, detail);
    const updateWorkshop = workshop(world, info, open);
    content.append(info);
    const refresh = () => {
      const current = world.settlements.find(at), cache = world.foodCaches.find(at);
      info.hidden = !current && !cache;
      if (info.hidden) return;
      title.textContent = current ? BUILDINGS[current.kind] : '木の実の貯蔵庫';
      detail.textContent = current ? '群れ' + current.groupId + '　' + constructionProgress(current)
        : '木の実を' + cache.fruits.length + '個、蓄えています。';
      updateWorkshop(current);
    };
    refresh();
    updates.push(refresh);
  }
  if (world.character && (nest || world.abandonedNests.some(at))) content.append(button('寝床を見る', () => open('home', point)));
  for (const [kind, plants] of [['flower', world.flowers], ['tree', world.trees], ['bush', world.bushes]]) {
    const plant = plants.find(at);
    if (!plant) continue;
    const update = plantDetails(world, content, actions, plant, kind);
    if (update) updates.push(update);
  }
  if (tile.terrain === 'water') {
    content.append(el('p', '池の水面'));
    return () => { for (const update of updates) update(); };
  }
  const water = surfaceWater(tile);
  if (water >= 0.005) content.append(el('p', '水深 ' + percent(water)));
  const seeds = world.flowerSeeds.filter(item => !item.flight && at(item));
  for (const seed of seeds) if (seed.journey) seedCarrier(content, actions, seed.journey, false);
  content.append(el('p', '水分 ' + percent(tile.moisture) + '　肥沃度 ' + percent(tile.fertility)),
    el('p', '日照 ' + percent(daylight(world) * (1 - tile.shade)) + '　通った回数 ' + tile.visits + '回'));
  return () => { for (const update of updates) update(); };
}
