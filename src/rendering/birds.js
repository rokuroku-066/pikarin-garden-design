const plumage = {
  '#': '#273a49', B: '#286084', b: '#4a9ec4', h: '#9cdce1',
  W: '#fff6da', A: '#f6bc59', o: '#c56834',
};

const body = [
  '        ####  ',
  '       #hbbb# ',
  '      #bbb#W# ',
  '      #bbWWWAA',
  '##  ##bbWWAAo ',
  '#b##bbbbWAA#  ',
  ' #BBbbbWAAA#  ',
  '  ##BBWWWW#   ',
  ' ## ###WW#    ',
  '       ##     ',
];
const folded = ['  #### ', ' #hbbb#', '#bbbBB#', '####B# '];
const up = ['##    ', '#h##  ', '#hbb# ', ' #bbb#', ' #Bbb#', '  #BB '];
const down = ['  #BB ', ' #Bbb#', ' #bbb#', '#hbb# ', '#h##  ', '##    '];

function paint(ctx, rows, x, y) {
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] === ' ') continue;
      ctx.fillStyle = plumage[row[dx]];
      ctx.fillRect(x + dx, y + dy, 1, 1);
    }
  });
}

export function drawBird(ctx, world, tile, time, shapeForTree) {
  const bird = world.bird;
  if (!bird) return;
  const flying = bird.phase !== 'perch';
  const tree = world.trees.find(item => item.id === bird.treeId);
  const side = tree && tree.x < world.width / 2 ? -1 : 1;
  const x = (bird.x + 0.5) * tile, y = (bird.y + 0.7) * tile;
  let footX = x, footY = y - tile * 2 + Math.sin(time / 170);
  // 着地の手前から、実際の樹形の主枝先へ足を合わせる。
  if (tree && shapeForTree) {
    const near = Math.max(0, 1 - Math.hypot(bird.x - tree.x, bird.y - tree.y) / 3);
    if (near > 0) {
      const anchor = shapeForTree(tree).anchors[side < 0 ? 0 : 1];
      footX += near * (anchor.x - footX);
      footY += near * (anchor.y - footY);
    }
  }
  ctx.save();
  if (flying) {
    ctx.fillStyle = 'rgba(45,58,54,0.24)';
    ctx.fillRect(Math.round(x) - 4, Math.round(y), 9, 2);
  }
  ctx.translate(Math.round(footX), Math.max(-31, Math.round(footY)));
  ctx.scale(flying ? (bird.target.x < bird.x ? -1 : 1) : -side, 1);
  if (!flying) {
    ctx.fillStyle = '#674735';
    ctx.fillRect(-3, 0, 7, 2);
    ctx.fillStyle = plumage.o;
    ctx.fillRect(-1, -3, 1, 3);
    ctx.fillRect(2, -3, 1, 3);
  }
  paint(ctx, body, -8, -12);
  if (!flying) paint(ctx, folded, -7, -8);
  else if (Math.floor(time / 145) % 2) paint(ctx, up, -7, -13);
  else paint(ctx, down, -7, -7);
  if (bird.heritage) {
    ctx.fillStyle = '#704332';
    ctx.fillRect(6, -9, 1, 3);
    ctx.fillRect(5, -6, 4, 5);
    ctx.fillStyle = '#dd6241';
    ctx.fillRect(5, -6, 4, 4);
    ctx.fillStyle = '#ffde82';
    ctx.fillRect(6, -6, 2, 1);
  }
  ctx.restore();
}
