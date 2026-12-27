import { enqueueOperation } from '../progression/operations.js';
import { createScene } from './scene.js';
import { createAmbienceUI } from './ambience.js';
import { createFlowerMap } from './flower-map.js';
import { byId, button, el, row, here, pos } from './elements.js';
import { home, inspect } from './inspection.js';
import { memories } from './records.js';
import { exportGarden } from './backup.js';
import { paintIcons } from './icons.js';
import { paintBlossom } from '../rendering/wildflowers.js';
import { vegetationZones } from '../rendering/vegetation-map.js';
import { actorName, actorView } from '../simulation/actors.js';
import { companions, friend, createGroupKey } from './companions.js';
import { startHighlights, chooseHighlight, stopHighlights } from './highlights.js';

const titles = {
  memories: '思い出帳', home: '寝床', friend: 'ぴかりん',
  companions: '仲間たち', inspect: '土地と植物', options: '庭の設定',
};
const panels = { memories, home, inspect, companions };
const personal = ['pet', 'call', 'play', 'gift'];
const notices = { play: '光遊びに誘いました', call: 'ぴかりんを呼びました', gift: '花飾りを贈りました',
  pin: '思い出帳を更新しました', name: '系統に名前を付けました' };
const xy = ({ x, y }) => ({ x, y });

export function createGameUI(canvas, { session, photo, getWorld, persist, resumeClock, redraw }) {
  const sheet = byId('sheet'), content = byId('sheet-content');
  const controls = byId('controls');
  const message = byId('message');
  const bloomNotice = byId('seed-bloom');
  let lastTick, hideBloom;
  let paused = false;
  let previousFocus;
  let page = '';
  let hideMessage;
  let pending;
  let seenReport;
  let refreshPanel;
  let listKey;
  const scene = createScene(canvas, {
    selectPoint, redraw, isQuiet: () => controls.hidden, restore: () => setDisplay('normal'), dragStart: () => {
      if (page || camera.selection) close();
      byId('follow').hidden = false;
    },
  });
  const camera = scene.camera;
  const ambience = createAmbienceUI();
  const surface = canvas.closest('.garden-panel');
  const flowers = createFlowerMap(camera, getWorld, fit, plant => open('inspect', xy(plant)));
  const mapKeys = { groups: byId('group-key'), flowers: byId('flower-key'), vegetation: byId('vegetation-key') };
  const groupKey = createGroupKey(mapKeys.groups);
  for (const { name, color } of Object.values(vegetationZones)) {
    const label = el('span', name);
    label.style.setProperty('--swatch', color);
    mapKeys.vegetation.append(label);
  }
  const actions = { session, photo, open, queue, focus, selectActor };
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
    if (lost && ['friend', 'home', 'inspect', 'memories'].includes(page)) clear();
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
      paintBlossom(bloomNotice.querySelector('canvas'), entry.color);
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
    const world = view();
    byId('home').disabled = !world.character;
    byId('headcount').textContent = world.characters.length + '匹';
    if (page === 'companions') {
      const key = world.characters.map(a => [a.id, a.groupId]).join('/') +
        world.groups.map(g => [g.id, !!g.split]).join('/') + world.nests.map(n => [n.x, n.y]).join('/');
      if (listKey != null && key !== listKey) return open('companions');
      listKey = key;
    }
    refreshPanel?.();
    byId('speed').textContent = world.config.speed + '倍';
    const busy = Boolean(page || camera.overview || controls.hidden || session.readOnly);
    showNewBloom(world, busy);
    byId('report').hidden = busy || !world.social?.report || seenReport === world.social.report;
    byId('follow').hidden = !world.character || (!camera.center && !camera.overview && !camera.zoom && camera.yaw == null);
    byId('overview').lastChild.textContent = camera.overview ? '戻る' : '全景';
    byId('map-layers').hidden = !camera.overview;
    flowers.update();
    groupKey(world, camera.layer === 'groups');
    mapKeys.vegetation.hidden = camera.layer !== 'vegetation';
    for (const layer of document.querySelectorAll('[data-layer]')) {
      layer.setAttribute('aria-pressed', String(layer.dataset.layer === camera.layer));
    }
    byId('pause').textContent = paused ? '▶' : 'Ⅱ';
    byId('pause').setAttribute('aria-label', paused ? '再開' : '一時停止');
    byId('pause').disabled = byId('speed').disabled = session.readOnly;
    for (const opener of controls.querySelectorAll('[data-open]')) {
      opener.setAttribute('aria-pressed', String(opener.dataset.open === page));
    }
  }

  function draw(world, layout, time, reduced) {
    scene.draw(world, layout, time, reduced);
    // 歩幅の途中でも足が着くので、実際に描けたコマの姿勢を渡す。
    if (!camera.watch) return ambience.stop();
    ambience.update(view(), camera, paused, layout.figures.find(f => f.focused)?.pose, reduced);
  }

  function fit() {
    const box = sheet.getBoundingClientRect();
    const visible = !controls.hidden && !sheet.hidden;
    camera.right = visible ? innerWidth - box.left : 0;
    update();
    redraw();
    // 地図の下端ではカメラがそれ以上下がれない。選択枠にかかる分だけメニューと字幕をよける。
    surface.classList.remove('inspect-edge');
    surface.style.removeProperty('--inspect-lift');
    if ((visible && page === 'inspect') || (!page && !camera.overview && camera.selection)) {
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
      }
    }
  }
  new ResizeObserver(fit).observe(sheet);

  // 群れが増えたり花の案内が折り返したりしても、地図の印が隠れない位置を使う。
  const mapLayout = new ResizeObserver(() => {
    const flowers = camera.layer === 'flowers';
    const key = mapKeys[camera.layer];
    if (!key?.getClientRects().length) return;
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
  for (const item of [...Object.values(mapKeys), byId('flower-map'), byId('canvas-wrap')]) mapLayout.observe(item);

  function changeLayer(layer) {
    if (camera.layer === layer) return;
    camera.selection = null;
    camera.flowerId = null;
    camera.mapBounds = null;
    camera.layer = layer;
  }
  function clear() {
    page = '';
    refreshPanel = null;
    listKey = null;
    sheet.hidden = true;
    document.body.classList.remove('panel-open', 'overview');
    camera.selection = null;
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
    camera.pitch = camera.yaw = camera.zoom = undefined;
    clear();
    setDisplay(mode);
  }
  function queue(op) {
    if (session.readOnly) return announce('このタブは閲覧専用です。');
    if (personal.includes(op.type)) op = { ...op, actorId: camera.actorId };
    const result = enqueueOperation(getWorld(), op);
    if (!result.ok) return announce(result.reason);
    pending = { seq: result.seq, op };
    close();
    if (paused) announce('予約しました。再開すると庭に反映されます。');
    if (paused || op.type === 'gift') persist();
  }
  function result(outcome) {
    if (!outcome) return;
    const op = pending?.seq === outcome.seq && pending.op;
    pending = null;
    if (!outcome.ok) return announce(outcome.reason);
    const feedback = outcome.text ?? notices[op?.type];
    if (feedback) announce(feedback);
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
    if (['memories', 'options', 'companions'].includes(name)) camera.center = null;
    const place = name === 'home' ? world.nest : arg;
    if (name !== 'friend' && Number.isInteger(place?.x) && Number.isInteger(place?.y)) {
      camera.center = xy(place);
      camera.selection = xy(place);
    }
    if (panels[name]) refreshPanel = panels[name](world, content, actions, arg);
    else if (name === 'friend') {
      camera.center = null;
      byId('sheet-title').textContent = actorName(world.actor.id);
      content.append(row(button('なでる', () => queue({ type: 'pet' })), button('呼ぶ', () => queue({ type: 'call' }))),
        button('光遊びに誘う', () => queue({ type: 'play' }), 'primary'));
      refreshPanel = friend(world, content, actions);
      if (arg) content.append(button('足元を調べる', () => open('inspect', arg)));
    } else if (name === 'options') {
      const manage = el('a', '復元・庭の削除');
      manage.href = '/reset';
      content.append(el('p', '世界のたね　' + world.config.seed), ambience.setting,
        button('自動観察', () => follow('tour')),
        el('p', '遊んでいる仲間や庭のお客さんを順に追います。庭をクリックすると元の子に戻ります。'),
        button('バックアップを書き出す', () => exportGarden(session, getWorld()).catch(error => announce(error.message))),
        manage, el('p', '左ドラッグで移動、右ドラッグで回転、ホイールで拡大・縮小できます。顔を押すと元の視点で追いかけます。'),
        el('p', '「UIを隠す」で庭だけを表示し、庭をクリックすると元に戻ります。H キーでも切り替えられます。'));
      if (document.fullscreenEnabled) {
        content.append(button('全画面を切り替える', () => {
          const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
          change.catch(() => announce('全画面に切り替えられませんでした。'));
        }));
      }
    }
    fit();
  }

  function selectPoint(point, actorIds) {
    if (camera.layer === 'flowers') return flowers.selectAt(point);
    if ((!camera.overview || camera.layer === 'groups') && actorIds?.length) {
      if (actorIds.length > 1) return open('companions', actorIds);
      return selectActor(actorIds[0], point);
    }
    if (point) open('inspect', point);
  }

  byId('report').onclick = () => {
    const report = view().social.report;
    seenReport = report;
    focus(report, 'ぴかりんが植えた種から芽が出ました。');
  };
  byId('close-sheet').onclick = close;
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
    update();
  };
  byId('pause').onclick = () => {
    paused = !paused;
    if (!paused) resumeClock();
    update();
    announce(paused ? '一時停止中です' : '再開しました');
    // 停止中は次のフレームが来ないので、案内を避けて小窓を置き直す。
    if (paused) redraw();
  };
  for (const opener of controls.querySelectorAll('[data-open]')) {
    opener.onclick = () => page === opener.dataset.open ? close() : open(opener.dataset.open);
  }
  for (const layer of controls.querySelectorAll('[data-layer]')) {
    layer.onclick = () => {
      changeLayer(layer.dataset.layer);
      fit();
    };
  }
  document.addEventListener('keydown', event => {
    if (byId('display-failure').open) return;
    if (event.isComposing || event.repeat || event.defaultPrevented) return;
    if (event.key === 'Escape') return controls.hidden ? setDisplay('normal') : close();
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (event.target.isContentEditable || event.target.matches?.('input, textarea, select')) return;
    if (event.key.toLowerCase() === 'h') toggleUI();
    if (event.key.toLowerCase() === 'm' && camera.watch) {
      ambience.toggle();
      redraw();
    }
  });
  function start() {
    pending = null;
    lastTick = getWorld().tick;
    bloomNotice.hidden = true;
    if (!getWorld().characters.length) camera.actorId = null;
    follow();
    if (!getWorld().characters.length) overview(true);
  }
  return { camera, draw, fit, update, view, start, result, stopAudio: ambience.stop,
    get paused() { return paused; } };
}
