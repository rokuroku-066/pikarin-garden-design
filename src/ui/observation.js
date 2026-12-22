import { dayInfo } from '../simulation/world.js';
import { seasonInfo } from '../simulation/time.js';
import { describeAction } from './narrative.js';
import { actorName } from '../simulation/actors.js';
import { isSnowing } from '../simulation/seasons.js';
import { moonPhase, paintMoon } from '../rendering/moonlight.js';

const weather = { sunny: '☀ 晴れ', cloudy: '☁ くもり', rain: '☂ 雨' };
const pad = value => String(value).padStart(2, '0');

export function createObservationUI(document) {
  const byId = id => document.getElementById(id);
  const dial = byId('moon');
  let lastPhase;

  function update(world, started, pose, highlight, humming) {
    const time = dayInfo(world);
    const season = seasonInfo(world);
    byId('world-time').textContent = `${season.label} · ${time.day}日目 ／ ${time.phase} ${pad(time.hour)}:${pad(time.minute)}`;
    const sky = isSnowing(world) ? '❄ 雪' : weather[world.weather] || world.weather;
    byId('weather').textContent = sky;
    const moon = time.phase === '夜' ? moonPhase(world.tick) : null;
    dial.hidden = !moon;
    if (moon && moon.phase !== lastPhase) {
      dial.setAttribute('aria-label', moon.name);
      paintMoon(dial, moon);
      lastPhase = moon.phase;
    }
    document.body.dataset.phase = time.phase;
    document.body.dataset.weather = world.weather;
    const action = highlight ?? describeAction(world, pose, humming);
    const name = world.actor && world.characters.length > 1 ? actorName(world.actor.id) : '';
    const caption = name && !highlight ? name + '　' + action : action;
    const subject = world.character && !highlight ? (name || 'ぴかりん') + 'は' : '';
    byId('garden').setAttribute('aria-label', `${season.label}、${time.day}日目、${time.phase}。${sky}。${subject}${action}。`);
    if (!started) return;
    byId('current-action').textContent = caption;
  }

  function start(world) {
    document.body.classList.add('observing');
    byId('setup-panel').hidden = true;
    // 非表示の設定も無効化し、開始後に入力が残らないようにする。
    for (const element of byId('setup-form').elements) element.disabled = true;
    byId('observation-panel').hidden = false;
    update(world, true);
  }

  function notice(message) {
    byId('notice').textContent = message || '';
    byId('notice').hidden = !message;
  }

  function saved(result, time) {
    const element = byId('save-status');
    const warning = result.ok ? '' : result.error?.startsWith('保存できませんでした')
      ? result.error : `保存できませんでした · ${result.error}`;
    element.classList.toggle('error', !result.ok);
    byId('save-warning').hidden = result.ok;
    byId('save-warning').textContent = warning;
    element.textContent = result.ok
      ? `自動保存しました · ${time.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })} · このブラウザに保存`
      : warning;
  }

  return { update, start, notice, saved };
}
