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

// 連続したフレーム間で表示範囲を補間する。倍率変更時と動きを減らす設定では即時に合わせる。
export function panHighlight(tour, placement, elapsed, reduced) {
  const last = tour.frame;
  if (!reduced && last && last.width === placement.width && last.height === placement.height) {
    const ratio = 1 - Math.exp(-Math.max(0, Math.min(100, elapsed)) / 320);
    for (const key of ['left', 'top']) {
      if (Math.abs(placement[key] - last[key]) > 1) placement[key] = last[key] + (placement[key] - last[key]) * ratio;
    }
  }
  tour.frame = { ...placement };
  placement.left = Math.round(placement.left);
  placement.top = Math.round(placement.top);
}
