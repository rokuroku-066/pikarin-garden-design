import { TOOLS, enqueueOperation, formatLight, plantingSite } from '../progression/garden.js';
import { canPlant } from '../progression/lineage.js';
import { createScene } from './scene.js';
import { byId, button, el, row, here, input, pos } from './elements.js';
import { care, seedBox, home, inspect, confirmation, labels } from './gardening.js';
import { powers, ruleEditor } from './powers.js';
import { ledger, memories } from './records.js';
import { exportGarden } from './backup.js';
import { paintIcons } from './icons.js';

const titles = {
  care: '手入れ', seeds: '種箱', powers: '光の力', memories: '思い出帳', ledger: '光の収支',
  home: '寝床', friend: 'ぴかりん', inspect: '土地と植物', confirm: '手入れの確認',
  wind: 'そよ風の向き', move: '移すもの', options: '庭の設定', rule: '見守りの設定', season: '季節の光',
};
const panels = { care, seeds: seedBox, powers, memories, ledger, home, inspect, rule: ruleEditor };
const guideText = { sow: '最初の種をまいてみよう', light: '種に光を注いでみよう', bloom: '芽が出たよ。見に行く' };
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
  let paused = false;
  let previousFocus;
  let tool = null;
  let page = '';
  let hideMessage;
  let pending;
  let confirming;
  let seenReport;
  let lastGuide;
  const scene = createScene(canvas, {
    tap, redraw, isQuiet: () => controls.hidden, restore: () => setDisplay('normal'), dragStart: () => {
      if (page) close();
      byId('follow').hidden = false;
    },
  });
  const camera = scene.camera;
  const actions = { session, open, queue, focus, aim, confirm, get paused() { return paused; } };
  paintIcons();

  function announce(text, duration = 3000) {
    clearTimeout(hideMessage);
    message.textContent = text;
    message.hidden = !text;
    if (text) hideMessage = setTimeout(() => { message.hidden = true; }, duration);
  }

  function update() {
    const world = getWorld(), p = world.progress;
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
    byId('lesson').hidden = busy || !guideText[tutorial];
    byId('report').hidden = busy || !byId('lesson').hidden || !world.social.report || seenReport === world.social.report;
    byId('follow').hidden = !camera.center && !camera.overview;
    byId('overview').lastChild.textContent = camera.overview ? '戻る' : '全景';
    byId('map-layers').hidden = !camera.overview;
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
  }
  new ResizeObserver(fit).observe(sheet);

  function clear() {
    page = '';
    confirming = null;
    sheet.hidden = true;
    document.body.classList.remove('panel-open', 'overview');
    tool = null;
    aimLabel.hidden = true;
    camera.selection = null;
    camera.targets = [];
    camera.overview = false;
    camera.layer = '';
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
    if (mode !== 'normal' && !controls.hidden) previousFocus = document.activeElement;
    controls.hidden = mode !== 'normal';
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
    tool = op;
    let hint = toolHints[op.type] ?? '場所を選んでね';
    if (op.type === 'move') hint = op.kind === 'twig' ? '小枝を選んでね' : '落ちた実を選んでね';
    aimLabel.firstElementChild.textContent = (TOOLS[op.type]?.label ?? labels[op.type]) + '　' + hint;
    aimLabel.hidden = false;
    fit();
  }

  function queue(op) {
    if (session.readOnly) return announce('このタブは閲覧専用です。');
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
      if (here(getWorld().nest)(op)) open('home');
      else open('inspect', xy(op));
    }
    const feedback = outcome.text ?? notices[op?.type];
    if (feedback) announce(feedback);
  }

  function confirm(op) {
    open('confirm', op);
  }
  function open(name, arg) {
    clear();
    page = name;
    sheet.hidden = false;
    document.body.classList.add('panel-open');
    content.replaceChildren();
    content.scrollTop = 0;
    byId('sheet-title').textContent = titles[name] + (name === 'inspect' ? pos(arg) : '');
    const world = getWorld();
    if (['memories', 'powers', 'ledger', 'options'].includes(name)) camera.center = null;
    const place = name === 'home' ? world.nest : arg;
    if (Number.isInteger(place?.x) && Number.isInteger(place?.y)) {
      camera.center = xy(place);
      camera.selection = xy(place);
    }
    if (panels[name]) panels[name](world, content, actions, arg);
    else if (name === 'confirm') {
      confirming = arg;
      camera.targets = confirmation(world, content, actions, arg);
    }
    else if (name === 'friend') {
      camera.center = null;
      content.append(row(button('なでる', () => queue({ type: 'pet' })), button('呼ぶ', () => queue({ type: 'call' }))),
        button('光遊びに誘う', () => queue({ type: 'play' }), 'primary'));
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
        button('バックアップを書き出す', () => exportGarden(session, world).catch(error => announce(error.message))),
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

  function tap(point, actor, fireflyId) {
    if (camera.overview && camera.layer === 'light' && point) {
      camera.selection = point;
      return redraw();
    }
    if (tool) return point ? applyTool(point) : announce('庭の中を選んでね');
    if (!camera.overview && fireflyId !== undefined) return queue({ type: 'firefly', id: fireflyId });
    if (!camera.overview && actor) {
      if (!session.readOnly) queue({ type: 'pet' });
      return open('friend', point);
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
    const report = getWorld().social.report;
    seenReport = report;
    focus(report, report.type === 'own-sprout' ? 'ぴかりんが植えた種から芽が出ました。' : 'ここにお花が咲いたよ！');
  };
  byId('cancel-tool').onclick = byId('close-sheet').onclick = close;
  byId('overview').onclick = () => {
    const show = !camera.overview;
    clear();
    camera.overview = show;
    document.body.classList.toggle('overview', show);
    fit();
  };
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
  };
  for (const opener of controls.querySelectorAll('[data-open]')) {
    opener.onclick = () => page === opener.dataset.open ? close() : open(opener.dataset.open);
  }
  for (const layer of controls.querySelectorAll('[data-layer]')) {
    layer.onclick = () => {
      camera.layer = layer.dataset.layer;
      if (camera.layer === 'light') announce('花を押すと、光が届く範囲を確認できます。');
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
    lastGuide = getWorld().progress.tutorial;
    follow();
    if (absence) announce('庭に光が' + absence + 'たまったよ', 5000);
  }
  return { camera, draw: scene.draw, update, start, result, get paused() { return paused; } };
}
