/** 庭の縦横比と整数倍率を保ち、主役を追って表示領域の四辺を埋める。 */
export function gardenViewport(width, height, viewportWidth, viewportHeight, characterBounds = null,
  reference = { width, height }) {
  // 世界が広がっても、同じ画面では同じセル数を見せる。
  const scale = Math.max(1, Math.ceil(Math.max(viewportWidth / reference.width, viewportHeight / reference.height)));
  const displayWidth = width * scale, displayHeight = height * scale;
  const centerX = characterBounds ? characterBounds.left + characterBounds.width / 2 : width / 2;
  const centerY = characterBounds ? characterBounds.top + characterBounds.height / 2 : height / 2;
  // 地図端で止める。整数CSSピクセルへ丸め、移動でドットの輪郭をぼかさない。
  const left = Math.round(Math.max(viewportWidth - displayWidth, Math.min(0, viewportWidth / 2 - centerX * scale)));
  const top = Math.round(Math.max(viewportHeight - displayHeight, Math.min(0, viewportHeight / 2 - centerY * scale)));
  return { width: displayWidth, height: displayHeight, left, top };
}
