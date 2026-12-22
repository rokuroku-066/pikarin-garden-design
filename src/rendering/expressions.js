import { paintPixels } from './pixels.js';

// 44pxの本体に等倍で重ねる。左向きは本体と一緒に反転する。
const colors = {
  '#': '#592503', w: '#fffdf5', t: '#a8d6e4',
  m: '#b54337', p: '#ff8064', l: '#ffb18d', c: '#ffcf85',
  s: '#fba96e', b: '#ff8e93', r: '#e96970',
};

// 基本の瞳に合わせ、白い光は左上の小さな一か所に留める。
const smiling = ['  ###  ', ' ##### ', '##   ##', '#     #'];
const eyes = {
  joy: smiling,
  grin: smiling,
  hum: smiling,
  shy: ['##     ', ' ###   ', '   ### ', ' ##### ', '##     '],
  surprise: ['  ###  ', ' #ww## ', '#www###', '#ww####', '#######', '#######', ' ##### ', '  ###  '],
  proud: ['     ##', '  #### ', '###### ', '     ##'],
  sad: ['    ## ', '  ##   ', ' ##### ', '#ww####', '#w#####', '#######', ' ##### ', '   tt  '],
  sleepy: [' ##### ', '#######', ' ##### ', '  ###  '],
  gaze: [' #### ', '#ww###', '#w####', '######', ' #### ', '  ##  '],
  blink: ['#     #', '##   ##', ' ##### '],
  sleep: ['#     #', ' #   # ', '  ###  '],
  chew: null,
};

const profile = ['#   #', ' ### ', '#mmm#', '#ppp#', ' #l# ', '  #  '];
// 口は正面と横顔で別々に設計し、横顔の外周との間に本体の色を残す。
const mouths = {
  hum: [[' ## ', '#mm#', '#pp#', ' ## '], [' ## ', '#mm#', '#pp#', ' ## ']],
  grin: [['######', '#mmmm#', '#mppm#', ' #ll# ', '  ##  '], profile],
  joy: [['#      #', '###  ###', '#mm##mm#', '#mmmmmm#', ' #pppp# ', ' #llll# ', '  #ll#  ', '   ##   '], profile],
  shy: [['#  ##  #', ' ##  ## '], ['#  #', ' ## ']],
  surprise: [['  ##  ', ' #mm# ', '#mmmm#', '#mppm#', '#pllp#', ' #ll# ', '  ##  '], [' ## ', '#mm#', '#mp#', '#pl#', ' ## ']],
  proud: [['#      #', ' # ## # ', '  #  #  '], ['    #', '#  # ', ' ##  ']],
  sad: [['  ##  ', ' #  # ', '#    #'], [' ## ', '#  #']],
  sleepy: [[' ## ', '#mm#', '#pp#', ' ## '], [' # ', '#m#', '#p#', ' # ']],
  gaze: [['#    #', ' #  # ', '  ##  '], ['#  #', ' ## ']],
  sleep: [['#  #', ' ## '], ['#  #', ' ## ']],
  chew: [['  ##  ', '##  ##', '  ##  '], [' ## ', '#  #', ' ## ']],
};
const blush = ['  b b  ', ' b b b ', ' b b b ', 'b b b  '];
const puff = ['  ccccc  ', ' ccccccs ', 'ccccccccs', 'ccccccccs', ' ccccccs ', '  sssss  '];
const heart = [' rr rr ', 'rwbrbbr', 'rbbbbbr', ' rbbbr ', '  rbr  ', '   r   '];

function paint(ctx, rows, x, y, mirror = false) {
  paintPixels(ctx, rows, colors, x, y, mirror);
}

export const EXPRESSIONS = Object.keys(eyes);

export function drawHeart(ctx, x, y) {
  paint(ctx, heart, x - 3, y - 3);
}

export function drawFace(ctx, facing, name) {
  const front = facing === 'front';
  const cheek = name === 'shy' || name === 'grin' ? blush : name === 'chew' ? puff : null;
  if (cheek) {
    const padding = name === 'chew' ? 1 : 0;
    if (front) paint(ctx, cheek, 6 - padding, 19, true);
    paint(ctx, cheek, (front ? 31 : 22) - padding, 19, !front && name === 'chew');
  }

  const eye = eyes[name];
  if (eye) {
    const y = 16 - Math.floor(eye.length / 2) + (name === 'gaze' ? 2 : 0);
    if (front && name !== 'proud') paint(ctx, eye, name === 'gaze' ? 13 : 11, y);
    paint(ctx, eye, front ? (name === 'gaze' ? 25 : 26) : 27, y, front && (name === 'shy' || name === 'sad'));
  }

  const mouth = mouths[name]?.[front ? 0 : 1];
  if (!mouth) return;
  const x = front ? 22 - mouth[0].length / 2 : 38 - mouth[0].length;
  const top = front && mouth.length === 8 ? 16 : 21 - Math.floor(mouth.length / 2)
    + (!front && mouth === profile ? 1 : 0);
  paint(ctx, mouth, x, top);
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
