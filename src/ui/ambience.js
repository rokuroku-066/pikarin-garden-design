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
  const toggle = byId('ambience-toggle');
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
  setting.append(label, level, slider, el('small', '観察中は右上のスピーカーか M キーで消音・解除できます。'));
  const settings = readVolume();
  const actionSounds = createActionSounds();

  function display() {
    const volume = settings.muted ? 0 : settings.volume;
    slider.value = volume;
    level.textContent = volume ? volume + '%' : '消音';
    slider.setAttribute('aria-valuetext', level.textContent);
    toggle.setAttribute('aria-pressed', String(volume > 0));
    toggle.title = volume ? '環境音を消す（M）' : '環境音を鳴らす（M）';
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
    actionSounds(null);
    player.stop();
  }

  function update(world, camera, paused) {
    if (!camera.watch || camera.overview || paused || settings.muted || document.hidden || byId('display-failure').open) {
      warning.hidden = true;
      return stop();
    }
    const focus = camera.tour?.shot?.point;
    const volume = settings.volume / 100;
    player.update(ambienceLevels(world, focus, volume), actionSounds(focus ? null : world), volume);
  }

  return { setting, update, stop, toggle() { change(settings.muted ? settings.volume : 0); } };
}
