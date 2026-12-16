export const byId = id => document.getElementById(id);

export function el(tag, text = '', className = '') {
  const node = document.createElement(tag);
  if (text !== '') node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function button(label, action, className) {
  const node = el('button', label, className);
  node.type = 'button';
  node.onclick = action;
  return node;
}

export function row(...children) {
  const node = el('div', '', 'row');
  node.append(...children);
  return node;
}

export function select(label, items, value) {
  const field = el('label', label);
  const choices = el('select');
  for (const [key, name] of Object.entries(items)) choices.add(new Option(name, key));
  if (value !== undefined) choices.value = value;
  field.append(choices);
  return field;
}

export function input(label, value, min, max, step = 1) {
  const field = el('label', label);
  field.append(Object.assign(el('input'), { type: 'number', min, max, step, value, required: true }));
  return field;
}

export const pos = point => '（' + (point.x + 1) + ', ' + (point.y + 1) + '）';
export const here = point => item => item.x === point.x && item.y === point.y;
export const percent = value => Math.round(value * 100) + '%';
export const types = { leafWidth: '葉幅', branchSpread: '枝の広がり', height: '背丈',
  flowerCluster: '花の密度', color: '花色', bloomTime: '開花時間', retention: '光の保持力' };
export const phases = { sprout: '芽', bud: 'つぼみ', bloom: '開花', seed: '種づくり', dormant: '休眠' };
const times = { day: '昼咲き', night: '夜咲き', any: '昼も夜も' };

export function traits(heritage) {
  const list = el('dl', '', 'traits');
  for (const [key, name] of Object.entries(types)) {
    const value = heritage[key];
    if (value === undefined) continue;
    const text = typeof value === 'number' ? percent(value) : times[value] ?? value;
    const description = el('dd', text);
    if (key === 'color') description.style.borderLeft = '12px solid ' + value;
    list.append(el('dt', name), description);
  }
  return list;
}

export function familyName(world, item) {
  return world.progress.families[item.heritage.family]?.name ?? '系統 ' + item.heritage.family;
}
