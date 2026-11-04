import { dayInfo, summarizeWorld } from '../simulation/world.js';

const actions = { explore: 'あたりを探索中', walk: 'てくてく移動中', forage: '木の実を採集中', carry: '木の実を運んでいます', eat: '木の実をいただきます', sleep: 'すやすや睡眠中', sunbathe: 'ひかりを集めています', shelter: '木の下で雨宿り', rest: 'ひと休みしています' };
const weather = { sunny: '☀ 晴れ', cloudy: '☁ くもり', rain: '☂ 雨' };
const pad = value => String(value).padStart(2, '0');

export function createObservationUI(document) {
  const byId = id => document.getElementById(id);
  let previousDiary = '';
  let previousDay = 0;

  function update(world, started) {
    const time = dayInfo(world);
    byId('world-time').textContent = `${time.day}日目 ／ ${time.phase} ${pad(time.hour)}:${pad(time.minute)}`;
    byId('weather').textContent = weather[world.weather] || world.weather;
    byId('garden').setAttribute('aria-label', `${time.day}日目、${time.phase}。${weather[world.weather]}。ぴかりんは${actions[world.character.action] || 'ひと休みしています'}。`);
    if (!started) return;
    byId('current-action').textContent = actions[world.character.action] || 'ひと休みしています';
    for (const [name, value] of [['food', 100 - world.character.hunger], ['energy', world.character.energy], ['light', world.character.light]]) {
      const rounded = Math.round(value);
      byId(`need-${name}`).value = rounded;
      byId(`need-${name}-text`).textContent = rounded;
    }
    const signature = JSON.stringify(world.diary.slice(-5));
    if (signature !== previousDiary) {
      previousDiary = signature;
      const entries = world.diary.slice(-5).reverse().map(entry => {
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
    if (previousDay !== time.day || world.tick % 40 === 0) {
      previousDay = time.day;
      const summary = summarizeWorld(world);
      byId('landscape-note').textContent = `木々 ${summary.trees}本 · 小さな芽 ${summary.seedlings}本 · 残った種 ${summary.seeds}粒 · 足あとが残る場所 ${summary.pathTiles}か所`;
    }
  }

  function start(world) {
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
    element.classList.toggle('error', !result.ok);
    element.textContent = result.ok
      ? `自動保存しました · ${time.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })} · このブラウザに保存`
      : `保存できませんでした · ${result.error}`;
  }

  return { update, start, notice, saved };
}
