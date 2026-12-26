const colors = ['#fff3a6', '#a2f0ec', '#ffb4a9', '#b9beff', '#f2c4ff'];
const edge = '#203a2a';
const shapes = [
  null, [[0, -7], [7, 0], [0, 7], [-7, 0]], [[0, -7], [7, 5], [-7, 5]],
  [[-5, -5], [5, -5], [5, 5], [-5, 5]],
  [[0, 6], [-6, 0], [-6, -4], [-3, -6], [0, -4], [3, -6], [6, -4], [6, 0]],
];

// 群れの番号が一巡しても、同時に暮らしている群れには空いている色と形を使う。
export function groupMarks(groups) {
  const used = new Set(), marks = new Map();
  for (const { id } of groups) {
    // すべての色を使ったら、次の一巡は形との組み合わせを一つずらす。
    if (used.size === colors.length) used.clear();
    const cycle = Math.floor(marks.size / colors.length);
    let slot = (id - 1) % colors.length;
    while (used.has(slot)) slot = (slot + 1) % colors.length;
    used.add(slot);
    marks.set(id, { color: colors[slot], shape: (slot + cycle) % shapes.length });
  }
  return marks;
}

export function drawGroupMark(ctx, { color, shape }, x, y) {
  ctx.beginPath();
  if (shape === 0) ctx.arc(x, y, 5.5, 0, Math.PI * 2);
  else {
    for (const [dx, dy] of shapes[shape]) ctx.lineTo(x + dx, y + dy);
    ctx.closePath();
  }
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = edge;
  ctx.stroke();
}

export function drawGroupMap(ctx, world, { tile, figures }) {
  const marks = groupMarks(world.groups);
  const actors = new Map(world.characters.map(actor => [actor.id, actor]));
  for (const group of world.groups) {
    const nest = world.nests.find(item => item.id === group.nestId);
    const x = Math.round((nest.x + 0.5) * tile), y = Math.round((nest.y + 0.7) * tile);
    const mark = marks.get(group.id);
    const members = figures.filter(f => actors.get(f.id).groupId === group.id).map(f => ({
      x: Math.round(f.point.x), y: Math.round(f.point.y), stress: actors.get(f.id).stress,
    }));
    ctx.strokeStyle = mark.color;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.75;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    for (const member of members) {
      ctx.moveTo(x, y);
      ctx.lineTo(member.x, member.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(x - 10, y - 10);
    ctx.lineTo(x, y - 19);
    ctx.lineTo(x + 10, y - 10);
    ctx.lineTo(x + 9, y + 6);
    ctx.lineTo(x - 9, y + 6);
    ctx.closePath();
    ctx.fillStyle = mark.color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = edge;
    ctx.stroke();
    drawGroupMark(ctx, mark, x, y - 3);
    for (const member of members) {
      drawGroupMark(ctx, mark, member.x, member.y);
      if (member.stress > 0.55) {
        ctx.fillStyle = '#c13b28';
        ctx.beginPath();
        ctx.arc(member.x, member.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
