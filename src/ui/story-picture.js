import { ADDITIONS, completedBuilding, construction, nextAddition, renovationSite } from '../simulation/settlements.js';
import { paintSettlement } from '../rendering/settlements.js';
import { paintHabitFrame } from '../rendering/habit-portraits.js';
import { paintStrollMap } from '../rendering/stroll-map.js';
import { familyStory } from './family-story.js';
import { garlandPicture } from './garland.js';

export function storyPicture(world, camera) {
  const { actorId, tour } = camera;
  if (!actorId || camera.center || camera.overview || camera.right || camera.selection) return;
  const shot = tour?.shot;
  if (tour && shot?.key !== actorId) return;
  if (shot?.story === 'garland') {
    return garlandPicture(world, world.characters.find(a => a.id === actorId), tour.garland);
  }
  if (shot?.story === 'stroll') {
    const actor = world.characters.find(a => a.id === actorId);
    const task = actor?.social.task;
    if (task?.kind === 'stroll') return { actor, label: 'お散歩　' + (task.index + 1) + '/2' };
    return;
  }
  if (shot?.story === 'inherit') {
    const child = world.characters.find(a => a.id === actorId);
    const story = child && familyStory(world, child);
    if (story?.kind === 'inherit') return { story, label: '親子の思い出　' + story.parent.id + '号 → ' + actorId + '号' };
    return;
  }
  if (!shot?.caption) {
    const project = construction(world, actorId);
    if (project?.parts.length && world.characters.find(a => a.id === actorId)?.character.action === 'build') {
      return { site: project, label: '建築中　' + (project.parts.length + 1) + '/4' };
    }
  }
  if (tour && !['renovation', 'completion'].includes(shot.story)) return;
  const site = renovationSite(world, actorId);
  if (site) {
    if (site.renovator?.id === actorId) {
      const slot = nextAddition(site);
      return { site, slot, label: ADDITIONS[slot] + 'の作業中' };
    }
    const { slot, remade } = site.renovations.at(-1);
    return { site, slot, label: ADDITIONS[slot] + (remade ? 'を模様替え' : 'が完成！') };
  }
  const finished = completedBuilding(world, actorId);
  if (finished) return { site: finished.site, label: '完成！' };
}

// ラベルが移動した後の画面座標を使う。空きがなければ主役と字幕を優先する。
function position(wrap, card, layout, site) {
  const { placement, tile, offsetX, offsetY, characterBounds, dreamBounds } = layout;
  const scale = placement.width / layout.pixelWidth;
  const avoid = [...document.querySelectorAll('.garden-caption, #controls > *, #observation-panel, .notice-stack')]
    .map(node => node.getBoundingClientRect()).filter(b => b.width && b.height);
  const reserve = b => {
    if (b) avoid.push(new DOMRect(placement.left + b.left * scale, placement.top + b.top * scale,
      b.width * scale, b.height * scale));
  };
  reserve(characterBounds);
  reserve(dreamBounds);
  if (site && layout.tileBox) {
    const b = layout.tileBox(site);
    reserve({ left: b.left - 40, top: b.top - 90, width: b.right - b.left + 80, height: b.bottom - b.top + 120 });
  } else if (site) reserve({ left: offsetX + (site.x + .5) * tile - 25, top: offsetY + (site.y + .7) * tile - 43,
    width: 51, height: 48 });
  const width = card.offsetWidth, height = card.offsetHeight;
  const right = wrap.clientWidth - width - 16, bottom = wrap.clientHeight - height - 16;
  const rows = [16, ...avoid.map(b => Math.ceil(b.bottom + 10)), bottom].sort((a, b) => a - b);
  for (const y of rows) {
    if (y < 16 || y > bottom) continue;
    for (const x of [right, 16]) {
      if (x < 16 || x > right || avoid.some(b => x + width + 8 > b.left && x < b.right + 8
        && y + height + 8 > b.top && y < b.bottom + 8)) continue;
      card.style.left = x + 'px';
      card.style.top = y + 'px';
      return true;
    }
  }
  return false;
}

export function createStoryPicture(wrap, camera) {
  const card = document.createElement('div');
  const canvas = document.createElement('canvas'), label = document.createElement('span');
  card.className = 'story-picture';
  card.hidden = true;
  card.append(canvas, label);
  wrap.append(card);
  return (world, layout, time, reduced) => {
    const picture = !document.body.classList.contains('ui-hidden') && storyPicture(world, camera);
    if (!picture) {
      card.hidden = true;
      return;
    }
    const { site, slot, story } = picture;
    if (picture.paint) picture.paint(canvas);
    else if (picture.actor) paintStrollMap(canvas, world, picture.actor);
    else if (site) paintSettlement(canvas, world, site, { time: reduced ? 0 : time, slot });
    else paintHabitFrame(canvas, story, world.tick - story.tick, reduced);
    if (label.textContent !== picture.label) label.textContent = picture.label;
    card.hidden = false;
    card.hidden = !position(wrap, card, layout, site);
  };
}
