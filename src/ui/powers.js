import { POWERS, TOOLS, previewOperation } from '../progression/garden.js';
import { AUTOMATIC } from '../progression/care.js';
import { el, input, button, select, row, pos } from './elements.js';

const explanations = {
  spread: '隣のマスまでまとめて手入れします。',
  resonance: '花に注いだ光の余りが、隣の花にも届きます。',
  watch: '朝・昼・夕の自動手入れを1枠追加します。',
  inherit: '花の特徴をひとつ選び、次の代に残せます。',
};

export function powers(world, content, { open, confirm, aim }) {
  const p = world.progress;
  for (const [key, power] of Object.entries(POWERS)) {
    const owned = key === 'watch' ? p.powers.watch === 3 : p.powers[key];
    const item = el('article');
    item.append(el('h3', power.label), el('p', explanations[key]));
    if (!owned) {
      const op = { type: 'buy', key };
      const preview = previewOperation(world, op);
      const price = key === 'watch' ? 40 * 2 ** p.powers.watch : power.cost;
      const buy = button('解放する　光 ' + price, () => confirm(op));
      buy.disabled = !preview.ok;
      item.append(buy);
      if (!preview.ok) item.append(el('small', preview.reason));
    } else item.append(el('small', '解放済み'));
    content.append(item);
  }
  if (p.powers.watch) {
    content.append(el('h3', '見守りの設定'));
    for (let slot = 0; slot < p.powers.watch; slot++) {
      const rule = p.rules[slot];
      const label = rule ? TOOLS[rule.type].label + pos(rule) + '　' + rule.spent + ' / ' + rule.budget : '新しく設定する';
      content.append(button((slot + 1) + '　' + label, () => open('rule', { slot, point: rule ?? world.nest })));
      if (rule?.reason) content.append(el('small', rule.reason));
    }
  }
  content.append(el('h3', '季節の光'),
    el('p', 'ひと口100光。好きな区画を夜に彩ります。累計 ' + p.seasonalTotal + ' 口'),
    button('区画を選ぶ', () => aim({ type: 'season' })));
}

export function ruleEditor(world, content, { aim, queue }, { slot, point }) {
  const current = world.progress.rules[slot];
  const allowed = AUTOMATIC.filter(type => world.progress.successes[type] >= 3);
  content.append(button('中心を選び直す' + pos(point), () => aim({ type: 'rule', slot })));
  if (!allowed.length) {
    content.append(el('p', '水やり・乾燥・施肥・道・光のうち、同じ手入れを3回成功させると設定できます。'));
    return;
  }
  const type = select('手入れ', Object.fromEntries(allowed.map(key => [key, TOOLS[key].label])), current?.type);
  const radius = input('半径（マス）', current?.radius ?? 1, 0, world.width + world.height);
  const threshold = input('水分のしきい値', current?.threshold ?? 0.3, 0, 1, 0.05);
  const budget = input('1日の予算', current?.budget ?? 6, 0, Number.MAX_SAFE_INTEGER);
  const reserve = input('残しておく光', current?.reserve ?? 10, 0, Number.MAX_SAFE_INTEGER);
  const priority = input('優先度（大きい順）', current?.priority ?? slot + 1, 0, Number.MAX_SAFE_INTEGER);
  const fields = { radius, threshold, budget, reserve, priority };
  function describe() {
    const name = { water: '水分がこの値未満', dry: '水分がこの値を超える', soil: '肥沃度がこの値未満',
      path: '草がこの値を超える', light: '光の蓄えがこの値未満' };
    threshold.firstChild.textContent = name[type.lastChild.value];
  }
  type.onchange = describe;
  describe();
  const form = el('form');
  form.append(type, row(radius, threshold), row(budget, reserve), priority, el('button', '見守りを設定する', 'primary'));
  form.onsubmit = event => {
    event.preventDefault();
    const rule = { x: point.x, y: point.y, type: type.lastChild.value };
    for (const [key, field] of Object.entries(fields)) rule[key] = field.lastChild.valueAsNumber;
    queue({ type: 'rule', slot, rule });
  };
  content.append(form);
  if (current) content.append(button('この枠を空にする', () => queue({ type: 'rule', slot, rule: null })));
}
