import { vegetationMap } from '../simulation/vegetation.js';

// 全景の塗り分け、凡例と土地の調査で同じ区分を使う。
export const vegetationZones = {
  water: { name: '池', color: '#3977bd' },
  shore: { name: '水辺', color: '#65e1dc', hint: '池に近く、湿りを好む草花に向いています。' },
  grove: { name: '林', color: '#216d48', hint: '土に水分が残り、木立ができやすい場所です。' },
  meadow: { name: '花原', color: '#ffabc0', hint: '水はけがほどよく、小花がまとまって育ちやすい場所です。' },
  dry: { name: '乾いた草地', color: '#ffcf56', hint: '水が抜けやすく、乾きに強い草花に向いています。' },
};

export function drawVegetationMap(ctx, world, tile) {
  ctx.globalAlpha = .6;
  for (const [i, { zone }] of vegetationMap(world).entries()) {
    ctx.fillStyle = vegetationZones[zone].color;
    ctx.fillRect(i % world.width * tile, Math.floor(i / world.width) * tile, tile, tile);
  }
}
