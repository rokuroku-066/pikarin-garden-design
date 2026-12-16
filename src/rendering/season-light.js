// 庭と季節写真が同じ区画・色・光量を参照する。口数が増えても描画の負荷は一定に抑える。
export function drawSeasonLight(ctx, areas, tile, time) {
  ctx.save();
  for (const area of areas.slice(-24)) {
    const x = Math.round((area.x + 0.5) * tile);
    const y = Math.round((area.y + 0.5) * tile);
    const count = Math.min(12, 3 + Number(area.count));
    ctx.fillStyle = area.color;
    for (let radius = 3; radius > 0; radius--) {
      ctx.globalAlpha = 0.025 + count / 400;
      for (let row = -radius; row <= radius; row++) {
        const width = Math.round(Math.sqrt(radius ** 2 - row ** 2) * tile);
        ctx.fillRect(x - width, y + row * tile - tile / 2, width * 2, tile);
      }
    }
    for (let i = 0; i < count; i++) {
      const angle = i * 7 + time / 1500;
      const dx = Math.round(Math.sin(i * 13) * tile * 2);
      const dy = Math.round(Math.cos(angle) * tile * 2);
      ctx.globalAlpha = 0.7 + Math.sin(angle) * 0.25;
      ctx.fillRect(x + dx, y + dy, 2, 2);
    }
  }
  ctx.restore();
}
