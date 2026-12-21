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

export function paintIcons() {
  for (const canvas of document.querySelectorAll('canvas[data-icon]')) {
    paint(canvas, icons[canvas.dataset.icon], palette);
  }
}
