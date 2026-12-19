/** 庭の縦横比と整数倍率を保ち、主役を追って表示領域の四辺を埋める。 */
export function gardenViewport(width, height, viewportWidth, viewportHeight, characterBounds = null,
  reference = { width, height }, partnerShift = 0) {
  // 世界が広がっても、同じ画面では同じセル数を見せる。
  let scale = Math.max(1, Math.ceil(Math.max(viewportWidth / reference.width, viewportHeight / reference.height)));
  if (reference.pairWidth) {
    const cover = Math.ceil(Math.max(viewportWidth / width, viewportHeight / height));
    const fit = Math.min(viewportWidth / reference.pairWidth, viewportHeight / reference.pairHeight);
    scale = Math.max(cover, Math.min(scale, Math.floor(fit)));
  }
  const displayWidth = width * scale, displayHeight = height * scale;
  let centerX = characterBounds ? characterBounds.left + characterBounds.width / 2 : width / 2;
  if (partnerShift && characterBounds) {
    const room = Math.max(0, (viewportWidth / scale - characterBounds.width) / 2);
    // 夢は雲ごと二人の中央へ。雨宿りは相手が見切れた分だけ動かす。
    const distance = Math.abs(partnerShift);
    const shift = reference.pairWidth ? distance : Math.min(distance, Math.max(0, 2 * distance - room));
    centerX += Math.sign(partnerShift) * Math.min(room, shift);
  }
  const centerY = characterBounds ? characterBounds.top + characterBounds.height / 2 : height / 2;
  // 地図端で止める。整数CSSピクセルへ丸め、移動でドットの輪郭をぼかさない。
  const left = Math.round(Math.max(viewportWidth - displayWidth, Math.min(0, viewportWidth / 2 - centerX * scale)));
  const top = Math.round(Math.max(viewportHeight - displayHeight, Math.min(0, viewportHeight / 2 - centerY * scale)));
  return { width: displayWidth, height: displayHeight, left, top };
}
