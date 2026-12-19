/** 庭の縦横比と整数倍率を保ち、主役を追って表示領域の四辺を埋める。 */
export function gardenViewport(width, height, viewportWidth, viewportHeight, characterBounds = null,
  reference = { width, height }, partnerShift = 0) {
  // 世界が広がっても、同じ画面では同じセル数を見せる。
  const scale = Math.max(1, Math.ceil(Math.max(viewportWidth / reference.width, viewportHeight / reference.height)));
  const displayWidth = width * scale, displayHeight = height * scale;
  let centerX = characterBounds ? characterBounds.left + characterBounds.width / 2 : width / 2;
  if (partnerShift && characterBounds) {
    const room = Math.max(0, (viewportWidth / scale - characterBounds.width) / 2);
    // 主役は画面内に保ち、二人がすでに収まっている画面は動かさない。
    const distance = Math.abs(partnerShift);
    centerX += Math.sign(partnerShift) * Math.min(room, distance, Math.max(0, 2 * distance - room));
  }
  const centerY = characterBounds ? characterBounds.top + characterBounds.height / 2 : height / 2;
  // 地図端で止める。整数CSSピクセルへ丸め、移動でドットの輪郭をぼかさない。
  const left = Math.round(Math.max(viewportWidth - displayWidth, Math.min(0, viewportWidth / 2 - centerX * scale)));
  const top = Math.round(Math.max(viewportHeight - displayHeight, Math.min(0, viewportHeight / 2 - centerY * scale)));
  return { width: displayWidth, height: displayHeight, left, top };
}
