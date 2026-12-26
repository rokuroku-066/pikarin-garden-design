import { paintPixels } from './pixels.js';

// 正面と背面は左右対称。足を投げ出した分だけお尻を下ろし、頬の下で手をかざす。
const front = [
  '     #..####',
  '     #.##..##',
  '     ###....#',
  '      ##....#',
  '      #s...##',
  '      ##sss##',
  '       #####',
  '        ##',
  '         ##s',
  '          ##sss',
  '            ###',
];
const back = [
  '  ## #',
  ' ##.##',
  ' #...##',
  ' #...s#',
  ' ##ss##',
  '  #### #',
  '       ##s',
  '        ##ss',
  '         ##ssss',
  '           ###ssssssss',
  '             #########',
];
const foot = [
  '   ####  ',
  ' ###..## ',
  ' #.....##',
  '##......#',
  '#.......#',
  '#s.....##',
  '##sssss#',
  ' ######  ',
];
const right = [
  '     #.......................######..######',
  '     ##.....................##....####....##',
  '      #....................##......##.....s#',
  '      ##...................#.......##...ss##',
  '       #...................#s.....s########',
  '       ##s.................##ssss##..ss..##',
  '        #ss..................#####.......s#',
  '        ##ss..............###....##.....s##',
  '         ##sss..........###.......#sssss##',
  '           ####sssssssss#s.......s######',
  '              ############sssssss##',
];

const colors = { '#': '#592503', '.': '#fcec9c', s: '#f4d379' };
const join = 26;
export const SEATED_DROP = 5;
export const SEATED_SHEET_HEIGHT = 44 * 3;

// 顔は普段の原稿をそのまま使い、手足の帯だけを描き替えて既存の体色展開に渡す。
export function paintSeatedPoses(ctx, top) {
  for (const [row, pose] of [front, right, back].entries()) {
    const y = top + row * 44 + SEATED_DROP;
    ctx.drawImage(ctx.canvas, 0, row * 44, 44, join, 0, y, 44, join);
    if (pose === right) {
      paintPixels(ctx, pose, colors, 0, y + join);
      continue;
    }
    const half = pose.map((line, i) => line.padEnd(22, i < 9 ? '.' : i === 9 ? 's' : '#'));
    for (const mirror of [false, true]) {
      paintPixels(ctx, half, colors, mirror ? 22 : 0, y + join, mirror);
      if (pose === front) paintPixels(ctx, foot, colors, mirror ? 26 : 9, y + join + 3, mirror);
    }
  }
}
