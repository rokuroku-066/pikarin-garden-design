import { ambienceLevels } from '../audio/ambience.js';
import { createActionSounds } from '../audio/actions.js';
import { createPlayer } from '../audio/player.js';
import { byId, el } from './elements.js';

const volumeKey = 'pikarin-garden.ambience-volume';

function readVolume() {
  try {
    const saved = JSON.parse(localStorage.getItem(volumeKey));
    if (Number.isInteger(saved?.volume) && saved.volume > 0 && saved.volume <= 100
      && typeof saved.muted === 'boolean') return saved;
  } catch { /* 保存先が使えないときはページ内だけで調整する。 */ }
  return { volume: 35, muted: false };
}

export function createAmbienceUI() {
  const warning = byId('ambience-warning');
  const player = createPlayer(error => {
    console.warn('環境音を再生できませんでした。', error);
    warning.hidden = false;
  });
  const setting = el('div', '', 'ambience-setting');
  const label = el('label', '観察中の環境音');
  const level = el('span');
  const slider = el('input');
  slider.type = 'range';
  slider.id = label.htmlFor = 'ambience-volume';
  slider.min = 0;
  slider.max = 100;
  setting.append(label, level, slider, el('small', '観察中は M キーで消音・解除できます。'));
  const settings = readVolume();
  const actionSounds = createActionSounds();
  let lastTick, lastFocus, lastMoving;

  function display() {
    const volume = settings.muted ? 0 : settings.volume;
    slider.value = volume;
    level.textContent = volume ? volume + '%' : '消音';
    slider.setAttribute('aria-valuetext', level.textContent);
  }

  function change(volume) {
    settings.muted = !volume;
    if (volume) settings.volume = volume;
    display();
    try { localStorage.setItem(volumeKey, JSON.stringify(settings)); } catch { /* ページ内では設定を保つ。 */ }
  }
  display();
  slider.oninput = () => change(slider.valueAsNumber);

  function stop() {
    if (lastTick == null) return;
    lastTick = undefined;
    warning.hidden = true;
    actionSounds(null);
    player.stop();
  }

  function update(world, camera, paused, pose, reduced) {
    if (!camera.watch || camera.overview || paused || settings.muted || document.hidden || byId('display-failure').open) {
      return stop();
    }
    const focus = camera.tour?.shot?.point;
    const cue = actionSounds(focus ? null : world, pose);
    // 歩みや観察先が変わらないコマでは、周囲の木や水辺を調べ直さない。
    if (!cue && lastTick === world.tick && lastFocus === focus && lastMoving === pose?.moving) return;
    lastTick = world.tick;
    lastFocus = focus;
    lastMoving = pose?.moving;
    const volume = settings.volume / 100;
    player.update(ambienceLevels(world, focus, volume, pose, reduced), cue, volume);
  }

  return { setting, update, stop, toggle() { change(settings.muted ? settings.volume : 0); } };
}
