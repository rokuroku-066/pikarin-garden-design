import { TOOLS, enqueueOperation, formatLight, plantingSite } from '../progression/garden.js';
import { canPlant } from '../progression/lineage.js';
import { createScene } from './scene.js';
import { createFlowerMap } from './flower-map.js';
import { byId, button, el, row, here, input, pos } from './elements.js';
import { care, seedBox, home, inspect, confirmation, labels } from './gardening.js';
import { powers, ruleEditor } from './powers.js';
import { ledger, memories } from './records.js';
import { exportGarden } from './backup.js';
import { paintFlower, paintIcons } from './icons.js';
import { actorName, actorView } from '../simulation/actors.js';
import { companions, friend, createGroupKey } from './companions.js';
import { startHighlights, chooseHighlight, stopHighlights } from './highlights.js';

const titles = {
  care: '手入れ', seeds: '種箱', powers: '光の力', memories: '思い出帳', ledger: '光の収支',
  home: '寝床', friend: 'ぴかりん', companions: '仲間たち', inspect: '土地と植物', confirm: '手入れの確認',
  wind: 'そよ風の向き', move: '移すもの', options: '庭の設定', rule: '見守りの設定', season: '季節の光',
};
const panels = { care, seeds: seedBox, powers, memories, ledger, home, inspect, rule: ruleEditor, companions };
const personal = ['pet', 'call', 'play', 'gift', 'supply', 'suggest', 'rest'];
const guideText = { sow: '最初の種をまいてみよう', light: '種に光を注いでみよう', bloom: '芽が出たよ。見に行く' };
const propagationHint = '花を押すと、光が届く範囲を確認できます。';
const toolHints = { light: '花か、まいた種を選んでね', gift: '咲いている花を選んでね',
  stone: '水たまりか浅瀬を選んでね', pinwheel: '空き地を選んでね', mobile: '空き地を選んでね',
  sow: '空き地を選んでね', pollinate: '母株にする花を選んでね', supply: '小枝のある場所を選んでね' };
const notices = { play: '光遊びに誘いました', call: 'ぴかりんを呼びました', gift: 'お花を贈りました',
  pin: '思い出帳を更新しました', inspect: '調べました', wish: '希望を更新しました',
  firefly: '蛍から光をひとつ受け取りました', season: '区画に光を注ぎました' };
const xy = ({ x, y }) => ({ x, y });

export function createGameUI(canvas, { session, getWorld, getTime, persist, resetClock, redraw }) {
  const sheet = byId('sheet'), content = byId('sheet-content');
  const controls = byId('controls'), guide = byId('guide'), aimLabel = byId('aim');
  const message = byId('message');
  const bloomNotice = byId('seed-bloom');
  let lastTick, hideBloom;
  let paused = false;
  let previousFocus;
  let tool = null;
  let page = '';
  let hideMessage;
  let pending;
  let confirming;
  let seenReport;
  let lastGuide;
  let refreshPanel;
  let listKey;
  const scene = createScene(canvas, {
    tap, redraw, isQuiet: () => controls.hidden, restore: () => setDisplay('normal'), dragStart: () => {
      if (page || (!tool && camera.selection)) close();
      byId('follow').hidden = false;
    },
  });
  const camera = scene.camera;
  const surface = canvas.closest('.garden-panel');
  const flowers = createFlowerMap(camera, getWorld, fit, plant => open('inspect', xy(plant)));
  const groupKey = createGroupKey(byId('group-key'));
  const actions = { session, open, queue, focus, aim, confirm, selectActor, get paused() { return paused; } };
  paintIcons();

  function view() {
    const world = getWorld();
    return actorView(world, world.characters.find(actor => actor.id === camera.actorId));
  }

  function selectActor(id, point) {
    if (!getWorld().characters.some(actor => actor.id === id)) return announce('この子の記録は家系図で見られます。');
    camera.actorId = id;
    open('friend', point);
  }

  function syncActor() {
    const { characters, population } = getWorld();
    if (characters.some(actor => actor.id === camera.actorId)) return;
    if (!characters.length && camera.actorId == null) return;
    const lost = population.history.find(item => item.id === camera.actorId);
    const family = lost && characters.find(actor => actor.parents.includes(lost.id) || lost.parents.includes(actor.id)
      || actor.parents.some(id => lost.parents.includes(id)));
    camera.actorId = (family ?? characters[0])?.id;
    // 追従先が変わっても、選んだ相手への操作を別の子へ転送しない。
    if (lost && (['friend', 'home', 'inspect', 'memories'].includes(page) || tool?.actorId || confirming?.actorId)) clear();
    if (!characters.length) {
      clear();
      camera.center = null;
      camera.overview = true;
      document.body.classList.add('overview');
    } else if (!lost && camera.overview) clear();
    if (lost) announce(actorName(lost.id) + 'が光に還りました。家系図に記録が残ります。', 5000);
  }

  function announce(text, duration = 3000) {
    bloomNotice.hidden = true;
    clearTimeout(hideMessage);
    message.textContent = text;
    message.hidden = !text;
    if (text) hideMessage = setTimeout(() => { message.hidden = true; }, duration);
  }

  function showNewBloom(world, busy) {
    const since = lastTick;
    lastTick = world.tick;
    if (busy || !message.hidden) {
      bloomNotice.hidden = true;
      return;
    }
    // 倍速で複数のtickが進んでも、今の画面を開いてから咲いた一輪だけを案内する。
    for (let i = world.diary.length - 1; i >= 0 && world.diary[i].tick > since; i--) {
      const entry = world.diary[i];
      if (entry.type !== 'seed-bloom') continue;
      paintFlower(bloomNotice.querySelector('canvas'), entry.color);
      bloomNotice.querySelector('span').textContent = entry.actorId + '号が運んだ種から、花が咲いたよ';
      bloomNotice.onclick = () => {
        open('memories', { kin: entry.actorId });
        content.querySelector('.seed-journey')?.scrollIntoView({ block: 'center' });
      };
      bloomNotice.hidden = false;
      clearTimeout(hideBloom);
      hideBloom = setTimeout(() => { bloomNotice.hidden = true; }, 6000);
      break;
    }
  }

  function update() {
    syncActor();
    chooseHighlight(camera, getWorld());
    const world = view(), p = world.progress;
    byId('headcount').textContent = world.characters.length + '匹';
    if (page === 'companions') {
      const key = world.characters.map(a => [a.id, a.groupId]).join('/') +
        world.groups.map(g => [g.id, !!g.split]).join('/') + world.nests.map(n => [n.x, n.y]).join('/');
      if (listKey != null && key !== listKey) return open('companions');
      listKey = key;
    }
    refreshPanel?.();
    byId('light-count').textContent = formatLight(p.balance);
    byId('speed').textContent = world.config.speed + '倍';
    const tutorial = p.tutorial;
    if (lastGuide === 'bloom' && tutorial === 'done' && world.diary.some(entry => entry.type === 'first-garden-flower')) {
      if (p.firstSite) scene.flash(p.firstSite, getTime());
      announce('初めての小花が咲いたよ。光の収支を見てみよう！', 5000);
    }
    lastGuide = tutorial;
    guide.textContent = guideText[tutorial] ?? '';
    const busy = Boolean(page || tool || camera.overview || controls.hidden || session.readOnly);
    showNewBloom(world, busy);
    byId('lesson').hidden = busy || !guideText[tutorial];
    byId('report').hidden = busy || !byId('lesson').hidden || !world.social?.report || seenReport === world.social.report;
    byId('follow').hidden = !world.character || (!camera.center && !camera.overview);
    byId('overview').lastChild.textContent = camera.overview ? '戻る' : '全景';
    byId('map-layers').hidden = !camera.overview;
    flowers.update();
    groupKey(world, camera.layer === 'groups');
    for (const layer of document.querySelectorAll('[data-layer]')) {
      layer.setAttribute('aria-pressed', String(layer.dataset.layer === camera.layer));
      layer.disabled = (layer.dataset.layer === 'visits' && !p.unlocked.puddle)
        || (layer.dataset.layer === 'light' && !p.powers.resonance);
    }
    byId('pause').textContent = paused ? '▶' : 'Ⅱ';
    byId('pause').setAttribute('aria-label', paused ? '再開' : '一時停止');
    byId('pause').disabled = byId('speed').disabled = session.readOnly;
    for (const opener of controls.querySelectorAll('[data-open]')) {
      opener.setAttribute('aria-pressed', String(opener.dataset.open === page));
    }
  }

  function fit() {
    const box = sheet.getBoundingClientRect();
    const visible = !controls.hidden && !sheet.hidden;
    const side = visible && matchMedia('(min-width: 761px)').matches;
    camera.right = side ? innerWidth - box.left : 0;
    camera.bottom = visible && !side ? innerHeight - box.top : 0;
    update();
    redraw();
    // 地図の下端ではカメラがそれ以上下がれない。選択枠にかかる分だけ道具と字幕をよける。
    surface.classList.remove('inspect-edge');
    surface.style.removeProperty('--inspect-lift');
    surface.style.removeProperty('--inspect-width');
    if ((visible && page === 'inspect') || (!page && !tool && !camera.overview && camera.selection)) {
      const target = scene.selectionBounds();
      if (!target) return;
      let lift = 0;
      for (const id of ['tools', 'observation-panel']) {
        const rect = byId(id).getBoundingClientRect();
        if (rect.right > target.left && rect.left < target.right && rect.top < target.bottom && rect.bottom > target.top) {
          lift = Math.max(lift, rect.bottom - target.top + 6);
        }
      }
      if (lift) {
        surface.classList.add('inspect-edge');
        surface.style.setProperty('--inspect-lift', Math.ceil(lift) + 'px');
        if (side) surface.style.setProperty('--inspect-width', box.left + 'px');
      }
    }
  }
  new ResizeObserver(fit).observe(sheet);

  // 群れが増えたり花の案内が折り返したりしても、地図の印が隠れない位置を使う。
  const mapLayout = new ResizeObserver(() => {
    const flowers = camera.layer === 'flowers';
    const key = byId(flowers ? 'flower-key' : 'group-key');
    if (!key.getClientRects().length) return;
    const left = key.getBoundingClientRect(), right = byId('companions').getBoundingClientRect();
    camera.mapBounds = {
      top: byId('map-layers').getBoundingClientRect().bottom + 6,
      gap: Math.max(0, innerWidth - 2 * Math.max(left.right, innerWidth - right.left) - 12),
      below: Math.max(left.bottom, right.bottom) + 6,
      bottom: byId(flowers ? 'flower-map' : 'tools').getBoundingClientRect().top - 8,
    };
    if (flowers) message.style.setProperty('--above-flowers', innerHeight - camera.mapBounds.bottom + 'px');
    fit();
  });
  for (const id of ['group-key', 'flower-key', 'flower-map', 'canvas-wrap']) mapLayout.observe(byId(id));

  function changeLayer(layer) {
    if (camera.layer === layer) return;
    if (camera.layer === 'light' && message.textContent === propagationHint) announce('');
    camera.selection = null;
    camera.flowerId = null;
    camera.mapBounds = null;
    camera.layer = layer;
  }
  function clear() {
    page = '';
    refreshPanel = null;
    listKey = null;
    confirming = null;
    sheet.hidden = true;
    document.body.classList.remove('panel-open', 'overview');
    tool = null;
    aimLabel.hidden = true;
    camera.selection = null;
    camera.targets = [];
    camera.overview = false;
    changeLayer('');
  }
  function close() {
    clear();
    fit();
  }
  function focus(point, text) {
    clear();
    camera.center = xy(point);
    camera.selection = xy(point);
    fit();
    announce(text, 5000);
  }
  function setDisplay(mode) {
    scene.cancelPointer();
    if (mode === 'normal') stopHighlights(camera, getWorld());
    if (mode === 'tour') {
      mode = 'watch';
      startHighlights(camera);
    }
    if (mode !== 'normal' && !controls.hidden) previousFocus = document.activeElement;
    controls.hidden = mode !== 'normal';
    // 観察中にHキーで字幕を消しても倍率は保つ。
    if (mode !== 'hidden') camera.watch = mode === 'watch';
    document.body.classList.toggle('quiet', mode === 'watch');
    document.body.classList.toggle('ui-hidden', mode === 'hidden');
    fit();
    if (!controls.hidden && previousFocus) {
      previousFocus.focus({ preventScroll: true });
      previousFocus = null;
    }
  }
  function toggleUI() {
    setDisplay(document.body.classList.contains('ui-hidden') ? 'normal' : 'hidden');
  }
  function follow(mode = 'normal') {
    camera.center = null;
    clear();
    setDisplay(mode);
  }
  function aim(op) {
    clear();
    tool = target(op);
    let hint = toolHints[op.type] ?? '場所を選んでね';
    if (op.type === 'move') hint = op.kind === 'twig' ? '小枝を選んでね' : '落ちた実を選んでね';
    aimLabel.firstElementChild.textContent = (TOOLS[op.type]?.label ?? labels[op.type]) + '　' + hint;
    aimLabel.hidden = false;
    fit();
  }

  function target(op) {
    return personal.includes(op.type) && op.actorId == null ? { ...op, actorId: camera.actorId } : op;
  }
  function queue(op) {
    if (session.readOnly) return announce('このタブは閲覧専用です。');
    op = target(op);
    const result = enqueueOperation(getWorld(), op);
    if (!result.ok) return announce(result.reason);
    pending = { seq: result.seq, op };
    close();
    if (paused) announce('予約しました。再開すると庭に反映されます。');
    if (paused || op.type === 'gift' || op.type === 'inherit') persist();
  }
  function result(outcome) {
    if (!outcome) return;
    const op = pending?.seq === outcome.seq && pending.op;
    pending = null;
    if (!outcome.ok) return announce(outcome.reason);
    if (outcome.targets?.length) scene.flash(outcome.targets[0], getTime());
    if (op?.type === 'inspect' && !page && !controls.hidden) {
      if (getWorld().nests.some(here(op))) open('home', op);
      else open('inspect', xy(op));
    }
    const feedback = outcome.text ?? notices[op?.type];
    if (feedback) announce(feedback);
  }

  function confirm(op) {
    open('confirm', target(op));
  }
  function open(name, arg) {
    if (name === 'home' && arg) {
      const root = getWorld();
      const nest = root.nests.find(here(arg));
      const group = root.groups.find(item => item.nestId === nest?.id);
      if (group && group.id !== view().actor?.groupId) {
        camera.actorId = root.characters.find(item => item.groupId === group.id)?.id;
      }
    }
    clear();
    page = name;
    sheet.hidden = false;
    document.body.classList.add('panel-open');
    content.replaceChildren();
    content.scrollTop = 0;
    byId('sheet-title').textContent = titles[name] + (name === 'inspect' ? pos(arg) : '');
    const world = view();
    if (['memories', 'powers', 'ledger', 'options', 'companions'].includes(name)) camera.center = null;
    const place = name === 'home' ? world.nest : arg;
    if (name !== 'friend' && Number.isInteger(place?.x) && Number.isInteger(place?.y)) {
      camera.center = xy(place);
      camera.selection = xy(place);
    }
    if (panels[name]) refreshPanel = panels[name](world, content, actions, arg);
    else if (name === 'confirm') {
      confirming = arg;
      camera.targets = confirmation(world, content, actions, arg);
    }
    else if (name === 'friend') {
      camera.center = null;
      byId('sheet-title').textContent = actorName(world.actor.id);
      content.append(row(button('なでる', () => queue({ type: 'pet' })), button('呼ぶ', () => queue({ type: 'call' }))),
        button('光遊びに誘う', () => queue({ type: 'play' }), 'primary'));
      if (world.progress.unlocked.nest) content.append(button('花を贈る', () => aim({ type: 'gift' })));
      refreshPanel = friend(world, content, actions);
      if (arg) content.append(button('足元を調べる', () => open('inspect', arg)));
    } else if (name === 'wind') {
      const directions = { N: '↑ 北へ', E: '→ 東へ', S: '↓ 南へ', W: '← 西へ' };
      content.append(row(...Object.entries(directions).map(([direction, label]) =>
        button(label, () => confirm({ type: 'wind', direction })))));
    } else if (name === 'move') {
      content.append(row(button('落ちた実', () => aim({ type: 'move', kind: 'fruit' })),
        button('小枝', () => aim({ type: 'move', kind: 'twig' }))));
    } else if (name === 'season') {
      const count = input('口数（1口100光）', 1, 1, Number.MAX_SAFE_INTEGER);
      content.append(count, button('費用を見る', () => confirm({ type: 'season', ...arg, count: count.lastChild.valueAsNumber })));
    } else if (name === 'options') {
      const manage = el('a', '復元・庭の削除');
      manage.href = '/reset';
      content.append(el('p', '世界のたね　' + world.config.seed),
        button('自動観察', () => follow('tour')),
        el('p', '遊んでいる仲間や庭のお客さんを順に追います。庭を押すと元の子に戻ります。'),
        button('バックアップを書き出す', () => exportGarden(session, getWorld()).catch(error => announce(error.message))),
        manage, el('p', '地面をドラッグすると庭を見渡せます。顔を押すとぴかりんを追いかけます。'),
        el('p', '「UIを隠す」で庭だけを表示し、庭を押すと元に戻ります。H キーでも切り替えられます。'));
      if (document.fullscreenEnabled) {
        content.append(button('全画面を切り替える', () => {
          const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
          change.catch(() => announce('全画面に切り替えられませんでした。'));
        }));
      }
    }
    fit();
  }

  function applyTool(point) {
    const world = getWorld();
    const flower = world.flowers.find(here(point));
    const op = { ...tool, ...point };
    if (tool.type === 'rule') return open('rule', { point, slot: tool.slot });
    if (tool.type === 'season') return open('season', point);
    if (tool.type === 'move') {
      if (tool.x === undefined) {
        Object.assign(tool, point);
        camera.selection = point;
        aimLabel.firstElementChild.textContent = '移動先を選んでね';
        return redraw();
      }
      return confirm({ ...tool, to: point });
    }
    if (tool.type === 'pollinate' || tool.type === 'gift') {
      if (flower?.phase !== 'bloom') return announce('咲いている花を選んでね');
      if (tool.type === 'gift') return confirm({ ...op, id: flower.id });
      if (tool.id === undefined) {
        tool.id = flower.id;
        camera.selection = point;
        aimLabel.firstElementChild.textContent = '花粉をもらう花を選んでね';
        return redraw();
      }
      op.fatherId = flower.id;
    }
    if (tool.type === 'light' && flower) op.id = flower.id;
    confirm(op);
  }

  function tap(point, actorIds, fireflyId) {
    if (camera.layer === 'flowers') return flowers.tap(point);
    if (camera.overview && camera.layer === 'light' && point) {
      camera.selection = point;
      return redraw();
    }
    if (tool) return point ? applyTool(point) : announce('庭の中を選んでね');
    if (!camera.overview && fireflyId !== undefined) return queue({ type: 'firefly', id: fireflyId });
    if ((!camera.overview || camera.layer === 'groups') && actorIds?.length) {
      if (actorIds.length > 1) return open('companions', actorIds);
      return selectActor(actorIds[0], point);
    }
    if (point) open('inspect', point);
  }

  guide.onclick = () => {
    const world = getWorld();
    const p = world.progress;
    if (p.tutorial === 'sow') {
      const site = p.firstSite && canPlant(world, p.firstSite) ? p.firstSite : plantingSite(world);
      const seed = p.seeds.find(item => item.kind === 'flower');
      if (!site || !seed) return open('seeds');
      confirm({ type: 'sow', id: seed.id, ...site });
    } else if (p.firstSite && p.tutorial === 'light') confirm({ type: 'light', ...p.firstSite });
    else if (p.firstSite) focus(p.firstSite, '最初の小花が育っています。');
  };
  byId('skip').onclick = () => queue({ type: 'skip' });
  byId('report').onclick = () => {
    const report = view().social.report;
    seenReport = report;
    focus(report, report.type === 'own-sprout' ? 'ぴかりんが植えた種から芽が出ました。' : 'ここにお花が咲いたよ！');
  };
  byId('cancel-tool').onclick = byId('close-sheet').onclick = close;
  function overview(show) {
    clear();
    camera.overview = show;
    document.body.classList.toggle('overview', show);
    fit();
  }
  byId('overview').onclick = () => overview(!camera.overview);
  byId('watch').onclick = () => follow('watch');
  byId('follow').onclick = () => follow();
  byId('hide-ui').onclick = toggleUI;
  byId('speed').onclick = () => {
    const world = getWorld();
    world.config.speed = world.config.speed === 2 ? 0.5 : world.config.speed * 2;
    resetClock();
    update();
  };
  byId('pause').onclick = () => {
    paused = !paused;
    resetClock();
    update();
    if (confirming) confirm(confirming);
    announce(paused ? '一時停止中。手入れを予約できます。' : '再開しました');
    // 停止中は次のフレームが来ないので、案内を避けて小窓を置き直す。
    if (paused) redraw();
  };
  for (const opener of controls.querySelectorAll('[data-open]')) {
    opener.onclick = () => page === opener.dataset.open ? close() : open(opener.dataset.open);
  }
  for (const layer of controls.querySelectorAll('[data-layer]')) {
    layer.onclick = () => {
      changeLayer(layer.dataset.layer);
      if (camera.layer === 'light') announce(propagationHint);
      fit();
    };
  }
  document.addEventListener('keydown', event => {
    if (event.isComposing || event.repeat || event.defaultPrevented) return;
    if (event.key === 'Escape') return controls.hidden ? setDisplay('normal') : close();
    if (event.key.toLowerCase() !== 'h' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (event.target.isContentEditable || event.target.matches?.('input, textarea, select')) return;
    toggleUI();
  });
  function start(absence) {
    pending = null;
    lastTick = getWorld().tick;
    bloomNotice.hidden = true;
    lastGuide = getWorld().progress.tutorial;
    if (!getWorld().characters.length) camera.actorId = null;
    follow();
    if (!getWorld().characters.length) overview(true);
    if (absence) announce('庭に光が' + absence + 'たまったよ', 5000);
  }
  return { camera, draw: scene.draw, fit, update, view, start, result, get paused() { return paused; } };
}
