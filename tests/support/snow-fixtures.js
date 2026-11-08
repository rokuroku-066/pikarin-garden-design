/** 廃止したセルの雪だけを除き、他の全保存項目の比較を維持する。 */
export function withoutSnow(world) {
  const result = structuredClone(world);
  for (const tile of result.tiles) delete tile.snow;
  return result;
}

/** 新規世界から旧40〜42の保存入力を組み立てる時だけ使う。 */
export function withLegacySnow(world) {
  for (const tile of world.tiles) tile.snow ??= 0;
  return world;
}
