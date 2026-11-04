import { dayInfo } from '../simulation/world.js';
import { seasonInfo } from '../simulation/time.js';
import { describeAction, describePlace } from './narrative.js';

const weather = { sunny: '☀ 晴れ', cloudy: '☁ くもり', rain: '☂ 雨' };
const pad = value => String(value).padStart(2, '0');

export function createObservationUI(document) {
  const byId = id => document.getElementById(id);
  let previousDiary = '';

  function update(world, started) {
    const time = dayInfo(world);
    const season = seasonInfo(world);
    byId('world-time').textContent = `${season.label} · ${time.day}日目 ／ ${time.phase} ${pad(time.hour)}:${pad(time.minute)}`;
    byId('weather').textContent = weather[world.weather] || world.weather;
    document.body.dataset.phase = time.phase;
    document.body.dataset.weather = world.weather;
    byId('garden').setAttribute('aria-label', `${season.label}、${time.day}日目、${time.phase}。${weather[world.weather]}。ぴかりんは${describeAction(world)}。`);
    if (!started) return;
    byId('current-action').textContent = describeAction(world);
    byId('current-place').textContent = describePlace(world);
    const signature = JSON.stringify(world.diary.slice(-3));
    if (signature !== previousDiary) {
      previousDiary = signature;
      const entries = world.diary.slice(-3).reverse().map(entry => {
        const li = document.createElement('li');
        const stamp = document.createElement('time');
        const moment = dayInfo({ tick: entry.tick });
        stamp.textContent = `${moment.day}日目 ${pad(moment.hour)}:${pad(moment.minute)}`;
        const p = document.createElement('p');
        p.textContent = entry.text;
        li.append(stamp, p);
        return li;
      });
      byId('diary').replaceChildren(...entries);
    }
  }

  function start(world) {
    document.body.classList.add('observing');
    byId('setup-panel').hidden = true;
    // 非表示の設定も無効化し、開始後に入力が残らないようにする。
    for (const element of byId('setup-form').elements) element.disabled = true;
    byId('observation-panel').hidden = false;
    byId('garden-heading').textContent = '今日も、箱庭のなかで';
    byId('live-dot').classList.add('started');
    byId('world-mode').textContent = 'そっと観察中';
    byId('world-seed').textContent = world.config.seed;
    byId('fixed-speed').textContent = `1日 ≈ ${10 / world.config.speed}分`;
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

  function avoidCharacter(bounds) {
    if (!bounds) return;
    const canvas = byId('garden'), garden = canvas.getBoundingClientRect();
    const panel = byId('observation-panel').parentElement.getBoundingClientRect();
    const scale = garden.width / canvas.width;
    const actor = { left: garden.left + bounds.left * scale - 12,
      top: garden.top + bounds.top * scale - 12,
      right: garden.left + (bounds.left + bounds.width) * scale + 12,
      bottom: garden.top + (bounds.top + bounds.height) * scale + 12 };
    const overlaps = left => actor.left < left + panel.width && actor.right > left
      && actor.top < panel.bottom && actor.bottom > panel.top;
    const opposite = document.documentElement.clientWidth - panel.right;
    // 移動した側を保ち、主役を避けられるときだけ切り替える。
    if (overlaps(panel.left) && !overlaps(opposite)) document.body.classList.toggle('diary-left');
  }

  return { update, start, notice, saved, avoidCharacter };
}
