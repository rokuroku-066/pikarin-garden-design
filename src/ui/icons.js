// メニューの絵は同じ16ドットの格子と色で描く。
const palette = {
  x: '#55452f', w: '#fffbed', l: '#ffeb8b', y: '#ffc552', o: '#dd8742',
  v: '#77bc75', g: '#408461', b: '#7bc6ce', d: '#438696', p: '#ef9780', a: '#cfb383',
};

const icons = {
  flower: [
    '      xxxx',
    '     xwpppx',
    '  xxxxppppxxxx',
    ' xwpppxppxpwppx',
    ' xppppxxxxppppx',
    ' xpppxwlyyxpppx',
    '  xxxxyyyoxxxx',
    '   xppxxxxppx',
    '  xwpppxpppppx',
    '  xppppxxppppx',
    '   xxxxggxxxx',
    '  ggg  gg  ggg',
    '  gvvg gg gvvg',
    '   ggvgggvvgg',
    '      gggg',
  ],
  home: [
    '      xxx',
    '     xvvvxx',
    '    xvwvvvvx',
    '   xvvvvggvvx',
    '  xvvgggvvgvvx',
    ' xvvvgvvvgvvvgx',
    'xggggggggggggggx',
    ' xxxxxxxxxxxxxx',
    '  xaaaxxxxaaax',
    '  xaaxooooxaax',
    '  xaxooooooxax',
    '  xxlyyyyyylxx',
    ' xawwaawwaawwax',
    ' xooaaooaaooaox',
    '  xxxxxxxxxxxx',
  ],
  book: [
    '',
    '  xxxx   xxxx',
    ' xwwwwxxxwwwwx',
    'xpxwwwaxawwwxpx',
    'xpxwvaaxaaawxpx',
    'xpxwvvaxawwwxpx',
    'xpxwwgaxaaawxpx',
    'xpxwwwaxawwwxpx',
    'xpxwwaaxaaawxpx',
    'xpxwwwaxawwwxpx',
    'xpxxxxaxaaxxxpx',
    'xpppppxxxpppppx',
    ' xxxxxpppxxxxx',
    '      xxx',
  ],
  watch: [
    '   xxx   xxx',
    '  xvvx   xvvx',
    '  xggxxxxxggx',
    '  xvgxwwwxgvx',
    ' xvvgxxxxxgvvx',
    ' xvvgxvvvxgvvx',
    'xxxxxxxgxxxxxxx',
    'xgxxxgxgxgxxxgx',
    'xxwwdxxxxwwdxx',
    'xwbwbdx xwbbbdx',
    'xbbbdxx xxbbbdx',
    ' xdddx   xdddx',
    '  xxx     xxx',
  ],
  map: [
    '     xx',
    '   xxalxx   xx',
    ' xxvwaawwxxxax',
    'xvvvwalllbbwax',
    'xvbbwallbllwax',
    'xlwbbaabblvwax',
    'xllwabbbvvvwax',
    'xllwabllvvgwax',
    'xvgwballvvvwax',
    'xgvwabllwwwwax',
    'xvvwxaxxawwwax',
    'xvxx  xxaxxaxx',
    'xx       xx',
  ],
  hide: [
    '',
    ' xx',
    ' xpx  xxxxx',
    '  xpxxwwwwwxx',
    '  xxpxwwwwwwwx',
    ' xwwxpxxxxwwwwx',
    'xwwwwxpxbdxwwwwx',
    'xwwwwdxbpxxwwwwx',
    ' xwwwxdddpxwwwx',
    '  xwwwxxxxpxwx',
    '   xxwwwwwxpx',
    '     xxxxx xpx',
    '            xpx',
    '             xx',
  ],
};

function paint(canvas, rows, colors) {
  canvas.width = canvas.height = 16;
  const ctx = canvas.getContext('2d');
  rows.forEach((line, y) => {
    for (let x = 0; x < line.length; x++) {
      if (line[x] === ' ') continue;
      ctx.fillStyle = colors[line[x]];
      ctx.fillRect(x, y + 1, 1, 1);
    }
  });
}

export function paintFlower(canvas, color) {
  paint(canvas, icons.flower, { ...palette, p: color });
}

const outlines = {
  map: 'M3 5L9 3L15 5L21 3V19L15 21L9 19L3 21Z M9 3V19 M15 5V21',
  home: 'M2 11L12 3L22 11 M5 9V20H19V9 M10 20V15Q12 12 14 15V20',
  book: 'M12 6Q8 3 2.5 4.5V19Q8 17.5 12 20Q16 17.5 21.5 19V4.5Q16 3 12 6V20 M6 9H9 M6 12H9',
  watch: 'M3 15L6 5Q8 3 10 5L11 15 M13 15L14 5Q16 3 18 5L21 15 M10 8H14 M11 16A4 4 0 1 1 3 16A4 4 0 1 1 11 16 M21 16A4 4 0 1 1 13 16A4 4 0 1 1 21 16',
  hide: 'M3 3L21 21 M9 5Q17 3 22 12L19 16 M16 18Q8 22 2 12L5.5 8 M9 9A4 4 0 0 0 15 15',
};

export function paintIcons() {
  for (const canvas of document.querySelectorAll('canvas[data-icon]')) {
    const path = outlines[canvas.dataset.icon];
    if (path && document.querySelector('.spatial')) {
      canvas.width = canvas.height = 72;
      const ctx = canvas.getContext('2d');
      ctx.scale(3, 3);
      ctx.strokeStyle = '#29543c';
      ctx.lineWidth = 1.65;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.stroke(new Path2D(path));
      continue;
    }
    paint(canvas, icons[canvas.dataset.icon], palette);
  }
}
