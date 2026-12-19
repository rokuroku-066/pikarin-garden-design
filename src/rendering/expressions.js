// 44px の本体へ重ねる目・口・頬。右向きの表情と光も、本体と一緒に反転する。
const colors = { '#': '#592503', w: '#fffdf5', p: '#ff9b78', b: '#ff8e93', r: '#e96970' };
const eyes = {
  joy: [' #### ', '##  ##', '#    #'],
  shy: ['#    #', '##  ##', ' #### '],
  proud: ['    ##', ' #### ', '##  ##'],
  sad: [' #### ', '#ww###', '#w####', '####w#', ' #### '],
  sleepy: ['######', '#ww###', ' #### '],
};
const mouths = {
  shy: ['#   #', ' ### '],
  surprise: [' ### ', '#####', '#ppp#', '#ppp#', ' ### '],
  proud: ['#  #  #', ' ## ## '],
  sad: [' ### ', '#   #'],
  sleepy: [' ## ', '####', '#pp#', ' ## '],
  gaze: ['#   #', ' ### '],
};
const cheek = [' bbbb ', 'bbrbrb', 'brbrbb', ' bbbb '];
const heart = [' rr rr ', 'rwbrbbr', 'rbbbbbr', ' rbbbr ', '  rbr  ', '   r   '];

function paint(ctx, rows, x, y) {
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] === ' ') continue;
      ctx.fillStyle = colors[row[dx]];
      ctx.fillRect(x + dx, y + dy, 1, 1);
    }
  });
}

export const EXPRESSIONS = ['joy', 'shy', 'surprise', 'proud', 'sad', 'sleepy', 'gaze'];

export function drawHeart(ctx, x, y) {
  paint(ctx, heart, x - 3, y - 3);
}

// 目を開くときは原画の瞳を使い、木の実に目線を落とすときだけ少し下げる。
export function drawFace(ctx, original, facing, name) {
  const front = facing === 'front';
  for (const x of front ? [11, 26] : [28]) {
    if (name === 'gaze' || name === 'surprise' || (name === 'proud' && x === 11)) {
      ctx.drawImage(original, x, 13, 6, 6, x, name === 'gaze' ? 15 : 13, 6, 6);
      if (name === 'surprise') {
        ctx.fillStyle = colors.w;
        ctx.fillRect(x + 4, 17, 1, 1);
      }
    } else {
      paint(ctx, eyes[name], x, 15);
      if (name === 'sad') {
        ctx.fillStyle = colors['#'];
        const left = x === 11;
        ctx.fillRect(x + (left ? 3 : 1), 12, 2, 1);
        ctx.fillRect(x + (left ? 1 : 3), 13, 2, 1);
      }
    }
  }
  if (name === 'shy') {
    for (const x of front ? [6, 31] : [22]) paint(ctx, cheek, x, 19);
  }
  if (name === 'joy') {
    // 縦に開いた笑顔。輪郭と口がつながる横顔もそのまま写す。
    const x = front ? 18 : 34;
    ctx.drawImage(original, x, 16, 7, 9, x, 16, 7, 9);
  } else {
    const mouth = mouths[name], width = mouth[0].length;
    const y = name === 'gaze' ? 21 : name === 'surprise' ? 19 : 20;
    paint(ctx, mouth, front ? 22 - Math.ceil(width / 2) : 40 - width, y);
  }
}

// 顔の見えない後ろ姿でも分かるように、体の外で光の形を変える。
export function drawExpressionLight(ctx, name, time) {
  const phase = Math.floor(time / 350) % 2;
  const spark = (x, y, color, radius) => {
    ctx.fillStyle = color;
    ctx.fillRect(x - radius, y - 1, 2 * radius + 1, 3);
    ctx.fillRect(x - 1, y - radius, 3, 2 * radius + 1);
    ctx.fillStyle = '#fffde7';
    ctx.fillRect(x - radius + 1, y, 2 * radius - 1, 1);
    ctx.fillRect(x, y - radius + 1, 1, 2 * radius - 1);
  };
  if (name === 'joy') {
    spark(4, 4, '#ffb540', 3 - phase);
    spark(39, 5, '#ffb540', 2 + phase);
  } else if (name === 'shy') {
    paint(ctx, heart, 36, 2 - phase);
  } else if (name === 'proud') {
    spark(38, 4, '#ffc943', 4 - phase);
  } else if (name === 'surprise') {
    ctx.fillStyle = '#ed7641';
    ctx.fillRect(35, 1, 2, 4);
    ctx.fillRect(38, 5, 2, 2);
    ctx.fillRect(40, 3, 2, 2);
    ctx.fillRect(39, 8, 4, 2);
  } else if (name === 'sad') {
    ctx.fillStyle = '#82a1d1';
    ctx.fillRect(3, 2 + phase, 1, 6);
    ctx.fillRect(6, 2 + phase, 1, 4);
    ctx.fillRect(9, 2 + phase, 1, 2);
  } else if (name === 'sleepy') {
    ctx.fillStyle = '#b3cae6';
    ctx.fillRect(35, 5, 2, 2);
    ctx.fillRect(38, 1 - phase, 5, 3);
    ctx.fillRect(39, -phase, 3, 5);
    ctx.fillStyle = colors.w;
    ctx.fillRect(39, 1 - phase, 2, 1);
  }
}
