// 両表示寸法で共通の実際の足場。選択と描画で同じ位置関係を使う。
export function nestViewingPoints(nest) {
  return [{ x: nest.x, y: nest.y - 2 }, { x: nest.x - 5, y: nest.y },
    { x: nest.x + 5, y: nest.y }];
}

export function isNestViewingPoint(nest, point) {
  const dx = point.x - nest.x, dy = point.y - nest.y;
  return (dx === 0 && dy === -2) || (Math.abs(dx) === 5 && dy === 0);
}
