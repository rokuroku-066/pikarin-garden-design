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
    canvas.width = canvas.height = 72;
    const ctx = canvas.getContext('2d');
    ctx.scale(3, 3);
    ctx.strokeStyle = '#29543c';
    ctx.lineWidth = 1.65;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.stroke(new Path2D(path));
  }
}
