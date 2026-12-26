// 描画専用の座標ハッシュ。シミュレーションの乱数や状態には触れない。
export function hash(x, y, seed = 0) {
  let value = Math.imul(x + 37, 374761393) ^ Math.imul(y + 91, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return (value ^ (value >>> 16)) >>> 0;
}
