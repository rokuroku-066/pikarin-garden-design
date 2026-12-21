import { MAX_FLOWERS, MAX_TREES, NEST_MATERIAL_CAPACITY } from '../core/config.js';
import { daylight, dayInfo } from '../simulation/time.js';
import { ornamentAt, tileAt } from '../simulation/spatial.js';
import { ORNAMENTS } from '../simulation/ornaments.js';
import { ADDITIONS, BUILDINGS, constructionProgress, renovationMaker } from '../simulation/settlements.js';
import { surfaceWater } from '../simulation/hydrology.js';
import { canPlant } from '../progression/lineage.js';
import { AUTOMATIC, groundChange } from '../progression/care.js';
import { POWERS, TOOLS, previewOperation } from '../progression/garden.js';
import { el, button, row, select, pos, traits, phases, percent, types, familyName, here } from './elements.js';
import { showPollen } from './pollen.js';
import { showTreeFamily } from './tree-family.js';
import { paintFlower } from './icons.js';
import { blossomName, paintBlossom } from '../rendering/wildflowers.js';
import { flowerColorName } from '../core/color.js';
import { roofFlowers } from '../records/roof-flowers.js';
import { paintRoof } from '../rendering/renderer.js';
import { paintSettlement } from '../rendering/settlements.js';

const effects = {
  dry: '水たまりを先に乾かします。',
  path: '草を減らし、歩きやすい道にします。雨水がたまりやすくなります。',
  stone: '水を残したまま、ぴかりんが足を濡らさずに渡れます。水が引いたあとも石は残ります。',
  light: 'まいた種や小花に光を注ぎます。',
  sow: 'この場所に種を1粒まきます。',
  wind: '次に散る種へそよ風を送ります。',
  gift: '花を摘んで寝床に飾ります。この株は種づくりに移ります。',
  inherit: 'この株を記念の種に戻し、選んだ特徴を次の継承まで残します。',
  supply: 'この場所の小枝を一束、寝床へ届けます。',
  suggest: 'ここへ引っ越すか、ぴかりんが考えます。',
  rest: 'この旧居をひとつだけの休憩所にします。',
  season: '選んだ区画を夜に照らします。',
  pollinate: '次の種に両親の特徴が伝わります。組み合わせは種ができたときに分かります。',
};

export const labels = { gift: '花を贈る', supply: '小枝を届ける', suggest: '引っ越し先を提案する',
  rest: '休憩所にする', season: '季節の光', inherit: '次の代へ', collect: '種を採取する', rule: '見守りの中心' };

export function care(world, content, { open, aim, queue, focus }) {
  const p = world.progress;
  const grid = el('div', '', 'tool-grid');
  for (const [type, tool] of Object.entries(TOOLS)) {
    const choose = () => {
      if (type === 'sow') open('seeds');
      else if (type === 'wind') open('wind');
      else if (type === 'move') open('move');
      else aim({ type });
    };
    const choice = button(tool.label, choose);
    const locked = (type === 'dry' && !p.unlocked.puddle) || (type === 'pollinate' && !p.unlocked.cross);
    choice.disabled = locked;
    const hint = type === 'dry' ? '水たまりを調べる' : '2系統を咲かせる';
    const materials = Object.hasOwn(ORNAMENTS, type) ? '小枝・葉 各1束' : '種 1粒';
    choice.append(el('small', locked ? hint : tool.cost ? '光 ' + tool.cost : materials));
    grid.append(choice);
  }
  content.append(grid);
  if (world.character) content.append(row(button('ぴかりんと遊ぶ', () => open('friend')),
    button('寝床を見る', () => open('home'))));
  else content.append(el('p', '実のなる木と乾いた場所を残して、旅の仲間を待ちましょう。'));
  for (const wish of p.wishes) {
    const item = el('article');
    item.append(el('small', wish.status === 'hold' ? '保留中の希望' : 'ぴかりんの希望'), el('p', wish.text));
    if (wish.hint) item.append(el('p', wish.hint));
    const choice = value => queue({ type: 'wish', id: wish.id, choice: value });
    const actions = row(button('場所', () => focus(wish, wish.text)));
    if (wish.status !== 'accept') actions.append(button('選ぶ', () => choice('accept')));
    if (wish.status !== 'hold') actions.append(button('保留', () => choice('hold')));
    actions.append(button('別の希望', () => choice('next')));
    item.append(actions);
    content.append(item);
  }
}

function colorSample(heritage) {
  const { color } = heritage;
  const icon = el('canvas', '', 'flower-sample');
  icon.setAttribute('role', 'img');
  const name = flowerColorName(color) ?? color;
  if (heritage.branchSpread === undefined) {
    icon.setAttribute('aria-label', name);
    paintFlower(icon, color);
  } else {
    icon.setAttribute('aria-label', name + '　' + blossomName(heritage));
    paintBlossom(icon, color, heritage);
  }
  return icon;
}

export function seedBox(world, content, { aim, confirm, focus }, point) {
  const p = world.progress;
  if (world.flowers.length >= MAX_FLOWERS - 4 || world.trees.length >= MAX_TREES - 2) {
    content.append(el('p', '庭がいっぱいになってきました。種で残す、次代へ渡す、自然な世代交代を待つ、から選べます。'));
  }
  if (!p.seeds.length) content.append(el('p', '季節の変わり目に野生の種が届きます。'));
  content.append(el('p', '手持ちの種　' + p.seeds.length + '粒'));
  if (!p.firstUsed && p.seeds.some(seed => seed.kind === 'flower')) {
    content.append(el('p', '最初の小花は早咲きです。まいた種に光を注ぐと、すぐに芽が出ます。'));
  }
  for (const seed of p.seeds) {
    const card = el('article');
    const name = seed.kind === 'tree' ? '果樹' : familyName(world, seed);
    const kind = seed.representative ? '代表種' : seed.commemorative ? '記念の種' : '種';
    const show = el('details');
    const summary = el('summary', name + 'の' + kind + '　第' + seed.heritage.generation + '世代');
    if (seed.kind === 'flower') summary.prepend(colorSample(seed.heritage));
    show.append(summary, traits(seed.heritage));
    if (seed.parents.length) show.append(el('small', '親株 ' + seed.parents.join('・')));
    const op = { type: 'sow', id: seed.id };
    card.append(show, button(point ? 'ここにまく' : 'まく場所を選ぶ',
      () => point ? confirm({ ...op, ...point }) : aim(op)));
    content.append(card);
  }
  if (!p.unlocked.bloom) {
    content.append(el('p', '最初の花が咲いたら、庭に落ちた種を集められます。'));
    return;
  }
  content.append(el('h3', '庭に落ちた種'));
  const ground = [...world.flowerSeeds.map(item => ({ item, kind: 'flower', id: item.id })),
    ...world.seeds.map((item, id) => ({ item, kind: 'tree', id }))]
    .filter(({ kind, id }) => previewOperation(world, { type: 'collect', kind, id }).ok);
  if (!ground.length) content.append(el('p', '今は種が落ちていません。'));
  for (const { item, kind, id } of ground) {
    const label = kind === 'tree' ? '果樹' : familyName(world, item);
    // 一覧を開いている間に、通りかかった子が別の場所まで運ぶことがある。
    const source = { x: item.x, y: item.y, family: item.heritage.family };
    const place = button(label + pos(source), () => focus(source, label));
    if (kind === 'flower' && item.heritage.color) place.prepend(colorSample(item.heritage));
    content.append(row(place,
      button('採取', () => confirm({ type: 'collect', kind, id, x: source.x, y: source.y, source }))));
  }
}

function workshop(world, content, open) {
  const panel = el('div');
  content.append(panel);
  let previous, job, latest;
  return site => {
    panel.hidden = !site?.renovations || site.parts.length < 4;
    if (panel.hidden) return;
    if (previous === site && job === site.renovator && latest === site.renovations.at(-1)) return;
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
    for (const part of site.renovations) {
      const actor = renovationMaker(world, part.id);
      const link = button(part.id + '号 · 第' + (actor.generation + 1) + '世代', () => open('memories', { kin: part.id }));
      const detail = dayInfo(part).day + '日目　' + ADDITIONS[part.slot] + (part.remade ? 'を模様替え' : 'を増築');
      panel.append(row(link, el('small', detail)));
    }
  };
}

export function home(world, content, { queue, aim, focus, confirm, open }) {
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
    content.append(el('p', 'お気に入りの飾り　' + (flower?.name ?? 'もらった花')));
  }
  const colors = el('article', '', 'roof-flowers');
  const project = el('article');
  const visit = button('', () => {
    const site = world.settlements?.find(s => s.groupId === nest.id);
    if (site) focus(site, BUILDINGS[site.kind]);
  });
  const progress = el('small');
  project.append(visit, progress);
  const updateWorkshop = workshop(world, project, open);
  const roof = Object.assign(el('canvas'), { width: 56, height: 17 });
  roof.setAttribute('aria-hidden', 'true');
  content.append(project, colors);
  let last, tick;
  function refresh() {
    // 引っ越し・独立・合流後は、訪問先や旧居の一覧も新しい寝床に合わせる。
    if (nest !== world.nest) return open('home');
    if (tick === world.tick) return;
    tick = world.tick;
    const site = world.settlements?.find(s => s.groupId === nest.id);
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
    const entries = roofFlowers(world, nest);
    if (entries.length) paintRoof(roof, world);
    const former = entries.some(e => !world.characters.some(a => a.id === e.id));
    const key = former + '/' + entries.map(e => e.id + '/' + e.flower.id).join(',');
    if (last === key) return;
    last = key;
    colors.hidden = !entries.length;
    colors.replaceChildren();
    if (!entries.length) return;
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
  if (!world.progress.unlocked.nest) {
    content.append(button('寝床を調べる', () => queue({ type: 'inspect', x: nest.x, y: nest.y }), 'primary'));
  } else {
    content.append(row(button('小枝を届ける', () => aim({ type: 'supply' })),
      button('花を贈る', () => aim({ type: 'gift' }))),
      button('引っ越し先を提案する', () => aim({ type: 'suggest' })));
    if (social.suggestion) content.append(el('p', '引っ越し候補' + pos(social.suggestion)));
  }
  for (const old of world.abandonedNests) {
    const point = { x: old.x, y: old.y };
    const rest = social.rest && here(point)(social.rest);
    const place = row(button((rest ? '休憩所' : '旧居') + pos(old), () => focus(point, '前の寝床')));
    if (!rest) place.append(button('休憩所にする', () => confirm({ type: 'rest', ...point })));
    content.append(place);
  }
  return refresh;
}

function seedCarrier(content, { open }, { actorId }, sprouted) {
  const label = actorId + '号の毛にくっついてきた種';
  content.append(el('p', sprouted ? label + 'から育ちました。' : label + 'が落ちています。'),
    button(actorId + '号の家系図', () => open('memories', { kin: actorId })));
}

function plantDetails(world, content, actions, plant, kind) {
  const { confirm, queue } = actions;
  const p = world.progress;
  const family = plant.heritage && p.families[plant.heritage.family];
  const flower = kind === 'flower';
  const name = flower ? (plant.heritage ? familyName(world, plant) : '小花') : kind === 'tree' ? '果樹' : '花の茂み';
  const stage = plant.dormant ? '休眠' : phases[plant.phase];
  const title = stage ? name + '　' + stage : name;
  const item = el('article');
  let refresh;
  item.append(el('h3', title + '　株 ' + plant.id));
  if (plant.heritage) item.append(el('p', '第' + plant.heritage.generation + '世代'));
  if (plant.parents?.length) item.append(el('small', '親株 ' + plant.parents.join('・')));
  if (flower) {
    if (plant.journey) seedCarrier(item, actions, plant.journey, true);
    const seed = world.flowerSeeds.some(item => item.parents?.includes(plant.id))
      || world.characters.some(a => a.travellingSeed?.parents?.includes(plant.id));
    item.append(el('p', '光を分けた回数 ' + (plant.lightGifts ?? 0) + '回　' + (seed || plant.phase === 'seed' ? '種あり' : '種なし')));
    refresh = showPollen(world, item, plant, actions.open);
    item.append(button('光を注ぐ', () => confirm({ type: 'light', id: plant.id, x: plant.x, y: plant.y })));
    if (world.character && plant.phase === 'bloom' && p.unlocked.nest) {
      item.append(button('花を贈る', () => confirm({ type: 'gift', id: plant.id })));
    }
  }
  if (kind === 'tree') refresh = showTreeFamily(world, item, plant, actions.open);
  item.append(button(plant.protected ? '保護を外す' : '保護する',
    () => queue({ type: 'protect', kind, id: plant.id })));
  if (plant.heritage) {
    const details = el('details');
    details.append(el('summary', '特徴を見る'), traits(plant.heritage));
    if (flower) details.append(el('small', '花の形　' + blossomName(plant.heritage) + '（枝の広がりから）'));
    item.append(details);
  }
  if (flower && family && p.powers.inherit) {
    const trait = select('残す特徴', types);
    item.append(el('p', '今回の開花 ' + family.blooms + ' / 5株　' + family.achievements.join('、')), trait,
      button('次の代へ', () => confirm({ type: 'inherit', id: plant.id, trait: trait.lastChild.value })));
  }
  content.append(item);
  return refresh;
}

export function inspect(world, content, actions, point) {
  const { open, queue, confirm } = actions;
  const tile = tileAt(world, point.x, point.y);
  const at = here(point);
  const nest = world.nests.some(at);
  const ornament = ornamentAt(world, point);
  const site = world.settlements?.find(at);
  const updates = [];
  if (site || world.foodCaches?.some(at)) {
    const info = el('article');
    const title = el('h3'), detail = el('p');
    info.append(title, detail);
    const updateWorkshop = workshop(world, info, open);
    content.append(info);
    const refresh = () => {
      const current = world.settlements?.find(at), cache = world.foodCaches.find(at);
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
  if (ornament) {
    const detail = el('article');
    detail.append(el('h3', ORNAMENTS[ornament.kind]), traits(ornament));
    if (ornament.extraLeaf !== null) detail.append(el('p', 'ぴかりんが葉っぱを飾り足しました。'));
    else if (ornament.lastVisit !== null) detail.append(el('p', 'ぴかりんが眺めに来ました。'));
    content.append(detail);
  }
  if (nest || (world.character && world.abandonedNests.some(at))) content.append(button('寝床を見る', () => open('home', point)));
  for (const [kind, plants] of [['flower', world.flowers], ['tree', world.trees], ['bush', world.bushes]]) {
    const plant = plants.find(at);
    if (!plant) continue;
    const update = plantDetails(world, content, actions, plant, kind);
    if (update) updates.push(update);
  }
  if (tile.terrain === 'water') {
    content.append(el('p', '池の水面'));
    return;
  }
  if (tile.puddle > 0) content.append(button('水たまりを調べる', () => queue({ type: 'inspect', ...point })));
  if (tile.stone) content.append(el('p', '飛び石があります。'));
  else if (surfaceWater(tile) > 0 && !nest && !ornament && !site && !world.abandonedNests.some(at)) {
    content.append(button('飛び石を置く', () => confirm({ type: 'stone', ...point })));
  }
  const seeds = world.flowerSeeds.filter(item => !item.flight && at(item));
  if (seeds.some(seed => seed.plantedBy)) content.append(button('種に光を注ぐ', () => confirm({ type: 'light', ...point })));
  for (const seed of seeds) if (seed.journey) seedCarrier(content, actions, seed.journey, false);
  content.append(el('p', '水分 ' + percent(tile.moisture) + '　肥沃度 ' + percent(tile.fertility)),
    el('p', '日照 ' + percent(daylight(world) * (1 - tile.shade)) + '　通った回数 ' + tile.visits + '回'));
  const suitable = [];
  if (canPlant(world, point)) suitable.push('小花');
  if (canPlant(world, point, 'tree')) suitable.push('果樹');
  if (suitable.length) {
    content.append(el('p', 'ここには' + suitable.join('や') + 'を植えられます。'),
      button('種をまく', () => open('seeds', point), 'primary'));
  }
  const choices = row();
  for (const type of ['water', 'dry', 'soil', 'path']) {
    if (type === 'dry' && !world.progress.unlocked.puddle) continue;
    choices.append(button(TOOLS[type].label, () => confirm({ type, ...point })));
  }
  content.append(choices);
  return () => { for (const update of updates) update(); };
}

const groundNames = { moisture: '水分', puddle: '水たまり', fertility: '肥沃度', grass: '草', wear: '踏み固め' };

function showChanges(world, content, type, targets) {
  if (!targets.length) return;
  if (!['water', 'dry', 'soil', 'path'].includes(type)) {
    content.append(el('p', '対象 ' + targets.length + ' か所　' + targets.map(pos).join(' ')));
    return;
  }
  const area = targets.length > 1;
  const summary = el(area ? 'details' : 'div');
  if (area) summary.append(el('summary', '対象 ' + targets.length + ' か所の変化'));
  for (const point of targets) {
    const tile = tileAt(world, point.x, point.y);
    const changes = Object.entries(groundChange(tile, type))
      .filter(([key, value]) => tile[key] !== value)
      .map(([key, value]) => groundNames[key] + ' ' + percent(tile[key]) + ' → ' + percent(value));
    summary.append(el('p', pos(point) + ' ' + changes.join('、')));
  }
  content.append(summary);
}

export function confirmation(world, content, actions, op) {
  const preview = previewOperation(world, op);
  const { type } = op;
  const caption = TOOLS[type]?.label ?? labels[type] ?? POWERS[op.key]?.label;
  content.append(el('h3', caption));
  if (effects[type]) content.append(el('p', effects[type]));
  if (type === 'inherit') content.append(el('p', '株 ' + op.id + ' の' + types[op.trait] + 'を受け継ぎます。'));
  if (op.type === 'pollinate') {
    const parents = [op.id, op.fatherId].map(id => world.flowers.find(f => f.id === id));
    if (parents.every(Boolean)) {
      const pair = row();
      for (const parent of parents) {
        if (pair.childElementCount) pair.append(' × ');
        if (parent.heritage?.color) pair.append(colorSample(parent.heritage));
        pair.append(el('span', familyName(world, parent)));
      }
      content.append(pair);
      if (world.simulationVersion >= 53) {
        content.append(el('small', world.progress.families[parents[0].heritage.family]?.trait === 'color'
          ? '母株の系統で残した花色を受け継ぎます。' : '土の湿りや足もとの花あかりも、次の花色に混ざります。'));
      }
    }
  }
  if (world.progress.powers.spread && AUTOMATIC.includes(type)) {
    content.append(button(op.area ? '1マスに戻す' : '隣もまとめて手入れする', () => actions.confirm({ ...op, area: !op.area })));
  }
  if (!preview.ok) {
    content.append(el('p', preview.reason, 'problem'));
  } else {
    const targets = preview.targets ?? [];
    showChanges(world, content, type, targets);
    if (preview.materials) {
      const { twig, leaf } = preview.materials;
      const plant = leaf.source === 'tree' ? '果樹' : '茂み';
      content.append(el('p', '小枝' + pos(twig) + 'と' + plant + pos(leaf) + 'の葉を一束ずつ使います。'),
        el('small', '木や茂みのそばでは、ぴかりんが葉を飾り足すこともあります。'));
    }
    if (preview.receivers?.length) {
      const extra = preview.receivers.filter(point => !targets.some(here(point)));
      if (extra.length) content.append(el('p', '共鳴でさらに ' + extra.length + '株に光が届きます'));
      targets.push(...extra);
    }
    const price = preview.cost ? '　光 ' + preview.cost : type === 'sow' ? '　種 1粒' : '';
    const operation = preview.materials ? { ...op, materials: preview.materials } : op;
    const accept = button((actions.paused ? '予約する' : '確定する') + price, () => actions.queue(operation), 'primary');
    accept.id = 'confirm-action';
    content.append(accept);
  }
  if (TOOLS[type] && type !== 'wind') {
    const tool = { type, area: op.area };
    if (type === 'sow') tool.id = op.id;
    if (type === 'move') tool.kind = op.kind;
    content.append(button('場所を選び直す', () => actions.aim(tool)));
  }
  return preview.targets ?? [];
}
